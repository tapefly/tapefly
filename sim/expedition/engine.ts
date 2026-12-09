import {
  ARENA_RADIUS,
  CHIP_CATALOG,
  CORE_X,
  CORE_Y,
  GRID_SIZE,
  MAX_CHIPS,
  PART_CATALOG,
  WAVE_SPECS,
  AI_AIM_JITTER,
  AI_REACTION_SEC,
  AI_KEEP_AWAY,
  EXPERT_KEEP_AWAY,
  CHIP_UPGRADE_COOLDOWN,
  CHIP_UPGRADE_POWER,
  COMBO_MAX_MULT,
  COMBO_STEP,
  COMBO_STEP_BONUS,
  COMBO_WINDOW_SEC,
  DRAFT_EVERY_KILLS,
  DRAFT_SKIP_SUGAR,
  GATE_BUDGET,
  OVERTIME_SPEED,
  SYNERGY_MULT,
  SYNERGY_WINDOW_SEC,
  UPGRADE_GATES,
  SHIELD_BREAK_HITS,
  SHIELD_BREAK_STUN_SEC,
  OVERTIME_WITHER_AFTER_SEC,
  OVERTIME_WITHER_RATE,
  ENEMY_HP_PER_WAVE,
  ENEMY_SPEED_PER_WAVE,
  ENEMY_DAMAGE_PER_WAVE,
  BOSS_HP,
  ARENA_HALF,
  AUTO_AIM_DEFAULT_RANGE,
  AUTO_AIM_RANGE,
  LEVEL_BASE_KILLS,
  LEVEL_STEP_KILLS,
  SPAWN_MIN_DIST,
  SPAWN_WARN_SEC,
  TIMER_ELITE_MAX,
  TIMER_BOSS_HP_MULT,
  TIMER_HP_MULT,
  TIMER_WAVES,
  WEAPON_MOUNT_RADIUS,
  type TimerWaveTuning,
  type WaveMode,
  CHARACTER_CATALOG,
  CLASS_INFO,
  CRATE_CHANCE,
  DANGER_DMG,
  DANGER_ELITE,
  DANGER_HP,
  DANGER_SPAWN,
  FRUIT_CHANCE,
  FRUIT_HEAL,
  ITEM_CATALOG,
  MAX_WEAPONS,
  STAT_INFO,
  STAT_KEYS,
  WEAPON_CLASS,
  WEAPON_TIER_DAMAGE,
  WEAPON_TIER_PRICE,
  WEAPON_TIER_RATE,
  ZERO_ATTRS,
} from "./catalog";
import { compileExpeditionBrain } from "./compiler";
import { decide, DECIDE_TICKS, type PilotBrain } from "./pilot";
import {
  mulberry32,
  rngStep,
  type ChipRuntime,
  type CoverPillar,
  type EnemyArchetype,
  type EnemyEntity,
  type ExpeditionState,
  type InputState,
  type NandChipDef,
  type PartDef,
  type PlacedPart,
  type ShopOffer,
  type TriggerEvent,
  type UpgradeCard,
  type CompiledBrainReport,
  type Attrs,
  type ItemDef,
  type StatKey,
} from "./types";
import type { WaveSpec } from "./catalog";
import { quantizeAim, recordAction, recordStep } from "./action-log";

let nextEntityId = 1;
const uid = (prefix: string) => `${prefix}_${nextEntityId++}`;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function createPillars(): CoverPillar[] {
  const dist = 9.2;
  const angles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
  return angles.map((ang, i) => ({
    id: `pillar_${i}`,
    x: Math.cos(ang) * dist,
    z: Math.sin(ang) * dist,
    radius: 1.55,
    height: 2.35,
    hp: 9999,
    maxHp: 9999,
  }));
}

function makeChipRuntime(chipId: string): ChipRuntime {
  return {
    chipId,
    cooldown: 0,
    lastFireTime: -99,
    fireCount: 0,
    wave: new Uint8Array(48),
  };
}

/*
 * The compiled brain is a pure function of the chip rack (ids + upgrade stages)
 * and the chassis size. computePlayerStats runs every tick, and a compile
 * exhaustively evaluates 2,048 input words, so memoize on exactly those inputs.
 * Pure cache: same key, same report, so replay determinism is untouched.
 */
const brainCache = new Map<string, CompiledBrainReport>();
export function brainReportOf(state: ExpeditionState): CompiledBrainReport {
  // The key must cover everything the report is computed from. It used to end
  // at chassis length, so two different builds of the same size shared an entry
  // and the loser got the other's gate count — and a warm client vs a cold
  // server would disagree about which one it was.
  const key =
    state.chips.map((c) => `${c.chipId}:${c.stages ?? 0}`).join("|") +
    "#" + state.chassis.map((p) => `${p.partId}:${p.tier ?? 1}`).join(",");
  let hit = brainCache.get(key);
  if (!hit) {
    hit = compileExpeditionBrain(state.chips, state.chassis);
    if (brainCache.size > 64) brainCache.clear();
    brainCache.set(key, hit);
  }
  return hit;
}

/** Q overclock is usable only while the real netlist stays inside the gate budget. */
export function overclockUnlocked(state: ExpeditionState): boolean {
  return brainReportOf(state).gates <= gateBudgetOf(state);
}

/** Combo multiplier on sugar drops and overclock charge. */
export function comboMultiplier(combo: number): number {
  return Math.min(COMBO_MAX_MULT, 1 + Math.floor(combo / COMBO_STEP) * COMBO_STEP_BONUS);
}

function addCharge(state: ExpeditionState, amount: number) {
  if (state.waveMode === "timer") {
    // swarms mean hundreds of hits a second: charge slower, and not while the overclock runs
    if (state.player.overclockTimer > 0) return;
    amount *= 0.3;
  }
  state.player.overclockCharge = Math.min(100, state.player.overclockCharge + amount * comboMultiplier(state.combo));
}

function bumpCombo(state: ExpeditionState, x: number, z: number) {
  state.combo += 1;
  state.comboTimer = COMBO_WINDOW_SEC;
  if (state.combo > state.bestCombo) state.bestCombo = state.combo;
  if (state.combo > state.waveBestCombo) state.waveBestCombo = state.combo;
  // announce each multiplier step
  if (state.combo % COMBO_STEP === 0) {
    state.events.push({ type: "COMBO", x, z, intensity: state.combo, label: `x${comboMultiplier(state.combo).toFixed(2)}` });
  }
}

/**
 * Keep every chip's buffer-stage count in step with the upgrades bought:
 * a chip carries its own upgrade levels, and slot 0 also hosts the stages
 * of rack-wide upgrades (organ mods, synergy). Selling a chip moves the
 * rack-wide stages to whichever chip is now in slot 0.
 */
export function syncBrainStages(state: ExpeditionState) {
  state.chips.forEach((c, i) => {
    c.stages = (c.level ?? 0) + (i === 0 ? state.upgrades.busStages : 0);
  });
}

export function computePlayerStats(state: ExpeditionState) {
  const report = brainReportOf(state);
  const up = state.upgrades;
  const a = getAttrs(state);
  const rules = CHARACTER_CATALOG[state.character]?.rules ?? {};
  let maxHp = 100 + up.hpBonus + a.maxHp;
  let speed = 9.4;
  let critChance = 0.08;
  let fireRateMult = report.overclockBonus ? 1.15 : 1.0;
  let dashCdMult = (report.overclockBonus ? 0.85 : 1.0) * up.dashCdMult;
  let speedMult = (report.overclockBonus ? 1.10 : 1.0) * up.speedMult;
  let sawCount = 0;

  for (const placed of state.chassis) {
    const def = PART_CATALOG[placed.partId];
    if (!def) continue;
    if (def.stats.hp) maxHp += def.stats.hp;
    if (def.stats.speed) speed += def.stats.speed;
    if (def.stats.critChance && def.category !== "weapon") critChance += def.stats.critChance;
    if (def.stats.fireRate && def.category !== "weapon") fireRateMult += def.stats.fireRate * 0.22;
    if (def.stats.dashCdMult) dashCdMult *= def.stats.dashCdMult;
    if (def.stats.orbitSaw) sawCount += 1;
  }

  if (state.player.overclockTimer > 0) {
    fireRateMult *= 1.65;
    speedMult *= 1.22;
    critChance += 0.22;
  }
  // attributes (all zero in a plain clear-mode run, so the old numbers hold)
  speedMult *= Math.max(0.4, 1 + a.speed / 100);
  fireRateMult *= Math.max(0.25, 1 + a.attackSpeed / 100);
  critChance += a.crit / 100;
  dashCdMult *= rules.dashCdMult ?? 1;

  return {
    maxHp: Math.max(1, Math.round(maxHp)),
    speed: speed * speedMult,
    critChance: Math.min(0.85, critChance),
    fireRateMult,
    dashCooldown: Math.max(0.45, 1.45 * dashCdMult),
    sawCount,
    report,
    damageMult: Math.max(0.1, 1 + a.damage / 100) * (rules.weaponDamageMult ?? 1),
    rangeBonus: a.range / 10,
    pickupRadius: Math.max(2, 5.2 + a.pickup / 10),
    attrs: a,
  };
}

/** Timer-mode tuning for a wave (endless waves keep ramping). */
export function getTimerTuning(wave: number): TimerWaveTuning {
  if (wave <= TIMER_WAVES.length) return TIMER_WAVES[wave - 1];
  const scale = wave - TIMER_WAVES.length;
  const all = { mite: 0.2, swarmling: 0.2, charger: 0.12, scarab: 0.1, spitter: 0.1, sniper: 0.1, brood: 0.08, burrower: 0.1 };
  if (wave % 6 === 0)
    return { durationSec: 150, spawnEverySec: 1.0, groupMin: 4, groupMax: 5, maxActive: 50, boss: "final", weights: all,
      titleZh: `无尽第 ${wave} 波 · 蛛母再临`, titleEn: `Endless ${wave} · Matriarch Returns`, briefZh: "蛛母更强了。", briefEn: "The Matriarch is back, stronger." };
  return {
    durationSec: 60,
    spawnEverySec: Math.max(0.4, 0.6 - scale * 0.02),
    groupMin: 5,
    groupMax: 7,
    maxActive: Math.min(110, 80 + scale * 4),
    special: scale % 2 ? "elite" : "horde",
    weights: all,
    titleZh: `无尽第 ${wave} 波`,
    titleEn: `Endless Wave ${wave}`,
    briefZh: "坚持得越久，流片分数越高。",
    briefEn: "Hold out as long as you can.",
  };
}

/** The wave spec for the state's mode (titles, boss flag, enemy mix). */
export function waveSpecOf(state: ExpeditionState): WaveSpec {
  return getWaveSpec(state.wave, state.waveMode);
}

/* ---------------------------------------------------------------------------
   Builds: attributes = character + items + level-ups + weapon-class sets
   --------------------------------------------------------------------------- */

/** Weapon parts on the chassis (saws included). */
export function weaponParts(state: ExpeditionState): PlacedPart[] {
  return state.chassis.filter((pl) => PART_CATALOG[pl.partId]?.category === "weapon");
}

/** Weapon classes owned: class -> count. */
export function classCounts(state: ExpeditionState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const pl of weaponParts(state)) {
    const c = WEAPON_CLASS[pl.partId];
    if (c) out[c] = (out[c] ?? 0) + 1;
  }
  return out;
}

export function getAttrs(state: ExpeditionState): Attrs {
  const a = ZERO_ATTRS();
  const add = (m: Partial<Attrs>, k = 1) => {
    for (const key of STAT_KEYS) if (m[key]) a[key] += (m[key] as number) * k;
  };
  const ch = CHARACTER_CATALOG[state.character];
  if (ch) add(ch.mods);
  for (const id of state.items) {
    const d = ITEM_CATALOG[id];
    if (d) add(d.mods);
  }
  add(state.attrs);
  for (const [cls, n] of Object.entries(classCounts(state))) {
    if (n >= 2) add(CLASS_INFO[cls as keyof typeof CLASS_INFO].bonus, n - 1);
  }
  // effect items whose bonus depends on the moment
  const fx = effectCounts(state);
  const rules = ch?.rules ?? {};
  const guns = weaponParts(state).length;
  if (fx.sugar_hoard) a.damage += Math.min(40, Math.floor(state.sugar / 10)) * fx.sugar_hoard;
  if (fx.hive_mind) a.damage += 4 * guns * fx.hive_mind;
  if (rules.damagePerWeapon) a.damage += rules.damagePerWeapon * guns;
  if (fx.frenzy) a.attackSpeed += Math.min(40, (state.kills - state.killsAtWaveStart) * 0.5) * fx.frenzy;
  if (fx.berserk && state.player.hp < state.player.maxHp * 0.5) {
    a.damage += 35 * fx.berserk;
    a.attackSpeed += 20 * fx.berserk;
  }
  return a;
}

/** effect id -> how many items with it the fly owns */
export function effectCounts(state: ExpeditionState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of state.items) {
    const e = ITEM_CATALOG[id]?.effect;
    if (e) out[e] = (out[e] ?? 0) + 1;
  }
  return out;
}

/** Per-step effect cache. */
let E: Record<string, number> = {};
/** explosion chain guard */
let blastDepth = 0;
/** enemies already burned by the current dash (afterburner) */
const dashBurned = new Set<number>();

/** A weapon's damage: (base x tier + scale x its damage attribute) x global multipliers. */
export function weaponDamage(state: ExpeditionState, def: PartDef, tier: number, a: Attrs, damageMult: number): number {
  const base = (def.stats.damage ?? 14) * WEAPON_TIER_DAMAGE[tier - 1];
  const type = def.dmgType ?? "ranged";
  const flat = (def.scale ?? 1) * a[type];
  const typeMult = CHARACTER_CATALOG[state.character]?.rules.typeMult?.[type] ?? 1;
  // engineering ignores % damage (Brotato does the same)
  const pct = type === "engineering" ? 1 : damageMult;
  return Math.max(1, (base + flat) * pct * typeMult);
}

/** Per-step attribute cache (the sim reads attributes on every hit). */
let A: Attrs = ZERO_ATTRS();

export function gateBudgetOf(state: ExpeditionState): number {
  return CHARACTER_CATALOG[state.character]?.rules.gateBudget ?? GATE_BUDGET;
}

export function maxWeaponsOf(state: ExpeditionState): number {
  return CHARACTER_CATALOG[state.character]?.rules.maxWeapons ?? MAX_WEAPONS;
}

/** Armor: positive armor divides damage by (1 + armor/15); negative armor multiplies it. */
export function armorFactor(armor: number): number {
  return armor >= 0 ? 1 / (1 + armor / 15) : 1 + -armor / 15;
}

/** Shop price with the wave markup (Brotato prices climb every wave). */
export function shopPrice(base: number, wave: number, discount = 1): number {
  return Math.max(1, Math.round((base * (1 + 0.22 * (wave - 1)) + (wave - 1)) * discount));
}

export function weaponTier(pl: PlacedPart): number {
  return Math.max(1, Math.min(4, pl.tier ?? 1));
}

function rollTier(state: ExpeditionState, rng: () => number, luck: number): 1 | 2 | 3 | 4 {
  const w = state.wave;
  const l = 1 + Math.max(-0.5, luck / 100);
  const t4 = clamp((w - 7) * 0.025, 0, 0.15) * l;
  const t3 = clamp((w - 3) * 0.04, 0, 0.35) * l;
  const t2 = clamp((w - 1) * 0.07, 0, 0.6) * l;
  const r = rng();
  if (r < t4) return 4;
  if (r < t4 + t3) return 3;
  if (r < t4 + t3 + t2) return 2;
  return 1;
}

function pickItem(state: ExpeditionState, rng: () => number, tier: number): ItemDef {
  const owned = (id: string) => state.items.filter((x) => x === id).length;
  let pool = Object.values(ITEM_CATALOG).filter((d) => d.tier === tier && (d.maxStack === undefined || owned(d.id) < d.maxStack));
  if (!pool.length) pool = Object.values(ITEM_CATALOG).filter((d) => d.tier === 1);
  return pool[Math.floor(rng() * pool.length) % pool.length];
}

/** Where weapon i of n floats around the fly (fixed spots, like Brotato). */
export function weaponMount(i: number, n: number): { x: number; z: number } {
  const a = n <= 1 ? 0 : -Math.PI / 2 + ((i + 0.5) * Math.PI * 2) / n;
  // more guns spread wider so the fly stays visible
  const r = WEAPON_MOUNT_RADIUS + 0.12 * Math.max(0, n - 2);
  return { x: Math.cos(a) * r, z: Math.sin(a) * r };
}

/** Kills needed to go from level n to n+1. */
export function killsForLevel(level: number): number {
  return LEVEL_BASE_KILLS + LEVEL_STEP_KILLS * level;
}

/** Keep a body of radius r inside the arena (square or round dish). */
function clampToArena(state: ExpeditionState, x: number, z: number, r: number): { x: number; z: number; hit: boolean } {
  if (state.arena === "square") {
    const lim = ARENA_HALF - r;
    const cx = clamp(x, -lim, lim);
    const cz = clamp(z, -lim, lim);
    return { x: cx, z: cz, hit: cx !== x || cz !== z };
  }
  const d = Math.hypot(x, z);
  const lim = state.arenaRadius - r;
  if (d > lim) return { x: (x / d) * lim, z: (z / d) * lim, hit: true };
  return { x, z, hit: false };
}

function outsideArena(state: ExpeditionState, x: number, z: number): boolean {
  if (state.arena === "square") return Math.abs(x) > ARENA_HALF || Math.abs(z) > ARENA_HALF;
  return Math.hypot(x, z) > state.arenaRadius;
}

