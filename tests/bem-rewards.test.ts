import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  amountForRun,
  rewardPolicy,
  checkRewardAllowed,
  issueRunTicket,
  recordClaim,
  recordRunStart,
  signBemReward,
  verifyRunTicket,
  __setPoolProbe,
} from "../sim/bem-rewards";

const SIGNER = `0x${"11".repeat(32)}`;
const SECRET = `0x${"22".repeat(32)}`;
const CONTRACT = `0x${"33".repeat(20)}`;
const WALLET = `0x${"aa".repeat(20)}`;
const OTHER = `0x${"bb".repeat(20)}`;

let dataDir: string;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "bem-test-"));
  process.env.TAPEFLY_CLAIM_SIGNER_KEY = SIGNER;
  process.env.TAPEFLY_BEM_REWARD_SECRET = SECRET;
  process.env.NEXT_PUBLIC_BEMCLAIM_CONTRACT = CONTRACT;
  process.env.TAPEFLY_BEM_DATA_DIR = dataDir;
  process.env.TAPEFLY_BEM_DAILY_RUNS = "2";
  process.env.TAPEFLY_BEM_DAILY_WALLET = "3000000000"; // 30 BEM so only the total cap bites
  process.env.TAPEFLY_BEM_TOTAL_WALLET = "2000000000"; // 20 BEM
  process.env.TAPEFLY_BEM_MIN_RUN_SEC = "5";
  process.env.TAPEFLY_BEM_MAX_RUN_SEC = "21600"; // 6h
  process.env.TAPEFLY_BEM_GATE = "none";
  // Fixed pool so the share-based amount is deterministic here: 10 BEM in the
  // contract, 3 BEM per-claim ceiling (the deployed values).
  __setPoolProbe(async () => ({ pool: 1_000_000_000n, maxPerClaim: 300_000_000n }));
  delete (globalThis as { __tapeflyBemSignerHealth?: unknown }).__tapeflyBemSignerHealth;
});

test("amount is deterministic for a run and lands on a pool share at danger 0", async () => {
  const a = await amountForRun("run-0001", 0);
  const b = await amountForRun("run-0001", 0);
  assert.equal(a, b, "same runId must yield the same amount");
  // 10 BEM pool: 1% / 3% / 8% shares
  const tiers = [10_000_000n, 30_000_000n, 80_000_000n];
  assert.ok(tiers.includes(a), `amount ${a} should be one of ${tiers}`);
});

test("higher danger never lowers the amount", async () => {
  const base = await amountForRun("run-0002", 0);
  const hard = await amountForRun("run-0002", 5);
  assert.ok(hard >= base, "danger bonus must not reduce the reward");
});

test("the amount is a share of the pool, never above it or the per-claim cap", async () => {
  // A tiny pool is the case the old fixed table got wrong: it would sign 1 BEM
  // against 0.38 BEM and revert on chain.
  __setPoolProbe(async () => ({ pool: 38_618_500n, maxPerClaim: 300_000_000n })); // 0.386 BEM
  const amount = await amountForRun("run-tiny-pool", 5);
  assert.ok(amount <= 38_618_500n, "must never exceed the pool");
  assert.ok(amount > 0n, "must never be zero");

  // A pool refilled daily only ever raises the amount: same run, bigger pool.
  __setPoolProbe(async () => ({ pool: 10_000_000_000n, maxPerClaim: 300_000_000n })); // 100 BEM
  const refilled = await amountForRun("run-tiny-pool", 5);
  assert.ok(refilled > amount, "a topped-up pool must pay more, not less");

  // ...but the contract's per-claim ceiling still bites.
  __setPoolProbe(async () => ({ pool: 10_000_000_000n, maxPerClaim: 1_000_000n })); // 0.01 BEM cap
  const capped = await amountForRun("run-tiny-pool", 5);
  assert.equal(capped, 1_000_000n, "maxPerClaim is a hard ceiling");
});

test("an empty pool refuses to size a reward instead of signing a dead voucher", async () => {
  __setPoolProbe(async () => ({ pool: 0n, maxPerClaim: 300_000_000n }));
  await assert.rejects(() => amountForRun("run-broke", 0), /pool is empty/);
});

