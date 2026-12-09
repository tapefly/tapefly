import { test } from "node:test";
import assert from "node:assert/strict";

import {
  createInitialState,
  stepExpedition,
  startNextWave,
  retryWave,
  setPilotBrain,
  setBrainPilot,
  applyDraftPick,
  autopilotDraftChoice,
  autopilotShop,
} from "../sim/expedition/engine";
import {
  RunRecorder,
  encodeRunLog,
  decodeRunLog,
  quantizeAim,
  setActiveRecorder,
  toBase64Url,
  type RunLog,
} from "../sim/expedition/action-log";
import { replayRun, MAX_REPLAY_STEPS } from "../sim/expedition/replay";
import { housePilots, pilotFromCode } from "../sim/expedition/pilot";
import { OFFICIAL_PROGRAM, encodeProgram } from "../sim/program";
import type { InputState } from "../sim/expedition/types";

const META = { seed: 1, nand: 25, waveMode: "timer" as const, character: "rogue", danger: 0 };

function botInput(): InputState {
  return {
    up: false, down: false, left: false, right: false, fire: true,
    dashQueued: false, overclockQueued: false, aimX: 4, aimZ: 0,
    aiAutopilot: true, autoAim: true,
  };
}

/**
 * A greedy bot that plays a real run: drafts, shops, waves, and steps. It dashes
 * and overclocks on a fixed cadence so the pending-flag records are exercised
 * too. `cap` stops early, which is how the fixture for a run that never wins is
 * built.
 */
function playBot(seed: number, cap = 60 * 60 * 30) {
  const s = createInitialState(seed, 25, { waveMode: "timer", character: "rogue", danger: 0 });
  const rec = new RunRecorder();
  setActiveRecorder(rec);
  const input = botInput();
  let steps = 0;
  try {
    while (steps < cap && s.phase !== "VICTORY" && s.phase !== "DEFEAT") {
      if (s.phase === "WORKSHOP") {
        while (s.pendingDraft) applyDraftPick(s, autopilotDraftChoice(s));
        autopilotShop(s);
        startNextWave(s);
      }
      if (s.phase !== "COMBAT") break;
      input.dashQueued = steps % 300 === 299;
      input.overclockQueued = steps % 900 === 899;
      stepExpedition(s, input, 1 / 60);
      steps++;
    }
  } finally {
    setActiveRecorder(null);
  }
  return { phase: s.phase, rec, steps };
}

async function recordRun(seed: number, cap?: number) {
  const run = playBot(seed, cap);
  const wire = await encodeRunLog(run.rec, { ...META, seed });
  return { ...run, wire };
}

/** Re-wrap a rewritten record stream as a raw (codec 0) log. */
function rawLog(records: Uint8Array, meta = META): RunLog {
  const body = new Uint8Array(records.length + 1);
  body[0] = 0;
  body.set(records, 1);
  return { v: 1, ...meta, log: toBase64Url(body) };
}

/** Walk the record stream and drop every ACTION, keeping only the steps. */
function stripActions(records: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  const u8 = () => records[i++];
  const str = () => {
    const n = u8();
    i += n;
  };
  while (i < records.length) {
    const f = u8();
    if ((f & 0x80) === 0) {
      if (i + 4 > records.length) throw new Error("truncated step record");
      out.push(f, records[i], records[i + 1], records[i + 2], records[i + 3]);
      i += 4;
      continue;
    }
    switch (f & 0x7f) {
      case 1: case 2: case 4: case 7: case 8: case 13: break;
      case 3: u8(); break;
      case 5: case 6: case 9: case 11: case 12: str(); break;
      case 10: str(); i += 3; break;
      default: throw new Error(`unknown action code ${f & 0x7f} in fixture`);
    }
  }
  return Uint8Array.from(out);
}

// ── codec ────────────────────────────────────────────────────────────────────