export function createInitialState(
  seed = 20261121,
  startingNand = 25,
  opts: { waveMode?: WaveMode; character?: string; danger?: number } = {}
): ExpeditionState {
  // A run has to be self-contained. Both of these are module globals, and a
  // server-side replay must reproduce this run's shop uids and gate reports
  // bit for bit. Shop offers take their ids from `nextEntityId`, so a replay
  // started from a different counter value would look up uids that no longer
  // exist and silently skip every purchase. Resetting here means a fresh run
  // and a fresh replay start from the same place whatever the process has done.
  nextEntityId = 1;
  brainCache.clear();

  const waveMode: WaveMode = opts.waveMode ?? "timer";
  const character = CHARACTER_CATALOG[opts.character ?? "standard"] ? (opts.character ?? "standard") : "standard";
  const ch = CHARACTER_CATALOG[character];
  let starterChassis: PlacedPart[];
  if (character === "standard") {
    starterChassis = [
      { uid: uid("p"), partId: "needle_stinger", gx: 2, gy: 1, rot: 0 },
      { uid: uid("p"), partId: "vector_thruster", gx: 0, gy: 2, rot: 0 },
    ];
  } else {
    starterChassis = [];
    for (const id of [...ch.startWeapons, ...ch.startParts]) {
      const slot = findFirstFit(starterChassis, id);
      if (slot) starterChassis.push({ uid: uid("p"), partId: id, gx: slot.gx, gy: slot.gy, rot: slot.rot, tier: PART_CATALOG[id].category === "weapon" ? 1 : undefined });
    }
  }
  const starterChips: ChipRuntime[] = ch.startChips.map((id) => makeChipRuntime(id));

  const state: ExpeditionState = {
    seed,
    stats: { damageBySource: {}, shotsFired: 0, hitsTaken: 0, damageTaken: 0, elitesKilled: 0, dashes: 0, crits: 0 },
    rngState: (seed ^ 0x9e3779b9) >>> 0,
    tick: 0,
    timeSec: 0,
    phase: "COMBAT",
    wave: 1,
    maxWaves: waveMode === "timer" ? TIMER_WAVES.length : WAVE_SPECS.length,
    endless: false,
    retryPending: false,
    brainPilotOn: false,
    waveTimer: 0,
    waveDuration: waveMode === "timer" ? TIMER_WAVES[0].durationSec : WAVE_SPECS[0].durationSec,
    spawnTimer: 0.4,
    arenaRadius: ARENA_RADIUS,
    sugar: waveMode === "timer" ? 30 + (CHARACTER_CATALOG[character].rules.startSugar ?? 0) : 14,
    nandBalance: startingNand,
    startingNand,
    nandSpentRun: 0,
    nandRerollsLeft: 2,
    sugarRerollCost: 6,
    kills: 0,
    grazes: 0,
    hitstopTimer: 0,
    cameraTrauma: 0,
    player: {
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      aimAngle: 0,
      hp: 100,
      maxHp: 100,
      shield: 15,
      maxShield: 60,
      dashTimer: 0,
      dashCooldown: 0,
      dashMaxCooldown: 1.45,
      dashDirX: 1,
      dashDirZ: 0,
      invulnTimer: 0,
      overclockCharge: 25,
      overclockTimer: 0,
      hitFlash: 0,
      fireCooldowns: {},
      sawAngle: 0,
      wingPhase: 0,
    },
    chassis: starterChassis,
    chips: starterChips,
    shop: [],
    pillars: waveMode === "timer" ? [] : createPillars(),
    enemies: [],
    projectiles: [],
    acidPools: [],
    sugars: [],
    arcs: [],
    events: [],
    lastDamageSource: "",

    spawnQuota: WAVE_SPECS[0].spawnQuota,
    spawnedThisWave: 0,
    overtime: false,
    killsAtWaveStart: 0,
    waveResults: [],
    combo: 0,
    comboTimer: 0,
    bestCombo: 0,
    waveBestCombo: 0,
    pendingDraft: null,
    nextDraftKills: waveMode === "timer" ? killsForLevel(0) : DRAFT_EVERY_KILLS,
    upgrades: { speedMult: 1, dashCdMult: 1, hpBonus: 0, synergy: false, busStages: 0, picks: 0, skips: 0 },
    lastChipFireTime: -99,
    aiTicks: 0,
    aiJitterX: 0,
    aiJitterZ: 0,
    aiMoveX: 0,
    aiMoveZ: 0,
    pilot: emptyPilot(),
    waveMode,
    arena: waveMode === "timer" ? "square" : "dish",
    pendingSpawns: [],
    level: 0,
    levelUpsBanked: 0,
    attrs: ZERO_ATTRS(),
    items: [],
    character,
    danger: Math.max(0, Math.min(5, Math.floor(opts.danger ?? 0))),
    rerollsThisShop: 0,
    cratesPending: 0,
    lastCrateItems: [],
    regenCarry: 0,
    structures: [],
    lastZapTime: -99,
    mineClock: 0,
  };

  syncPlayerDerivedStats(state, true);
  state.player.hp = state.player.maxHp;
  rollShop(state, false);
  return state;
}

export function syncPlayerDerivedStats(state: ExpeditionState, healDelta = false) {
  syncBrainStages(state);
  const stats = computePlayerStats(state);
  const diff = stats.maxHp - state.player.maxHp;
  state.player.maxHp = stats.maxHp;
  if (healDelta && diff > 0) {
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + diff);
  }
  state.player.hp = Math.min(state.player.hp, state.player.maxHp);
  state.player.dashMaxCooldown = stats.dashCooldown;
}

export function canPlacePart(
  chassis: PlacedPart[],
  partId: string,
  gx: number,
  gy: number,
  rot: 0 | 1,
  ignoreUid?: string
): boolean {
  const def = PART_CATALOG[partId];
  if (!def) return false;
  const w = rot === 0 ? def.width : def.height;
  const h = rot === 0 ? def.height : def.width;
  if (gx < 0 || gy < 0 || gx + w > GRID_SIZE || gy + h > GRID_SIZE) return false;

  const occupied = new Set<string>();
  occupied.add(`${CORE_X},${CORE_Y}`);
  for (const p of chassis) {
    if (p.uid === ignoreUid) continue;
    const pd = PART_CATALOG[p.partId];
    if (!pd) continue;
    const pw = p.rot === 0 ? pd.width : pd.height;
    const ph = p.rot === 0 ? pd.height : pd.width;
    for (let dx = 0; dx < pw; dx++) {
      for (let dy = 0; dy < ph; dy++) {
        occupied.add(`${p.gx + dx},${p.gy + dy}`);
      }
    }
  }
  for (let dx = 0; dx < w; dx++) {
    for (let dy = 0; dy < h; dy++) {
      if (occupied.has(`${gx + dx},${gy + dy}`)) return false;
    }
  }
  return true;
}

export function findFirstFit(chassis: PlacedPart[], partId: string): { gx: number; gy: number; rot: 0 | 1 } | null {
  for (const rot of [0, 1] as const) {
    for (let gy = 0; gy < GRID_SIZE; gy++) {
      for (let gx = 0; gx < GRID_SIZE; gx++) {
        if (canPlacePart(chassis, partId, gx, gy, rot)) {
          return { gx, gy, rot };
        }
      }
    }
  }
  return null;
}

/** Timer-mode shop: 4 slots of weapons, items and chips; locked offers stay. */
function rollShopTimer(state: ExpeditionState, premium: boolean) {
  const rng = mulberry32(state.seed + state.wave * 997 + state.tick * 31 + state.rerollsThisShop * 7121 + (premium ? 7777 : 0));
  const luck = getAttrs(state).luck + (premium ? 40 : 0);
  const keep = state.shop.filter((o) => o.locked && !o.sold);
  const disc = CHARACTER_CATALOG[state.character]?.rules.shopDiscount ?? 1;
  const offers: ShopOffer[] = [...keep];
  const weapons = Object.values(PART_CATALOG).filter((d) => d.category === "weapon");
  const chips = Object.values(CHIP_CATALOG).filter((c) => !state.chips.some((eq) => eq.chipId === c.id));
  while (offers.length < 4) {
    const r = rng();
    const tier = rollTier(state, rng, luck);
    if (r < 0.3) {
      // Brotato's shop leans toward what you carry: copies to combine, then your main damage type
      const owned = weaponParts(state).map((pl) => PART_CATALOG[pl.partId]).filter(Boolean);
      const typeCount: Record<string, number> = {};
      for (const d of owned) typeCount[d.dmgType ?? "ranged"] = (typeCount[d.dmgType ?? "ranged"] ?? 0) + 1;
      const main = Object.entries(typeCount).sort((x, y) => y[1] - x[1])[0]?.[0];
      const r2 = rng();
      const pool =
        owned.length && r2 < 0.35 ? owned
        : main && r2 < 0.75 ? weapons.filter((d) => (d.dmgType ?? "ranged") === main)
        : weapons;
      const list = pool.length ? pool : weapons;
      const def = list[Math.floor(rng() * list.length) % list.length];
      offers.push({ kind: "part", uid: uid("off"), def, sold: false, tier, price: shopPrice(def.costSugar * WEAPON_TIER_PRICE[tier - 1], state.wave, disc) });
    } else if (r < 0.4 && chips.length && state.chips.length < MAX_CHIPS) {
      const def = chips.splice(Math.floor(rng() * chips.length) % chips.length, 1)[0];
      offers.push({ kind: "chip", uid: uid("off"), def, sold: false, price: shopPrice(def.costSugar * 1.4, state.wave, disc) });
    } else {
      const def = pickItem(state, rng, tier);
      offers.push({ kind: "item", uid: uid("off"), def, sold: false, price: shopPrice(def.price, state.wave, disc) });
    }
  }
  state.shop = offers;
}

/** What an offer costs right now. */
export function offerPrice(o: ShopOffer): number {
  if (o.kind === "item") return o.price;
  return o.price ?? o.def.costSugar;
}

/** Brotato reroll cost: grows with the wave and with each reroll in the same shop. */
export function rerollCost(state: ExpeditionState): number {
  if (state.waveMode !== "timer") return state.sugarRerollCost;
  return 3 + Math.floor(state.wave * 0.75) + state.rerollsThisShop * (1 + Math.floor(state.wave / 3));
}

export function toggleLock(state: ExpeditionState, offerUid: string) {
  const o = state.shop.find((x) => x.uid === offerUid);
  if (o && !o.sold) {
    o.locked = !o.locked;
    recordAction({ op: "lock", uid: offerUid });
  }
}

/** Combine two of the same weapon at the same tier into one of the next tier. */
export function combineWeapons(state: ExpeditionState, partUid: string): boolean {
  const a = state.chassis.find((pl) => pl.uid === partUid);
  if (!a || PART_CATALOG[a.partId]?.category !== "weapon" || weaponTier(a) >= 4) return false;
  const b = state.chassis.find((pl) => pl !== a && pl.partId === a.partId && weaponTier(pl) === weaponTier(a));
  if (!b) return false;
  state.chassis.splice(state.chassis.indexOf(b), 1);
  a.tier = weaponTier(a) + 1;
  syncPlayerDerivedStats(state, true);
  state.events.push({ type: "UPGRADE", x: state.player.x, z: state.player.z, label: `merge:${a.partId}:${a.tier}` });
  recordAction({ op: "combine", uid: partUid });
  return true;
}

/** Can this weapon be combined with another copy right now? */
export function canCombine(state: ExpeditionState, partUid: string): boolean {
  const a = state.chassis.find((pl) => pl.uid === partUid);
  if (!a || PART_CATALOG[a.partId]?.category !== "weapon" || weaponTier(a) >= 4) return false;
  return state.chassis.some((pl) => pl !== a && pl.partId === a.partId && weaponTier(pl) === weaponTier(a));
}

/** effects the bot shopper knows are worth buying for any build */
const BOT_GOOD_EFFECTS = new Set(["hive_mind", "frenzy", "berserk", "thorns", "battery", "cocoon", "spore_bomb", "drone", "nest_beacon", "split", "venom", "frost"]);

/**
 * The bots' (and tests') shopper: combine what can be combined, then buy the best
 * affordable offers, weapons first while there is room, keeping a small reserve.
 */
export function autopilotShop(state: ExpeditionState) {
  for (let guard = 0; guard < 8; guard++) {
    const pl = state.chassis.find((x) => canCombine(state, x.uid));
    if (!pl) break;
    combineWeapons(state, pl.uid);
  }
  for (let round = 0; round < 6; round++) {
    // stick to the build's damage type (a human would)
    const typeCount: Record<string, number> = {};
    for (const pl of weaponParts(state)) {
      const t = PART_CATALOG[pl.partId]?.dmgType ?? "ranged";
      typeCount[t] = (typeCount[t] ?? 0) + 1;
    }
    const main = Object.entries(typeCount).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "ranged";
    const value = (o: ShopOffer) =>
      o.kind === "part"
        ? (4 * (o.tier ?? 1) + (weaponParts(state).length < 3 ? 6 : 0)) *
          ((o.def.dmgType ?? "ranged") === main ? 1.6 : o.def.dmgType === "engineering" ? 0.8 : 0.35) *
          (state.chassis.some((pl) => pl.partId === o.def.id && weaponTier(pl) === (o.tier ?? 1)) ? 1.4 : 1)
      : o.kind === "chip" ? (state.chips.length < 2 ? 5 : 2)
      : (o.def.effect ? (BOT_GOOD_EFFECTS.has(o.def.effect) ? 2.2 : 0.9) : 2.5) * o.def.tier;
    const affordable = state.shop.filter((o) => !o.sold && offerPrice(o) <= state.sugar).sort((a, b) => value(b) / offerPrice(b) - value(a) / offerPrice(a));
    let bought = false;
    for (const o of affordable) {
      if (buyShopOffer(state, o.uid).ok) {
        bought = true;
        break;
      }
    }
    if (!bought) {
      if (state.sugar > rerollCost(state) + 40 && rerollWithSugar(state)) continue;
      break;
    }
  }
}

export function rollShop(state: ExpeditionState, premiumNandRoll: boolean) {
  if (state.waveMode === "timer") return rollShopTimer(state, premiumNandRoll);
  const rng = mulberry32(state.seed + state.wave * 997 + state.tick * 31 + (premiumNandRoll ? 7777 : 0));
  const allParts = Object.values(PART_CATALOG);
  const allChips = Object.values(CHIP_CATALOG).filter(
    (c) => !state.chips.some((eq) => eq.chipId === c.id)
  );

  const pickPart = (highTier: boolean): PartDef => {
    const pool = highTier
      ? allParts.filter((p) => p.rarity === "rare" || p.rarity === "epic")
      : allParts;
    const list = pool.length ? pool : allParts;
    return list[Math.floor(rng() * list.length)];
  };

  const pickChip = (highTier: boolean): NandChipDef | null => {
    if (!allChips.length) return null;
    const pool = highTier
      ? allChips.filter((c) => c.rarity === "rare" || c.rarity === "epic" || c.rarity === "ref")
      : allChips;
    const list = pool.length ? pool : allChips;
    return list[Math.floor(rng() * list.length)];
  };

  const offers: ShopOffer[] = [
    { kind: "part", uid: uid("off"), def: pickPart(premiumNandRoll), sold: false },
    { kind: "part", uid: uid("off"), def: pickPart(premiumNandRoll || state.wave >= 3), sold: false },
  ];

  const chip = pickChip(premiumNandRoll);
  if (chip) {
    offers.push({ kind: "chip", uid: uid("off"), def: chip, sold: false });
  } else {
    offers.push({ kind: "part", uid: uid("off"), def: pickPart(true), sold: false });
  }

  state.shop = offers;
}

export function buyShopOffer(state: ExpeditionState, offerUid: string): { ok: boolean; reason?: string } {
  const offer = state.shop.find((o) => o.uid === offerUid && !o.sold);
  if (!offer) return { ok: false, reason: "Offer unavailable" };
  const price = offerPrice(offer);

  if (offer.kind === "item") {
    if (state.sugar < price) return { ok: false, reason: "Not enough Emerald Sugar" };
    const d = offer.def;
    if (d.maxStack !== undefined && state.items.filter((x) => x === d.id).length >= d.maxStack) return { ok: false, reason: "Already owned" };
    state.sugar -= price;
    state.items.push(d.id);
    offer.sold = true;
    offer.locked = false;
    syncPlayerDerivedStats(state, true);
    recordAction({ op: "buy", uid: offerUid });
    return { ok: true };
  }

  if (offer.kind === "part" && state.waveMode === "timer" && offer.def.category === "weapon") {
    if (state.sugar < price) return { ok: false, reason: "Not enough Emerald Sugar" };
    const tier = offer.tier ?? 1;
    const count = weaponParts(state).length;
    const slot = count < maxWeaponsOf(state) ? findFirstFit(state.chassis, offer.def.id) : null;
    if (slot) {
      state.chassis.push({ uid: uid("p"), partId: offer.def.id, gx: slot.gx, gy: slot.gy, rot: slot.rot, tier });
    } else {
      // no room: a matching weapon of the same tier absorbs it and goes up a tier (Brotato's auto-combine)
      const twin = state.chassis.find((pl) => pl.partId === offer.def.id && weaponTier(pl) === tier && tier < 4);
      if (!twin) return { ok: false, reason: count >= maxWeaponsOf(state) ? "Weapon slots full" : "No 5x5 chassis space available" };
      twin.tier = tier + 1;
    }
    state.sugar -= price;
    offer.sold = true;
    offer.locked = false;
    syncPlayerDerivedStats(state, true);
    recordAction({ op: "buy", uid: offerUid });
    return { ok: true };
  }

  if (offer.kind === "part") {
    if (state.sugar < offer.def.costSugar) return { ok: false, reason: "Not enough Emerald Sugar" };
    const slot = findFirstFit(state.chassis, offer.def.id);
    if (!slot) return { ok: false, reason: "No 5x5 chassis space available" };
    state.sugar -= offer.def.costSugar;
    state.chassis.push({
      uid: uid("p"),
      partId: offer.def.id,
      gx: slot.gx,
      gy: slot.gy,
      rot: slot.rot,
    });
    offer.sold = true;
    syncPlayerDerivedStats(state, true);
    recordAction({ op: "buy", uid: offerUid });
    return { ok: true };
  } else {
    if (state.sugar < offer.def.costSugar) return { ok: false, reason: "Not enough Emerald Sugar" };
    if (state.chips.length >= MAX_CHIPS) return { ok: false, reason: "All 4 NAND chip slots full" };
    state.sugar -= offer.def.costSugar;
    state.chips.push(makeChipRuntime(offer.def.id));
    offer.sold = true;
    syncPlayerDerivedStats(state, false);
    recordAction({ op: "buy", uid: offerUid });
    return { ok: true };
  }
}

