/* Brain pilot: a real FLY-12x3 NAND circuit flies the expedition fly. */
import test from "node:test";
import assert from "node:assert/strict";
import {
  createInitialState, stepExpedition, setPilotBrain, setBrainPilot, applyDraftPick, autopilotDraftChoice, autopilotShop, startNextWave, brainMotor,
} from "../sim/expedition/engine";
import { housePilots, pilotById, pilotFromCode, verifyPilot, decide, senseExpedition, DECIDE_TICKS, OFFICIAL_BYTES_SHA256 } from "../sim/expedition/pilot";
import { evalWord } from "../sim/netlist";
import { decideWord } from "../sim/rules";
import { OFFICIAL_PROGRAM, encodeProgram } from "../sim/program";
import type { InputState, ExpeditionState } from "../sim/expedition/types";

const idle: InputState = { up: false, down: false, left: false, right: false, fire: false, dashQueued: false, overclockQueued: false, aimX: 0, aimZ: 0, aiAutopilot: false, autoAim: true };
const brainIn: InputState = { ...idle, brainPilot: true };

function flyRun(seed: number, brainId: string, seconds = 300) {
  const s = createInitialState(seed, 25, { character: "standard" });
  setPilotBrain(s, pilotById(brainId)!);
  setBrainPilot(s, true);
  for (let i = 0; i < 60 * seconds; i++) {
    if (s.phase === "WORKSHOP") { while (s.pendingDraft) applyDraftPick(s, autopilotDraftChoice(s)); autopilotShop(s); startNextWave(s); }
    if (s.phase !== "COMBAT") break;
    if (s.pendingDraft) applyDraftPick(s, autopilotDraftChoice(s));
    stepExpedition(s, brainIn, 1 / 60);
  }
  return s;
}

test("the official pilot is byte-identical to circuit #1 on X Layer", () => {
  const official = pilotById("official")!;
  assert.equal(official.source, "onchain");
  const r = verifyPilot(official);
  assert.equal(r.gates, 50);
  assert.equal(r.sha256, OFFICIAL_BYTES_SHA256, "netlist bytes must hash to config/tapeout.json bytesSha256");
});

test("every house pilot is a real netlist that matches its rules on all 4,096 inputs", () => {
  for (const b of housePilots()) {
    const r = verifyPilot(b);
    assert.equal(r.checked, 4096, b.id);
    assert.equal(r.mismatch, null, b.id);
    assert.equal(b.netlist.nIn, 12);
    assert.equal(b.netlist.nOut, 3);
  }
});

test("a /build brain code flies: the official rules as a code compile to the same truth table", () => {
  const b = pilotFromCode(encodeProgram(OFFICIAL_PROGRAM));
  assert.equal(b.source, "yours");
  assert.equal(verifyPilot(b).mismatch, null);
  for (let w = 0; w < 4096; w++) assert.equal(evalWord(b.netlist, w), decideWord(w).out);
  assert.throws(() => pilotFromCode("not-a-code"));
});

test("the circuit makes the decisions: every output is the netlist's own answer to the sensed word", () => {
  const s = createInitialState(777, 25);
  setPilotBrain(s, pilotById("official")!);
  setBrainPilot(s, true);
  let checked = 0;
  for (let i = 0; i < 60 * 25 && s.phase === "COMBAT"; i++) {
    if (s.pendingDraft) applyDraftPick(s, autopilotDraftChoice(s));
    const before = s.pilot.decisions;
    stepExpedition(s, brainIn, 1 / 60);
    if (s.pilot.decisions > before) {
      assert.equal(s.pilot.out, evalWord(s.pilot.netlist!, s.pilot.word), "the output is the gate-level evaluation");
      assert.equal(s.pilot.out, decideWord(s.pilot.word).out, "and it agrees with the seven rules");
      assert.equal((s.pilot.word >> 10) & 3, checked === 0 ? 2 : (s.pilot.word >> 10) & 3);
      checked++;
    }
  }
  assert.ok(checked > 200, `decided ${checked} times`);
  assert.ok(s.pilot.decisions <= Math.ceil(s.tick / DECIDE_TICKS) + 1, "about ten decisions a second");
  assert.equal(s.pilot.trace.length, 2 + 12 + 50, "the trace holds every signal of the evaluation");
});

