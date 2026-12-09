import { test } from "node:test";
import assert from "node:assert/strict";

/* The PvE expedition: determinism first. If two identical runs ever differ,
   the server's headless re-run and the daily board become meaningless. */

import { EXPEDITION_ROOMS, createBossState, stepBossMother } from "../sim/workshop/expedition-rooms";
import { draftThreeLoot, hashSeedString, mulberry32, PVE_LOOT_POOL } from "../sim/workshop/expedition-loot";
import { makeRunState, runTick, runOutcome, runRoomTrace, runExpedition, branchOf, mirrorRoom, roomToSetup, circuitDepth, runProblems, RUN_ROOMS, RUN_BUDGET } from "../sim/workshop/expedition";
import { diagnoseFailure, type DiagnoseTraceInput } from "../sim/workshop/expedition-diagnose";
import { coreOnly, type Design } from "../sim/workshop/parts";

const simpleFly = (): Design => ({
  parts: [
    { id: "core", kind: "core", x: 0, y: 0, dir: 0 },
    { id: "wl", kind: "wingS", x: -1, y: 0, dir: 0 },
    { id: "wr", kind: "wingS", x: 1, y: 0, dir: 0 },
  ],
  wires: [
    { from: "core", to: "wl", inv: false },
    { from: "core", to: "wr", inv: false },
  ],
  modes: {},
});

const digest = (tr: { bits: Uint8Array; px: Float32Array; py: Float32Array; events: unknown[] }) =>
  JSON.stringify([tr.bits.length, Array.from(tr.bits.slice(0, 400)), Array.from(tr.px.slice(0, 200)), Array.from(tr.py.slice(0, 200)), tr.events.length]);

test("expedition rooms are four: three rooms plus the boss", () => {
  assert.equal(RUN_ROOMS.length, 4);
  assert.equal(RUN_ROOMS[3].boss !== undefined, true);
  assert.equal(RUN_ROOMS.slice(0, 3).every((r) => r.boss === undefined), true);
});

test("identical seeds and branches replay identically (room by room)", () => {
  for (const room of RUN_ROOMS) {
    const a = runRoomTrace(room, { design: simpleFly(), branch: 0, lootIds: [] });
    const b = runRoomTrace(room, { design: simpleFly(), branch: 0, lootIds: [] });
    assert.equal(a.outcome, b.outcome);
    assert.equal(a.ticks, b.ticks);
    assert.equal(digest(a), digest(b), `${room.id} is not deterministic`);
  }
});

test("loot effects keep the run deterministic", () => {
  const loot = PVE_LOOT_POOL.map((p) => p.id);
  for (const room of RUN_ROOMS) {
    const a = runRoomTrace(room, { design: simpleFly(), branch: 1, lootIds: loot });
    const b = runRoomTrace(room, { design: simpleFly(), branch: 1, lootIds: loot });
    assert.equal(a.outcome, b.outcome);
    assert.equal(a.ticks, b.ticks);
    assert.equal(digest(a), digest(b), `${room.id} with loot is not deterministic`);
  }
});

test("the boss fires orbs, overheats, and exposes the switch bit", () => {
  const room = RUN_ROOMS[3];
  const rs = makeRunState(room, { design: simpleFly(), branch: 0, lootIds: [] });
  const spec = room.boss!;
  let sawOrbs = 0, sawOverheat = 0;
  for (let i = 0; i < 4000; i++) {
    runTick(rs);
    if (rs.boss!.projectiles.length > 0) sawOrbs++;
    if (rs.boss!.switchActive) sawOverheat++;
    if (rs.fail || rs.w.caught >= 0 || (rs.w.eaten.every(Boolean) && rs.w.eaten.length > 0)) break;
  }
  assert.ok(sawOrbs > 0, "the boss never fired");
  assert.ok(sawOverheat > 0, "the boss never overheated");
  assert.ok(sawOverheat <= spec.overheatTicks * 3 + 10, "overheat ran longer than spec'd");
});

test("boss state machine cycles on its own", () => {
  const spec = EXPEDITION_ROOMS[3].boss!;
  const st = createBossState(spec);
  const fly = { x: 20, y: 8 };
  let fired = false, cooled = false;
  for (let i = 0; i < 3000; i++) {
    stepBossMother(st, spec, fly, spec.center.x * 2, spec.center.y * 2);
    if (st.projectiles.length > 0) fired = true;
    if (fired && st.phase === "PATROL") { cooled = true; break; }
  }
  assert.ok(fired && cooled, "the boss never completed a cycle");
  assert.equal(st.projectiles.some((p) => p.ttl <= 0), false, "expired orbs survived");
});

