import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { passport721SoldOut } from "@/sim/circuit-claims";
import { signCircuitClaim, verifyClaimAttempt } from "@/sim/circuit-claims-server";
import { rateLimit, rateLimitedResponse, requestIp } from "@/sim/claim-rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(req: Request) {
  if (passport721SoldOut()) {
    return bad("The 6,666 Genesis Passports have all been claimed", 410);
  }
  const ipLimit = rateLimit(`claim-voucher:ip:${requestIp(req)}`, 30, 10 * 60_000);
  if (!ipLimit.ok) return rateLimitedResponse(ipLimit.retryAfter);

  const text = await req.text();
  if (text.length > 16_000) return bad("body too large", 413);
  let body: { address?: unknown; attemptToken?: unknown };
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    return bad("body must be JSON");
  }
  const address = typeof body.address === "string" && isAddress(body.address) ? body.address : null;
  if (!address) return bad("a valid wallet address is required");
  if (typeof body.attemptToken !== "string" || !body.attemptToken) {
    return bad("a verified claim attempt is required");
  }
  const walletLimit = rateLimit(`claim-voucher:wallet:${address.toLowerCase()}`, 12, 10 * 60_000);
  if (!walletLimit.ok) return rateLimitedResponse(walletLimit.retryAfter);

  let attempt;
  try {
    attempt = verifyClaimAttempt(body.attemptToken);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "invalid claim attempt", 422);
  }
  if (attempt.recipient.toLowerCase() !== address.toLowerCase()) {
    return bad("claim attempt belongs to a different wallet", 403);
  }

  try {
    const proof = attempt.proof;
    const voucher = await signCircuitClaim({
      recipient: address,
      mode: proof.mode,
      seasonId: proof.seasonId,
      activityCode: proof.activityCode,
      activityId: proof.activityId,
      circuitHash: proof.circuitHash,
      gateCount: proof.gateCount,
      depth: proof.depth,
      stateBits: proof.stateBits,
      score: proof.score,
    });
    return NextResponse.json({
      ...voucher,
      chainId: 196,
      summary: proof.summary,
      payloadHash: proof.payloadHash,
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "could not sign the claim", 503);
  }
}