test("the codec round-trips every record type byte for byte", async () => {
  const rec = new RunRecorder();
  const input = botInput();

  // aim across the whole range, including the negatives that exercise sign bits
  const aims = [0, 4, -4, 19.5, -19.5, 512, -512, 0.015625, -0.015625, 1.234, -7.777];
  for (const a of aims) {
    input.aimX = a;
    input.aimZ = -a;
    input.up = a > 0;
    input.left = a < 0;
    input.fire = true;
    input.aiAutopilot = a === 0;
    input.autoAim = true;
    rec.step(input);
  }

  rec.action({ op: "dash" });
  rec.action({ op: "overclock" });
  rec.action({ op: "draft", index: -1 });
  rec.action({ op: "draft", index: 3 });
  rec.action({ op: "wave" });
  rec.action({ op: "retry" });
  rec.action({ op: "buy", uid: "off_12" });
  rec.action({ op: "combine", uid: "p_7" });
  rec.action({ op: "rerollSugar" });
  rec.action({ op: "rerollNand" });
  rec.action({ op: "sell", uid: "p_9" });
  rec.action({ op: "move", uid: "p_3", gx: -2, gy: 4, rot: 1 });
  rec.action({ op: "move", uid: "p_3", gx: 2, gy: -4, rot: 0 });
  rec.action({ op: "removeChip", chipId: "brain" });
  rec.action({ op: "lock", uid: "off_44" });

  const wire = await encodeRunLog(rec, META);
  const back = await decodeRunLog(wire);
  assert.deepEqual(Array.from(back), Array.from(rec.raw), "decoded bytes must equal the recorded bytes");
  assert.equal(wire.v, 1);
  assert.equal(wire.waveMode, "timer");
});

test("quantizeAim snaps to the grid, clamps, and is idempotent", () => {
  assert.equal(quantizeAim(4), 4);
  assert.equal(quantizeAim(1 / 64), 1 / 64);
  assert.equal(quantizeAim(-1 / 64), -1 / 64);

  const q = quantizeAim(1.234);
  assert.equal(q, Math.round(1.234 * 64) / 64, "off-grid values snap to the nearest step");
  assert.equal(quantizeAim(q), q, "quantising twice must be a no-op");

  assert.equal(quantizeAim(9999), 32767 / 64, "clamped at the top of the int16 range");
  assert.equal(quantizeAim(-9999), -32767 / 64, "clamped at the bottom");
  assert.equal(quantizeAim(NaN), 0);
  assert.equal(quantizeAim(Infinity), 0);
});

// ── replay ───────────────────────────────────────────────────────────────────

test("a recorded winning run replays to VICTORY", async () => {
  const { phase, steps, wire } = await recordRun(1);
  assert.equal(phase, "VICTORY", "the bot is supposed to win this seed");

  const r = await replayRun(wire);
  assert.equal(r.ok, true, `replay failed: ${r.reason}`);
  assert.equal(r.phase, "VICTORY");
  assert.equal(r.steps, steps, "the replay must take the same number of steps as the recording");
});

test("the same log replays identically after other runs have polluted the process", async () => {
  const { wire, steps } = await recordRun(3);

  // Run other fights in between: the engine keeps module-level state (entity
  // ids, the brain memo), and a replay has to be immune to all of it.
  for (const seed of [11, 12, 13]) playBot(seed, 5000);

  const first = await replayRun(wire);
  assert.equal(first.ok, true, `first replay failed: ${first.reason}`);
  assert.equal(first.steps, steps);

  const second = await replayRun(wire);
  assert.equal(second.ok, true, `second replay failed: ${second.reason}`);
  assert.equal(second.steps, first.steps, "replays must agree with each other");
});

test("a run that was still fighting when it stopped does not verify", async () => {
  // Same bot, cut off long before the boss dies. Nothing about the log is
  // malformed — it simply never reached VICTORY, and that is the whole point.
  const { phase, wire } = await recordRun(1, 4000);
  assert.notEqual(phase, "VICTORY");

  const r = await replayRun(wire);
  assert.equal(r.ok, false);
  assert.match(r.reason ?? "", /not VICTORY/);
  assert.equal(r.phase, phase, "the replay must land where the recording did");
});

test("a truncated log is rejected", async () => {
  const { wire } = await recordRun(1);
  const records = await decodeRunLog(wire);

  const chopped = records.subarray(0, Math.floor(records.length * 0.6));
  const r = await replayRun(rawLog(chopped, { ...META, seed: 1 }));
  assert.equal(r.ok, false, "a log cut in half must not verify");
});

test("a log with an unknown action code is rejected", async () => {
  const { wire } = await recordRun(1);
  const records = await decodeRunLog(wire);

  const extended = new Uint8Array(records.length + 1);
  extended.set(records);
  extended[records.length] = 0x80 | 99;

  const r = await replayRun(rawLog(extended, { ...META, seed: 1 }));
  assert.equal(r.ok, false);
  assert.match(r.reason ?? "", /unknown action code 99/);
});

