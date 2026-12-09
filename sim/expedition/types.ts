export type Rarity = "common" | "rare" | "epic" | "ref";

export type PartCategory = "weapon" | "organ" | "armor";

export type TriggerEvent =
  | "DASH_END"
  | "GRAZE"
  | "KILL"
  | "SUGAR_PICKUP"
  | "PROXIMITY_THREAT"
  | "LOW_HP"
  | "SHIELD_HIT";

export type TriggerAction =
  | "CHAIN_LIGHTNING"
  | "NANO_SHIELD"
  | "ACID_NOVA"
  | "HOMING_STINGERS"
  | "GRAZE_COUNTER_SURGE"
  | "OVERCLOCK_PULSE"
  | "THERMAL_VENT"
  | "MICRO_REPAIR";

export interface PartDef {
  id: string;
  nameZh: string;
  nameEn: string;
  category: PartCategory;
  rarity: Rarity;
  costSugar: number;
  width: number;
  height: number;
  descZh: string;
  descEn: string;
  /** Visual geometry archetype bolted onto the 3D fly rig */
  meshKind:
    | "stinger"
    | "saw_wing"
    | "arc_coil"
    | "acid_mortar"
    | "carapace"
    | "compound_eye"
    | "thruster"
    | "capacitor";
  stats: {
    damage?: number;
    fireRate?: number; // shots/sec
    hp?: number;
    speed?: number;
    critChance?: number;
    dashCdMult?: number;
    armorPierce?: number;
    orbitSaw?: boolean;
  };
  /** which damage attribute adds to this weapon, and how much per point */
  dmgType?: "melee" | "ranged" | "elemental" | "engineering";
  scale?: number;
  /** melee weapons: a swing (arc) or a thrust (line) */
  melee?: { mode: "swing" | "thrust"; range: number; arc?: number; width?: number };
  /** engineering weapons build things instead of shooting */
  builds?: "turret" | "mine" | "drone";
}

export interface PlacedPart {
  uid: string;
  partId: string;
  gx: number; // 0..4 on 5x5 grid (core sits at 2,2)
  gy: number; // 0..4
  rot: 0 | 1; // 0 = horizontal, 1 = vertical
  /** weapons only: I..IV; two of the same weapon and tier combine into the next tier */
  tier?: number;
}

export interface NandChipDef {
  id: string;
  nameZh: string;
  nameEn: string;
  rarity: Rarity;
  gates: number;
  depth: number;
  costSugar: number;
  event: TriggerEvent;
  action: TriggerAction;
  cooldownSec: number;
  power: number;
  refAuthor?: string;
  royaltyBps?: number; // e.g. 1500 = 15%
  descZh: string;
  descEn: string;
}

/** Fourteen Brotato-style attributes. All start at 0; characters, items and level-ups add to them. */
export type StatKey =
  | "maxHp"
  | "regen"
  | "lifesteal"
  | "damage"
  | "attackSpeed"
  | "crit"
  | "range"
  | "armor"
  | "dodge"
  | "speed"
  | "luck"
  | "harvest"
  | "logic"
  | "pickup"
  | "melee"
  | "ranged"
  | "elemental"
  | "engineering";
export type Attrs = Record<StatKey, number>;

export interface ItemDef {
  id: string;
  nameZh: string;
  nameEn: string;
  tier: 1 | 2 | 3 | 4;
  /** base price; the shop adds a wave markup */
  price: number;
  mods: Partial<Attrs>;
  /** at most this many copies (unique items: 1) */
  maxStack?: number;
  /** a special behaviour beyond stats (see engine ITEM EFFECTS) */
  effect?: string;
  descZh?: string;
  descEn?: string;
}

/** Things the fly builds: yeast turrets, egg mines, drone flies. */
export interface Structure {
  id: number;
  kind: "turret" | "mine" | "drone";
  x: number;
  z: number;
  timer: number;
  angle: number;
  /** damage per shot / blast (already scaled) */
  damage: number;
  /** weapon uid that built it ("" for item-made ones) */
  owner: string;
}

export interface CharacterDef {
  id: string;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
  mods: Partial<Attrs>;
  startWeapons: string[];
  startParts: string[];
  startChips: string[];
  /** the rule that makes this character play differently */
  rules: {
    maxWeapons?: number;
    gateBudget?: number;
    weaponDamageMult?: number;
    dashCdMult?: number;
    pierceBonus?: number;
    /** per damage type multipliers */
    typeMult?: Partial<Record<"melee" | "ranged" | "elemental" | "engineering", number>>;
    /** shop prices x this */
    shopDiscount?: number;
    /** % damage per weapon owned (can be negative) */
    damagePerWeapon?: number;
    startSugar?: number;
  };
}

