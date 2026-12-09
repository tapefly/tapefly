/* ── sim/workshop/expedition.ts ───────────────────────────────────────────────
    The PvE expedition: one fly, one player-built brain, 3 rooms + 1 boss.

    It runs on top of the untouched workshop engine: each room is a Setup the
    base step() already understands (walls, sugar, spiders). Everything the
    rooms add — patrol spiders, the boss and her silk orbs, the timed switch,
    decoys, ramming — is driven from here, one fixed 60 Hz tick at a time,
    with no randomness: patrol spiders are written into the cloned setup each
    tick so the existing hair sense and caught rules apply unchanged; the
    boss occupies an extra "spider" slot the same way.

    Loot parts are run modifiers (WorldMods) plus a few run-side behaviours,
    so the parts catalogue, the brain and the NAND compiler stay untouched.
    The nose carries the room switch / boss overheat bit (mods.switchActive);
    a toggle's output rising edge is the AUX trigger for decoy / pulse dash.
    --------------------------------------------------------------------------- */
import { makeWorld, step, partWorld, EYE_RANGE, EYE_HALF, HAIR_RANGE, HAIR_HALF, PART_R, type Setup, type World, type WorldMods } from "./physics";
import { EXPEDITION_ROOMS, createBossState, stepBossMother, type ExpeditionRoomSpec, type BossRuntimeState, type Vec2 } from "./expedition-rooms";
import { PVE_LOOT_POOL, hashSeedString, type LootEffectCode } from "./expedition-loot";
import { compileWiring } from "./compile";
import { signalRows, type SigRow } from "./trace";
import { isWing, looseParts, type Design } from "./parts";

export const RUN_ROOMS = EXPEDITION_ROOMS;

export type RunOutcome = "cleared" | "timeout" | "caught";
export type RunBranch = 0 | 1;

export interface RunConfig {
  seed: string;
  mode: "standard" | "daily";
  branch: RunBranch;
  /** ids of loot parts the run has already unlocked */
  lootIds: readonly string[];
  design: Design;
}

export interface PatrolRT { x: number; y: number; t: number; dir: 1 | -1; stun: number }
export interface DecoyRT { x: number; y: number; ttl: number }

export interface RunWorldState {
  room: ExpeditionRoomSpec;
  w: World;
  spiders: PatrolRT[];
  /** patrol segment endpoints per spider, already mirrored for the branch */
  paths: { a: Vec2; b: Vec2; speed: number; aggro: number }[];
  boss: BossRuntimeState | null;
  bossIndex: number; // the boss's slot in setup.spiders, −1 when absent
  decoys: DecoyRT[];
  switchTicks: number;
  vaultIdx: number; // the shielded sugar's index, −1 when absent
  auxPrev: Map<string, boolean>;
  auxCd: number;
  pulseCd: number;
  burn: number;       // continuous wing-on ticks (overclock)
  forcedOff: number;  // overclock shutdown ticks left
  loot: Set<LootEffectCode>;
  /** silk-orb hit this tick (base physics does not know orbs) */
  fail: { kind: "caught"; tick: number } | null;
}

/* ── room → setup ──────────────────────────────────────────────────────────── */

/** Branch 1 mirrors the whole arena horizontally: every coordinate flips once,
    up front, and the rest of the engine never branches again. */
export function mirrorRoom(room: ExpeditionRoomSpec, branch: RunBranch): ExpeditionRoomSpec {
  if (branch === 0) return room;
  const mx = (x: number) => room.width - x;
  return {
    ...room,
    spawn: { ...room.spawn, x: mx(room.spawn.x), angle: Math.PI - room.spawn.angle },
    walls: room.walls.map((r) => ({ x: mx(r.x + r.w), y: r.y, w: r.w, h: r.h })),
    sugars: room.sugars.map((s) => ({ x: mx(s.x), y: s.y })),
    spiders: room.spiders.map((s) => ({ ...s, a: { x: mx(s.a.x), y: s.a.y }, b: { x: mx(s.b.x), y: s.b.y } })),
    switchPad: room.switchPad ? { ...room.switchPad, x: mx(room.switchPad.x) } : undefined,
    boss: room.boss ? { ...room.boss, center: { x: mx(room.boss.center.x), y: room.boss.center.y } } : undefined,
  };
}

