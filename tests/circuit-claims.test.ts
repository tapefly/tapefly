import assert from "node:assert/strict";
import test from "node:test";
import { recoverTypedDataAddress } from "viem";
import {
  CIRCUIT_CLAIM_TYPES,
  brawlClaimReady,
} from "../sim/circuit-claims";
import {
  claimDomain,
  claimSignerAccount,
  circuitClaimTokenId,
  signCircuitClaim,
} from "../sim/circuit-claims-server";
import {
  buy,
  fight,
  newRun,
  replayRunActions,
  type RunAction,
} from "../sim/arena";
import { encodeDesign } from "../sim/workshop/codec";
import { WSOLUTIONS } from "../sim/workshop/solutions";
import { POST as requestVoucher } from "../app/api/v1/claims/voucher/route";
import { POST as requestAttempt } from "../app/api/v1/claims/attempt/route";

process.env.TAPEFLY_CLAIM_SIGNER_KEY = `0x${"11".repeat(32)}`;
process.env.NEXT_PUBLIC_PASSPORT721_CONTRACT = "";
process.env.NEXT_PUBLIC_PASSPORT721_SOLD_OUT = "false";
process.env.NEXT_PUBLIC_TAPEFLY_CLAIMS_CONTRACT = "0x1000000000000000000000000000000000000001";

test("brawl actions replay from the exact same starting run", () => {
  const date = "2026-11-17";
  let run = newRun(date);
  const biteSlot = run.shop.findIndex((offer) => offer?.kind === "chip" && offer.id === "bite");
  assert.ok(biteSlot >= 0);

  const actions: RunAction[] = [{ kind: "buy", slot: biteSlot }];
  run = buy(run, biteSlot);
  while (!run.over) {
    actions.push({ kind: "fight" });
    run = fight(run).run;
  }

  const replay = replayRunActions(date, actions);
  assert.equal(replay.over, run.over);
  assert.equal(replay.wins, run.wins);
  assert.equal(replay.lives, run.lives);
  assert.deepEqual(replay.chips, run.chips);
  assert.deepEqual(replay.actions, actions);
});

test("a Brawl Genesis Passport needs one run with at least three wins", () => {
  assert.equal(brawlClaimReady({ wins: 2, actions: [{ kind: "fight" }] }), false);
  assert.equal(brawlClaimReady({ wins: 3, actions: [] }), false);
  assert.equal(brawlClaimReady({ wins: 3, actions: [{ kind: "fight" }] }), true);
});

test("brawl replay rejects a no-op claim action", () => {
  const date = "2026-11-17";
  const run = newRun(date);
  const biteSlot = run.shop.findIndex((offer) => offer?.kind === "chip" && offer.id === "bite");
  assert.ok(biteSlot >= 0);
  assert.throws(() => replayRunActions(date, [
    { kind: "buy", slot: biteSlot },
    { kind: "buy", slot: biteSlot },
  ]));
});

test("claim vouchers bind the recipient and token id to the signer", async () => {
  const account = claimSignerAccount();
  const domain = claimDomain();
  assert.ok(account);
  assert.ok(domain);

  const recipient = "0x2000000000000000000000000000000000000002";
  const activityId = `0x${"22".repeat(32)}` as const;
  const circuitHash = `0x${"33".repeat(32)}` as const;
  const first = await signCircuitClaim({
    recipient,
    mode: 1,
    seasonId: 1,
    activityCode: 7,
    activityId,
    circuitHash,
    gateCount: 23,
    depth: 6,
    stateBits: 4,
    score: 314,
  });
  const second = await signCircuitClaim({
    recipient,
    mode: 1,
    seasonId: 1,
    activityCode: 7,
    activityId,
    circuitHash,
    gateCount: 23,
    depth: 6,
    stateBits: 4,
    score: 314,
  });

  assert.equal(first.tokenId, second.tokenId);
  assert.equal(
    first.tokenId,
    circuitClaimTokenId({ recipient, mode: 1, seasonId: 1, activityId }).toString(),
  );
  const recovered = await recoverTypedDataAddress({
    domain,
    types: CIRCUIT_CLAIM_TYPES,
    primaryType: "CircuitClaim",
    message: { ...first.claim, deadline: BigInt(first.claim.deadline) },
    signature: first.signature,
  });
  assert.equal(recovered.toLowerCase(), account.address.toLowerCase());
});