export function rerollWithSugar(state: ExpeditionState): boolean {
  if (state.waveMode === "timer") {
    const cost = rerollCost(state);
    if (state.sugar < cost) return false;
    state.sugar -= cost;
    state.rerollsThisShop += 1;
    rollShop(state, false);
    recordAction({ op: "rerollSugar" });
  return true;
  }
  if (state.sugar < state.sugarRerollCost) return false;
  state.sugar -= state.sugarRerollCost;
  state.sugarRerollCost += 3;
  rollShop(state, false);
  recordAction({ op: "rerollSugar" });
  return true;
}

export function rerollWithNand(state: ExpeditionState): boolean {
  if (state.nandRerollsLeft <= 0) return false;
  const cost = state.nandRerollsLeft === 2 ? 1 : 2;
  if (state.nandBalance < cost) return false;
  state.nandBalance -= cost;
  state.nandSpentRun += cost;
  state.nandRerollsLeft -= 1;
  rollShop(state, true);
  recordAction({ op: "rerollNand" });
  return true;
}

export function removeChip(state: ExpeditionState, chipId: string) {
  const idx = state.chips.findIndex((c) => c.chipId === chipId);
  if (idx >= 0) {
    recordAction({ op: "removeChip", chipId });
    const def = CHIP_CATALOG[chipId];
    state.chips.splice(idx, 1);
    if (def) state.sugar += Math.floor(def.costSugar * 0.5);
    syncPlayerDerivedStats(state, false);
  }
}

export function sellPart(state: ExpeditionState, partUid: string) {
  const idx = state.chassis.findIndex((p) => p.uid === partUid);
  if (idx >= 0) {
    recordAction({ op: "sell", uid: partUid });
    const pl = state.chassis[idx];
    const def = PART_CATALOG[pl.partId];
    state.chassis.splice(idx, 1);
    if (def) state.sugar += Math.floor(def.costSugar * 0.55 * (state.waveMode === "timer" && def.category === "weapon" ? WEAPON_TIER_PRICE[weaponTier(pl) - 1] : 1));
    syncPlayerDerivedStats(state, false);
  }
}

export function movePart(state: ExpeditionState, partUid: string, gx: number, gy: number, rot?: 0 | 1): boolean {
  const part = state.chassis.find((p) => p.uid === partUid);
  if (!part) return false;
  const nextRot = rot !== undefined ? rot : part.rot;
  if (!canPlacePart(state.chassis, part.partId, gx, gy, nextRot, partUid)) return false;
  part.gx = gx;
  part.gy = gy;
  part.rot = nextRot;
  recordAction({ op: "move", uid: partUid, gx, gy, rot: nextRot });
  return true;
}

/**
 * Put the run into combat for its *current* wave: reset the arena, refill HP,
 * respawn the boss if this wave has one. Shared by "next wave" and "retry this
 * wave" so a retry cannot drift from a normal wave start (and so replay, which
 * calls the same functions, cannot disagree).
 */
function enterWaveCombat(state: ExpeditionState) {
  const spec = waveSpecOf(state);
  // a level-up left undrafted (the client always drafts first) is resolved like the autopilot would
  while (state.pendingDraft) applyDraftPickSilent(state, autopilotDraftChoice(state));
  state.phase = "COMBAT";
  state.waveTimer = 0;
  state.waveDuration = state.waveMode === "timer" ? getTimerTuning(state.wave).durationSec : spec.durationSec;
  state.spawnTimer = state.waveMode === "timer" ? 0.2 : 0.5;
  state.pendingSpawns = [];
  state.spawnQuota = spec.spawnQuota;
  state.spawnedThisWave = 0;
  state.overtime = false;
  state.killsAtWaveStart = state.kills;
  state.combo = 0;
  state.comboTimer = 0;
  state.waveBestCombo = 0;
  state.pendingDraft = null;
  state.enemies = [];
  state.projectiles = [];
  state.acidPools = [];
  state.sugars = [];
  state.arcs = [];
  state.player.x = 0;
  state.player.z = 5.5;
  state.player.vx = 0;
  state.player.vz = 0;
  state.player.invulnTimer = 0.75;
  // Recover 28% HP + top up base nano-shield between waves
  state.player.hp = Math.min(state.player.maxHp, state.player.hp + Math.round(state.player.maxHp * 0.28));
  state.player.shield = Math.max(state.player.shield, 18);

  if (state.waveMode === "timer") {
    // Brotato: every wave starts at full health
    syncPlayerDerivedStats(state, false);
    state.player.hp = state.player.maxHp;
    state.rerollsThisShop = 0;
    waveStartBuilds(state);
    const tw = getTimerTuning(state.wave);
    if (tw.boss) spawnEnemy(state, "matriarch", 0, -9.5, { miniBoss: tw.boss === "mini" });
  } else if (spec.bossWave) {
    spawnEnemy(state, "matriarch", 0, -9.5);
  }
}

export function startNextWave(state: ExpeditionState) {
  recordAction({ op: "wave" });
  const retry = !!state.retryPending;
  state.retryPending = false;
  if (retry) {
    // retrying the wave the player died on: the shop visit must not skip it
  } else if (state.phase === "VICTORY") {
    state.endless = true;
    state.wave += 1;
  } else if (state.phase === "WORKSHOP") {
    state.wave += 1;
  }
  enterWaveCombat(state);
}

/**
 * Retry the wave the player just died on, keeping the build (chips, weapons,
 * stats, sugar, NAND). The wave number does not advance: this is "run it
 * again", not "skip it". Timer mode only — the clear mode is a 5-wave ladder
 * with a workshop between waves, so it uses `startNextWave` instead.
 *
 * Retrying goes through the shop and the chassis bench first. The defeat
 * screen promises "refit and redeploy", and a retry with an unchanged build
 * would mostly just die again; the shop is the reason a retry can work.
 *
 * Logged as its own action: the server has to replay the deaths too, otherwise
 * a client could splice a wave-1 log onto a wave-12 victory.
 */
export function retryWave(state: ExpeditionState): boolean {
  if (state.phase !== "DEFEAT") return false;
  if (state.waveMode !== "timer") return false;
  recordAction({ op: "retry" });

  state.retryPending = true;
  state.phase = "WORKSHOP";
  state.enemies = [];
  state.projectiles = [];
  state.acidPools = [];
  state.pendingSpawns = [];
  state.combo = 0;
  state.comboTimer = 0;
  state.waveTimer = 0;
  state.nandRerollsLeft = 2;
  state.sugarRerollCost = 6;
  // keep what was already collected before the fly went down
  for (const s of state.sugars) {
    if (s.kind === "crate") state.cratesPending += 1;
    else if (s.kind !== "fruit") state.sugar += s.value;
  }
  state.sugars = [];
  rollShop(state, false);
  bankLevelUps(state);
  if (state.levelUpsBanked > 0) {
    state.levelUpsBanked -= 1;
    state.pendingDraft = rollDraft(state);
  }
  state.player.hp = state.player.maxHp;
  state.player.shield = Math.max(state.player.shield, 18);
  return true;
}

export function getWaveSpec(wave: number, mode: WaveMode = "clear"): WaveSpec {
  if (mode === "timer") {
    const tw = getTimerTuning(wave);
    return {
      wave,
      titleZh: tw.titleZh,
      titleEn: tw.titleEn,
      briefZh: tw.briefZh,
      briefEn: tw.briefEn,
      durationSec: tw.durationSec,
      spawnQuota: 0,
      packMin: tw.groupMin,
      packMax: tw.groupMax,
      spawnIntervalSec: tw.spawnEverySec,
      maxActive: tw.maxActive,
      bossWave: !!tw.boss,
      weights: tw.weights ?? { mite: 1 },
    };
  }
  if (wave <= WAVE_SPECS.length) return WAVE_SPECS[wave - 1];
  const scale = wave - WAVE_SPECS.length;
  return {
    wave,
    titleZh: `无尽第 ${wave} 波 · 突变过载`,
    titleEn: `Endless Wave ${wave} · Mutation Surge`,
    briefZh: "全兵种高强度突变冲锋，测试你的终极 NAND 构筑上限。",
    briefEn: "High-intensity mutated swarm testing your final NAND circuit architecture.",
    durationSec: 32 + scale * 3,
    spawnQuota: wave % 5 === 0 ? 6 + scale : 16 + scale * 2,
    packMin: 3,
    packMax: wave % 5 === 0 ? 3 : 4 + Math.min(3, Math.floor(scale / 2)),
    spawnIntervalSec: wave % 5 === 0 ? 5.0 : Math.max(1.6, 2.8 - scale * 0.1),
    maxActive: Math.min(24, 16 + scale * 2),
    bossWave: wave % 5 === 0,
    weights: { mite: 0.25, charger: 0.25, scarab: 0.25, spitter: 0.25 },
  };
}

/** Burrowers underground (travelling or surfacing) cannot be hit or targeted. */
export function untargetable(e: EnemyEntity): boolean {
  return e.kind === "burrower" && (e.aiState === "TELEGRAPH" || e.aiState === "STRIKE");
}

function spawnEnemy(state: ExpeditionState, kind: EnemyArchetype, x: number, z: number, opts: { miniBoss?: boolean } = {}) {
  const w1 = state.wave - 1;
  // timer mode is 12+ waves of a growing build: hp grows faster than linear (like Brotato's)
  const waveScale = state.waveMode === "timer" ? 1 + w1 * 0.3 + w1 * w1 * 0.12 : 1 + w1 * ENEMY_HP_PER_WAVE;
  let hp = 40 * waveScale;
  let radius = 0.85;
  let shieldHalfAngle = 0;

  if (kind === "charger") {
    hp = 54 * waveScale;
    radius = 1.05;
  } else if (kind === "scarab") {
    hp = 78 * waveScale;
    radius = 1.2;
    shieldHalfAngle = Math.PI * 0.42; // ~75 deg each side frontal shield
  } else if (kind === "spitter") {
    hp = 46 * waveScale;
    radius = 0.95;
  } else if (kind === "swarmling") {
    hp = 12 * waveScale;
    radius = 0.55;
  } else if (kind === "brood") {
    hp = 110 * waveScale;
    radius = 1.15;
  } else if (kind === "burrower") {
    hp = 60 * waveScale;
    radius = 0.9;
  } else if (kind === "sniper") {
    hp = 48 * waveScale;
    radius = 0.85;
  } else if (kind === "matriarch") {
    if (state.waveMode === "timer") {
      // the boss scales with the 12-wave curve; the mid-run one is a smaller, weaker copy
      // sized so a typical build at that point needs 40-90 s
      hp = (opts.miniBoss ? 32000 : 380000) * (1 + Math.max(0, state.wave - TIMER_WAVES.length) * 0.5);
      radius = opts.miniBoss ? 2.0 : 2.65;
    } else {
      hp = BOSS_HP * (state.endless ? 1 + (state.wave - 5) * 0.35 : 1);
      radius = 2.65;
    }
  }
  hp *= 1 + state.danger * DANGER_HP * Math.min(1, state.wave / 3);

  if (state.waveMode === "timer" && kind !== "matriarch") hp *= TIMER_HP_MULT[kind] ?? 1;
  const special = state.waveMode === "timer" ? getTimerTuning(state.wave).special : undefined;

  // Elites appear from wave 2: rarer early, more common later, never the boss.
  let elite = false;
  if (kind !== "matriarch" && kind !== "swarmling" && state.wave >= 2) {
    const chance =
      state.waveMode === "timer"
        ? (special === "elite" ? 0.12 : Math.min(TIMER_ELITE_MAX, 0.015 + (state.wave - 2) * 0.006)) + state.danger * DANGER_ELITE
        : Math.min(0.22, 0.06 + (state.wave - 2) * 0.05);
    if (rngStep(state) < chance) {
      elite = true;
      hp *= 2.4;
      radius *= 1.12;
    }
  }

  state.enemies.push({
    id: nextEntityId++,
    kind,
    x,
    z,
    vx: 0,
    vz: 0,
    angle: Math.atan2(state.player.z - z, state.player.x - x),
    radius,
    hp,
    maxHp: hp,
    aiState: "CHASE",
    stateTimer: kind === "matriarch" ? 2.4 : 1.1 + rngStep(state) * 0.8,
    hitFlash: 0,
    poisonStacks: 0,
    poisonTickTimer: 0,
    shieldHalfAngle,
    bossPhase: 1,
    attackIndex: 0,
    telegraphAngle: 0,
    telegraphTargetX: 0,
    telegraphTargetZ: 0,
    elite,
    miniBoss: opts.miniBoss || undefined,
    hatchTimer: kind === "brood" ? 2.5 : undefined,
    phase: kind === "swarmling" ? rngStep(state) * Math.PI * 2 : undefined,
  });
}

function fireNandEvent(state: ExpeditionState, ev: TriggerEvent, originX: number, originZ: number) {
  for (let i = 0; i < state.chips.length; i++) {
    const rt = state.chips[i];
    const def = CHIP_CATALOG[rt.chipId];
    if (!def || def.event !== ev || rt.cooldown > 0) continue;

    const level = rt.level ?? 0;
    // circuit synergy: a chip that fires right after another chip hits harder
    const synergyHit = state.upgrades.synergy && state.timeSec - state.lastChipFireTime <= SYNERGY_WINDOW_SEC;
    const logic = Math.max(-50, A.logic);
    const power = def.power * Math.pow(CHIP_UPGRADE_POWER, level) * (synergyHit ? SYNERGY_MULT : 1) * (1 + logic / 100);
    rt.cooldown = (def.cooldownSec * Math.pow(CHIP_UPGRADE_COOLDOWN, level)) / (1 + logic / 200);
    rt.lastFireTime = state.timeSec;
    rt.fireCount += 1;
    state.lastChipFireTime = state.timeSec;
    state.events.push({ type: "CHIP_FIRE", x: originX, z: originZ, slotIndex: i, label: def.nameEn });
    if (synergyHit) state.events.push({ type: "SYNERGY", x: originX, z: originZ, slotIndex: i, label: def.nameEn });

    switch (def.action) {
      case "CHAIN_LIGHTNING":
        executeChainLightning(state, originX, originZ, power, 4, "#F2B64B");
        break;
      case "NANO_SHIELD":
        state.player.shield = Math.min(state.player.maxShield, state.player.shield + power);
        // Repel nearby enemies
        for (const e of state.enemies) {
          const dx = e.x - state.player.x;
          const dz = e.z - state.player.z;
          const d = Math.hypot(dx, dz) || 1;
          if (d < 5.5 && e.kind !== "matriarch") {
            e.vx += (dx / d) * 14;
            e.vz += (dz / d) * 14;
          }
        }
        break;
      case "ACID_NOVA":
        state.acidPools.push({
          id: nextEntityId++,
          fromPlayer: true,
          x: originX,
          z: originZ,
          radius: 3.1,
          dps: power,
          life: 4.0,
          maxLife: 4.0,
        });
        state.events.push({ type: "ACID_BURST", x: originX, z: originZ });
        break;
      case "HOMING_STINGERS":
        for (let k = 0; k < 2; k++) {
          const ang = state.player.aimAngle + (k === 0 ? -0.35 : 0.35);
          state.projectiles.push({
            id: nextEntityId++,
            fromPlayer: true,
            kind: "homing",
            x: state.player.x,
            y: 1.0,
            z: state.player.z,
            vx: Math.cos(ang) * 18,
            vy: 0,
            vz: Math.sin(ang) * 18,
            damage: power,
            radius: 0.35,
            life: 2.2,
            maxLife: 2.2,
            pierce: 0,
            armorPierce: true,
            crit: false,
          });
        }
        break;
      case "GRAZE_COUNTER_SURGE":
        state.player.dashCooldown *= 0.45;
        addCharge(state, 14);
        executeChainLightning(state, state.player.x, state.player.z, power, 3, "#A3E36A");
        break;
      case "OVERCLOCK_PULSE":
        addCharge(state, power);
        state.player.shield = Math.min(state.player.maxShield, state.player.shield + 18);
        break;
      case "THERMAL_VENT":
        for (const e of state.enemies) {
          const d = Math.hypot(e.x - state.player.x, e.z - state.player.z);
          if (d < 6.4) {
            damageEnemy(state, e, power, state.player.x, state.player.z, true, false, "Thermal vent");
            if (e.kind !== "matriarch") {
              e.aiState = "STUNNED";
              e.stateTimer = 1.1;
            }
          }
        }
        break;
      case "MICRO_REPAIR":
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + power);
        break;
    }
  }
}

