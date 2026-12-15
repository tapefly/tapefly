import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { POST } from "../app/api/v1/claims/bem/route";
import { __resetRateLimit } from "../sim/claim-rate-limit";
import {
  amountForRun,
  issueRunTicket,
  recordRunStart,
  __resetSignerHealth,
  __setGateProbe,
  __setPoolProbe,
  __setSignerHealth,
  ledgerSummary,
} from "../sim/bem-rewards";
import {
  RunRecorder,
  encodeRunLog,
  setActiveRecorder,
  toBase64Url,
  type RunLog,
} from "../sim/expedition/action-log";
import {
  applyDraftPick,
  autopilotDraftChoice,
  autopilotShop,
  createInitialState,
  startNextWave,
  stepExpedition,
} from "../sim/expedition/engine";
import type { InputState } from "../sim/expedition/types";

const SIGNER = `0x${"11".repeat(32)}`;
const SECRET = `0x${"22".repeat(32)}`;
const CONTRACT = `0x${"33".repeat(20)}`;
const WALLET = `0x${"aa".repeat(20)}`;
const OTHER = `0x${"bb".repeat(20)}`;
const ZERO = "0x0000000000000000000000000000000000000000";

/** The seed the winning log is built on; `start` has to pin this one. */
const SEED = 1;
const RUN_ID = "route-test-0001";

let dataDir: string;
let ipCounter = 0;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "bem-route-"));
  process.env.TAPEFLY_CLAIM_SIGNER_KEY = SIGNER;
  process.env.TAPEFLY_BEM_REWARD_SECRET = SECRET;
  process.env.NEXT_PUBLIC_BEMCLAIM_CONTRACT = CONTRACT;
  process.env.TAPEFLY_BEM_DATA_DIR = dataDir;
  process.env.TAPEFLY_BEM_DAILY_RUNS = "50";
  process.env.TAPEFLY_BEM_DAILY_WALLET = "100000000000";
  process.env.TAPEFLY_BEM_TOTAL_WALLET = "100000000000";
  // The clock is exercised in bem-rewards.test.ts; here it would only add a sleep.
  process.env.TAPEFLY_BEM_MIN_RUN_SEC = "0";
  process.env.TAPEFLY_BEM_MAX_RUN_SEC = "21600";
  process.env.TAPEFLY_BEM_GATE = "none";
  // Fixed 100 BEM pool with a ceiling above any share, so `amountForRun` here
  // only varies with the runId and the danger from the replay proof.
  __setPoolProbe(async () => ({ pool: 10_000_000_000n, maxPerClaim: 10_000_000_000n }));
  __setGateProbe(null);
  __resetSignerHealth();
  // Every test drives the same wallet through many calls; without this the
  // route's own 20-per-wallet limit starts rejecting the later tests.
  __resetRateLimit();
});

/** A fresh IP per call so the route's own rate limiter never masks a result. */
async function call(body: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  ipCounter += 1;
  const res = await POST(
    new Request("http://localhost/api/v1/claims/bem", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": `203.0.113.${ipCounter % 250}`,
      },
      body: JSON.stringify(body),
    }),
  );
  return { status: res.status, data: (await res.json()) as Record<string, unknown> };
}

/** A real winning fight on `SEED`, recorded exactly as the client records it. */
async function winningLog(danger: number): Promise<RunLog> {
  const s = createInitialState(SEED, 25, { waveMode: "timer", character: "rogue", danger });
  const rec = new RunRecorder();
  setActiveRecorder(rec);
  const input: InputState = {
    up: false, down: false, left: false, right: false, fire: true,
    dashQueued: false, overclockQueued: false, aimX: 4, aimZ: 0,
    aiAutopilot: true, autoAim: true,
  };
  let steps = 0;
  try {
    while (steps < 60 * 60 * 30 && s.phase !== "VICTORY" && s.phase !== "DEFEAT") {
      if (s.phase === "WORKSHOP") {
        while (s.pendingDraft) applyDraftPick(s, autopilotDraftChoice(s));
        autopilotShop(s);
        startNextWave(s);
      }
      if (s.phase !== "COMBAT") break;
      stepExpedition(s, input, 1 / 60);
      steps++;
    }
  } finally {
    setActiveRecorder(null);
  }
  assert.equal(s.phase, "VICTORY", "fixture must actually win");
  return encodeRunLog(rec, { seed: SEED, nand: 25, waveMode: "timer", character: "rogue", danger });
}