/** The room as a workshop Setup (already mirrored). */
export function roomToSetup(room: ExpeditionRoomSpec): Setup {
  return {
    w: room.width,
    h: room.height,
    start: { x: room.spawn.x, y: room.spawn.y, a: room.spawn.angle },
    walls: room.walls.map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h })),
    sugar: room.sugars.map((s) => ({ x: s.x, y: s.y })),
    cubes: [],
    spiders: room.spiders.map((s) => ({ x: s.a.x, y: s.a.y })),
  };
}

/* ── loot ──────────────────────────────────────────────────────────────────── */

function lootEffects(ids: readonly string[]): Set<LootEffectCode> {
  const out = new Set<LootEffectCode>();
  for (const id of ids) { const d = PVE_LOOT_POOL.find((p) => p.id === id); if (d) out.add(d.effect); }
  return out;
}

function modsFor(loot: Set<LootEffectCode>): WorldMods {
  const mods: WorldMods = {};
  if (loot.has("WIDE_EYE_150")) { mods.eyeRange = EYE_RANGE * 1.3; mods.eyeHalf = (75 * Math.PI) / 180; }
  if (loot.has("SPIDER_DIR_360")) { mods.hairRange = HAIR_RANGE * 1.35; mods.hairHalf = Math.PI; }
  if (loot.has("BOUNCE_WALL")) mods.bounce = true;
  if (loot.has("OFFSET_TORQUE")) mods.constTorque = 0.85;
  if (loot.has("OVERCLOCK_THRUST")) mods.thrustMul = 1.6;
  return mods;
}

/** The branch bit for a seed, so both routes get played. */
export const branchOf = (seed: string): RunBranch => (hashSeedString(seed) & 1) as RunBranch;

/* ── state ─────────────────────────────────────────────────────────────────── */

export function makeRunState(room: ExpeditionRoomSpec, cfg: Pick<RunConfig, "design" | "branch" | "lootIds">): RunWorldState {
  const mirrored = mirrorRoom(room, cfg.branch);
  const setup = roomToSetup(mirrored);
  const w = makeWorld(setup, cfg.design);
  const loot = lootEffects(cfg.lootIds);
  const w2: World = { ...w, mods: modsFor(loot) };
  const state: RunWorldState = {
    room: mirrored,
    w: w2,
    spiders: mirrored.spiders.map((s) => ({ x: s.a.x, y: s.a.y, t: 0, dir: 1, stun: 0 })),
    paths: mirrored.spiders.map((s) => ({ a: s.a, b: s.b, speed: s.speed, aggro: s.aggroRadius })),
    boss: mirrored.boss ? createBossState(mirrored.boss) : null,
    bossIndex: -1,
    decoys: [],
    switchTicks: 0,
    vaultIdx: -1,
    auxPrev: new Map(cfg.design.parts.filter((p) => p.kind === "toggle").map((p) => [p.id, false])),
    auxCd: 0,
    pulseCd: 0,
    burn: 0,
    forcedOff: 0,
    loot,
    fail: null,
  };
  mirrored.spiders.forEach((s, i) => { state.w.setup.spiders[i] = { x: s.a.x, y: s.a.y }; });
  if (mirrored.boss) {
    state.bossIndex = setup.spiders.length;
    setup.spiders.push({ x: state.boss!.x, y: state.boss!.y });
  }
  if (mirrored.switchPad) {
    // the shielded sugar is the one farthest from the switch
    let best = -1, bestD = -1;
    mirrored.sugars.forEach((s, i) => {
      const d = Math.hypot(s.x - mirrored.switchPad!.x, s.y - mirrored.switchPad!.y);
      if (d > bestD) { bestD = d; best = i; }
    });
    state.vaultIdx = best;
  }
  return state;
}

const forward = (w: World): Vec2 => ({ x: Math.sin(w.a), y: -Math.cos(w.a) });

function pointBlocked(rs: RunWorldState, x: number, y: number): boolean {
  const S = rs.w.setup;
  if (x < PART_R || y < PART_R || x > S.w - PART_R || y > S.h - PART_R) return true;
  return S.walls.some((r) => x > r.x - PART_R && x < r.x + r.w + PART_R && y > r.y - PART_R && y < r.y + r.h + PART_R);
}

/* ── one tick ──────────────────────────────────────────────────────────────── */