test("patrol spiders move and can be sensed where they actually are", () => {
  const rs = makeRunState(RUN_ROOMS[1], { design: simpleFly(), branch: 0, lootIds: [] });
  const first = { ...rs.w.setup.spiders[0] };
  let moved = false;
  for (let i = 0; i < 300; i++) {
    runTick(rs);
    if (Math.hypot(rs.w.setup.spiders[0].x - first.x, rs.w.setup.spiders[0].y - first.y) > 0.5) { moved = true; break; }
  }
  assert.ok(moved, "patrol spider never moved");
});

test("the ramming horn stuns a patrol spider instead of being caught", () => {
  // deterministic mechanic check: slam a fast fly into a spider, with and without the horn
  const setup = () => {
    const rs = makeRunState(RUN_ROOMS[1], { design: simpleFly(), branch: 0, lootIds: [] });
    const s = rs.spiders[0];
    s.x = rs.w.x + 1.2; s.y = rs.w.y; // right in the fly's path
    rs.w.setup.spiders[0] = { x: s.x, y: s.y };
    rs.w.vx = 3; rs.w.vy = 0; // a ramming-speed charge
    return rs;
  };
  const withHorn = setup();
  (withHorn as unknown as { loot: Set<string> }).loot.add("RAM_STUN_SPIDER");
  let stunned = false;
  for (let i = 0; i < 30; i++) {
    runTick(withHorn);
    if (withHorn.spiders[0].stun > 0) { stunned = true; break; }
    if (withHorn.fail || withHorn.w.caught >= 0) break;
  }
  assert.ok(stunned, "the horn should stun the spider on a fast hit");
  assert.equal(withHorn.w.caught, -1, "a ramming hit must not catch");

  const without = setup();
  let caught = false;
  for (let i = 0; i < 30; i++) {
    runTick(without);
    if (without.fail || without.w.caught >= 0) { caught = true; break; }
  }
  assert.ok(caught, "without the horn the same charge is caught");
});

test("branch 1 mirrors the arena and still runs", () => {
  const a = runRoomTrace(RUN_ROOMS[0], { design: simpleFly(), branch: 0, lootIds: [] });
  const b = runRoomTrace(RUN_ROOMS[0], { design: simpleFly(), branch: 1, lootIds: [] });
  assert.notEqual(a.px[10], b.px[10], "the mirrored route should start elsewhere");
  assert.ok(Number.isFinite(b.px[10]));
  const m = mirrorRoom(RUN_ROOMS[0], 1);
  assert.equal(m.walls[0].x + m.walls[0].w, RUN_ROOMS[0].width - RUN_ROOMS[0].walls[0].x);
  const s = roomToSetup(m);
  assert.ok(s.walls.every((r) => r.x >= 0 && r.x + r.w <= s.w), "mirrored wall out of bounds");
});

test("branchOf is stable and both routes exist", () => {
  assert.equal(branchOf("exp-20261121"), branchOf("exp-20261121"));
  assert.deepEqual(new Set(["a", "b", "c", "d"].map(branchOf)), new Set([0, 1]));
});

test("the loot draft is deterministic, distinct and excludes owned parts", () => {
  const a = draftThreeLoot("seed-x", 1, []);
  const b = draftThreeLoot("seed-x", 1, []);
  assert.deepEqual(a.map((p) => p.id), b.map((p) => p.id));
  assert.equal(new Set(a.map((p) => p.id)).size, 3);
  assert.equal(new Set(a.map((p) => p.archetype)).size, 3, "one pick per archetype");
  const owned = draftThreeLoot("seed-x", 1, a.map((p) => p.id));
  assert.equal(owned.some((p) => a.some((o) => o.id === p.id)), false);
  // the pool runs dry gracefully
  const all = PVE_LOOT_POOL.map((p) => p.id);
  assert.equal(draftThreeLoot("seed-x", 3, all).length, 0);
});

test("mulberry32 and hashSeedString are stable", () => {
  const a = mulberry32(hashSeedString("tapefly"));
  const b = mulberry32(hashSeedString("tapefly"));
  const seq = [a(), a(), a()];
  assert.deepEqual([b(), b(), b()], seq);
  const c = mulberry32(1234);
  const c1 = c(), c2 = c(), c3 = c();
  assert.notEqual(c1, c2, "sequence must advance");
  assert.notEqual(c2, c3, "sequence must keep advancing");
});