test("previous behaviour is fed back into bits 10-11", () => {
  const s = createInitialState(42, 25);
  setPilotBrain(s, pilotById("official")!);
  setBrainPilot(s, true);
  let last = s.pilot.prev;
  for (let i = 0; i < 60 * 10 && s.phase === "COMBAT"; i++) {
    const before = s.pilot.decisions;
    stepExpedition(s, brainIn, 1 / 60);
    if (s.pilot.decisions > before) {
      assert.equal((s.pilot.word >> 10) & 3, last);
      last = s.pilot.out & 3;
    }
  }
});

test("a bug in the fly's face fires the Giant Fibre: avoid + escape dash", () => {
  const s = createInitialState(5, 25);
  setPilotBrain(s, pilotById("official")!);
  setBrainPilot(s, true);
  stepExpedition(s, brainIn, 1 / 60);
  s.enemies.length = 0;
  s.enemies.push({ ...JSON.parse(JSON.stringify(s.enemies[0] ?? {})), id: 99999, kind: "mite", x: s.player.x + 1.0, z: s.player.z, vx: 0, vz: 0, hp: 50, maxHp: 50, radius: 0.5, aiState: "CHASE", hitFlash: 0 } as ExpeditionState["enemies"][number]);
  s.tick = DECIDE_TICKS * 100 - 1; // the next step is a decision tick
  s.player.dashCooldown = 0;
  s.player.dashTimer = 0;
  const lv = senseExpedition(s);
  assert.ok(lv.threat >= 350, `threat sensed ${lv.threat}`);
  const d = decide(s, s.pilot.netlist!);
  assert.equal(d.out & 3, 1, "avoid");
  assert.equal((d.out >> 2) & 1, 1, "giant fibre");
  stepExpedition(s, brainIn, 1 / 60);
  assert.ok(s.player.dashTimer > 0, "the escape dash fired");
  assert.equal(s.pilot.escapes, 1);
  const m = brainMotor(s, 1);
  assert.ok(m.mx < 0, "evade runs away from the bug");
});

test("different brains fly differently; the same brain replays identically", () => {
  const key = (s: ExpeditionState) => JSON.stringify([s.tick, s.wave, s.kills, s.player.x.toFixed(4), s.player.z.toFixed(4), s.pilot.decisions, s.pilot.behaviorTicks, s.rngState]);
  assert.equal(key(flyRun(4242, "official", 60)), key(flyRun(4242, "official", 60)));
  assert.notEqual(key(flyRun(4242, "official", 60)), key(flyRun(4242, "greedy", 60)));
  const g = flyRun(4242, "greedy", 30);
  assert.equal(g.pilot.behaviorTicks[1] + g.pilot.behaviorTicks[2] + g.pilot.behaviorTicks[3], 0, "greedy only ever forages");
});

test("the official brain can carry a run: it gets past the early waves", () => {
  const s = flyRun(20261121, "official");
  assert.ok(s.wave >= 5 || s.phase === "VICTORY", `reached wave ${s.wave}`);
  assert.ok(s.pilot.escapes > 0, "it used the Giant Fibre");
});

test("with the pilot off nothing changes: the brain only flies when asked", () => {
  const a = createInitialState(9001, 25);
  const b = createInitialState(9001, 25);
  setPilotBrain(b, pilotById("official")!);
  for (let i = 0; i < 600; i++) {
    stepExpedition(a, idle, 1 / 60);
    stepExpedition(b, idle, 1 / 60);
  }
  assert.equal(b.pilot.decisions, 0);
  assert.equal(b.pilot.ticks, 0);
  assert.equal(JSON.stringify([a.player.x, a.player.z, a.kills, a.rngState]), JSON.stringify([b.player.x, b.player.z, b.kills, b.rngState]));
});