function executeChainLightning(
  state: ExpeditionState,
  startX: number,
  startZ: number,
  damage: number,
  maxJumps: number,
  color: string
) {
  const hitIds = new Set<number>();
  let cx = startX;
  let cz = startZ;

  for (let jump = 0; jump < maxJumps; jump++) {
    let best: EnemyEntity | null = null;
    let bestD = 9.5;
    for (const e of state.enemies) {
      if (hitIds.has(e.id) || e.hp <= 0 || untargetable(e)) continue;
      const d = Math.hypot(e.x - cx, e.z - cz);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    if (!best) break;
    hitIds.add(best.id);
    state.arcs.push({
      id: nextEntityId++,
      x1: cx,
      z1: cz,
      x2: best.x,
      z2: best.z,
      life: 0.24,
      color,
    });
    damageEnemy(state, best, damage * Math.pow(0.86, jump), cx, cz, true, false, "Arc chain");
    cx = best.x;
    cz = best.z;
  }
}

const PROJECTILE_SOURCE: Record<string, string> = {
  stinger: "Needle stinger",
  homing: "Homing chip",
  acid_lob: "Acid mortar",
  arc_bolt: "Arc bolt",
};

function damageEnemy(
  state: ExpeditionState,
  e: EnemyEntity,
  rawDamage: number,
  srcX: number,
  srcZ: number,
  armorPierce: boolean,
  isCrit: boolean,
  source = "Other",
  proc = false
) {
  if (e.hp <= 0 || untargetable(e)) return;
  if (proc) {
    if (E.frost && rngStep(state) < 0.12 * E.frost) e.slowTimer = 2;
    if (E.venom && rngStep(state) < 0.15 * E.venom) e.poisonStacks = Math.min(10, e.poisonStacks + 1);
    if (E.lucky_crit && isCrit && rngStep(state) < 0.15 * E.lucky_crit)
      state.sugars.push({ id: nextEntityId++, x: e.x, z: e.z, vx: 0, vz: 0, value: 1, magnetized: false });
  }

  // Directional frontal shield check for Scarab
  if (e.shieldHalfAngle > 0 && !armorPierce && e.aiState !== "STUNNED") {
    const incomingAngle = Math.atan2(srcZ - e.z, srcX - e.x);
    const diff = Math.abs(normalizeAngle(incomingAngle - e.angle));
    if (diff < e.shieldHalfAngle) {
      state.events.push({ type: "SHIELD_BLOCK", x: e.x, z: e.z });
      // focused fire cracks the shield: a stun window with double damage
      e.shieldStress = (e.shieldStress ?? 0) + 1;
      if (e.shieldStress >= SHIELD_BREAK_HITS) {
        e.shieldStress = 0;
        e.aiState = "STUNNED";
        e.stateTimer = SHIELD_BREAK_STUN_SEC;
        state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.2);
        state.events.push({ type: "PILLAR_SLAM", x: e.x, z: e.z, label: "shield_break" });
      }
      return;
    }
  }

  let dmg = rawDamage;
  if (e.aiState === "STUNNED" || e.aiState === "OVERHEAT") {
    dmg *= 2.0; // Double vulnerability punish window!
  }
  if (isCrit) {
    dmg *= 1.65;
    state.hitstopTimer = Math.max(state.hitstopTimer, 0.04);
    state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.16);
    addCharge(state, 3.5);
  } else {
    addCharge(state, 1.2);
  }

  const dealt = Math.min(dmg, Math.max(0, e.hp));
  state.stats.damageBySource[source] = (state.stats.damageBySource[source] ?? 0) + dealt;
  // life steal: a chance per hit to heal 1
  if (A.lifesteal > 0 && dealt > 0 && state.player.hp < state.player.maxHp && rngStep(state) < Math.min(0.6, A.lifesteal / 100)) {
    state.player.hp = Math.min(state.player.maxHp, state.player.hp + 1);
  }
  if (isCrit) state.stats.crits += 1;
  e.hp -= dmg;
  e.hitFlash = 0.14;

  // Knockback
  const dx = e.x - srcX;
  const dz = e.z - srcZ;
  const dist = Math.hypot(dx, dz) || 1;
  const kb = e.kind === "matriarch" ? 0.25 : e.kind === "scarab" ? 2.2 : 4.5;
  e.vx += (dx / dist) * kb;
  e.vz += (dz / dist) * kb;

  state.events.push({
    type: isCrit ? "CRIT" : "HIT",
    x: e.x,
    z: e.z,
    intensity: dmg,
  });

  if (e.hp <= 0) {
    state.kills += 1;
    if (e.elite) state.stats.elitesKilled += 1;
    bumpCombo(state, e.x, e.z);
    const mult = comboMultiplier(state.combo);
    const swarm = state.waveMode === "timer";
    // with swarms, small kills must not freeze or shake the screen every few frames
    const heavy = e.kind === "matriarch" || e.elite;
    state.hitstopTimer = Math.max(state.hitstopTimer, e.kind === "matriarch" ? 0.14 : swarm ? (heavy ? 0.05 : 0) : 0.055);
    state.cameraTrauma = Math.min(1, state.cameraTrauma + (e.kind === "matriarch" ? 0.85 : swarm ? (heavy ? 0.25 : 0.05) : 0.22));
    state.events.push({ type: "KILL", x: e.x, z: e.z, intensity: e.radius });

    if (swarm && e.kind !== "matriarch") {
      // fruit heals, crates give a free item at the bell; luck helps both, elites always drop a crate
      const luckMult = Math.max(0.3, 1 + A.luck / 100);
      const crateRoll = rngStep(state);
      const extra = crateRoll < (e.elite ? 0.25 : CRATE_CHANCE) * luckMult * (E.bounty ? 2 : 1) ? "crate" : rngStep(state) < FRUIT_CHANCE * luckMult ? "fruit" : null;
      if (extra) state.sugars.push({ id: nextEntityId++, x: e.x, z: e.z, vx: 0, vz: 0, value: 1, magnetized: false, kind: extra });
    }
    if (swarm) onKillEffects(state, e);
    const bountyMult = E.bounty && (e.elite || e.kind === "matriarch") ? 2 : 1;
    const dropCount = swarm
      ? ((e.kind === "matriarch" ? (e.miniBoss ? 10 : 16) : e.kind === "scarab" || e.kind === "brood" ? 2 : rngStep(state) < (e.kind === "swarmling" ? 0.3 : 0.7) ? 1 : 0) + (e.elite ? 3 : 0)) * bountyMult
      : (e.kind === "matriarch" ? 16 : e.kind === "scarab" ? 3 : 2) + (e.elite ? 3 : 0);
    for (let i = 0; i < dropCount; i++) {
      const a = rngStep(state) * Math.PI * 2;
      const spd = 2.5 + rngStep(state) * 4.2;
      state.sugars.push({
        id: nextEntityId++,
        x: e.x,
        z: e.z,
        vx: Math.cos(a) * spd,
        vz: Math.sin(a) * spd,
        // timer mode: one sugar per drop; a hot combo only adds a chance of a double
        value: swarm
          ? e.kind === "matriarch" ? 4 : rngStep(state) < (mult - 1) * 0.4 ? 2 : 1
          : Math.round((e.kind === "matriarch" ? 4 : 2) * mult),
        magnetized: false,
      });
    }
    fireNandEvent(state, "KILL", e.x, e.z);
  }
}

function damagePlayer(state: ExpeditionState, rawAmount: number, sourceLabel: string) {
  if (state.player.invulnTimer > 0 || state.player.dashTimer > 0) return;
  if (A.dodge > 0 && rngStep(state) < Math.min(0.6, A.dodge / 100)) {
    state.player.invulnTimer = 0.25;
    state.events.push({ type: "DODGE", x: state.player.x, z: state.player.z });
    return;
  }
  // danger and armor scale hits; a plain run (danger 0, no armor) keeps the raw numbers
  if (E.cocoon && state.waveMode === "timer" && state.waveTimer < 5) rawAmount *= 0.4;
  if (E.thorns) {
    const dmg = (10 + Math.max(0, A.armor) * 3) * E.thorns;
    for (const e of state.enemies) if (Math.hypot(e.x - state.player.x, e.z - state.player.z) < 3) damageEnemy(state, e, dmg, state.player.x, state.player.z, true, false, "Thorns");
  }
  const amount =
    state.danger === 0 && A.armor === 0 && !E.cocoon
      ? rawAmount
      : Math.max(1, Math.round(rawAmount * (1 + state.danger * DANGER_DMG * Math.min(1, state.wave / 3)) * armorFactor(A.armor)));

  state.lastDamageSource = sourceLabel;
  state.stats.hitsTaken += 1;
  state.stats.damageTaken += amount;
  state.player.hitFlash = 0.24;
  // getting hit breaks the chain
  state.combo = 0;
  state.comboTimer = 0;
  state.player.invulnTimer = 0.62;
  state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.45);
  state.hitstopTimer = Math.max(state.hitstopTimer, 0.045);
  state.events.push({ type: "PLAYER_HIT", x: state.player.x, z: state.player.z, intensity: amount });

  let remaining = amount;
  if (state.player.shield > 0) {
    const absorbed = Math.min(state.player.shield, remaining);
    state.player.shield -= absorbed;
    remaining -= absorbed;
    fireNandEvent(state, "SHIELD_HIT", state.player.x, state.player.z);
  }
  if (remaining > 0) {
    state.player.hp = Math.max(0, state.player.hp - remaining);
    if (state.player.hp > 0 && state.player.hp < state.player.maxHp * 0.4) {
      fireNandEvent(state, "LOW_HP", state.player.x, state.player.z);
    }
  }
  if (state.player.hp <= 0) {
    state.phase = "DEFEAT";
  }
}

export function emptyPilot(): ExpeditionState["pilot"] {
  return { brainId: "", netlist: null, prev: 2, word: 0, out: 2, trace: [], decisions: 0, behaviorTicks: [0, 0, 0, 0], escapes: 0, ticks: 0, flying: false };
}

/** Hand the controls to a brain (or take them back with null). Counters restart. */
export function setPilotBrain(state: ExpeditionState, brain: PilotBrain | null) {
  const netlist = brain
    ? { version: brain.netlist.version, nIn: brain.netlist.nIn, nOut: brain.netlist.nOut, gates: brain.netlist.gates.map(([a, b]) => [a, b] as [number, number]) }
    : null;
  // A house brain is identified by its short id (both sides ship the same
  // netlists), but a /build brain's id is its entire program — too long for the
  // log's string limit, so its netlist goes into the log directly.
  if (!brain) recordAction({ op: "pilot", brainId: "" });
  else if (brain.id.startsWith("code:")) recordAction({ op: "pilotNetlist", nIn: netlist!.nIn, nOut: netlist!.nOut, gates: netlist!.gates });
  else recordAction({ op: "pilot", brainId: brain.id });
  setPilotNetlist(state, brain ? brain.id : "", netlist);
}

/** Apply a netlist as the pilot's brain without touching the log (replay path). */
export function setPilotNetlist(state: ExpeditionState, brainId: string, netlist: ExpeditionState["pilot"]["netlist"]): void {
  const keepTicks = state.pilot.ticks;
  state.pilot = emptyPilot();
  state.pilot.ticks = keepTicks;
  if (!netlist) return;
  state.pilot.brainId = brainId;
  state.pilot.netlist = { version: netlist.version, nIn: netlist.nIn, nOut: netlist.nOut, gates: netlist.gates.map(([a, b]) => [a, b] as [number, number]) };
}

/**
 * Turn the brain pilot on or off. This is an explicit action, not something
 * derived from the input stream: replay has to see the same switch at the same
 * point in the log, and the STEP record has no spare bit to carry it.
 */
export function setBrainPilot(state: ExpeditionState, on: boolean): void {
  const next = !!on;
  if (next === !!state.brainPilotOn) return;
  state.brainPilotOn = next;
  recordAction({ op: "brainPilot", on: next });
}

/**
 * The body under a brain: how each behaviour the circuit picks is carried out.
 *   0 approach  run to the nearest sugar (or fruit)
 *   1 avoid     flee the crowd, weighted by closeness, and stay off the walls
 *   2 explore   hunt: orbit / brawl the nearest bug, sidestep bullets
 *   3 freeze    hold still and let the guns work
 * The guns always aim at the nearest bug.
 */
export function brainMotor(state: ExpeditionState, behavior: number): { mx: number; mz: number; aimX: number; aimZ: number } {
  const p = state.player;
  const hunt = computePilotInput(state, "expert");
  let mx = 0;
  let mz = 0;
  if (behavior === 2) {
    mx = hunt.mx;
    mz = hunt.mz;
  } else if (behavior === 0) {
    let best = -1;
    let bd = 1e9;
    for (let i = 0; i < state.sugars.length; i++) {
      const s = state.sugars[i];
      if (s.kind === "crate") continue;
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0) {
      mx = (state.sugars[best].x - p.x) / (bd || 1);
      mz = (state.sugars[best].z - p.z) / (bd || 1);
    } else {
      mx = hunt.mx;
      mz = hunt.mz;
    }
  } else if (behavior === 1) {
    for (const e of state.enemies) {
      if (e.hp <= 0 || untargetable(e)) continue;
      const dx = p.x - e.x;
      const dz = p.z - e.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d > 9) continue;
      const w = (1 - d / 9) * (e.kind === "matriarch" ? 2 : 1);
      mx += (dx / d) * w;
      mz += (dz / d) * w;
    }
    for (const b of state.projectiles) {
      if (b.fromPlayer) continue;
      const dx = p.x - b.x;
      const dz = p.z - b.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d < 4) {
        mx += (dx / d) * (1 - d / 4) * 1.5;
        mz += (dz / d) * (1 - d / 4) * 1.5;
      }
    }
    // walls and corners are traps: lean back toward the middle near them
    const lim = state.arena === "square" ? ARENA_HALF : state.arenaRadius;
    if (state.arena === "square") {
      if (Math.abs(p.x) > lim - 4) mx -= Math.sign(p.x) * (1 - (lim - Math.abs(p.x)) / 4) * 1.6;
      if (Math.abs(p.z) > lim - 4) mz -= Math.sign(p.z) * (1 - (lim - Math.abs(p.z)) / 4) * 1.6;
    } else {
      const r = Math.hypot(p.x, p.z);
      if (r > lim - 4 && r > 0) {
        mx -= (p.x / r) * (1 - (lim - r) / 4) * 1.6;
        mz -= (p.z / r) * (1 - (lim - r) / 4) * 1.6;
      }
    }
  }
  const len = Math.hypot(mx, mz);
  if (len > 1e-6) {
    mx /= len;
    mz /= len;
  } else {
    mx = 0;
    mz = 0;
  }
  return { mx, mz, aimX: hunt.aimX, aimZ: hunt.aimZ };
}

/**
 * Pilot policy. "ai" is the in-game autopilot: it sees bullets where they were
 * AI_REACTION_SEC ago and aims with +/-AI_AIM_JITTER error, so it is a demo /
 * idle mode, not the best way to play. "expert" is the same policy with perfect
 * reactions and aim; tests use it as a stand-in for a skilled human.
 */
export function computePilotInput(
  state: ExpeditionState,
  mode: "ai" | "expert" = "ai"
): { mx: number; mz: number; aimX: number; aimZ: number; dash: boolean } {
  const p = state.player;
  let mx = 0;
  let mz = 0;
  let dash = false;
  const lag = mode === "ai" ? AI_REACTION_SEC : 0;
  // a melee build has to get in close; a ranged one kites
  const guns = weaponParts(state);
  const meleeShare = guns.length ? guns.filter((pl) => PART_CATALOG[pl.partId]?.dmgType === "melee").length / guns.length : 0;
  const brawler = state.waveMode === "timer" && meleeShare >= 0.5;
  const reach = guns.reduce((m, pl) => Math.max(m, PART_CATALOG[pl.partId]?.melee?.range ?? 0), 0);
  const keepAway = brawler ? Math.max(1.8, reach - 0.7) : mode === "ai" ? AI_KEEP_AWAY : EXPERT_KEEP_AWAY;

  // Repel from bullets (the autopilot reacts to where they *were*)
  for (const b of state.projectiles) {
    if (b.fromPlayer) continue;
    const bx = b.x - b.vx * lag;
    const bz = b.z - b.vz * lag;
    const dx = p.x - bx;
    const dz = p.z - bz;
    const d = Math.hypot(dx, dz) || 1;
    if (d < 4.8) {
      mx += (dx / d) * 3.2;
      mz += (dz / d) * 3.2;
      if (d < 2.2) dash = true;
    }
  }

  // Orbit nearest enemy & aim at it
  let nearest: EnemyEntity | null = null;
  let minD = 999;
  for (const e of state.enemies) {
    const d = Math.hypot(e.x - p.x, e.z - p.z);
    if (d < minD) {
      minD = d;
      nearest = e;
    }
    // keep-away uses the same stale view as the bullets
    const ex = e.x - e.vx * lag;
    const ez = e.z - e.vz * lag;
    const ld = Math.hypot(ex - p.x, ez - p.z);
    if (ld < keepAway) {
      mx += ((p.x - ex) / (ld || 1)) * 1.8;
      mz += ((p.z - ez) / (ld || 1)) * 1.8;
    }
  }

  // Line of sight: if a pillar sits between us and the target, strafe around it
  if (nearest) {
    const tx = nearest.x - p.x;
    const tz = nearest.z - p.z;
    const tl = Math.hypot(tx, tz) || 1;
    for (const pil of state.pillars) {
      const px = pil.x - p.x;
      const pz = pil.z - p.z;
      const along = (px * tx + pz * tz) / tl;
      if (along <= 0 || along >= tl) continue;
      const perp = (px * -tz + pz * tx) / tl;
      if (Math.abs(perp) < pil.radius + 0.4) {
        const side = perp >= 0 ? -1 : 1;
        mx += (-tz / tl) * side * 2.4;
        mz += (tx / tl) * side * 2.4;
        break;
      }
    }
  }

  // brawlers close in on the nearest bug
  if (brawler && nearest && minD > reach + 0.4) {
    mx += ((nearest.x - p.x) / minD) * 1.6;
    mz += ((nearest.z - p.z) / minD) * 1.6;
  }

  // Seek nearby sugar if safe
  if (minD > 5.0 && state.sugars.length > 0) {
    const s = state.sugars[0];
    mx += (s.x - p.x) * 0.25;
    mz += (s.z - p.z) * 0.25;
  }

  // Soft pull toward center so fly doesn't hug edge
  mx -= p.x * 0.08;
  mz -= p.z * 0.08;

  const len = Math.hypot(mx, mz) || 1;
  const jx = mode === "ai" ? state.aiJitterX : 0;
  const jz = mode === "ai" ? state.aiJitterZ : 0;
  return {
    mx: mx / len,
    mz: mz / len,
    aimX: (nearest ? nearest.x : p.x + 1) + jx,
    aimZ: (nearest ? nearest.z : p.z) + jz,
    dash,
  };
}