test("an empty log is rejected", async () => {
  const r = await replayRun({ v: 1, ...META, log: "" });
  assert.equal(r.ok, false);
  assert.match(r.reason ?? "", /empty action log/);
});

test("stripping the shop actions out of a winning log breaks the replay", async () => {
  const { wire } = await recordRun(1);
  const records = await decodeRunLog(wire);

  const stepsOnly = stripActions(records);
  assert.ok(stepsOnly.length < records.length, "the fixture must actually have removed something");
  assert.ok(stepsOnly.length > 0);

  // Every step is still here, so a checker that only counted steps would be
  // fooled. Without the purchases and waves the run never leaves the workshop.
  const r = await replayRun(rawLog(stepsOnly, { ...META, seed: 1 }));
  assert.equal(r.ok, false, "a log with its actions removed must not verify");
  assert.notEqual(r.phase, "VICTORY");
});

test("a log longer than the step ceiling is rejected", async () => {
  const rec = new RunRecorder();
  const input = botInput();
  for (let i = 0; i < MAX_REPLAY_STEPS + 5; i++) rec.step(input);

  const wire = await encodeRunLog(rec, META);
  const r = await replayRun(wire);
  assert.equal(r.ok, false);
  assert.match(r.reason ?? "", /step ceiling/);
});

// ── retry the wave you died on ─────────────────────────────────────────────

test("a retry recorded outside a defeat is rejected", async () => {
  const rec = new RunRecorder();
  setActiveRecorder(rec);
  try {
    rec.action({ op: "retry" });
    const input = botInput();
    for (let i = 0; i < 5; i++) {
      stepExpedition(createInitialState(1, 25, { waveMode: "timer", character: "rogue", danger: 0 }), input, 1 / 60);
    }
  } finally {
    setActiveRecorder(null);
  }
  const replayed = await replayRun(await encodeRunLog(rec, META));
  assert.equal(replayed.ok, false);
  assert.match(String(replayed.reason), /retry recorded outside a defeat/);
});

test("die on wave 1, retry the same wave, then win — replay agrees", async () => {
  const state = createInitialState(1, 25, { waveMode: "timer", character: "rogue", danger: 0 });
  const rec = new RunRecorder();
  setActiveRecorder(rec);
  const input = botInput();
  const idle: InputState = {
    up: false, down: false, left: false, right: false, fire: false,
    dashQueued: false, overclockQueued: false, aimX: 0, aimZ: 0,
    aiAutopilot: false, autoAim: false,
  };
  try {
    // Stand still until wave 1 kills the fly: a death the replay reproduces.
    let guard = 0;
    while (state.phase === "COMBAT" && guard++ < 20_000) stepExpedition(state, idle, 1 / 60);
    assert.equal(state.phase, "DEFEAT");
    const waveAtDeath = state.wave;

    // Retry keeps the wave and the build, opens the shop to refit, and logs it.
    assert.equal(retryWave(state), true);
    assert.equal(state.phase, "WORKSHOP");
    assert.equal(state.retryPending, true);
    while (state.pendingDraft) applyDraftPick(state, autopilotDraftChoice(state));
    autopilotShop(state);
    startNextWave(state);
    assert.equal(state.phase, "COMBAT");
    assert.equal(state.wave, waveAtDeath, "a retry must not skip the wave");
    assert.equal(state.retryPending, false);

    // Then let the autopilot play it out from that wave.
    let steps = 0;
    while (steps < MAX_REPLAY_STEPS && state.phase !== "VICTORY" && state.phase !== "DEFEAT") {
      if (state.phase === "WORKSHOP") {
        while (state.pendingDraft) applyDraftPick(state, autopilotDraftChoice(state));
        autopilotShop(state);
        startNextWave(state);
      }
      if (state.phase !== "COMBAT") break;
      input.dashQueued = steps % 300 === 299;
      input.overclockQueued = steps % 900 === 899;
      stepExpedition(state, input, 1 / 60);
      steps++;
    }
    assert.equal(state.phase, "VICTORY");
  } finally {
    setActiveRecorder(null);
  }

  const replayed = await replayRun(await encodeRunLog(rec, META));
  assert.equal(replayed.ok, true, replayed.reason ?? "replay failed");
  assert.equal(replayed.phase, "VICTORY");
});