export type ShopOffer =
  | { kind: "part"; uid: string; def: PartDef; sold: boolean; price?: number; tier?: number; locked?: boolean }
  | { kind: "chip"; uid: string; def: NandChipDef; sold: boolean; price?: number; locked?: boolean }
  | { kind: "item"; uid: string; def: ItemDef; sold: boolean; price: number; locked?: boolean };

export type EnemyArchetype =
  | "mite"
  | "charger"
  | "scarab"
  | "spitter"
  | "swarmling"
  | "brood"
  | "burrower"
  | "sniper"
  | "matriarch";

export type EnemyAIState =
  | "CHASE"
  | "TELEGRAPH"
  | "STRIKE"
  | "STUNNED"
  | "OVERHEAT"
  | "RECOVER";

export interface CoverPillar {
  id: string;
  x: number;
  z: number;
  radius: number;
  height: number;
  hp: number;
  maxHp: number;
}

export interface EnemyEntity {
  id: number;
  kind: EnemyArchetype;
  x: number;
  z: number;
  vx: number;
  vz: number;
  angle: number;
  radius: number;
  hp: number;
  maxHp: number;
  aiState: EnemyAIState;
  stateTimer: number;
  hitFlash: number;
  poisonStacks: number;
  poisonTickTimer: number;
  /** Front directional shield arc (radians half-angle) for scarab */
  shieldHalfAngle: number;
  /** blocked hits soaked by the frontal shield; it cracks at SHIELD_BREAK_HITS */
  shieldStress?: number;
  /** Boss specific phase & attack tracking */
  bossPhase: number;
  attackIndex: number;
  telegraphAngle: number;
  telegraphTargetX: number;
  telegraphTargetZ: number;
  /** elite variant: tougher, bigger, hits harder, drops more sugar */
  elite?: boolean;
  /** a smaller MATRIARCH that ends a mid-run wave */
  miniBoss?: boolean;
  /** brood: seconds until the next hatch */
  hatchTimer?: number;
  /** a per-bug random phase from rngState (wobble), never from the entity id */
  phase?: number;
  /** frost: moves at half speed while > 0 */
  slowTimer?: number;
}

/** Per-run combat statistics for the end-of-run report (sim-owned, deterministic). */
export interface RunStats {
  /** damage dealt, keyed by weapon / chip source label */
  damageBySource: Record<string, number>;
  shotsFired: number;
  hitsTaken: number;
  damageTaken: number;
  elitesKilled: number;
  dashes: number;
  crits: number;
}

export interface ProjectileEntity {
  id: number;
  fromPlayer: boolean;
  kind: "stinger" | "homing" | "acid_lob" | "enemy_orb" | "arc_bolt";
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  radius: number;
  life: number;
  maxLife: number;
  pierce: number;
  armorPierce: boolean;
  crit: boolean;
  grazed?: boolean;
  /** a split-needle child (does not split again) */
  split?: boolean;
  /** enemies a piercing shot already hit (it may not hit the same one twice) */
  hitIds?: number[];
}

export interface AcidPool {
  id: number;
  fromPlayer: boolean;
  x: number;
  z: number;
  radius: number;
  dps: number;
  life: number;
  maxLife: number;
}

export interface SugarDrop {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  value: number;
  magnetized: boolean;
  /** sugar (default), fruit (heals), crate (a free item at the end of the wave) */
  kind?: "sugar" | "fruit" | "crate";
}

export interface LightningArc {
  id: number;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  life: number;
  color: string;
}

export interface SimEventFX {
  type:
    | "HIT"
    | "CRIT"
    | "SHIELD_BLOCK"
    | "KILL"
    | "DASH"
    | "GRAZE"
    | "PILLAR_SLAM"
    | "CHIP_FIRE"
    | "OVERCLOCK"
    | "BOSS_PHASE"
    | "SUGAR"
    | "PLAYER_HIT"
    | "ACID_BURST"
    | "COMBO"
    | "UPGRADE"
    | "SYNERGY"
    | "OVERCLOCK_LOCKED"
    | "LEVEL_UP"
    | "DODGE"
    | "HEAL"
    | "CRATE"
    | "BURROW"
    | "SURFACE"
    | "FIRE"
    | "SWING"
    | "EXPLOSION"
    | "TURRET"
    | "BRAIN_ESCAPE"
    | "ZAP"
    | "AIM"
    | "WAVE_END";
  x: number;
  z: number;
  intensity?: number;
  slotIndex?: number;
  label?: string;
  /** swings / thrusts: facing (radians) */
  angle?: number;
}