test("the holding gate defaults to 1 BEM", () => {
  // No TAPEFLY_BEM_GATE_MIN in this suite: this is the number an operator who
  // forgets to configure anything gets, so it must not be a surprise.
  delete process.env.TAPEFLY_BEM_GATE_MIN;
  assert.equal(rewardPolicy().gateMinBem, 100_000_000n);
});

test("run ticket round-trips and rejects tampering", () => {
  const { runToken } = issueRunTicket(WALLET, "run-0003");
  const ticket = verifyRunTicket(runToken);
  assert.equal(ticket.recipient.toLowerCase(), WALLET.toLowerCase());
  assert.equal(ticket.runId, "run-0003");

  const [encoded, sig] = runToken.split(".");
  const tampered = Buffer.from(
    JSON.stringify({ ...ticket, runId: "run-EVIL" }),
    "utf8",
  ).toString("base64url");
  assert.throws(() => verifyRunTicket(`${tampered}.${sig}`), /invalid run ticket signature/);
  assert.ok(encoded.length > 0);
});

test("signBemReward produces a payable-shaped voucher", async () => {
  const signed = await signBemReward({ recipient: WALLET, amount: 5_000_000n });
  assert.equal(signed.claim.recipient.toLowerCase(), WALLET.toLowerCase());
  assert.equal(signed.claim.amount, "5000000");
  assert.equal(signed.contract.toLowerCase(), CONTRACT.toLowerCase());
  assert.equal(signed.signature.length, 132, "65-byte signature");
  assert.ok(signed.claim.deadline > Math.floor(Date.now() / 1000));
  assert.match(signed.claim.nonce, /^0x[0-9a-f]{64}$/);
});

test("one runId can only be claimed once", async () => {
  await recordRunStart("run-0004", WALLET, Date.now() - 60_000);
  const amount = await amountForRun("run-0004", 0);
  const first = await checkRewardAllowed(WALLET, "run-0004", amount);
  assert.equal(first.ok, true);
  await recordClaim(WALLET, "run-0004", amount);
  const second = await checkRewardAllowed(WALLET, "run-0004", amount);
  assert.equal(second.ok, false);
});

test("a run must be started before it can be claimed", async () => {
  const res = await checkRewardAllowed(WALLET, "run-never-started", 5_000_000n);
  assert.equal(res.ok, false);
});

test("a run belongs to the wallet that started it", async () => {
  await recordRunStart("run-0005", WALLET, Date.now() - 60_000);
  const res = await checkRewardAllowed(OTHER, "run-0005", 5_000_000n);
  assert.equal(res.ok, false);
});

test("daily run count is capped per wallet", async () => {
  // DAILY_RUNS = 2
  await recordRunStart("run-0006", WALLET, Date.now() - 60_000);
  await recordRunStart("run-0007", WALLET, Date.now() - 60_000);
  await recordRunStart("run-0008", WALLET, Date.now() - 60_000);
  const amount = 1_000_000n; // small, so only the count limit bites

  assert.equal((await checkRewardAllowed(WALLET, "run-0006", amount)).ok, true);
  await recordClaim(WALLET, "run-0006", amount);
  assert.equal((await checkRewardAllowed(WALLET, "run-0007", amount)).ok, true);
  await recordClaim(WALLET, "run-0007", amount);
  const third = await checkRewardAllowed(WALLET, "run-0008", amount);
  assert.equal(third.ok, false, "third run of the day must be rejected");
});

test("total BEM per wallet is capped", async () => {
  // TOTAL_WALLET = 20 BEM, DAILY_WALLET = 10 BEM; use big single runs
  await recordRunStart("run-0009", WALLET, Date.now() - 60_000);
  await recordRunStart("run-0010", WALLET, Date.now() - 60_000);
  const amount = 1_000_000_000n; // 10 BEM
  assert.equal((await checkRewardAllowed(WALLET, "run-0009", amount)).ok, true);
  await recordClaim(WALLET, "run-0009", amount);
  // next 10 BEM would hit the daily 10 BEM cap exactly at limit -> allowed, then total is 20
  assert.equal((await checkRewardAllowed(WALLET, "run-0010", amount)).ok, true);
  await recordClaim(WALLET, "run-0010", amount);
  // a third 10 BEM would exceed the 20 BEM total cap
  await recordRunStart("run-0011", WALLET, Date.now() - 60_000);
  const res = await checkRewardAllowed(WALLET, "run-0011", amount);
  assert.equal(res.ok, false, "total wallet cap must reject");
});