/* ---------------------------------------------------------------------------
   Mid-wave draft (V2 §4.3). Cards are drawn from rngState, so a seed replays
   the same offers; the client simply stops stepping while a draft is open.
   --------------------------------------------------------------------------- */

const ORGANS: ("speed" | "dash" | "hp")[] = ["speed", "dash", "hp"];

function rollDraft(state: ExpeditionState): UpgradeCard[] {
  if (state.waveMode === "timer") return rollLevelUp(state);
  const cards: UpgradeCard[] = [];
  const organA = ORGANS[Math.floor(rngStep(state) * ORGANS.length) % ORGANS.length];
  // 1. chip upgrade on a random installed chip (an organ mod if the rack is empty)
  if (state.chips.length > 0) {
    const rt = state.chips[Math.floor(rngStep(state) * state.chips.length) % state.chips.length];
    cards.push({ kind: "chip", chipId: rt.chipId, gates: UPGRADE_GATES });
  } else {
    cards.push({ kind: "organ", organ: ORGANS[(ORGANS.indexOf(organA) + 2) % 3], gates: UPGRADE_GATES });
  }
  // 2. organ mod
  cards.push({ kind: "organ", organ: organA, gates: UPGRADE_GATES });
  // 3. circuit synergy, or another organ once it is owned / pointless
  if (!state.upgrades.synergy && state.chips.length >= 2) {
    cards.push({ kind: "synergy", gates: UPGRADE_GATES });
  } else {
    cards.push({ kind: "organ", organ: ORGANS[(ORGANS.indexOf(organA) + 1) % 3], gates: UPGRADE_GATES });
  }
  return cards;
}

/** Gates the brain would have after taking one more upgrade stage. */
export function gatesAfterPick(state: ExpeditionState, card: UpgradeCard): number {
  if (state.chips.length === 0) return brainReportOf(state).gates;
  return brainReportOf(state).gates + card.gates;
}

/**
 * Resolve the open draft. index 0..2 takes a card, -1 skips for sugar.
 * Every taken card adds a two-gate buffer stage to the compiled netlist.
 */
/** The pick itself, unlogged — used by the engine's own callers so their
    choices are reproduced by replaying the operation that made them. */
function applyDraftPickSilent(state: ExpeditionState, index: number) {
  const draft = state.pendingDraft;
  if (!draft) return;
  state.pendingDraft = null;
  resolveDraftCard(state, index >= 0 ? draft[index] : undefined);
  // timer mode: the next banked level-up is offered right away
  if (state.waveMode === "timer" && state.phase !== "COMBAT" && state.levelUpsBanked > 0) {
    state.levelUpsBanked -= 1;
    state.pendingDraft = rollDraft(state);
  }
  syncPlayerDerivedStats(state, false);
}

/**
 * A draft pick made from outside the engine — the player clicking a card.
 * Logged so a replay makes the same choice at the same moment. Picks the engine
 * makes for itself go through `applyDraftPickSilent` and are reproduced by
 * re-running the step or wave that triggered them.
 */
export function applyDraftPick(state: ExpeditionState, index: number) {
  recordAction({ op: "draft", index });
  applyDraftPickSilent(state, index);
}

/**
 * Timer-mode level-up (Brotato): three attribute cards of a rolled tier, plus a
 * circuit card (chip upgrade / synergy, two NAND gates) when the rack has chips.
 */
function rollLevelUp(state: ExpeditionState): UpgradeCard[] {
  const rng = mulberry32((state.seed ^ 0x5bd1e995) + state.level * 7919 + state.levelUpsBanked * 131 + state.wave * 17);
  const luck = getAttrs(state).luck;
  const keys = [...STAT_KEYS];
  const cards: UpgradeCard[] = [];
  const wantStats = state.chips.length > 0 ? 3 : 4;
  while (cards.length < wantStats && keys.length) {
    const stat = keys.splice(Math.floor(rng() * keys.length) % keys.length, 1)[0] as StatKey;
    // level-up tiers follow the level, not the wave
    const lv = state.level;
    const l = 1 + Math.max(-0.5, luck / 100);
    const r = rng();
    const tier = r < clamp((lv - 9) * 0.03, 0, 0.12) * l ? 4 : r < clamp((lv - 4) * 0.05, 0, 0.3) * l ? 3 : r < clamp(lv * 0.08, 0, 0.55) * l ? 2 : 1;
    cards.push({ kind: "stat", stat, amount: STAT_INFO[stat].step * tier, tier, gates: 0 });
  }
  if (state.chips.length > 0) {
    if (!state.upgrades.synergy && state.chips.length >= 2 && rng() < 0.4) cards.push({ kind: "synergy", gates: UPGRADE_GATES });
    else {
      const rt = state.chips[Math.floor(rng() * state.chips.length) % state.chips.length];
      cards.push({ kind: "chip", chipId: rt.chipId, gates: UPGRADE_GATES });
    }
  }
  return cards;
}

/** Harvest, crates and a fresh shop at the end of a timer wave. */
function endOfTimerWave(state: ExpeditionState) {
  const a = getAttrs(state);
  if (a.harvest > 0) state.sugar += Math.round(a.harvest * (1 + 0.05 * (state.wave - 1)));
  const fxc = effectCounts(state);
  if (fxc.interest) state.sugar += Math.min(40 * fxc.interest, Math.floor(state.sugar * 0.12 * fxc.interest));
  state.lastCrateItems = [];
  const rng = mulberry32(state.seed + state.wave * 4441 + state.kills);
  // at most three crates open per wave (the rest spoil), so items stay mostly a shop decision
  for (let i = 0; i < Math.min(3, state.cratesPending); i++) {
    const def = pickItem(state, rng, rollTier(state, rng, a.luck + 20));
    state.items.push(def.id);
    state.lastCrateItems.push(def.id);
  }
  state.cratesPending = 0;
  state.rerollsThisShop = 0;
  syncPlayerDerivedStats(state, true);
}

function resolveDraftCard(state: ExpeditionState, card: UpgradeCard | undefined) {
  if (card?.kind === "stat") {
    state.attrs[card.stat] += card.amount;
    state.upgrades.picks += 1;
    syncPlayerDerivedStats(state, true);
    state.events.push({ type: "UPGRADE", x: state.player.x, z: state.player.z, label: `stat:${card.stat}` });
    return;
  }
  if (!card) {
    state.sugar += DRAFT_SKIP_SUGAR;
    state.upgrades.skips += 1;
    state.events.push({ type: "UPGRADE", x: state.player.x, z: state.player.z, label: "skip" });
    return;
  }
  const up = state.upgrades;
  up.picks += 1;
  let label = "";
  if (card.kind === "chip") {
    const rt = state.chips.find((c) => c.chipId === card.chipId);
    if (rt) rt.level = (rt.level ?? 0) + 1;
    label = `chip:${card.chipId}`;
  } else if (card.kind === "organ") {
    up.busStages += 1;
    if (card.organ === "speed") up.speedMult *= 1.12;
    if (card.organ === "dash") up.dashCdMult *= 0.85;
    if (card.organ === "hp") {
      up.hpBonus += 20;
      state.player.hp += 20;
    }
    label = `organ:${card.organ}`;
  } else {
    up.busStages += 1;
    up.synergy = true;
    label = "synergy";
  }
  syncPlayerDerivedStats(state, false);
  state.events.push({ type: "UPGRADE", x: state.player.x, z: state.player.z, label });
}

/** How the autopilot drafts: stay inside the gate budget, patch HP when hurt. */
export function autopilotDraftChoice(state: ExpeditionState): number {
  const draft = state.pendingDraft;
  if (!draft) return -1;
  const fits = (c: UpgradeCard) => gatesAfterPick(state, c) <= gateBudgetOf(state);
  const hurt = state.player.hp < state.player.maxHp * 0.5;
  const statValue: Partial<Record<StatKey, number>> = { damage: 3, attackSpeed: 3, maxHp: 2.6, armor: 2.4, regen: 1.8, crit: 2, lifesteal: 1.8, dodge: 2, speed: 1.6, range: 1.4, harvest: 1.2, luck: 1, logic: 1.2, pickup: 0.6 };
  // flat damage stats are worth it only for the weapon types you carry
  for (const pl of weaponParts(state)) {
    const t = PART_CATALOG[pl.partId]?.dmgType;
    if (t) statValue[t] = (statValue[t] ?? 0.4) + 1.6;
  }
  const order = draft
    .map((c, i) => ({
      c,
      i,
      score:
        c.kind === "stat"
          ? (statValue[c.stat] ?? 1) * c.tier
          : (c.kind === "organ" && c.organ === "hp" && hurt ? 3 : 0) + (c.kind === "chip" ? 2 : c.kind === "synergy" ? 1.5 : 1),
    }))
    .filter((x) => fits(x.c))
    .sort((a, b) => b.score - a.score || a.i - b.i);
  return order.length ? order[0].i : -1;
}

function separateEnemies(state: ExpeditionState) {
  const es = state.enemies;
  for (let i = 0; i < es.length; i++) {
    const a = es[i];
    if (untargetable(a)) continue;
    for (let j = i + 1; j < es.length; j++) {
      const b = es[j];
      if (untargetable(b)) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const min = (a.radius + b.radius) * 0.85;
      if (Math.abs(dx) > min || Math.abs(dz) > min) continue;
      const d = Math.hypot(dx, dz);
      if (d >= min || d < 1e-4) continue;
      const push = (min - d) * 0.5;
      const nx = dx / d;
      const nz = dz / d;
      // the boss does not get shoved around
      const wa = a.kind === "matriarch" ? 0 : b.kind === "matriarch" ? 2 : 1;
      const wb = b.kind === "matriarch" ? 0 : a.kind === "matriarch" ? 2 : 1;
      a.x -= nx * push * wa;
      a.z -= nz * push * wa;
      b.x += nx * push * wb;
      b.z += nz * push * wb;
    }
  }
}

function segDist(x1: number, z1: number, x2: number, z2: number, px: number, pz: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const l2 = dx * dx + dz * dz || 1e-6;
  const t = clamp(((px - x1) * dx + (pz - z1) * dz) / l2, 0, 1);
  return Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t));
}

/** Melee: a swing hits everything in an arc, a thrust everything on a line. */
function meleeStrike(state: ExpeditionState, def: PartDef, ox: number, oz: number, ang: number, dmg: number, crit: boolean, rangeBonus: number) {
  const m = def.melee!;
  const reach = m.range + rangeBonus * 0.3;
  for (const e of state.enemies) {
    if (e.hp <= 0 || untargetable(e)) continue;
    const dx = e.x - ox;
    const dz = e.z - oz;
    const d = Math.hypot(dx, dz);
    let hit = false;
    if (m.mode === "swing") {
      hit = d < reach + e.radius && Math.abs(normalizeAngle(Math.atan2(dz, dx) - ang)) < (m.arc ?? 2) / 2 + e.radius / Math.max(1, d);
    } else {
      hit = segDist(ox, oz, ox + Math.cos(ang) * reach, oz + Math.sin(ang) * reach, e.x, e.z) < (m.width ?? 0.8) / 2 + e.radius;
    }
    if (hit) damageEnemy(state, e, dmg, ox, oz, (def.stats.armorPierce ?? 0) >= 0.5, crit, def.nameEn, true);
  }
  state.events.push({ type: "SWING", x: ox, z: oz, angle: ang, intensity: reach, label: m.mode });
}

function buildFromWeapon(state: ExpeditionState, pl: PlacedPart, def: PartDef, dmg: number) {
  const p = state.player;
  const mine = state.structures.filter((st) => st.owner === pl.uid);
  if (def.builds === "turret") {
    if (mine.length >= 2) return;
    const a = rngStep(state) * Math.PI * 2;
    state.structures.push({ id: nextEntityId++, kind: "turret", x: clamp(p.x + Math.cos(a) * 1.8, -ARENA_HALF + 1, ARENA_HALF - 1), z: clamp(p.z + Math.sin(a) * 1.8, -ARENA_HALF + 1, ARENA_HALF - 1), timer: 0.5, angle: 0, damage: dmg, owner: pl.uid });
  } else if (def.builds === "mine") {
    if (mine.length >= 8) state.structures.splice(state.structures.indexOf(mine[0]), 1);
    state.structures.push({ id: nextEntityId++, kind: "mine", x: p.x, z: p.z, timer: 0.6, angle: 0, damage: dmg, owner: pl.uid });
  } else if (def.builds === "drone") {
    if (mine.length >= 1) {
      mine[0].damage = dmg;
      return;
    }
    state.structures.push({ id: nextEntityId++, kind: "drone", x: p.x, z: p.z, timer: 0.3, angle: rngStep(state) * Math.PI * 2, damage: dmg, owner: pl.uid });
  }
}

function waveStartBuilds(state: ExpeditionState) {
  state.structures = [];
  state.mineClock = 0;
  const fx = effectCounts(state);
  const a = getAttrs(state);
  const engMult = CHARACTER_CATALOG[state.character]?.rules.typeMult?.engineering ?? 1;
  for (let i = 0; i < (fx.nest_beacon ?? 0); i++)
    state.structures.push({ id: nextEntityId++, kind: "turret", x: (i - 0.5) * 2, z: state.player.z - 2, timer: 1, angle: 0, damage: (10 + a.engineering) * engMult, owner: "" });
  for (let i = 0; i < (fx.drone ?? 0); i++)
    state.structures.push({ id: nextEntityId++, kind: "drone", x: state.player.x, z: state.player.z, timer: 0.5, angle: (i * Math.PI * 2) / Math.max(1, fx.drone), damage: (7 + a.engineering * 0.8) * engMult, owner: "" });
  if (fx.battery) {
    state.player.maxShield = 60 + 20 * fx.battery;
    state.player.shield = Math.min(state.player.maxShield, state.player.shield + 40 * fx.battery);
  }
}