export interface PlayerState {
  x: number;
  z: number;
  vx: number;
  vz: number;
  aimAngle: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  dashTimer: number; // > 0 while dashing
  dashCooldown: number;
  dashMaxCooldown: number;
  dashDirX: number;
  dashDirZ: number;
  invulnTimer: number;
  overclockCharge: number; // 0..100
  overclockTimer: number; // > 0 while active
  hitFlash: number;
  fireCooldowns: Record<string, number>;
  /** per-weapon aim angle (auto-aim gives each weapon its own target) */
  weaponAim?: Record<string, number>;
  sawAngle: number;
  wingPhase: number;
}

export interface ChipRuntime {
  chipId: string;
  cooldown: number;
  lastFireTime: number;
  fireCount: number;
  /** mid-wave chip upgrades taken: power x1.25 and cooldown x0.85 per level */
  level?: number;
  /**
   * Buffer stages wired onto this slot's output path. Each stage is two real
   * NAND gates (an inverter pair) in the compiled netlist, so upgrades are paid
   * for in TapeOut bytes and BEM. Kept in step by the engine (syncBrainStages).
   */
  stages?: number;
  /** 48-sample binary ring buffer for HUD oscilloscope waveform */
  wave: Uint8Array;
}

/** One card in the mid-wave three-pick draft. */
export type UpgradeCard =
  | { kind: "chip"; chipId: string; gates: number }
  | { kind: "organ"; organ: "speed" | "dash" | "hp"; gates: number }
  | { kind: "synergy"; gates: number }
  | { kind: "stat"; stat: StatKey; amount: number; tier: number; gates: number };

/** Permanent run modifiers bought with draft picks. */
export interface RunUpgrades {
  speedMult: number;
  dashCdMult: number;
  hpBonus: number;
  /** circuit synergy owned: a chip firing within SYNERGY_WINDOW_SEC of another chip hits x1.4 */
  synergy: boolean;
  /** draft stages not tied to one chip (organ mods, synergy); hosted on slot 0's path */
  busStages: number;
  picks: number;
  skips: number;
}

/** What one cleared wave looked like (for the workshop banner and the run report). */
export interface WaveResult {
  wave: number;
  kills: number;
  timeSec: number;
  bestCombo: number;
  /** the grace cap ran out and the leftovers had to be cleared at x1.25 speed */
  overtime: boolean;
}



export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  fire: boolean;
  dashQueued: boolean;
  overclockQueued: boolean;
  aimX: number; // world space X
  aimZ: number; // world space Z
  aiAutopilot: boolean;
  /** Brotato-style: every weapon picks the nearest enemy in its own range and fires by itself */
  autoAim?: boolean;
  /** the selected NAND brain flies the fly (state.pilot.netlist decides, gate by gate) */
  brainPilot?: boolean;
}

export interface PilotState {
  /** which brain (pilot.ts id, or "code:p1.…" for a pasted brain code); "" = none chosen */
  brainId: string;
  /** the netlist that flies, in TapeOut signal numbering (12 in, 3 out) */
  netlist: { version: string; nIn: number; nOut: number; gates: [number, number][] } | null;
  /** previous behaviour fed back as input bits 10-11 (0 approach · 1 avoid · 2 explore · 3 freeze) */
  prev: number;
  /** the last decision: input word, output word (behaviour | giant fibre << 2) */
  word: number;
  out: number;
  /** every signal of the last evaluation (inputs + one per gate), for the live circuit view */
  trace: number[];
  /** decisions made, ticks flown per behaviour, giant-fibre escapes fired */
  decisions: number;
  behaviorTicks: [number, number, number, number];
  escapes: number;
  /** ticks the brain held the controls this run */
  ticks: number;
  /** true on a tick the brain flew (the renderer tags the fly) */
  flying: boolean;
}

export type RunPhase = "COMBAT" | "WORKSHOP" | "VICTORY" | "DEFEAT";

export interface CompiledBrainReport {
  gates: number;
  depth: number;
  nIn: number;
  nOut: number;
  /** Proof-of-Design cost (A × max(d,1)³ + per-part area); lower is a leaner circuit. */
  podCost: number;
  /** true when podCost is at or below the lightweight cap (earns the overclock premium) */
  overclockBonus: boolean;
  bytesLength: number;
  hexBytes: string;
  /** real SHA-256 of the encoded netlist bytes */
  sha256: string;
  /** input words actually evaluated bit-for-bit */
  checkedStates: number;
  /** total input words the interface admits (2^nIn) */
  checkedTotal: number;
  /** set when the netlist disagreed with the reference rule (never for shipped builds) */
  mismatch: { word: number; output: number; expected: number } | null;
  bemCost: number;
  /** NAND gates added by mid-wave upgrade buffer stages (included in `gates`) */
  stageGates: number;
  /** BEM those upgrade gates cost (included in `bemCost`) */
  stageBem: number;
  refRoyalties: { chipName: string; author: string; bps: number }[];
}