test("a Workshop claim verifies three cleared levels", async () => {
  const clearedAt = Date.now();
  const levels = ["liftoff", "curve", "eyes"].map((level) => ({
    level,
    code: encodeDesign(WSOLUTIONS[level]),
    clearedAt,
  }));
  const attemptRequest = new Request("http://tapefly.test/api/v1/claims/attempt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      address: "0x2000000000000000000000000000000000000002",
      mode: "workshop",
      payload: { levels },
    }),
  });
  const attemptResponse = await requestAttempt(attemptRequest);
  assert.equal(attemptResponse.status, 200);
  const attempt = await attemptResponse.json();
  assert.equal(attempt.summary.clearedLevels, 3);
  assert.equal(attempt.mode, 1);

  const request = new Request("http://tapefly.test/api/v1/claims/voucher", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      address: "0x2000000000000000000000000000000000000002",
      attemptToken: attempt.attemptToken,
    }),
  });
  const response = await requestVoucher(request);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.summary.clearedLevels, 3);
  assert.equal(body.summary.levels.length, 3);
  assert.equal(body.claim.activityCode, 3);
  assert.equal(typeof body.claim.circuitHash, "string");
});

test("a Workshop claim rejects the sandbox as one of the three levels", async () => {
  const clearedAt = Date.now();
  const levels = ["liftoff", "curve", "sandbox"].map((level) => ({
    level,
    code: encodeDesign(WSOLUTIONS[level] ?? WSOLUTIONS.liftoff),
    clearedAt,
  }));
  const request = new Request("http://tapefly.test/api/v1/claims/attempt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      address: "0x2000000000000000000000000000000000000002",
      mode: "workshop",
      payload: { levels },
    }),
  });
  const response = await requestAttempt(request);
  assert.equal(response.status, 422);
  const body = await response.json();
  assert.match(body.error, /formal level|decodable design|clear time/);
});

test("a Brawl claim requires three verified wins", async () => {
  // the claim proof only accepts results from the *current* season; use today
  const date = new Date().toISOString().slice(0, 10);
  let run = newRun(date);
  const biteSlot = run.shop.findIndex((offer) => offer?.kind === "chip" && offer.id === "bite");
  const actions: RunAction[] = [{ kind: "buy", slot: biteSlot }];
  run = buy(run, biteSlot);
  while (!run.over && run.wins < 2) {
    actions.push({ kind: "fight" });
    run = fight(run).run;
  }

  const request = new Request("http://tapefly.test/api/v1/claims/attempt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      address: "0x2000000000000000000000000000000000000002",
      mode: "brawl",
      payload: { date, actions },
    }),
  });
  const response = await requestAttempt(request);
  assert.equal(response.status, 422);
  const body = await response.json();
  assert.match(body.error, /three verified Brawl fights/);
});

test("a Brawl claim rejects a future date", async () => {
  const future = new Date(Date.now() + 8 * 86_400_000).toISOString().slice(0, 10);
  const request = new Request("http://tapefly.test/api/v1/claims/attempt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      address: "0x2000000000000000000000000000000000000002",
      mode: "brawl",
      payload: { date: future, actions: [{ kind: "fight" }] },
    }),
  });
  const response = await requestAttempt(request);
  assert.equal(response.status, 422);
  const body = await response.json();
  assert.match(body.error, /future date/);
});

test("a Brawl claim rejects a historical season", async () => {
  const request = new Request("http://tapefly.test/api/v1/claims/attempt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      address: "0x2000000000000000000000000000000000000002",
      mode: "brawl",
      payload: { date: "2026-10-12", actions: [{ kind: "fight" }] },
    }),
  });
  const response = await requestAttempt(request);
  assert.equal(response.status, 422);
  const body = await response.json();
  assert.match(body.error, /current Brawl season/);
});