/** Structures act; item effects that tick (egg layer, acid mist, afterburner). */
function stepBuildEffects(state: ExpeditionState, dt: number) {
  const p = state.player;
  const nearest = (x: number, z: number, range: number) => {
    let best: EnemyEntity | null = null;
    let bd = range;
    for (const e of state.enemies) {
      if (e.hp <= 0 || untargetable(e)) continue;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  };
  const keep: typeof state.structures = [];
  for (const st of state.structures) {
    st.timer -= dt;
    if (st.kind === "drone") {
      st.angle += dt * 1.7;
      st.x = p.x + Math.cos(st.angle) * 2.4;
      st.z = p.z + Math.sin(st.angle) * 2.4;
    }
    if (st.kind === "mine") {
      if (st.timer <= 0 && state.enemies.some((e) => !untargetable(e) && Math.hypot(e.x - st.x, e.z - st.z) < e.radius + 0.5)) {
        blast(state, st.x, st.z, 2.4, st.damage, "Egg mine");
        continue;
      }
    } else if (st.timer <= 0) {
      const t = nearest(st.x, st.z, st.kind === "turret" ? 11 : 9);
      if (t) {
        st.timer = st.kind === "turret" ? 0.75 : 0.65;
        st.angle = st.kind === "turret" ? Math.atan2(t.z - st.z, t.x - st.x) : st.angle;
        const ang = Math.atan2(t.z - st.z, t.x - st.x);
        state.projectiles.push({
          id: nextEntityId++, fromPlayer: true, kind: "stinger", x: st.x, y: 1, z: st.z,
          vx: Math.cos(ang) * 28, vy: 0, vz: Math.sin(ang) * 28, damage: st.damage, radius: 0.24, life: 0.6, maxLife: 0.6, pierce: 0, armorPierce: false, crit: false,
        });
        state.events.push({ type: "TURRET", x: st.x, z: st.z, label: st.kind });
      } else st.timer = 0.2;
    }
    keep.push(st);
  }
  state.structures = keep;
  // egg layer item: a mine every 8 s
  if (E.egg_layer) {
    state.mineClock += dt * E.egg_layer;
    if (state.mineClock >= 8) {
      state.mineClock -= 8;
      if (state.structures.filter((s) => s.kind === "mine" && s.owner === "").length < 10)
        state.structures.push({ id: nextEntityId++, kind: "mine", x: p.x, z: p.z, timer: 0.6, angle: 0, damage: 30 + A.engineering * 2, owner: "" });
    }
  }
  // acid mist: steady damage inside half the pickup range
  if (E.acid_aura && state.tick % 15 === 0) {
    const r = (5.2 + A.pickup / 10) / 2;
    for (const e of state.enemies) if (Math.hypot(e.x - p.x, e.z - p.z) < r + e.radius) damageEnemy(state, e, (4 + A.elemental * 0.5) * 0.25 * E.acid_aura, p.x, p.z, true, false, "Acid mist");
  }
  // afterburner: bugs the dash passes through burn once
  if (E.afterburner && p.dashTimer > 0) {
    for (const e of state.enemies) {
      if (dashBurned.has(e.id) || untargetable(e)) continue;
      if (Math.hypot(e.x - p.x, e.z - p.z) < e.radius + 1.1) {
        dashBurned.add(e.id);
        damageEnemy(state, e, (25 + A.elemental * 1.5) * E.afterburner, p.x, p.z, true, false, "Afterburner");
      }
    }
  }
}

function blast(state: ExpeditionState, x: number, z: number, r: number, dmg: number, source: string) {
  if (blastDepth > 2) return;
  blastDepth += 1;
  state.events.push({ type: "EXPLOSION", x, z, intensity: r });
  for (const e of state.enemies) if (e.hp > 0 && !untargetable(e) && Math.hypot(e.x - x, e.z - z) < r + e.radius) damageEnemy(state, e, dmg, x, z, true, false, source);
  blastDepth -= 1;
}

function onKillEffects(state: ExpeditionState, e: EnemyEntity) {
  if (E.spore_bomb && rngStep(state) < 0.2 * E.spore_bomb) blast(state, e.x, e.z, 2.3, 12 + A.elemental * 1.5, "Spore bomb");
  if (E.acid_corpse && rngStep(state) < 0.15 * E.acid_corpse)
    state.acidPools.push({ id: nextEntityId++, fromPlayer: true, x: e.x, z: e.z, radius: 1.8, dps: 10 + A.elemental, life: 3, maxLife: 3 });
}

/** Timer mode: level-ups earned by kills wait for the end of the wave. */
function bankLevelUps(state: ExpeditionState) {
  while (state.kills >= state.nextDraftKills) {
    state.level += 1;
    state.levelUpsBanked += 1;
    state.attrs.maxHp += 1;
    state.nextDraftKills += killsForLevel(state.level);
    state.events.push({ type: "LEVEL_UP", x: state.player.x, z: state.player.z, intensity: state.level });
  }
  if (state.attrs.maxHp !== 0) syncPlayerDerivedStats(state, true);
}

function pickArchetype(state: ExpeditionState, weights: Partial<Record<EnemyArchetype, number>>): EnemyArchetype {
  let roll = rngStep(state);
  for (const [kind, w] of Object.entries(weights) as [EnemyArchetype, number][]) {
    roll -= w;
    if (roll <= 0) return kind;
  }
  return "mite";
}

/**
 * Timer mode spawning (Brotato): every few tenths of a second a group is marked
 * at a random spot away from the fly; SPAWN_WARN_SEC later the marks hatch.
 */
function stepTimerSpawns(state: ExpeditionState, dt: number, spec: ReturnType<typeof getWaveSpec>, bossAlive: boolean) {
  const tw = getTimerTuning(state.wave);
  const p = state.player;
  // stop marking new spots just before the bell so nothing hatches into a finished wave
  const open = spec.bossWave ? bossAlive : state.waveTimer < state.waveDuration - SPAWN_WARN_SEC;
  if (open) {
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      state.spawnTimer = tw.spawnEverySec / (1 + state.danger * DANGER_SPAWN);
      const room = tw.maxActive - state.enemies.length - state.pendingSpawns.length;
      if (room > 0) {
        const want = tw.groupMin + Math.floor(rngStep(state) * (tw.groupMax - tw.groupMin + 1));
        const n = Math.min(want, room);
        const lim = ARENA_HALF - 2;
        let cx = 0;
        let cz = 0;
        for (let tries = 0; tries < 8; tries++) {
          cx = (rngStep(state) * 2 - 1) * lim;
          cz = (rngStep(state) * 2 - 1) * lim;
          if (Math.hypot(cx - p.x, cz - p.z) >= SPAWN_MIN_DIST + 2) break;
        }
        // a horde wave sends a cloud of swarmlings with every group
        const extra = tw.special === "horde" ? Math.min(Math.max(0, room - n), 4) : 0;
        for (let k = 0; k < n + extra; k++) {
          const a = rngStep(state) * Math.PI * 2;
          const r = 0.6 + rngStep(state) * 2.0;
          state.pendingSpawns.push({
            id: nextEntityId++,
            kind: k >= n ? "swarmling" : pickArchetype(state, tw.weights ?? spec.weights),
            x: clamp(cx + Math.cos(a) * r, -lim, lim),
            z: clamp(cz + Math.sin(a) * r, -lim, lim),
            timer: SPAWN_WARN_SEC + k * 0.06,
          });
        }
      }
    }
  }
  for (const ps of state.pendingSpawns) {
    ps.timer -= dt;
    if (ps.timer <= 0) {
      state.spawnedThisWave += 1;
      spawnEnemy(state, ps.kind, ps.x, ps.z);
    }
  }
  state.pendingSpawns = state.pendingSpawns.filter((ps) => ps.timer > 0);
}

/**
 * Advances the deterministic 60Hz simulation by dt seconds (typically 1/60).
 */