export interface ExpeditionState {
  seed: number;
  /** combat statistics for the end-of-run report */
  stats: RunStats;
  /** deterministic combat RNG state (mulberry32 step); advances only inside stepExpedition */
  rngState: number;
  tick: number;
  timeSec: number;
  phase: RunPhase;
  wave: number;
  maxWaves: number;
  endless: boolean;
  /** True when the workshop was opened to retry the current wave after a defeat (startNextWave must not advance). */
  retryPending?: boolean;
  /** Brain-pilot switch as the run last saw it; logged as an action so replay knows. */
  brainPilotOn?: boolean;
  waveTimer: number;
  waveDuration: number;
  spawnTimer: number;
  arenaRadius: number;
  sugar: number;
  nandBalance: number;
  /** NAND this run started with. A replay has to reopen with the same figure or
      the two runs diverge on what the player can afford. */
  startingNand: number;
  nandSpentRun: number;
  nandRerollsLeft: number;
  sugarRerollCost: number;
  kills: number;
  grazes: number;
  hitstopTimer: number;
  cameraTrauma: number;
  player: PlayerState;
  chassis: PlacedPart[];
  chips: ChipRuntime[];
  shop: ShopOffer[];
  pillars: CoverPillar[];
  enemies: EnemyEntity[];
  projectiles: ProjectileEntity[];
  acidPools: AcidPool[];
  sugars: SugarDrop[];
  arcs: LightningArc[];
  events: SimEventFX[];
  lastDamageSource: string;

  // ---- V2: clear-the-wave ----
  /** enemies this wave may still spawn in total (boss excluded) */
  spawnQuota: number;
  spawnedThisWave: number;
  /** the grace cap ran out: no more spawns, leftovers move and attack x1.25 */
  overtime: boolean;
  killsAtWaveStart: number;
  waveResults: WaveResult[];

  // ---- V2: combo ----
  combo: number;
  comboTimer: number;
  bestCombo: number;
  waveBestCombo: number;

  // ---- V2: mid-wave draft ----
  /** three cards waiting for a pick; the sim does not advance while set (unless AI) */
  pendingDraft: UpgradeCard[] | null;
  nextDraftKills: number;
  upgrades: RunUpgrades;
  /** sim time of the most recent chip fire (for circuit synergy) */
  lastChipFireTime: number;

  // ---- V2: autopilot honesty ----
  /** ticks stepped with the AI autopilot on; a manual run keeps this at 0 */
  aiTicks: number;
  /** autopilot aim error, re-rolled every few ticks from rngState */
  aiJitterX: number;
  aiJitterZ: number;
  /** the autopilot's current movement decision, held between re-plans */
  aiMoveX: number;
  aiMoveZ: number;

  // ---- brain pilot: a real FLY-12x3 NAND circuit flies the fly ----
  pilot: PilotState;

  // ---- Brotato pacing ----
  /** "timer": square arena, timed waves, swarms (default). "clear": round dish, quota waves */
  waveMode: "timer" | "clear";
  arena: "square" | "dish";
  /** spots that will spawn an enemy when their timer runs out (drawn as a red cross) */
  pendingSpawns: PendingSpawn[];
  /** current level; level-ups gained in a fight wait in levelUpsBanked until the wave ends */
  level: number;
  levelUpsBanked: number;

  // ---- builds: attributes, items, character, difficulty ----
  /** attribute points from level-ups (items and the character are added on top) */
  attrs: Attrs;
  /** owned item ids (repeats allowed) */
  items: string[];
  character: string;
  /** danger 0..5 */
  danger: number;
  rerollsThisShop: number;
  /** crates picked up this wave, opened at the bell */
  cratesPending: number;
  /** item ids the last crates gave (for the workshop banner) */
  lastCrateItems: string[];
  regenCarry: number;
  /** turrets, mines and drones on the field */
  structures: Structure[];
  /** sim time of the last static-antenna zap (cooldown) */
  lastZapTime: number;
  /** item-made mine clock */
  mineClock: number;
}

export interface PendingSpawn {
  id: number;
  kind: EnemyArchetype;
  x: number;
  z: number;
  timer: number;
}

/** One mulberry32 step on a state's numeric rngState: pure, clonable, replayable.
    Combat randomness must draw from here, never Math.random. */
export function rngStep(state: { rngState: number }): number {
  const a = (state.rngState + 0x6d2b79f5) | 0;
  state.rngState = a;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