export function runTick(rs: RunWorldState): void {
  const w = rs.w;
  const S = w.setup;

  // 1. the timed switch (room 3) and its shielded sugar
  if (rs.room.switchPad) {
    const pad = rs.room.switchPad;
    const hit = w.parts.some((p) => {
      const [qx, qy] = partWorld(w, p);
      return Math.hypot(qx - pad.x, qy - pad.y) < pad.r + PART_R;
    });
    if (hit) rs.switchTicks = pad.openTicks;
  }
  if (rs.switchTicks > 0) rs.switchTicks--;
  if (w.mods) w.mods.switchActive = rs.room.switchPad ? rs.switchTicks > 0 : !!rs.boss?.switchActive;

  // 2. patrol spiders: decoy lure > aggro chase > back-and-forth patrol
  rs.spiders.forEach((s, i) => {
    if (s.stun > 0) { s.stun--; S.spiders[i] = { x: s.x, y: s.y }; return; }
    const path = rs.paths[i];
    let tx: number, ty: number;
    const decoy = rs.decoys.filter((d) => d.ttl > 0).sort((a, b) => (Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y)))[0];
    if (decoy && Math.hypot(decoy.x - s.x, decoy.y - s.y) < 6) { tx = decoy.x; ty = decoy.y; }
    else if (Math.hypot(w.x - s.x, w.y - s.y) < path.aggro) { tx = w.x; ty = w.y; }
    else {
      const len = Math.hypot(path.b.x - path.a.x, path.b.y - path.a.y) || 1;
      s.t += (s.dir * path.speed) / len;
      if (s.t >= 1) { s.t = 1; s.dir = -1 as 1 | -1; } else if (s.t <= 0) { s.t = 0; s.dir = 1; }
      tx = path.a.x + (path.b.x - path.a.x) * s.t;
      ty = path.a.y + (path.b.y - path.a.y) * s.t;
    }
    const d = Math.hypot(tx - s.x, ty - s.y) || 1;
    const sp = decoy && Math.hypot(decoy.x - s.x, decoy.y - s.y) < 6 ? path.speed * 1.3 : path.speed;
    s.x += ((tx - s.x) / d) * sp;
    s.y += ((ty - s.y) / d) * sp;
    S.spiders[i] = { x: s.x, y: s.y };
  });

  // 3. the boss: her own state machine, then she occupies a spider slot
  if (rs.boss && rs.room.boss) {
    stepBossMother(rs.boss, rs.room.boss, { x: w.x, y: w.y }, S.w, S.h);
    S.spiders[rs.bossIndex] = { x: rs.boss.x, y: rs.boss.y };
    if (w.mods) w.mods.switchActive = rs.boss.switchActive;
  }

  // 4. base physics (senses → brain → thrust → collisions → eating)
  step(w);

  // 5. ramming horn: a fast hit on a patrol spider stuns instead of catching
  if (w.caught >= 0 && w.caught !== rs.bossIndex && rs.loot.has("RAM_STUN_SPIDER") && rs.spiders[w.caught] && rs.spiders[w.caught].stun === 0) {
    const speed = Math.hypot(w.vx, w.vy);
    if (speed > 2.2) {
      const s = rs.spiders[w.caught];
      s.stun = 120;
      const kn = 1.4;
      const vx = speed > 0 ? w.vx / speed : 0, vy = speed > 0 ? w.vy / speed : 0;
      s.x = Math.min(S.w - 0.5, Math.max(0.5, s.x + vx * kn));
      s.y = Math.min(S.h - 0.5, Math.max(0.5, s.y + vy * kn));
      S.spiders[w.caught] = { x: s.x, y: s.y };
      const caughtAt = w.events.map((e) => e.kind).lastIndexOf("caught");
      if (caughtAt >= 0) w.events.splice(caughtAt, 1);
      w.caught = -1;
      w.events.push({ t: w.t, kind: "knock", x: s.x, y: s.y, power: speed });
    }
  }

  // 6. boss contact: safe while she overheats; the horn shakes an energy sugar loose
  if (rs.boss && w.caught === rs.bossIndex) {
    if (rs.boss.phase === "OVERHEAT") {
      if (rs.loot.has("RAM_STUN_SPIDER") && rs.boss.hpSugarsLeft > 0) {
        rs.boss.hpSugarsLeft--;
        const i = w.eaten.findIndex((e) => !e);
        if (i >= 0) { w.eaten[i] = true; w.ateAt = w.t; w.events.push({ t: w.t, kind: "eat", x: S.sugar[i].x, y: S.sugar[i].y, power: 1 }); }
        w.vx *= -0.5; w.vy *= -0.5;
      }
      const caughtAt = w.events.map((e) => e.kind).lastIndexOf("caught");
      if (caughtAt >= 0) w.events.splice(caughtAt, 1);
      w.caught = -1;
    }
  }

  // 7. the shielded sugar only counts while the switch is open
  if (rs.vaultIdx >= 0 && rs.switchTicks <= 0 && w.eaten[rs.vaultIdx]) {
    w.eaten[rs.vaultIdx] = false;
    const eatAt = w.events.map((e) => e.kind).lastIndexOf("eat");
    if (eatAt >= 0 && Math.hypot(w.events[eatAt].x - S.sugar[rs.vaultIdx].x, w.events[eatAt].y - S.sugar[rs.vaultIdx].y) < 1e-6) w.events.splice(eatAt, 1);
  }

  // 8. silk orbs: touching one ends the run (unless dashing through it)
  if (rs.boss && !rs.fail) {
    for (const p of w.parts) {
      if (p.kind === "antenna") continue;
      const [px, py] = partWorld(w, p);
      for (const o of rs.boss.projectiles) {
        if (Math.hypot(o.x - px, o.y - py) < PART_R + o.r) { rs.fail = { kind: "caught", tick: w.t }; break; }
      }
      if (rs.fail) break;
    }
  }

  // 9. AUX triggers: a toggle's output rising edge fires the equipped skill
  const toggles = w.parts.filter((p) => p.kind === "toggle");
  if (rs.auxCd > 0) rs.auxCd--;
  if (rs.pulseCd > 0) rs.pulseCd--;
  for (const p of toggles) {
    const prev = rs.auxPrev.get(p.id) ?? false;
    const now = p.on;
    rs.auxPrev.set(p.id, now);
    if (!now || prev || rs.auxCd > 0) continue;
    if (rs.loot.has("DECOY_SUGAR")) {
      rs.decoys.push({ x: w.x, y: w.y, ttl: 180 });
      rs.auxCd = 90;
      w.events.push({ t: w.t, kind: "knock", x: w.x, y: w.y, power: 0 });
    } else if (rs.loot.has("PULSE_DASH") && rs.pulseCd <= 0) {
      const f = forward(w);
      const tx = w.x + f.x * 2.4, ty = w.y + f.y * 2.4;
      if (!pointBlocked(rs, tx, ty)) {
        w.x = tx; w.y = ty;
        rs.pulseCd = 120;
        rs.auxCd = 1;
        w.events.push({ t: w.t, kind: "knock", x: tx, y: ty, power: 0 });
      }
    }
  }
  for (const d of rs.decoys) d.ttl--;
  rs.decoys = rs.decoys.filter((d) => d.ttl > 0);

  // 10. overclocked wings: 2.5 s of continuous burn buys a 0.8 s shutdown
  const hasOverclock = rs.loot.has("OVERCLOCK_THRUST");
  if (hasOverclock) {
    const wingOn = w.parts.some((p) => isWing(p.kind) && p.on);
    if (rs.forcedOff > 0) rs.forcedOff--;
    else if (wingOn) { rs.burn++; if (rs.burn >= 150) { rs.forcedOff = 48; rs.burn = 0; } }
    else rs.burn = Math.max(0, rs.burn - 2);
    if (w.mods) w.mods.thrustMul = rs.forcedOff > 0 ? 0 : 1.6;
  }
}