export function stepExpedition(state: ExpeditionState, input: InputState, dt: number) {
  // The action log has to capture exactly what this step consumes. Aim is
  // snapped to the 1/64 grid first so the sim and a server-side replay agree
  // bit for bit; a raw pointer value could otherwise print and parse a hair
  // differently and cascade into a different fight. The client always steps at
  // a fixed 1/60, which is what the replay assumes.
  input.aimX = quantizeAim(input.aimX);
  input.aimZ = quantizeAim(input.aimZ);
  if (input.dashQueued) recordAction({ op: "dash" });
  if (input.overclockQueued) recordAction({ op: "overclock" });
  recordStep(input);

  state.events.length = 0;
  state.cameraTrauma = Math.max(0, state.cameraTrauma - dt * 1.85);

  if (state.phase !== "COMBAT") return;

  // An open draft freezes the fight. The autopilot answers it itself; a human
  // answers through applyDraftPick and the client resumes stepping after.
  if (state.pendingDraft) {
    if (!input.aiAutopilot) return;
    applyDraftPickSilent(state, autopilotDraftChoice(state));
  }

  if (state.hitstopTimer > 0) {
    state.hitstopTimer = Math.max(0, state.hitstopTimer - dt);
    return;
  }

  state.tick += 1;
  state.timeSec += dt;
  if (input.aiAutopilot) state.aiTicks += 1;
  if (state.comboTimer > 0) {
    state.comboTimer = Math.max(0, state.comboTimer - dt);
    if (state.comboTimer === 0) state.combo = 0;
  }
  const p = state.player;
  const stats = computePlayerStats(state);
  A = stats.attrs;
  E = effectCounts(state);
  const spec = waveSpecOf(state);
  if (state.waveMode === "timer") stepBuildEffects(state, dt);
  if (A.regen > 0 && p.hp < p.maxHp) {
    state.regenCarry += A.regen * 0.12 * dt;
    if (state.regenCarry >= 1) {
      const h = Math.floor(state.regenCarry);
      state.regenCarry -= h;
      p.hp = Math.min(p.maxHp, p.hp + h);
    }
  }

  // Update chip cooldowns & oscilloscope waveform buffer (sampled every 2 ticks)
  for (const rt of state.chips) {
    rt.cooldown = Math.max(0, rt.cooldown - dt);
    if (state.tick % 2 === 0) {
      rt.wave.copyWithin(0, 1);
      rt.wave[rt.wave.length - 1] = state.timeSec - rt.lastFireTime < 0.22 ? 1 : 0;
    }
  }

  // Timers
  p.invulnTimer = Math.max(0, p.invulnTimer - dt);
  p.hitFlash = Math.max(0, p.hitFlash - dt);
  p.dashCooldown = Math.max(0, p.dashCooldown - dt);
  p.overclockTimer = Math.max(0, p.overclockTimer - dt);
  p.wingPhase += dt * (p.dashTimer > 0 ? 75 : 44);
  p.sawAngle += dt * (p.overclockTimer > 0 ? 11.5 : 7.5);

  // Movement input (manual or AI autopilot preview)
  let mx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  let mz = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  let wantDash = input.dashQueued;
  let aimX = input.aimX;
  let aimZ = input.aimZ;

  state.pilot.flying = !input.aiAutopilot && !!state.brainPilotOn && state.pilot.netlist !== null;
  if (input.aiAutopilot) {
    if (state.tick % 12 === 0) {
      state.aiJitterX = (rngStep(state) * 2 - 1) * AI_AIM_JITTER;
      state.aiJitterZ = (rngStep(state) * 2 - 1) * AI_AIM_JITTER;
    }
    const ai = computePilotInput(state, "ai");
    // reaction time: the autopilot re-plans its movement (and dodge) only every
    // AI_REACTION_SEC and holds course in between, like a person would
    const replan = Math.max(1, Math.round(AI_REACTION_SEC * 60));
    if (state.tick % replan === 0) {
      state.aiMoveX = ai.mx;
      state.aiMoveZ = ai.mz;
      wantDash = wantDash || ai.dash;
    }
    mx = state.aiMoveX;
    mz = state.aiMoveZ;
    aimX = ai.aimX;
    aimZ = ai.aimZ;
  } else if (state.brainPilotOn && state.pilot.netlist !== null) {
    const net = state.pilot.netlist;
    // the circuit decides (behaviour + giant fibre), the body carries it out
    const pl = state.pilot;
    if (pl.decisions === 0 || state.tick % DECIDE_TICKS === 0) {
      const d = decide(state, net);
      pl.word = d.word;
      pl.out = d.out;
      pl.trace = Array.from(d.trace);
      pl.prev = d.out & 3;
      pl.decisions += 1;
      if ((d.out >> 2) & 1) {
        wantDash = true;
        if (p.dashCooldown <= 0 && p.dashTimer <= 0) {
          pl.escapes += 1;
          state.events.push({ type: "BRAIN_ESCAPE", x: p.x, z: p.z });
        }
      }
    }
    const m = brainMotor(state, pl.out & 3);
    mx = m.mx;
    mz = m.mz;
    aimX = m.aimX;
    aimZ = m.aimZ;
    pl.behaviorTicks[pl.out & 3] += 1;
    pl.ticks += 1;
  }

  const mLen = Math.hypot(mx, mz);
  if (mLen > 0) {
    mx /= mLen;
    mz /= mLen;
  }

  p.aimAngle = Math.atan2(aimZ - p.z, aimX - p.x);

  // Trigger Overclock (Q): only while the brain stays inside the gate budget
  const wantsOverclock = (input.overclockQueued || (input.aiAutopilot && p.overclockCharge >= 100)) && p.overclockCharge >= 100;
  if (wantsOverclock && !overclockUnlocked(state)) {
    if (input.overclockQueued) state.events.push({ type: "OVERCLOCK_LOCKED", x: p.x, z: p.z, intensity: brainReportOf(state).gates });
  } else if (wantsOverclock) {
    p.overclockCharge = 0;
    p.overclockTimer = 5.0;
    p.shield = Math.min(p.maxShield, p.shield + 20);
    state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.35);
    state.events.push({ type: "OVERCLOCK", x: p.x, z: p.z });
  }

  // Trigger Dash (Space / Right Click)
  if (wantDash && p.dashCooldown <= 0 && p.dashTimer <= 0) {
    p.dashTimer = 0.21;
    p.dashCooldown = stats.dashCooldown;
    p.dashDirX = mLen > 0 ? mx : Math.cos(p.aimAngle);
    p.dashDirZ = mLen > 0 ? mz : Math.sin(p.aimAngle);
    state.events.push({ type: "DASH", x: p.x, z: p.z });
    state.stats.dashes += 1;
    dashBurned.clear();
  }

  if (p.dashTimer > 0) {
    p.dashTimer -= dt;
    const dashSpeed = stats.speed * 2.85;
    p.vx = p.dashDirX * dashSpeed;
    p.vz = p.dashDirZ * dashSpeed;
    if (p.dashTimer <= 0) {
      p.dashTimer = 0;
      fireNandEvent(state, "DASH_END", p.x, p.z);
    }
  } else {
    const accel = 22;
    p.vx += (mx * stats.speed - p.vx) * Math.min(1, accel * dt);
    p.vz += (mz * stats.speed - p.vz) * Math.min(1, accel * dt);
  }

  p.x += p.vx * dt;
  p.z += p.vz * dt;

  // Arena wall clamp + Cover Pillar collisions
  {
    const c = clampToArena(state, p.x, p.z, 0.9);
    p.x = c.x;
    p.z = c.z;
  }
  for (const pil of state.pillars) {
    const dx = p.x - pil.x;
    const dz = p.z - pil.z;
    const d = Math.hypot(dx, dz) || 0.001;
    const minSep = pil.radius + 0.78;
    if (d < minSep) {
      p.x = pil.x + (dx / d) * minSep;
      p.z = pil.z + (dz / d) * minSep;
    }
  }

  // Proximity threat trigger check
  if (state.tick % 6 === 0) {
    const closeThreat = state.enemies.some((e) => Math.hypot(e.x - p.x, e.z - p.z) < e.radius + 2.6);
    if (closeThreat) fireNandEvent(state, "PROXIMITY_THREAT", p.x, p.z);
  }

  // Fire every equipped gun. Manual: all toward the cursor. Auto-aim (Brotato):
  // each gun floats at its own spot, picks the nearest enemy in its own range,
  // and only fires when it has one.
  const autoAim = !!input.autoAim;
  const shouldFire = autoAim || input.fire || input.aiAutopilot || state.enemies.length > 0;
  const guns = state.chassis.filter((pl) => {
    const d = PART_CATALOG[pl.partId];
    return d && d.category === "weapon" && !d.stats.orbitSaw;
  });
  const pierceIds = new Set<string>();
  const aimMap = (p.weaponAim ??= {});
  if (shouldFire) {
    for (let gi = 0; gi < guns.length; gi++) {
      const placed = guns[gi];
      const def = PART_CATALOG[placed.partId];
      const mount = weaponMount(gi, guns.length);
      const gx = p.x + mount.x;
      const gz = p.z + mount.z;
      let gunAngle = p.aimAngle;
      let target: EnemyEntity | null = null;
      if (def.builds) {
        // engineering weapons build on their own clock, no target needed
        const cdB = (p.fireCooldowns[placed.uid] ?? 0) - dt;
        if (cdB > 0) {
          p.fireCooldowns[placed.uid] = cdB;
          continue;
        }
        const rateB = (def.stats.fireRate ?? 0.3) * stats.fireRateMult * WEAPON_TIER_RATE[weaponTier(placed) - 1];
        p.fireCooldowns[placed.uid] = 1 / rateB;
        buildFromWeapon(state, placed, def, weaponDamage(state, def, weaponTier(placed), A, stats.damageMult));
        continue;
      }
      if (autoAim) {
        const range = Math.max(3, (AUTO_AIM_RANGE[def.id] ?? AUTO_AIM_DEFAULT_RANGE) + stats.rangeBonus);
        let best = range;
        for (const e of state.enemies) {
          if (e.hp <= 0 || untargetable(e)) continue;
          const d = Math.hypot(e.x - gx, e.z - gz) - e.radius;
          if (d < best) {
            best = d;
            target = e;
          }
        }
        gunAngle = target ? Math.atan2(target.z - gz, target.x - gx) : aimMap[placed.uid] ?? p.aimAngle;
      }
      aimMap[placed.uid] = gunAngle;

      const cd = (p.fireCooldowns[placed.uid] ?? 0) - dt;
      if (cd > 0) {
        p.fireCooldowns[placed.uid] = cd;
        continue;
      }
      if (autoAim && !target) {
        p.fireCooldowns[placed.uid] = 0;
        continue;
      }
      const tier = weaponTier(placed);
      const rate = (def.stats.fireRate ?? 2.0) * stats.fireRateMult * WEAPON_TIER_RATE[tier - 1];
      p.fireCooldowns[placed.uid] = 1 / rate;
      state.stats.shotsFired += 1;

      const isCrit = rngStep(state) < stats.critChance + (def.stats.critChance ?? 0) + (tier - 1) * 0.03;
      const baseDmg = weaponDamage(state, def, tier, A, stats.damageMult);

      const ox = autoAim ? gx : p.x;
      const oz = autoAim ? gz : p.z;
      state.events.push({ type: "FIRE", x: ox, z: oz, label: def.id });
      if (def.melee) {
        meleeStrike(state, def, ox, oz, gunAngle, baseDmg, isCrit, stats.rangeBonus);
      } else if (def.id === "gfp_beam") {
        // hitscan: burns every bug on the line out to the beam's reach
        const reach = (AUTO_AIM_RANGE.gfp_beam ?? 9) + stats.rangeBonus;
        const ex = ox + Math.cos(gunAngle) * reach;
        const ez = oz + Math.sin(gunAngle) * reach;
        for (const e of state.enemies) {
          if (e.hp <= 0 || untargetable(e)) continue;
          if (segDist(ox, oz, ex, ez, e.x, e.z) < e.radius + 0.35) damageEnemy(state, e, baseDmg, ox, oz, true, isCrit, "GFP beam", true);
        }
        state.arcs.push({ id: nextEntityId++, x1: ox, z1: oz, x2: ex, z2: ez, life: 0.1, color: "#7dff9a" });
      } else if (def.id === "arc_coil") {
        executeChainLightning(state, ox, oz, baseDmg, 3, "#86A7D6");
      } else if (def.id === "acid_mortar") {
        const ang = gunAngle;
        // auto-aim lobs land on the target (flight ~1.05 s); manual lobs fly a fixed arc
        const lobSpeed = autoAim && target ? clamp(Math.hypot(target.x - ox, target.z - oz) / 1.02, 3, 16) : 14.5;
        state.projectiles.push({
          id: nextEntityId++,
          fromPlayer: true,
          kind: "acid_lob",
          x: ox,
          y: 1.2,
          z: oz,
          vx: Math.cos(ang) * lobSpeed,
          vy: 7.5,
          vz: Math.sin(ang) * lobSpeed,
          damage: baseDmg,
          radius: 0.45,
          life: 1.05,
          maxLife: 1.05,
          pierce: 0,
          armorPierce: true,
          crit: isCrit,
        });
      } else if (def.id === "spore_shotgun") {
        for (let s = 0; s < 5; s++) {
          const ang = gunAngle + (s - 2) * 0.13 + (rngStep(state) - 0.5) * 0.06;
          state.projectiles.push({
            id: nextEntityId++, fromPlayer: true, kind: "stinger",
            x: ox + Math.cos(ang) * 0.5, y: 1.0, z: oz + Math.sin(ang) * 0.5,
            vx: Math.cos(ang) * 24, vy: 0, vz: Math.sin(ang) * 24,
            damage: baseDmg, radius: 0.26, life: 0.42, maxLife: 0.42, pierce: CHARACTER_CATALOG[state.character]?.rules.pierceBonus ?? 0, armorPierce: false, crit: isCrit,
          });
        }
      } else if (def.id === "sniper_needle") {
        state.projectiles.push({
          id: nextEntityId++, fromPlayer: true, kind: "stinger",
          x: ox + Math.cos(gunAngle) * 0.6, y: 1.0, z: oz + Math.sin(gunAngle) * 0.6,
          vx: Math.cos(gunAngle) * 48, vy: 0, vz: Math.sin(gunAngle) * 48,
          damage: baseDmg, radius: 0.3, life: 0.9, maxLife: 0.9, pierce: 3 + (CHARACTER_CATALOG[state.character]?.rules.pierceBonus ?? 0), armorPierce: true, crit: isCrit,
        });
      } else {
        const count = def.id === "twin_stinger" ? 2 : 1;
        for (let s = 0; s < count; s++) {
          const spread = count === 2 ? (s === 0 ? -0.07 : 0.07) : (rngStep(state) - 0.5) * 0.04;
          const ang = gunAngle + spread;
          const muzzle = autoAim ? 0.55 : 0.9;
          state.projectiles.push({
            id: nextEntityId++,
            fromPlayer: true,
            kind: "stinger",
            x: ox + Math.cos(ang) * muzzle,
            y: 1.0,
            z: oz + Math.sin(ang) * muzzle,
            vx: Math.cos(ang) * 34,
            vy: 0,
            vz: Math.sin(ang) * 34,
            damage: baseDmg,
            radius: 0.28,
            life: 1.1,
            maxLife: 1.1,
            pierce: (def.id === "twin_stinger" ? 1 : 0) + (CHARACTER_CATALOG[state.character]?.rules.pierceBonus ?? 0),
            armorPierce: (def.stats.armorPierce ?? 0) >= 0.4,
            crit: isCrit,
          });
        }
      }
    }
  }

  // Orbital saw damage ticks
  if (stats.sawCount > 0 && state.tick % 8 === 0) {
    const sawR = 2.65;
    const saws = state.chassis.filter((pl) => PART_CATALOG[pl.partId]?.stats.orbitSaw);
    const sawTierMult = saws.reduce((m, pl) => m + WEAPON_TIER_DAMAGE[weaponTier(pl) - 1], 0) / Math.max(1, saws.length);
    for (let i = 0; i < stats.sawCount; i++) {
      const a = p.sawAngle + (i * Math.PI * 2) / stats.sawCount;
      const sx = p.x + Math.cos(a) * sawR;
      const sz = p.z + Math.sin(a) * sawR;
      for (const e of state.enemies) {
        if (Math.hypot(e.x - sx, e.z - sz) < e.radius + 0.95) {
          damageEnemy(state, e, (16 * sawTierMult + A.melee) * stats.damageMult, p.x, p.z, false, rngStep(state) < stats.critChance, "Orbit saw", true);
        }
      }
    }
  }

  // Wave timer & Enemy spawning
  state.waveTimer += dt;
  const bossAlive = state.enemies.some((e) => e.kind === "matriarch");
  if (state.waveMode === "timer") {
    // a boss wave that outlasts its timer turns the swarm frantic, so every fight ends
    if (spec.bossWave && bossAlive && !state.overtime && state.waveTimer >= state.waveDuration) state.overtime = true;
    stepTimerSpawns(state, dt, spec, bossAlive);
  } else if (!state.overtime && state.waveTimer >= state.waveDuration) {
    // grace cap reached: stop spawning, leftovers get faster; the wave still has to be cleared
    state.overtime = true;
    state.spawnQuota = state.spawnedThisWave;
  }
  if (state.waveMode === "clear" && spec.bossWave && !bossAlive) state.spawnQuota = state.spawnedThisWave;

  if (state.waveMode === "clear" && (!spec.bossWave || bossAlive) && state.spawnedThisWave < state.spawnQuota) {
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0 && state.enemies.length < spec.maxActive) {
      state.spawnTimer = spec.spawnIntervalSec;
      // a pack arrives together from one side of the dish
      const want = spec.packMin + Math.floor(rngStep(state) * (spec.packMax - spec.packMin + 1));
      const room = Math.min(spec.maxActive - state.enemies.length, state.spawnQuota - state.spawnedThisWave);
      const pack = Math.max(1, Math.min(want, room));
      const packAng = rngStep(state) * Math.PI * 2;
      // from wave 3 a pack splits and closes in from two sides
      const flankAng = packAng + Math.PI * (0.6 + rngStep(state) * 0.5);
      const entries = Object.entries(spec.weights) as [EnemyArchetype, number][];
      for (let k = 0; k < pack; k++) {
        let roll = rngStep(state);
        let chosen: EnemyArchetype = "mite";
        for (const [kind, w] of entries) {
          roll -= w;
          if (roll <= 0) {
            chosen = kind;
            break;
          }
        }
        const anchor = state.wave >= 3 && k % 2 === 1 ? flankAng : packAng;
        const spawnAng = anchor + (rngStep(state) - 0.5) * 0.7;
        const r = state.arenaRadius - 1.6 - rngStep(state) * 1.2;
        state.spawnedThisWave += 1;
        spawnEnemy(state, chosen, Math.cos(spawnAng) * r, Math.sin(spawnAng) * r);
      }
    }
  }

  // Step Enemies (State Machines + Cover Pillar Stun + Boss Mechanics)
  // overtime: every enemy clock and move runs x1.25
  const edt = state.overtime ? dt * OVERTIME_SPEED : dt;
  const waveSpeed = 1 + (state.wave - 1) * ENEMY_SPEED_PER_WAVE * (state.waveMode === "timer" ? 0.45 : 1);
  const waveDmg =
    state.waveMode === "timer"
      ? (1 + (state.wave - 1) * 0.1 + (state.wave - 1) ** 2 * 0.012) * (state.overtime ? 1 + Math.max(0, state.waveTimer - state.waveDuration) / 20 : 1)
      : 1 + (state.wave - 1) * ENEMY_DAMAGE_PER_WAVE;
  const hatchQueue: { x: number; z: number }[] = [];
  for (const e of state.enemies) {
    e.hitFlash = Math.max(0, e.hitFlash - edt);
    if (e.poisonStacks > 0) {
      e.poisonTickTimer -= edt;
      if (e.poisonTickTimer <= 0) {
        e.poisonTickTimer = 0.5;
        damageEnemy(state, e, e.poisonStacks * 3 + A.elemental * 0.3, e.x, e.z, true, false, "Venom");
      }
    }
    if (e.slowTimer && e.slowTimer > 0) e.slowTimer -= edt;
    const toPx = p.x - e.x;
    const toPz = p.z - e.z;
    const dist = Math.hypot(toPx, toPz) || 0.001;
    const dirAngle = Math.atan2(toPz, toPx);

    if (e.aiState === "STUNNED" || e.aiState === "OVERHEAT") {
      e.stateTimer -= edt;
      e.vx *= Math.pow(0.05, edt);
      e.vz *= Math.pow(0.05, edt);
      if (e.stateTimer <= 0) {
        e.aiState = "CHASE";
        e.stateTimer = e.kind === "matriarch" ? 2.2 : 1.5;
      }
    } else if (e.kind === "mite") {
      // chase, then a telegraphed lunge at close range: crouch 0.3 s, hop, recover
      e.stateTimer -= edt;
      if (e.aiState === "TELEGRAPH") {
        e.vx *= 0.8;
        e.vz *= 0.8;
        if (e.stateTimer <= 0) {
          e.aiState = "STRIKE";
          e.stateTimer = 0.28;
          e.vx = Math.cos(e.telegraphAngle) * 15;
          e.vz = Math.sin(e.telegraphAngle) * 15;
        }
      } else if (e.aiState === "STRIKE") {
        if (e.stateTimer <= 0) {
          e.aiState = "RECOVER";
          e.stateTimer = 0.45;
        }
      } else if (e.aiState === "RECOVER") {
        e.vx *= 0.86;
        e.vz *= 0.86;
        if (e.stateTimer <= 0) {
          e.aiState = "CHASE";
          e.stateTimer = 1.1;
        }
      } else {
        e.angle = dirAngle;
        e.vx += ((toPx / dist) * 6.4 - e.vx) * 5 * edt;
        e.vz += ((toPz / dist) * 6.4 - e.vz) * 5 * edt;
        if (dist < 4.2 && e.stateTimer <= 0) {
          e.aiState = "TELEGRAPH";
          e.stateTimer = 0.3;
          e.telegraphAngle = dirAngle;
          e.angle = dirAngle;
        }
      }
    } else if (e.kind === "scarab") {
      // Turns slowly so player can dash behind its frontal shield!
      const diff = normalizeAngle(dirAngle - e.angle);
      e.angle += clamp(diff, -1.65 * edt, 1.65 * edt);
      e.vx += (Math.cos(e.angle) * 3.8 - e.vx) * 4 * edt;
      e.vz += (Math.sin(e.angle) * 3.8 - e.vz) * 4 * edt;
    } else if (e.kind === "charger") {
      e.stateTimer -= edt;
      if (e.aiState === "CHASE") {
        e.angle = dirAngle;
        e.vx += ((toPx / dist) * 4.5 - e.vx) * 5 * edt;
        e.vz += ((toPz / dist) * 4.5 - e.vz) * 5 * edt;
        if (dist < 11.5 && e.stateTimer <= 0) {
          e.aiState = "TELEGRAPH";
          e.stateTimer = 0.65;
          e.telegraphAngle = dirAngle;
          e.vx *= 0.2;
          e.vz *= 0.2;
        }
      } else if (e.aiState === "TELEGRAPH") {
        e.vx *= 0.85;
        e.vz *= 0.85;
        e.angle = e.telegraphAngle;
        if (e.stateTimer <= 0) {
          e.aiState = "STRIKE";
          e.stateTimer = 0.58;
          e.vx = Math.cos(e.telegraphAngle) * 21.5;
          e.vz = Math.sin(e.telegraphAngle) * 21.5;
        }
      } else if (e.aiState === "STRIKE") {
        if (e.stateTimer <= 0) {
          e.aiState = "RECOVER";
          e.stateTimer = 0.7;
        }
      } else if (e.aiState === "RECOVER") {
        e.vx *= 0.88;
        e.vz *= 0.88;
        if (e.stateTimer <= 0) {
          e.aiState = "CHASE";
          e.stateTimer = 1.8;
        }
      }
    } else if (e.kind === "spitter") {
      e.angle = dirAngle;
      e.stateTimer -= edt;
      const desired = dist < 8.5 ? -3.2 : dist > 13 ? 4.0 : 0;
      e.vx += ((toPx / dist) * desired - e.vx) * 4 * edt;
      e.vz += ((toPz / dist) * desired - e.vz) * 4 * edt;
      if (e.stateTimer <= 0) {
        e.stateTimer = 2.1;
        // lead the shot: aim where the fly will be, so standing still and
        // running in a straight line both get punished
        const flight = dist / 11.5;
        const tx = p.x + p.vx * flight * 0.8;
        const tz = p.z + p.vz * flight * 0.8;
        const aim = Math.atan2(tz - e.z, tx - e.x);
        const spread = state.wave >= 3 ? [-0.24, 0, 0.24] : [0];
        for (const off of spread) {
          state.projectiles.push({
            id: nextEntityId++,
            fromPlayer: false,
            kind: "enemy_orb",
            x: e.x,
            y: 1.0,
            z: e.z,
            vx: Math.cos(aim + off) * 11.5,
            vy: 0,
            vz: Math.sin(aim + off) * 11.5,
            damage: Math.round(14 * waveDmg),
            radius: 0.44,
            life: 2.5,
            maxLife: 2.5,
            pierce: 0,
            armorPierce: false,
            crit: false,
          });
        }
      }
    } else if (e.kind === "swarmling") {
      // fast, fragile, wobbly: comes straight at you
      const wob = Math.sin(state.timeSec * 9 + (e.phase ?? 0)) * 0.6;
      const ang = dirAngle + wob * 0.5;
      e.angle = ang;
      e.vx += (Math.cos(ang) * 8.2 - e.vx) * 6 * edt;
      e.vz += (Math.sin(ang) * 8.2 - e.vz) * 6 * edt;
    } else if (e.kind === "brood") {
      // slow mother: keeps some distance and keeps hatching swarmlings
      e.angle = dirAngle;
      const desired = dist < 7 ? -1.6 : dist > 10 ? 2.2 : 0.4;
      e.vx += ((toPx / dist) * desired - e.vx) * 2 * edt;
      e.vz += ((toPz / dist) * desired - e.vz) * 2 * edt;
      e.hatchTimer = (e.hatchTimer ?? 3) - edt;
      if (e.hatchTimer <= 0) {
        e.hatchTimer = 3.6;
        if (state.enemies.length < 120) {
          for (let k = 0; k < 2; k++) {
            const a = rngStep(state) * Math.PI * 2;
            hatchQueue.push({ x: e.x + Math.cos(a) * (e.radius + 0.6), z: e.z + Math.sin(a) * (e.radius + 0.6) });
          }
        }
      }
    } else if (e.kind === "burrower") {
      // CHASE -> TELEGRAPH (underground, travels under you) -> STRIKE (ground cracks at the spot) -> RECOVER (exposed)
      e.stateTimer -= edt;
      if (e.aiState === "CHASE") {
        e.angle = dirAngle;
        e.vx += ((toPx / dist) * 3.6 - e.vx) * 4 * edt;
        e.vz += ((toPz / dist) * 3.6 - e.vz) * 4 * edt;
        if (e.stateTimer <= 0 && dist < 16) {
          e.aiState = "TELEGRAPH";
          e.stateTimer = 1.4;
          state.events.push({ type: "BURROW", x: e.x, z: e.z });
        }
      } else if (e.aiState === "TELEGRAPH") {
        // underground: home in fast on where the fly is
        e.vx += ((toPx / dist) * 9 - e.vx) * 5 * edt;
        e.vz += ((toPz / dist) * 9 - e.vz) * 5 * edt;
        if (e.stateTimer <= 0 || dist < 1.2) {
          e.aiState = "STRIKE";
          e.stateTimer = 0.75;
          e.telegraphTargetX = e.x;
          e.telegraphTargetZ = e.z;
          e.vx = 0;
          e.vz = 0;
        }
      } else if (e.aiState === "STRIKE") {
        e.vx = 0;
        e.vz = 0;
        if (e.stateTimer <= 0) {
          e.aiState = "RECOVER";
          e.stateTimer = 2.2;
          state.events.push({ type: "SURFACE", x: e.x, z: e.z });
          state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.15);
          if (Math.hypot(p.x - e.x, p.z - e.z) < 1.9) damagePlayer(state, Math.round(13 * waveDmg), "Burrower");
        }
      } else {
        e.vx *= 0.9;
        e.vz *= 0.9;
        if (e.stateTimer <= 0) {
          e.aiState = "CHASE";
          e.stateTimer = 2.5;
        }
      }
    } else if (e.kind === "sniper") {
      // keeps far away; shows a red sight line for 1 s, then one fast shot
      e.stateTimer -= edt;
      if (e.aiState === "TELEGRAPH") {
        e.vx *= 0.8;
        e.vz *= 0.8;
        // the aim tracks you until the last 0.3 s, then locks
        if (e.stateTimer > 0.3) e.telegraphAngle = dirAngle;
        e.angle = e.telegraphAngle;
        if (e.stateTimer <= 0) {
          e.aiState = "CHASE";
          e.stateTimer = 2.6 + rngStep(state) * 0.8;
          state.projectiles.push({
            id: nextEntityId++, fromPlayer: false, kind: "enemy_orb",
            x: e.x + Math.cos(e.telegraphAngle) * 0.9, y: 1.0, z: e.z + Math.sin(e.telegraphAngle) * 0.9,
            vx: Math.cos(e.telegraphAngle) * 26, vy: 0, vz: Math.sin(e.telegraphAngle) * 26,
            damage: Math.round(16 * waveDmg), radius: 0.32, life: 1.6, maxLife: 1.6, pierce: 0, armorPierce: false, crit: false,
          });
        }
      } else {
        e.angle = dirAngle;
        const desired = dist < 12 ? -4.2 : dist > 17 ? 3.6 : 0;
        e.vx += ((toPx / dist) * desired - e.vx) * 3 * edt;
        e.vz += ((toPz / dist) * desired - e.vz) * 3 * edt;
        if (e.stateTimer <= 0 && dist < 24) {
          e.aiState = "TELEGRAPH";
          e.stateTimer = 1.0;
          e.telegraphAngle = dirAngle;
          state.events.push({ type: "AIM", x: e.x, z: e.z });
        }
      }
    } else if (e.kind === "matriarch") {
      // Multi-phase Boss AI: Stalk -> Sweeping Dual Laser -> Mortar Salvo -> Overheat Punish Window
      if (e.hp < e.maxHp * 0.5 && e.bossPhase === 1) {
        e.bossPhase = 2;
        state.events.push({ type: "BOSS_PHASE", x: e.x, z: e.z });
      }
      e.stateTimer -= edt;
      if (e.aiState === "CHASE") {
        e.angle = dirAngle;
        e.vx += ((toPx / dist) * (e.bossPhase === 2 ? 4.4 : 3.2) - e.vx) * 3 * edt;
        e.vz += ((toPz / dist) * (e.bossPhase === 2 ? 4.4 : 3.2) - e.vz) * 3 * edt;
        if (e.stateTimer <= 0) {
          e.aiState = "TELEGRAPH";
          e.stateTimer = 0.85;
          e.telegraphAngle = dirAngle;
          e.telegraphTargetX = p.x;
          e.telegraphTargetZ = p.z;
          e.vx *= 0.2;
          e.vz *= 0.2;
        }
      } else if (e.aiState === "TELEGRAPH") {
        e.vx *= 0.85;
        e.vz *= 0.85;
        if (e.stateTimer <= 0) {
          e.aiState = "STRIKE";
          e.attackIndex = (e.attackIndex + 1) % 3;
          e.stateTimer = e.attackIndex === 0 ? 2.4 : 1.1;
          if (e.attackIndex === 1) {
            // Radial burst of plasma orbs
            const count = e.bossPhase === 2 ? 14 : 10;
            for (let k = 0; k < count; k++) {
              const a = e.telegraphAngle + (k * Math.PI * 2) / count;
              state.projectiles.push({
                id: nextEntityId++,
                fromPlayer: false,
                kind: "enemy_orb",
                x: e.x + Math.cos(a) * 2.2,
                y: 1.1,
                z: e.z + Math.sin(a) * 2.2,
                vx: Math.cos(a) * 10.5,
                vy: 0,
                vz: Math.sin(a) * 10.5,
                damage: 16,
                radius: 0.48,
                life: 2.8,
                maxLife: 2.8,
                pierce: 0,
                armorPierce: false,
                crit: false,
              });
            }
          } else if (e.attackIndex === 2) {
            // Acid mortar volley aimed around player
            for (let m = 0; m < (e.bossPhase === 2 ? 4 : 3); m++) {
              const tx = p.x + (rngStep(state) - 0.5) * 6;
              const tz = p.z + (rngStep(state) - 0.5) * 6;
              state.acidPools.push({
                id: nextEntityId++,
                fromPlayer: false,
                x: clamp(tx, -15, 15),
                z: clamp(tz, -15, 15),
                radius: 2.6,
                dps: 18,
                life: 4.5,
                maxLife: 4.5,
              });
            }
            state.events.push({ type: "ACID_BURST", x: p.x, z: p.z });
          }
        }
      } else if (e.aiState === "STRIKE") {
        if (e.attackIndex === 0) {
          // Rotating dual sweeping beam
          const sweepSpeed = e.bossPhase === 2 ? 1.15 : 0.85;
          e.telegraphAngle += sweepSpeed * edt;
          e.angle = e.telegraphAngle;
          // Check player distance to both beam lines
          for (const offset of [0, Math.PI]) {
            const ba = e.telegraphAngle + offset;
            const bx = Math.cos(ba);
            const bz = Math.sin(ba);
            const proj = (p.x - e.x) * bx + (p.z - e.z) * bz;
            if (proj > 0 && proj < 22) {
              const perp = Math.abs((p.x - e.x) * -bz + (p.z - e.z) * bx);
              if (perp < 0.95) {
                damagePlayer(state, 18, "Matriarch Sweeping Beam");
              }
            }
          }
        }
        if (e.stateTimer <= 0) {
          // After every 3rd strike cycle, Matriarch enters glowing OVERHEAT punish window!
          if (e.attackIndex === 0) {
            e.aiState = "OVERHEAT";
            e.stateTimer = 3.2;
          } else {
            e.aiState = "CHASE";
            e.stateTimer = 1.6;
          }
        }
      }
    }

    // Apply velocity & collisions (later waves move faster)
    const slowMult = e.slowTimer && e.slowTimer > 0 ? 0.5 : 1;
    e.x += e.vx * edt * waveSpeed * slowMult;
    e.z += e.vz * edt * waveSpeed * slowMult;

    {
      const c = clampToArena(state, e.x, e.z, e.radius);
      e.x = c.x;
      e.z = c.z;
      // square arena has no pillars: a charging beetle that hits the wall is the one that gets stunned
      if (c.hit && state.arena === "square" && e.kind === "charger" && e.aiState === "STRIKE") {
        e.aiState = "STUNNED";
        e.stateTimer = 2.2;
        e.vx = -e.vx * 0.2;
        e.vz = -e.vz * 0.2;
        state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.2);
        state.events.push({ type: "PILLAR_SLAM", x: e.x, z: e.z });
      }
    }

    // Pillar collision -> CHARGER slam triggers 2.2s STUN + double damage vulnerability!
    for (const pil of state.pillars) {
      const dx = e.x - pil.x;
      const dz = e.z - pil.z;
      const d = Math.hypot(dx, dz) || 0.001;
      const minSep = pil.radius + e.radius;
      if (d < minSep) {
        e.x = pil.x + (dx / d) * minSep;
        e.z = pil.z + (dz / d) * minSep;
        if (e.kind === "charger" && e.aiState === "STRIKE") {
          e.aiState = "STUNNED";
          e.stateTimer = 2.2;
          e.vx = (dx / d) * 3.5;
          e.vz = (dz / d) * 3.5;
          state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.35);
          state.events.push({ type: "PILLAR_SLAM", x: e.x, z: e.z });
        }
      }
    }

    // Contact damage with player
    if (!untargetable(e) && Math.hypot(e.x - p.x, e.z - p.z) < e.radius + 0.72) {
      const base = e.kind === "matriarch" ? 22 : e.kind === "charger" ? 14 : e.kind === "scarab" || e.kind === "brood" ? 10 : e.kind === "swarmling" ? 4 : 7;
      const contact = Math.round(base * (e.kind === "matriarch" ? 1 : waveDmg));
      damagePlayer(state, e.elite ? Math.round(contact * 1.3) : contact, e.elite ? `Elite ${e.kind}` : e.kind);
    }
  }

  for (const h of hatchQueue) spawnEnemy(state, "swarmling", h.x, h.z);

  // timer mode: bugs shove each other apart instead of stacking into one blob
  if (state.waveMode === "timer") separateEnemies(state);

  // Overtime safety valve: leftovers wither so no wave can hang forever
  if (state.waveMode === "clear" && state.overtime && state.waveTimer >= state.waveDuration + OVERTIME_WITHER_AFTER_SEC && state.tick % 6 === 0) {
    for (const e of state.enemies) {
      if (e.hp > 0) e.hp -= e.maxHp * OVERTIME_WITHER_RATE * (6 * dt);
    }
  }

  // Prune dead enemies
  state.enemies = state.enemies.filter((e) => e.hp > 0);

  // Step Projectiles
  for (const b of state.projectiles) {
    b.life -= dt;
    if (b.kind === "homing" && b.fromPlayer && state.enemies.length > 0) {
      let target = state.enemies[0];
      let best = 999;
      for (const e of state.enemies) {
        const d = Math.hypot(e.x - b.x, e.z - b.z);
        if (d < best) {
          best = d;
          target = e;
        }
      }
      const ang = Math.atan2(target.z - b.z, target.x - b.x);
      b.vx += (Math.cos(ang) * 24 - b.vx) * 8 * dt;
      b.vz += (Math.sin(ang) * 24 - b.vz) * 8 * dt;
    } else if (b.kind === "acid_lob") {
      b.vy -= 16 * dt;
    }

    b.x += b.vx * dt;
    b.y = Math.max(0.1, b.y + b.vy * dt);
    b.z += b.vz * dt;

    // Arena wall
    if (outsideArena(state, b.x, b.z)) {
      b.life = 0;
      continue;
    }

    // Cover pillars block flat projectiles (but lobbed acid arcs over!)
    if (b.kind !== "acid_lob") {
      let blocked = false;
      for (const pil of state.pillars) {
        if (Math.hypot(b.x - pil.x, b.z - pil.z) < pil.radius + b.radius) {
          blocked = true;
          break;
        }
      }
      if (blocked) {
        b.life = 0;
        continue;
      }
    } else if (b.y <= 0.15) {
      // Acid mortar splash on ground
      state.acidPools.push({
        id: nextEntityId++,
        fromPlayer: true,
        x: b.x,
        z: b.z,
        radius: 2.9,
        dps: b.damage * 0.9,
        life: 3.8,
        maxLife: 3.8,
      });
      state.events.push({ type: "ACID_BURST", x: b.x, z: b.z });
      b.life = 0;
      continue;
    }

    if (b.fromPlayer) {
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        if (b.hitIds && b.hitIds.includes(e.id)) continue;
        if (untargetable(e)) continue;
        if (Math.hypot(e.x - b.x, e.z - b.z) < e.radius + b.radius) {
          (b.hitIds ??= []).push(e.id);
          damageEnemy(state, e, b.damage, b.x - b.vx * 0.05, b.z - b.vz * 0.05, b.armorPierce, b.crit, PROJECTILE_SOURCE[b.kind] ?? "Other", true);
          if (E.split && b.kind === "stinger" && !b.split && rngStep(state) < 0.12 * E.split) {
            const ang = Math.atan2(b.vz, b.vx);
            for (const off of [-0.5, 0.5]) {
              state.projectiles.push({
                id: nextEntityId++, fromPlayer: true, kind: "stinger", x: b.x, y: 1, z: b.z,
                vx: Math.cos(ang + off) * 30, vy: 0, vz: Math.sin(ang + off) * 30,
                damage: b.damage * 0.6, radius: 0.24, life: 0.5, maxLife: 0.5, pierce: 0, armorPierce: false, crit: false,
                hitIds: [e.id], split: true,
              });
            }
          }
          if (b.pierce > 0) {
            b.pierce -= 1;
          } else {
            b.life = 0;
            break;
          }
        }
      }
    } else {
      const distP = Math.hypot(p.x - b.x, p.z - b.z);
      if (distP < 0.78 + b.radius) {
        if (p.dashTimer > 0 && !b.grazed) {
          // Successful Dash Graze!
          b.grazed = true;
          state.grazes += 1;
          state.events.push({ type: "GRAZE", x: p.x, z: p.z });
          bumpCombo(state, p.x, p.z);
          fireNandEvent(state, "GRAZE", p.x, p.z);
        } else if (p.dashTimer <= 0) {
          damagePlayer(state, b.damage, "Enemy Projectile");
          b.life = 0;
        }
      }
    }
  }
  state.projectiles = state.projectiles.filter((b) => b.life > 0);

  // Step Acid Pools
  for (const pool of state.acidPools) {
    pool.life -= dt;
    if (state.tick % 10 === 0) {
      if (pool.fromPlayer) {
        for (const e of state.enemies) {
          if (Math.hypot(e.x - pool.x, e.z - pool.z) < pool.radius + e.radius) {
            damageEnemy(state, e, pool.dps * (10 / 60), pool.x, pool.z, true, false, "Acid pool");
          }
        }
      } else {
        if (Math.hypot(p.x - pool.x, p.z - pool.z) < pool.radius) {
          damagePlayer(state, pool.dps * 0.45, "Acid Pool");
        }
      }
    }
  }
  state.acidPools = state.acidPools.filter((pool) => pool.life > 0);

  // Step Lightning Arcs
  for (const arc of state.arcs) arc.life -= dt;
  state.arcs = state.arcs.filter((a) => a.life > 0);

  // Step Sugar Drops + Magnetic pickup
  for (const s of state.sugars) {
    s.vx *= Math.pow(0.08, dt);
    s.vz *= Math.pow(0.08, dt);
    const dx = p.x - s.x;
    const dz = p.z - s.z;
    const d = Math.hypot(dx, dz) || 0.001;
    if (d < stats.pickupRadius || s.magnetized) {
      s.magnetized = true;
      const pull = 22;
      s.vx = (dx / d) * pull;
      s.vz = (dz / d) * pull;
    }
    s.x += s.vx * dt;
    s.z += s.vz * dt;
    if (d < 1.1) {
      if (s.kind === "fruit") {
        p.hp = Math.min(p.maxHp, p.hp + FRUIT_HEAL);
        state.events.push({ type: "HEAL", x: p.x, z: p.z, intensity: FRUIT_HEAL });
      } else if (s.kind === "crate") {
        state.cratesPending += 1;
        state.events.push({ type: "CRATE", x: p.x, z: p.z });
      } else {
        state.sugar += s.value;
        state.events.push({ type: "SUGAR", x: s.x, z: s.z });
        fireNandEvent(state, "SUGAR_PICKUP", p.x, p.z);
        if (E.static && state.timeSec - state.lastZapTime > 0.25) {
          state.lastZapTime = state.timeSec;
          executeChainLightning(state, p.x, p.z, (6 + A.elemental) * E.static, 1, "#bfe9ff");
          state.events.push({ type: "ZAP", x: p.x, z: p.z });
        }
      }
      s.value = 0;
    }
  }
  state.sugars = state.sugars.filter((s) => s.value > 0);

  // Wave Clear Check
  // V2: the wave ends the moment its quota is spent and the dish is empty
  // (a boss wave: the boss is down and the dish is empty) — no more waiting out a timer.
  const bossDown = !spec.bossWave || !state.enemies.some((e) => e.kind === "matriarch");
  let cleared: boolean;
  if (state.waveMode === "timer") {
    // Brotato: the wave ends when its timer runs out (a boss wave: when the boss dies);
    // whatever is still alive simply pops
    cleared = spec.bossWave ? bossDown : state.waveTimer >= state.waveDuration;
    if (cleared) {
      state.events.push({ type: "WAVE_END", x: p.x, z: p.z, intensity: state.enemies.length });
      state.pendingSpawns = [];
    }
  } else {
    const quotaSpent = state.spawnedThisWave >= state.spawnQuota;
    cleared = quotaSpent && bossDown && state.enemies.length === 0;
  }

  if (cleared) {
    state.waveResults.push({
      wave: state.wave,
      kills: state.kills - state.killsAtWaveStart,
      timeSec: Math.round(state.waveTimer * 10) / 10,
      bestCombo: state.waveBestCombo,
      overtime: state.overtime,
    });
    // Vacuum all remaining emerald sugar (crates on the floor still count; fruit spoils)
    for (const s of state.sugars) {
      if (s.kind === "crate") state.cratesPending += 1;
      else if (s.kind !== "fruit") state.sugar += s.value;
    }
    state.sugars = [];
    state.enemies = [];
    state.projectiles = [];
    state.acidPools = [];

    const finalWave = state.waveMode === "timer" ? getTimerTuning(state.wave).boss === "final" : spec.bossWave;
    if (finalWave && !state.endless) {
      state.phase = "VICTORY";
    } else {
      state.phase = "WORKSHOP";
      state.nandRerollsLeft = 2;
      state.sugarRerollCost = 6;
      if (state.waveMode === "timer") endOfTimerWave(state);
      rollShop(state, false);
    }
    if (state.waveMode === "timer") {
      bankLevelUps(state);
      // banked level-ups are drafted one after another before the workshop opens
      if (state.phase === "WORKSHOP" && state.levelUpsBanked > 0) {
        state.levelUpsBanked -= 1;
        state.pendingDraft = rollDraft(state);
      }
      return;
    }
    // a milestone reached on the clearing kill rolls over; the workshop is this wave's choice
    while (state.nextDraftKills <= state.kills) state.nextDraftKills += DRAFT_EVERY_KILLS;
    return;
  }

  if (state.waveMode === "timer") {
    bankLevelUps(state);
    return;
  }

  // every DRAFT_EVERY_KILLS kills: pause for a three-card draft
  if (state.phase === "COMBAT" && !state.pendingDraft && state.kills >= state.nextDraftKills) {
    while (state.nextDraftKills <= state.kills) state.nextDraftKills += DRAFT_EVERY_KILLS;
    state.pendingDraft = rollDraft(state);
  }
}