/** start -> verify -> voucher, the way the client walks it. */
async function startAndVerify(log: RunLog): Promise<{ runToken: string; verify: Awaited<ReturnType<typeof call>> }> {
  // Register the run aged first: `start` is idempotent and keeps the original
  // issuedAt, so the minimum-duration check is satisfied without the test
  // sleeping through it.
  await recordRunStart(RUN_ID, WALLET, Date.now() - 300_000);

  const started = await call({ action: "start", address: WALLET, runId: RUN_ID, seed: SEED });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  const runToken = started.data.runToken as string;
  assert.ok(runToken, "start must return a run token");

  const verify = await call({ action: "verify", address: WALLET, runId: RUN_ID, runToken, log });
  return { runToken, verify };
}

test("start pins the run's seed so a log from another run cannot be attached", async () => {
  const started = await call({ action: "start", address: WALLET, runId: RUN_ID, seed: SEED });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  const runToken = started.data.runToken as string;

  // The token is what the server later compares the log against.
  const other = issueRunTicket(ZERO, RUN_ID, 999);
  assert.notEqual(other.runToken, runToken, "a different seed must mint a different token");
  assert.ok(runToken.includes("."), "token must be signed");
});

test("verify replays a real victory and issues a proof carrying the log's danger", async () => {
  const log = await winningLog(0);
  const { verify } = await startAndVerify(log);

  assert.equal(verify.status, 200, JSON.stringify(verify.data));
  const replayToken = verify.data.replayToken as string;
  assert.ok(replayToken, "a winning log must produce a replay proof");
  assert.equal(verify.data.danger, 0, "the proof must carry the danger from the log itself");
  assert.equal(verify.data.seed, SEED);
  assert.ok(Number(verify.data.steps) > 0, "the proof should say how far the replay got");
});

test("verify refuses a log from a different seed", async () => {
  // Same fight, but registered against another run's seed: this is the shape of
  // taking a danger-5 victory someone else earned and attaching it to your own
  // run, which would otherwise be paid at the top tier.
  const started = await call({ action: "start", address: WALLET, runId: RUN_ID, seed: 999 });
  assert.equal(started.status, 200, JSON.stringify(started.data));

  const log = await winningLog(0);
  const verify = await call({
    action: "verify",
    address: WALLET,
    runId: RUN_ID,
    runToken: started.data.runToken as string,
    log,
  });

  assert.equal(verify.status, 422);
  assert.match(String(verify.data.error), /does not belong to this run/);
});

test("verify refuses a log that never reached a victory", async () => {
  const started = await call({ action: "start", address: WALLET, runId: RUN_ID, seed: SEED });
  const runToken = started.data.runToken as string;

  const s = createInitialState(SEED, 25, { waveMode: "timer", character: "rogue", danger: 0 });
  const rec = new RunRecorder();
  setActiveRecorder(rec);
  const input: InputState = {
    up: false, down: false, left: false, right: false, fire: true,
    dashQueued: false, overclockQueued: false, aimX: 4, aimZ: 0,
    aiAutopilot: true, autoAim: true,
  };
  try {
    for (let i = 0; i < 3000 && s.phase === "COMBAT"; i++) stepExpedition(s, input, 1 / 60);
  } finally {
    setActiveRecorder(null);
  }
  assert.notEqual(s.phase, "VICTORY");

  const verify = await call({
    action: "verify",
    address: WALLET,
    runId: RUN_ID,
    runToken,
    log: await encodeRunLog(rec, { seed: SEED, nand: 25, waveMode: "timer", character: "rogue", danger: 0 }),
  });

  assert.equal(verify.status, 422);
  assert.match(String(verify.data.error), /not VICTORY/);
});

