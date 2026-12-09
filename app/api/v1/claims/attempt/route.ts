import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { ClaimProofError, verifyClaimPayload } from "@/sim/circuit-claim-proof";
import { passport721SoldOut } from "@/sim/circuit-claims";
import { claimDomain, claimSignerAccount, issueClaimAttempt } from "@/sim/circuit-claims-server";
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
  if (!claimSignerAccount() || !claimDomain()) {
    return bad("Genesis Passport signing is not configured on this deployment", 503);
  }

  const ipLimit = rateLimit(`claim-attempt:ip:${requestIp(req)}`, 24, 10 * 60_000);
  if (!ipLimit.ok) return rateLimitedResponse(ipLimit.retryAfter);

  const text = await req.text();
  if (text.length > 32_000) return bad("body too large", 413);
  let body: { address?: unknown; mode?: unknown; payload?: unknown };
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    return bad("body must be JSON");
  }
  const address = typeof body.address === "string" && isAddress(body.address) ? body.address : null;
  if (!address) return bad("a valid wallet address is required");
  const walletLimit = rateLimit(`claim-attempt:wallet:${address.toLowerCase()}`, 8, 10 * 60_000);
  if (!walletLimit.ok) return rateLimitedResponse(walletLimit.retryAfter);

  try {
    const proof = await verifyClaimPayload(address, body.mode, body.payload);
    const attempt = issueClaimAttempt(address, proof);
    return NextResponse.json({
      chainId: 196,
      ...attempt,
      mode: proof.mode,
      seasonId: proof.seasonId,
      payloadHash: proof.payloadHash,
      summary: proof.summary,
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof ClaimProofError) return bad(error.message, error.status);
    return bad(error instanceof Error ? error.message : "could not verify this claim", 422);
  }
}