test("the run engine solves rooms with a working fly design", () => {
  // the straight-fly design clears room 1 (no walls in the way of the sugar lane)
  const cfg = { seed: "t1", mode: "standard" as const, branch: 0 as const, lootIds: [] as string[], design: simpleFly() };
  const res = runExpedition(cfg);
  assert.equal(res.rooms.length >= 1, true);
  assert.equal(res.gates > 0, true);
  assert.equal(res.depth >= 0, true);
  // core-only cannot move: it must fail room 1 by timeout or catch, never clear
  const lazy = runExpedition({ ...cfg, design: coreOnly() });
  assert.equal(lazy.cleared, false);
});

test("runProblems flags loose parts and over-budget builds", () => {
  assert.deepEqual(runProblems(coreOnly(), RUN_BUDGET), []);
  const loose: Design = { ...coreOnly(), parts: [...coreOnly().parts, { id: "w", kind: "wingS", x: 4, y: 4, dir: 0 }] };
  assert.ok(runProblems(loose, RUN_BUDGET).includes("loose"));
  const many: Design = { ...coreOnly(), parts: [coreOnly().parts[0], ...Array.from({ length: 20 }, (_, i) => ({ id: "b" + i, kind: "body" as const, x: (i % 8) - 3, y: Math.floor(i / 8) - 1, dir: 0 }))] };
  assert.ok(runProblems(many, RUN_BUDGET).includes("budget"));
});

test("diagnoseFailure speaks human about the common failure shapes", () => {
  const design = {
    parts: [
      { id: "core", kind: "core" },
      { id: "wl", kind: "wingS" },
      { id: "wr", kind: "wingS" },
      { id: "h1", kind: "spiderHair" },
    ],
    wires: [{ from: "core", to: "wl", inv: false }],
  };
  const mk = (over: Partial<DiagnoseTraceInput>): DiagnoseTraceInput => ({
    outcome: "timeout",
    ticks: 300,
    px: Array.from({ length: 300 }, (_, i) => i * 0.05),
    py: Array.from({ length: 300 }, () => 1),
    rows: [
      { id: "h1", role: "sense" },
      { id: "wl", role: "wing" },
      { id: "wr", role: "wing" },
    ],
    bits: new Uint8Array(3 * 300),
    events: [],
    roomId: "exp_r2_patrol",
    ...over,
  });

  // never lifted off
  const flat = mk({ outcome: "timeout", px: Array.from({ length: 300 }, () => 0), py: Array.from({ length: 300 }, () => 0) });
  assert.equal(diagnoseFailure(flat, design)?.code, "NO_THRUST_OR_HEAVY");

  // bristle alerted but the wings ignored it
  const bits = new Uint8Array(3 * 300);
  for (let k = 250; k < 300; k++) bits[0 * 300 + k] = 1;
  const caught = mk({ outcome: "caught", bits });
  assert.equal(diagnoseFailure(caught, design)?.code, "UNWIRED_SPIDER_HAIR");

  // no hair at all: it flew blind into a spider
  const blind = diagnoseFailure(mk({ outcome: "caught" }), { parts: design.parts.filter((p) => p.id !== "h1"), wires: design.wires });
  assert.equal(blind?.code, "MISSING_SPIDER_HAIR");

  // one wing pegged on: lifted off, then spun in circles until the clock ran out
  const spinBits = new Uint8Array(3 * 300);
  for (let k = 0; k < 300; k++) spinBits[1 * 300 + k] = 1;
  const circle = (k: number) => [2 + Math.sin(k / 18) * 0.2, 2 + Math.cos(k / 18) * 0.2] as const;
  const spin = mk({
    outcome: "timeout",
    px: Array.from({ length: 300 }, (_, k) => circle(k)[0]),
    py: Array.from({ length: 300 }, (_, k) => circle(k)[1]),
    bits: spinBits,
  });
  assert.equal(diagnoseFailure(spin, design)?.code, "SPINNING_IN_PLACE");

  // room 3 without a memory cell
  const r3 = diagnoseFailure(mk({ roomId: "exp_r3_switch" }), design);
  assert.equal(r3?.code, "NEEDS_LATCH_FOR_SWITCH");

  // boss room: missed the window
  const boss = diagnoseFailure(mk({ roomId: "exp_r4_mother" }), design);
  assert.equal(boss?.code, "MISSED_BOSS_OVERHEAT");

  // cleared runs diagnose nothing
  assert.equal(diagnoseFailure(mk({ outcome: "cleared" }), design), null);
});