test("an action log with its shop actions stripped does not verify", async () => {
  const started = await call({ action: "start", address: WALLET, runId: RUN_ID, seed: SEED });
  const runToken = started.data.runToken as string;

  const log = await winningLog(0);
  const records = await (async () => {
    const { decodeRunLog } = await import("../sim/expedition/action-log");
    return decodeRunLog(log);
  })();

  // Keep only the step bytes; every purchase and wave start is dropped. A
  // checker that merely counted steps would be fooled — the replay is not.
  const out: number[] = [];
  let i = 0;
  while (i < records.length) {
    const f = records[i++];
    if ((f & 0x80) === 0) {
      out.push(f, records[i], records[i + 1], records[i + 2], records[i + 3]);
      i += 4;
      continue;
    }
    switch (f & 0x7f) {
      case 1: case 2: case 4: case 7: case 8: break;
      case 3: i++; break;
      case 5: case 6: case 9: case 11: case 12: i += 1 + records[i]; break;
      case 10: i += 1 + records[i] + 3; break;
      default: throw new Error(`unexpected code ${f & 0x7f}`);
    }
  }
  const body = new Uint8Array(out.length + 1);
  body[0] = 0;
  body.set(out, 1);

  const verify = await call({
    action: "verify",
    address: WALLET,
    runId: RUN_ID,
    runToken,
    log: { ...log, log: toBase64Url(body) },
  });

  assert.equal(verify.status, 422, "a log with its actions removed must not verify");
});

test("voucher will not pay without a replay proof", async () => {
  const started = await call({ action: "start", address: WALLET, runId: RUN_ID, seed: SEED });
  const runToken = started.data.runToken as string;

  const noProof = await call({ action: "voucher", address: WALLET, runId: RUN_ID, runToken, danger: 5 });
  assert.equal(noProof.status, 422);
  assert.match(String(noProof.data.error), /not been verified/);

  const forged = await call({
    action: "voucher",
    address: WALLET,
    runId: RUN_ID,
    runToken,
    replayToken: "bm90LWEtcmVhbC1wcm9v.Zm9yZ2Vk",
    danger: 5,
  });
  assert.equal(forged.status, 422);
  assert.match(String(forged.data.error), /replay proof/);
});

test("voucher pays the tier from the log, ignoring the danger the client asks for", async () => {
  const log = await winningLog(0);
  const { runToken, verify } = await startAndVerify(log);
  assert.equal(verify.status, 200, JSON.stringify(verify.data));
  const replayToken = verify.data.replayToken as string;

  __setSignerHealth({
    configured: true,
    localSigner: SIGNER,
    onChainSigner: SIGNER,
    matches: true,
    checkedAt: Date.now(),
    error: null,
  });

  // The client claims danger 5 — five times the multiplier — for a run the log
  // says was played on danger 0. The server must pay danger 0.
  const voucher = await call({
    action: "voucher",
    address: WALLET,
    runId: RUN_ID,
    runToken,
    replayToken,
    danger: 5,
  });

  assert.equal(voucher.status, 200, JSON.stringify(voucher.data));
  const claim = voucher.data.claim as { amount: string };
  assert.equal(claim.amount, (await amountForRun(RUN_ID, 0)).toString(), "the tier must come from the replayed log");
  assert.notEqual(claim.amount, (await amountForRun(RUN_ID, 5)).toString(), "the client's danger must not be used");
});

test("a replay proof issued for one run cannot be spent on another", async () => {
  const log = await winningLog(0);
  const { runToken, verify } = await startAndVerify(log);
  assert.equal(verify.status, 200, JSON.stringify(verify.data));

  const other = await call({ action: "start", address: WALLET, runId: "route-test-OTHER", seed: SEED });
  const spent = await call({
    action: "voucher",
    address: WALLET,
    runId: "route-test-OTHER",
    runToken: other.data.runToken as string,
    replayToken: verify.data.replayToken as string,
    danger: 0,
  });

  assert.equal(spent.status, 422);
  assert.match(String(spent.data.error), /different run/);
});