// ---- minimum run duration ------------------------------------------------

test("a run claimed immediately is rejected, then accepted after the minimum", async () => {
  // MIN_RUN_SEC = 5 in this suite
  const start = Date.now();
  await recordRunStart("run-fast-01", WALLET, start);
  const amount = 1_000_000n;

  const tooSoon = await checkRewardAllowed(WALLET, "run-fast-01", amount, start + 1_000);
  assert.equal(tooSoon.ok, false, "1s old run must not pay out");
  assert.match((tooSoon as { reason: string }).reason, /too short/);

  const justOld = await checkRewardAllowed(WALLET, "run-fast-01", amount, start + 5_000);
  assert.equal(justOld.ok, true, "5s old run must pay out at a 5s minimum");
});

test("re-registering a run does not reset its clock", async () => {
  const start = Date.now();
  await recordRunStart("run-clock-01", WALLET, start);
  // a client that re-registers right before claiming must not buy more time
  await recordRunStart("run-clock-01", WALLET, start + 4_000);
  const res = await checkRewardAllowed(WALLET, "run-clock-01", 1_000_000n, start + 4_500);
  assert.equal(res.ok, false, "the original issuedAt must survive a re-register");
});

test("a run older than the maximum window expires", async () => {
  const start = Date.now();
  await recordRunStart("run-stale-01", WALLET, start);
  // MAX_RUN_SEC default is 6h
  const res = await checkRewardAllowed(WALLET, "run-stale-01", 1_000_000n, start + 7 * 60 * 60 * 1000);
  assert.equal(res.ok, false);
  assert.match((res as { reason: string }).reason, /expired/);
});

// ---- pre-wallet registration --------------------------------------------

test("a run registered with no wallet binds to the first claimer", async () => {
  await recordRunStart("run-anon-01", null, Date.now() - 60_000);
  const first = await checkRewardAllowed(WALLET, "run-anon-01", 1_000_000n);
  assert.equal(first.ok, true);

  // once bound, a different wallet cannot take it
  const stolen = await checkRewardAllowed(OTHER, "run-anon-01", 1_000_000n);
  assert.equal(stolen.ok, false);
  assert.match((stolen as { reason: string }).reason, /different wallet/);
});

test("a run registered for a specific wallet rejects another wallet", async () => {
  await recordRunStart("run-bound-01", WALLET, Date.now() - 60_000);
  const res = await checkRewardAllowed(OTHER, "run-bound-01", 1_000_000n);
  assert.equal(res.ok, false);
});

// ---- run ticket ----------------------------------------------------------

test("a tampered run ticket is rejected", () => {
  const { runToken } = issueRunTicket(WALLET, "run-ticket-01");
  const [encoded, sig] = runToken.split(".");
  const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as { runId: string };
  const forged = Buffer.from(JSON.stringify({ ...payload, runId: "run-EVIL-9999" }), "utf8").toString("base64url");
  assert.throws(() => verifyRunTicket(`${forged}.${sig}`), /invalid run ticket signature/);
});

test("an expired run ticket is rejected", () => {
  // Re-sign with the known secret so the HMAC is honest and *expiry* is what
  // fails — otherwise the signature check masks the branch under test.
  const { runToken } = issueRunTicket(WALLET, "run-ticket-02");
  const [encoded] = runToken.split(".");
  const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Record<string, number>;
  const staleBody = Buffer.from(
    JSON.stringify({ ...payload, issuedAt: payload.issuedAt - 3600, expiresAt: payload.expiresAt - 3600 }),
    "utf8",
  ).toString("base64url");
  const resigned = createHmac("sha256", Buffer.from(SECRET.slice(2), "hex"))
    .update(staleBody)
    .digest("base64url");
  assert.throws(() => verifyRunTicket(`${staleBody}.${resigned}`), /expired/);
});