/* ── outcome ───────────────────────────────────────────────────────────────── */

export function runOutcome(rs: RunWorldState): RunOutcome | null {
  if (rs.fail) return "caught";
  if (rs.w.caught >= 0) return "caught";
  if (rs.w.eaten.length > 0 && rs.w.eaten.every(Boolean)) return "cleared";
  if (rs.w.t >= rs.room.timeLimitTicks) return "timeout";
  return null;
}

/* ── traces (replay + diagnosis + the server's headless re-run) ─────────────── */

export const RUN_SNAP = 60;

export interface RunTrace {
  roomId: string;
  branch: RunBranch;
  rows: SigRow[];
  /** rows.length × ticks, row-major */
  bits: Uint8Array;
  ticks: number;
  outcome: RunOutcome;
  events: World["events"];
  px: Float32Array;
  py: Float32Array;
  /** world state every RUN_SNAP ticks, for scrubbing */
  snaps: RunWorldState[];
}

export function runRoomTrace(room: ExpeditionRoomSpec, cfg: Pick<RunConfig, "design" | "branch" | "lootIds">): RunTrace {
  const rows = signalRows(cfg.design);
  const rs = makeRunState(room, cfg);
  const cap = room.timeLimitTicks + 2;
  const grow: Uint8Array[] = rows.map(() => new Uint8Array(cap));
  const gx = new Float32Array(cap), gy = new Float32Array(cap);
  const snaps: RunWorldState[] = [structuredClone(rs)];
  let o: RunOutcome | null = null;
  let k = 0;
  gx[0] = rs.w.x; gy[0] = rs.w.y;
  while (!(o = runOutcome(rs)) && k < cap - 1) {
    runTick(rs);
    k++;
    rows.forEach((r, i) => { grow[i][k] = rs.w.parts.find((p) => p.id === r.id)?.on ? 1 : 0; });
    gx[k] = rs.w.x; gy[k] = rs.w.y;
    if (k % RUN_SNAP === 0) snaps.push(structuredClone(rs));
  }
  const ticks = k + 1;
  const bits = new Uint8Array(rows.length * ticks);
  rows.forEach((_, i) => bits.set(grow[i].subarray(0, ticks), i * ticks));
  return {
    roomId: room.id, branch: cfg.branch, rows, bits, ticks, outcome: o ?? "timeout",
    events: rs.w.events, px: gx.slice(0, ticks), py: gy.slice(0, ticks), snaps
  };
}

