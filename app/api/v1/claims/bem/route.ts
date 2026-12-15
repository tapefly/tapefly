import { NextResponse } from "next/server";
import { isAddress } from "viem";
import {
  amountForRun,
  bemRewardContractAddress,
  claimSignerAccount,
  checkRewardAllowed,
  issueReplayProof,
  issueRunTicket,
  recordClaim,
  recordRunStart,
  recordRunResult,
  recordVerification,
  pendingRewards,
  claimableRun,
  rewardPolicy,
  signBemReward,
  signerHealth,
  sybilGateStatus,
  verifyReplayProof,
  verifyRunTicket,
  type BemReplayProof,
  type BemRunTicket,
} from "@/sim/bem-rewards";
import { replayRun } from "@/sim/expedition/replay";
import type { RunLog } from "@/sim/expedition/action-log";
import { rateLimit, rateLimitedResponse, requestIp } from "@/sim/claim-rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const RUN_ID_RE = /^[A-Za-z0-9._:-]{8,128}$/;

/** An action log is a whole fight; every other action is a handful of fields. */
const LOG_BODY_LIMIT = 1024 * 1024;
const SMALL_BODY_LIMIT = 8_000;

const clampDanger = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(5, Math.floor(v))) : 0;

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

/**
 * POST /api/v1/claims/bem
 *
 * { action: "start",   address, runId, seed }         -> runToken (wallet must hold the gate minimum)
 * { action: "verify",  address, runId, runToken, log } -> replayToken (server re-ran the fight)
 * { action: "voucher", address, runId, runToken, replayToken }
 *                                                      -> signed BEM RewardClaim voucher
 *
 * A wallet must hold `policy.gateMinBem` BEM (5 by default) before a run may
 * begin, and again when it pays out. Connecting a wallet is not enough: the
 * balance is read from the chain, so an empty wallet never gets a ticket.
 *
 * `verify` is what makes a victory mean anything: the server re-runs the logged
 * inputs through its own engine and only pays out when that engine reaches
 * VICTORY. The tier it pays is taken from that log, not from the request.
 *
 * Anti-farm: IP + wallet rate limits, one reward per runId, per-wallet daily
 * and total caps (server), plus on-chain maxPerClaim/maxPerUser/maxTotal.
 */