// ── NAND brain pilot ───────────────────────────────────────────────────────

test("a run flown by a NAND brain replays to the same ending", async () => {
  const state = createInitialState(2, 25, { waveMode: "timer", character: "rogue", danger: 0 });
  const rec = new RunRecorder();
  setActiveRecorder(rec);
  // The brain has to be logged: replay has no localStorage and no UI state.
  setPilotBrain(state, housePilots()[0]);

  const input = botInput();
  input.aiAutopilot = false;
  input.fire = false;
  setBrainPilot(state, true); // the circuit flies this run (a logged action)

  try {
    let steps = 0;
    while (steps < MAX_REPLAY_STEPS && state.phase !== "VICTORY" && state.phase !== "DEFEAT") {
      if (state.phase === "WORKSHOP") {
        while (state.pendingDraft) applyDraftPick(state, autopilotDraftChoice(state));
        autopilotShop(state);
        startNextWave(state);
      }
      if (state.phase !== "COMBAT") break;
      stepExpedition(state, input, 1 / 60);
      steps++;
    }
    assert.notEqual(state.phase, "COMBAT", "the run must end on its own");
  } finally {
    setActiveRecorder(null);
  }

  const replayed = await replayRun(await encodeRunLog(rec, { ...META, seed: 2 }));
  assert.equal(replayed.phase, state.phase, "replay must end where the live run did");
  assert.equal(replayed.ok, state.phase === "VICTORY", replayed.reason ?? "replay failed");
});

test("a player-built (/build) brain replays: its netlist travels in the log", async () => {
  // Its id is the whole program, which can exceed the log's string limit; the
  // log must carry the netlist itself.
  const brain = pilotFromCode(encodeProgram(OFFICIAL_PROGRAM));
  const state = createInitialState(3, 25, { waveMode: "timer", character: "rogue", danger: 0 });
  const rec = new RunRecorder();
  setActiveRecorder(rec);
  setPilotBrain(state, brain);
  setBrainPilot(state, true);

  const input = botInput();
  input.aiAutopilot = false;
  input.fire = false;
  try {
    let steps = 0;
    while (steps < MAX_REPLAY_STEPS && state.phase !== "VICTORY" && state.phase !== "DEFEAT") {
      if (state.phase === "WORKSHOP") {
        while (state.pendingDraft) applyDraftPick(state, autopilotDraftChoice(state));
        autopilotShop(state);
        startNextWave(state);
      }
      if (state.phase !== "COMBAT") break;
      stepExpedition(state, input, 1 / 60);
      steps++;
    }
  } finally {
    setActiveRecorder(null);
  }

  const replayed = await replayRun(await encodeRunLog(rec, { ...META, seed: 3 }));
  assert.equal(replayed.phase, state.phase);
  assert.equal(replayed.ok, state.phase === "VICTORY", replayed.reason ?? "replay failed");
});

test("toggling the brain pilot mid-run still replays identically", async () => {
  const state = createInitialState(4, 25, { waveMode: "timer", character: "rogue", danger: 0 });
  const rec = new RunRecorder();
  setActiveRecorder(rec);
  setPilotBrain(state, housePilots()[0]);
  setBrainPilot(state, true);

  const input = botInput();
  input.aiAutopilot = false;
  let toggled = false;
  try {
    let steps = 0;
    while (steps < MAX_REPLAY_STEPS && state.phase !== "VICTORY" && state.phase !== "DEFEAT") {
      if (state.phase === "WORKSHOP") {
        while (state.pendingDraft) applyDraftPick(state, autopilotDraftChoice(state));
        autopilotShop(state);
        startNextWave(state);
      }
      if (state.phase !== "COMBAT") break;
      // hand control back to the player for two seconds, then let the brain fly
      if (steps === 240) { setBrainPilot(state, false); toggled = true; }
      if (steps === 360) setBrainPilot(state, true);
      stepExpedition(state, input, 1 / 60);
      steps++;
    }
  } finally {
    setActiveRecorder(null);
  }
  assert.equal(toggled, true);

  const replayed = await replayRun(await encodeRunLog(rec, { ...META, seed: 4 }));
  assert.equal(replayed.phase, state.phase);
  assert.equal(replayed.ok, state.phase === "VICTORY", replayed.reason ?? "replay failed");
});