// ---- the holding gate ----------------------------------------------------

test("a run cannot be registered without a wallet", async () => {
  const started = await call({ action: "start", runId: "route-test-NOADDR", seed: SEED });
  assert.equal(started.status, 400);
  assert.match(String(started.data.error), /wallet address is required/);
});

test("start is refused for a wallet that does not hold the required BEM", async () => {
  process.env.TAPEFLY_BEM_GATE = "bem";
  process.env.TAPEFLY_BEM_GATE_MIN = "100000000"; // 1 BEM
  __setGateProbe(async () => 99_999_999n); // one unit short of 1 BEM

  const started = await call({ action: "start", address: WALLET, runId: "route-test-POOR", seed: SEED });
  assert.equal(started.status, 403, JSON.stringify(started.data));
  assert.match(String(started.data.error), /hold at least 1 BEM/);
  assert.equal(started.data.runToken, undefined, "no ticket may be minted for a wallet that cannot claim");
});

test("start is allowed once the wallet holds the required BEM", async () => {
  process.env.TAPEFLY_BEM_GATE = "bem";
  process.env.TAPEFLY_BEM_GATE_MIN = "100000000";
  __setGateProbe(async () => 100_000_000n);

  const started = await call({ action: "start", address: WALLET, runId: "route-test-RICH", seed: SEED });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  assert.ok(started.data.runToken, "a qualifying wallet must get a ticket");
  const policy = started.data.policy as { gate: string; gateMinBem: string };
  assert.equal(policy.gate, "bem");
  assert.equal(policy.gateMinBem, "100000000");
});

test("voucher is refused if the wallet dropped below the requirement before claiming", async () => {
  const log = await winningLog(0);
  const { runToken, verify } = await startAndVerify(log);
  assert.equal(verify.status, 200, JSON.stringify(verify.data));
  const replayToken = verify.data.replayToken as string;

  __setSignerHealth({
    configured: true,
    localSigner: SIGNER,
    onChainSigner: SIGNER,
    matches: true,
    checkedAt: Date.now(),
    error: null,
  });
  // Qualified at start, dumped before claiming: the second check is what stops it.
  process.env.TAPEFLY_BEM_GATE = "bem";
  process.env.TAPEFLY_BEM_GATE_MIN = "100000000";
  __setGateProbe(async () => 0n);

  const voucher = await call({
    action: "voucher",
    address: WALLET,
    runId: RUN_ID,
    runToken,
    replayToken,
    danger: 0,
  });
  assert.equal(voucher.status, 403, JSON.stringify(voucher.data));
  assert.match(String(voucher.data.error), /hold at least 1 BEM/);
});

// ---- public records -------------------------------------------------------

test("a verified victory is written to the public record", async () => {
  const log = await winningLog(0);
  const { verify } = await startAndVerify(log);
  assert.equal(verify.status, 200, JSON.stringify(verify.data));

  const summary = await ledgerSummary();
  const run = summary.runs.find((r) => r.runId === RUN_ID);
  assert.ok(run, "the run must appear in the record");
  assert.equal(run.result?.outcome, "victory");
  assert.equal(run.result?.verified, true, "only a replayed win may be marked verified");
  assert.ok((run.result?.wave ?? 0) >= 12, `wave ${run.result?.wave}`);
  assert.ok((run.result?.kills ?? 0) > 0);
  assert.equal(summary.totals.victories, 1);
});