/** The world state exactly as it was at `tick` (for the scrubbed replay). */
export function runWorldAt(tr: RunTrace, tick: number): RunWorldState {
  const want = Math.max(0, Math.min(tr.ticks - 1, Math.round(tick)));
  const i = Math.min(tr.snaps.length - 1, Math.floor(want / RUN_SNAP));
  const rs = structuredClone(tr.snaps[i]);
  for (let k = rs.w.t; k < want; k++) runTick(rs);
  return rs;
}

/* ── the whole expedition, headless ────────────────────────────────────────── */

export interface RunRoomResult { roomId: string; outcome: RunOutcome; ticks: number }
export interface RunResult {
  rooms: RunRoomResult[];
  cleared: boolean;
  totalTicks: number;
  gates: number;
  depth: number;
  branch: RunBranch;
}

/** Longest chain of gates feeding an output, the tie-breaker for the daily board. */
export function circuitDepth(d: Design): number {
  const chip = compileWiring(d);
  const nIn = 2 + chip.nIn;
  const depth = new Map<number, number>();
  const dep = (s: number): number => {
    if (depth.has(s)) return depth.get(s)!;
    if (s < nIn) return 0;
    const [a, b] = chip.gates[s - nIn];
    const v = 1 + Math.max(dep(a), dep(b));
    depth.set(s, v);
    return v;
  };
  let max = 0;
  for (let s = 0; s < chip.gates.length; s++) max = Math.max(max, dep(nIn + s));
  return max;
}

export function runExpedition(cfg: RunConfig): RunResult {
  const rooms: RunRoomResult[] = [];
  let total = 0;
  let cleared = true;
  for (const room of RUN_ROOMS) {
    const tr = runRoomTrace(room, cfg);
    total += tr.ticks;
    rooms.push({ roomId: room.id, outcome: tr.outcome, ticks: tr.ticks });
    if (tr.outcome !== "cleared") { cleared = false; break; }
  }
  const chip = compileWiring(cfg.design);
  return {
    rooms, cleared, totalTicks: total,
    gates: chip.gates.length,
    depth: circuitDepth(cfg.design),
    branch: cfg.branch,
  };
}

/** A design the expedition will accept (what the build step checks). */
export function runProblems(d: Design, budget: number): string[] {
  const out: string[] = [];
  if (looseParts(d).size) out.push("loose");
  const cost = d.parts.reduce((s, p) => s + (p.kind === "core" ? 0 : 1), 0);
  if (cost > budget) out.push("budget");
  if (!d.parts.some((p) => p.kind === "core")) out.push("core");
  return out;
}

export const RUN_BUDGET = 14;

export { PVE_LOOT_POOL, hashSeedString };
export type { LootEffectCode, ExpeditionRoomSpec, BossRuntimeState };