export async function POST(req: Request) {
  if (!bemRewardContractAddress() || !claimSignerAccount()) {
    return bad("BEM reward signing is not configured on this deployment", 503);
  }

  const ip = requestIp(req);
  const ipLimit = rateLimit(`bem:ip:${ip}`, 30, 10 * 60_000);
  if (!ipLimit.ok) return rateLimitedResponse(ipLimit.retryAfter);

  const text = await req.text();
  if (text.length > LOG_BODY_LIMIT) return bad("body too large", 413);
  let body: {
    action?: unknown;
    address?: unknown;
    runId?: unknown;
    runToken?: unknown;
    replayToken?: unknown;
    danger?: unknown;
    seed?: unknown;
    log?: unknown;
    character?: unknown;
    outcome?: unknown;
    wave?: unknown;
    kills?: unknown;
    timeSec?: unknown;
  };
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    return bad("body must be JSON");
  }
  if (body.action !== "verify" && text.length > SMALL_BODY_LIMIT) return bad("body too large", 413);

  const address = typeof body.address === "string" && isAddress(body.address) ? body.address : null;
  // Every action is tied to a wallet. `start` used to run before the player
  // picked one; now a run may not begin at all without a wallet, so the gate
  // below can be enforced from the first second of play rather than at claim.
  if (!address) return bad("a valid wallet address is required");
  {
    const walletLimit = rateLimit(`bem:wallet:${address.toLowerCase()}`, 20, 10 * 60_000);
    if (!walletLimit.ok) return rateLimitedResponse(walletLimit.retryAfter);
  }

  const runId = typeof body.runId === "string" && RUN_ID_RE.test(body.runId) ? body.runId : null;
  // `pending` lists every verified win for a wallet, so it has no runId.
  if (!runId && body.action !== "pending") return bad("a valid runId is required");

  if (body.action === "pending") {
    return json({ rewards: await pendingRewards(address) });
  }
  if (!runId) return bad("a valid runId is required");

  if (body.action === "start") {
    // Gate first, before the run is remembered: a wallet that could never
    // claim should not be able to farm a run either, and rejecting here means
    // no ticket is ever minted for it.
    const gate = await sybilGateStatus(address);
    if (!gate.ok) return bad(gate.reason, 403);

    const seed = typeof body.seed === "number" && Number.isFinite(body.seed) ? Math.floor(body.seed) : 0;
    const character =
      typeof body.character === "string" && /^[A-Za-z0-9_-]{1,24}$/.test(body.character)
        ? body.character
        : undefined;
    const dangerRaw = Number(body.danger);
    const danger = Number.isFinite(dangerRaw) ? Math.max(0, Math.min(5, Math.floor(dangerRaw))) : undefined;
    try {
      await recordRunStart(runId, address, Date.now(), { seed, character, danger });
    } catch (error) {
      return bad(error instanceof Error ? error.message : "could not start this run", 409);
    }
    const ticket = issueRunTicket(address, runId, seed);
    const policy = rewardPolicy();
    return json({
      chainId: 196,
      runId,
      ...ticket,
      // BigInts serialise as strings so the client can display the caps
      policy: {
        dailyRunsPerWallet: policy.dailyRunsPerWallet,
        dailyBemPerWallet: policy.dailyBemPerWallet.toString(),
        totalBemPerWallet: policy.totalBemPerWallet.toString(),
        minRunSeconds: policy.minRunSeconds,
        maxRunSeconds: policy.maxRunSeconds,
        gate: policy.gate,
        gateMinBem: policy.gateMinBem.toString(),
      },
    });
  }

  if (body.action === "verify") {
    // Re-run the fight on the server. This is the difference between "the
    // client says it won" and "the run was won": the phase we read is the one
    // our own engine reaches from the recorded inputs, not a field the page
    // could have assigned before sending it.
    if (typeof body.runToken !== "string" || !body.runToken) return bad("a run token is required", 422);
    let ticket: BemRunTicket;
    try {
      ticket = verifyRunTicket(body.runToken);
    } catch (error) {
      return bad(error instanceof Error ? error.message : "invalid run token", 422);
    }
    if (ticket.runId !== runId) return bad("this run token belongs to a different run", 422);
    // `start` now always binds a wallet, so a token for another wallet is
    // never legitimate — there is no "unclaimed run" case left to allow.
    if (ticket.recipient.toLowerCase() !== address.toLowerCase()) {
      return bad("this run token belongs to a different wallet", 422);
    }

    const log = body.log;
    if (!log || typeof log !== "object") return bad("an action log is required", 422);
    const runLog = log as RunLog;
    if (runLog.v !== 1 || typeof runLog.log !== "string" || runLog.log.length === 0) {
      return bad("malformed action log", 422);
    }
    // The log has to be from the run this token registered. Without this, anyone
    // could attach a danger-5 victory they did not play to their own run, and
    // `amountForRun` would pay the top tier for it.
    if (runLog.seed !== ticket.seed) return bad("this action log does not belong to this run", 422);

    const result = await replayRun(runLog);
    if (!result.ok) return bad(result.reason ?? "this run did not end in a victory", 422);
    // This is the only place a victory enters the public record, and it is
    // written from our own replay, never from the request body.
    await recordRunResult(runId, {
      outcome: "victory",
      wave: result.stats?.wave ?? 1,
      kills: result.stats?.kills ?? 0,
      timeSec: result.stats?.timeSec ?? 0,
      verified: true,
      at: Date.now(),
    });
    // Persist the proof data too: after a page refresh the client no longer
    // has its tokens, but the verified win is still claimable from /rewards.
    await recordVerification(runId, {
      danger: clampDanger(runLog.danger),
      seed: runLog.seed,
      nand: Number.isFinite(runLog.nand) ? Math.floor(runLog.nand) : 25,
      character: typeof runLog.character === "string" && runLog.character ? runLog.character : "standard",
      waveMode: runLog.waveMode === "clear" ? "clear" : "timer",
      steps: result.steps,
      at: Date.now(),
    });

    try {
      const proof = issueReplayProof({
        runId,
        danger: clampDanger(runLog.danger),
        seed: runLog.seed,
        nand: Number.isFinite(runLog.nand) ? runLog.nand : 25,
        waveMode: runLog.waveMode === "clear" ? "clear" : "timer",
        character: typeof runLog.character === "string" && runLog.character ? runLog.character : "standard",
        steps: result.steps,
      });
      return json({
        runId,
        ...proof,
        // Echoed back so the popup can show what was actually verified. Nothing
        // secret: the player knows the difficulty they played, and the amount
        // only arrives with the voucher.
        danger: clampDanger(runLog.danger),
        seed: runLog.seed,
        steps: result.steps,
      });
    } catch (error) {
      return bad(error instanceof Error ? error.message : "could not verify this run", 422);
    }
  }

  if (body.action === "result") {
    // A defeat is self-reported: no replay can prove a loss. It is stored for
    // the public record with `verified: false`, and can never overwrite a
    // victory our replay produced (recordRunResult refuses that).
    if (typeof body.runToken !== "string" || !body.runToken) return bad("a run token is required", 422);
    let ticket: BemRunTicket;
    try {
      ticket = verifyRunTicket(body.runToken);
    } catch (error) {
      return bad(error instanceof Error ? error.message : "invalid run token", 422);
    }
    if (ticket.runId !== runId) return bad("this run token belongs to a different run", 422);
    if (ticket.recipient.toLowerCase() !== address.toLowerCase()) {
      return bad("this run token belongs to a different wallet", 422);
    }
    if (body.outcome !== "defeat") return bad("only a defeat can be reported", 422);
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : 0);
    const stored = await recordRunResult(runId, {
      outcome: "defeat",
      wave: num(body.wave),
      kills: num(body.kills),
      timeSec: num(body.timeSec),
      verified: false,
      at: Date.now(),
    });
    return json({ runId, stored });
  }


  if (body.action === "claim-later") {
    // A verified victory survives a refresh; the server re-derives the danger
    // from its own stored proof, never from the request.
    const v = await claimableRun(address, runId);
    if (!v) return bad("this run has no verified reward waiting", 422);

    const gate = await sybilGateStatus(address);
    if (!gate.ok) return bad(gate.reason, 403);
    const health = await signerHealth();
    if (health.configured && health.checkedAt && !health.matches) {
      return bad("reward signing is temporarily unavailable (signer mismatch)", 503);
    }

    let amount: bigint;
    try {
      amount = await amountForRun(runId, v.danger);
    } catch (error) {
      return bad(error instanceof Error ? error.message : "could not size this reward", 503);
    }
    const allowed = await checkRewardAllowed(address, runId, amount);
    if (!allowed.ok) return bad(allowed.reason, 429);

    try {
      const signed = await signBemReward({ recipient: address, amount });
      await recordClaim(address, runId, amount);
      return json({ chainId: 196, runId, ...signed });
    } catch (error) {
      return bad(error instanceof Error ? error.message : "could not issue this reward", 422);
    }
  }

  if (body.action === "voucher") {
    if (typeof body.runToken !== "string" || !body.runToken) {
      return bad("a run token is required", 422);
    }
    // The ticket is the server's own word that this run was registered for
    // this wallet. Verifying it here is what makes `start` mean anything.
    let ticket: BemRunTicket;
    try {
      ticket = verifyRunTicket(body.runToken);
    } catch (error) {
      return bad(error instanceof Error ? error.message : "invalid run token", 422);
    }
    if (ticket.runId !== runId) {
      return bad("this run token belongs to a different run", 422);
    }
    if (ticket.recipient.toLowerCase() !== address.toLowerCase()) {
      return bad("this run token belongs to a different wallet", 422);
    }

    // The payout tier comes from the replayed log, never from the request. The
    // client also sends its own `danger`, and that is exactly the number
    // `amountForRun` scales by — trusting it would let anyone ask for the top
    // tier. Only a proof our own replay issued can set it.
    if (typeof body.replayToken !== "string" || !body.replayToken) {
      return bad("this run has not been verified yet", 422);
    }
    let proof: BemReplayProof;
    try {
      proof = verifyReplayProof(body.replayToken);
    } catch (error) {
      return bad(error instanceof Error ? error.message : "invalid replay proof", 422);
    }
    if (proof.runId !== runId) return bad("this replay proof belongs to a different run", 422);

    const danger = clampDanger(proof.danger);

    // Sybil gate before any amount is derived: a non-holder never learns a
    // roll. Checked again here because a run can be held for hours — the
    // balance that qualified the wallet at `start` may be gone by claim time.
    const gate = await sybilGateStatus(address);
    if (!gate.ok) return bad(gate.reason, 403);

    // Key-rotation alarm: if the contract's signer is not our key, every
    // voucher we sign would revert — better to say so than to take the money.
    const health = await signerHealth();
    if (health.configured && health.checkedAt && !health.matches) {
      return bad("reward signing is temporarily unavailable (signer mismatch)", 503);
    }

    // amount is derived server-side from the runId and the live pool; the
    // client cannot choose it, and it can never exceed what the contract holds
    let amount: bigint;
    try {
      amount = await amountForRun(runId, danger);
    } catch (error) {
      return bad(error instanceof Error ? error.message : "could not size this reward", 503);
    }
    const allowed = await checkRewardAllowed(address, runId, amount);
    if (!allowed.ok) return bad(allowed.reason, 429);

    try {
      const signed = await signBemReward({ recipient: address, amount });
      await recordClaim(address, runId, amount);
      return json({ chainId: 196, ...signed });
    } catch (error) {
      return bad(error instanceof Error ? error.message : "could not issue this reward", 422);
    }
  }

  return bad("unknown action", 400);
}