test("a defeat is stored as self-reported and cannot overwrite a victory", async () => {
  const runId = "route-test-DEFEAT";
  const started = await call({ action: "start", address: WALLET, runId, seed: SEED });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  const runToken = started.data.runToken as string;

  const reported = await call({
    action: "result",
    address: WALLET,
    runId,
    runToken,
    outcome: "defeat",
    wave: 7,
    kills: 321,
    timeSec: 500,
  });
  assert.equal(reported.status, 200, JSON.stringify(reported.data));

  let summary = await ledgerSummary();
  let run = summary.runs.find((r) => r.runId === runId);
  assert.equal(run?.result?.outcome, "defeat");
  assert.equal(run?.result?.verified, false);
  assert.equal(run?.result?.wave, 7);

  // Then the same run is proven a victory by replay...
  const log = await winningLog(0);
  const verify = await call({ action: "verify", address: WALLET, runId, runToken, log });
  assert.equal(verify.status, 200, JSON.stringify(verify.data));

  // ...and a later "defeat" report must not downgrade it.
  await call({ action: "result", address: WALLET, runId, runToken, outcome: "defeat", wave: 1, kills: 1, timeSec: 1 });
  summary = await ledgerSummary();
  run = summary.runs.find((r) => r.runId === runId);
  assert.equal(run?.result?.outcome, "victory");
  assert.equal(run?.result?.verified, true);
});

test("a wallet cannot report a result on someone else's run", async () => {
  const runId = "route-test-OWNED";
  const started = await call({ action: "start", address: WALLET, runId, seed: SEED });
  const runToken = started.data.runToken as string;

  const stolen = await call({
    action: "result",
    address: OTHER,
    runId,
    runToken,
    outcome: "defeat",
    wave: 3,
  });
  assert.equal(stolen.status, 422, JSON.stringify(stolen.data));
  assert.match(String(stolen.data.error), /different wallet/);
});

test("start records the character and danger the player declared", async () => {
  const runId = "route-test-META";
  const started = await call({
    action: "start",
    address: WALLET,
    runId,
    seed: SEED,
    character: "rogue",
    danger: 3,
  });
  assert.equal(started.status, 200, JSON.stringify(started.data));

  const summary = await ledgerSummary();
  const run = summary.runs.find((r) => r.runId === runId);
  assert.equal(run?.character, "rogue");
  assert.equal(run?.danger, 3);
});

// ---- claim a verified win later ------------------------------------------

test("a verified win survives a refresh and can be claimed from /rewards", async () => {
  const log = await winningLog(0);
  const { verify } = await startAndVerify(log);
  assert.equal(verify.status, 200, JSON.stringify(verify.data));

  __setGateProbe(async () => 100_000_000n); // 1 BEM, enough for the reward gate
  __setSignerHealth({ configured: true, localSigner: SIGNER, onChainSigner: SIGNER, matches: true, checkedAt: Date.now(), error: null });
  const before = await call({ action: "pending", address: WALLET });
  assert.equal(before.status, 200, JSON.stringify(before.data));
  const list = before.data.rewards as Array<{ runId: string; verifiedAt: number }>;
  assert.equal(list.length, 1);
  assert.equal(list[0].runId, RUN_ID);
  assert.equal(list[0].verifiedAt > 0, true);

  const claimed = await call({ action: "claim-later", address: WALLET, runId: RUN_ID });
  assert.equal(claimed.status, 200, JSON.stringify(claimed.data));
  assert.ok(claimed.data.signature);

  const after = await call({ action: "pending", address: WALLET });
  assert.equal((after.data.rewards as unknown[]).length, 0, "a claimed reward must leave the pending list");
});

test("claim-later refuses a run that was never verified", async () => {
  const runId = "route-test-UNVERIFIED";
  const started = await call({ action: "start", address: WALLET, runId, seed: SEED });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  const denied = await call({ action: "claim-later", address: WALLET, runId });
  assert.equal(denied.status, 422, JSON.stringify(denied.data));
  assert.match(String(denied.data.error), /no verified reward/);
});

// Keeps the data directory tidy; node:test does not await teardown hooks.
test("cleanup", async () => {
  const { rm } = await import("node:fs/promises");
  await rm(dataDir, { recursive: true, force: true });
  assert.ok(true);
});
