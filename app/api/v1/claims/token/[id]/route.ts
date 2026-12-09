import { NextResponse } from "next/server";
import { CLAIM_MODE } from "@/sim/circuit-claims";
import { readCircuitClaim } from "../../read";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function brawlDate(activityCode: number): string {
  const text = String(activityCode);
  return `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const claim = await readCircuitClaim(id).catch(() => null);
  if (!claim) return NextResponse.json({ error: "circuit claim not found" }, { status: 404 });

  const workshop = claim.mode === CLAIM_MODE.workshop;
  const brawl = claim.mode === CLAIM_MODE.brawl;
  const legacy = claim.mode === CLAIM_MODE.legacy;
  const date = claim.mode === CLAIM_MODE.brawl ? brawlDate(claim.activityCode) : undefined;
  const title = workshop
    ? "TapeFly Workshop — Three-Level Genesis Passport"
    : brawl
      ? `TapeFly Brawl Genesis Passport — ${date}`
      : "TapeFly Genesis Passport — Legacy Migration";
  const shortRecipient = `${claim.recipient.slice(0, 6)}…${claim.recipient.slice(-4)}`;

  return NextResponse.json(
    {
      name: title,
      description: workshop
        ? `A commemorative Genesis Passport for three cleared Workshop levels whose designs passed exhaustive circuit verification. Owned by ${shortRecipient}. This is not a TapeOut Circuit NFT.`
        : brawl
          ? `A commemorative Genesis Passport for a completed deterministic Brain Brawl run. Owned by ${shortRecipient}. This is not a TapeOut Circuit NFT.`
          : `A legacy TapeFly Genesis Passport migrated into the unified transferable ERC-721 collection. Owned by ${shortRecipient}. This is not a TapeOut Circuit NFT.`,
      image: `https://tapefly.xyz/api/v1/claims/image/${id}`,
      external_url: `https://tapefly.xyz/claims/${id}`,
      attributes: [
        { trait_type: "Mode", value: workshop ? "Workshop" : brawl ? "Brain Brawl" : "Legacy migration" },
        ...(!legacy ? [{ trait_type: "Season", value: claim.seasonId }] : []),
        ...(workshop
          ? [
              { trait_type: "Levels cleared", value: claim.activityCode },
              { trait_type: "Total clear time", value: claim.score / 10, display_type: "number" },
              { trait_type: "NAND gates", value: claim.gateCount, display_type: "number" },
              { trait_type: "Logic depth", value: claim.depth, display_type: "number" },
              { trait_type: "State bits", value: claim.stateBits, display_type: "number" },
              { trait_type: "Circuit hash", value: claim.circuitHash },
            ]
          : brawl
            ? [
                { trait_type: "Date", value: date },
                { trait_type: "Wins", value: claim.score, display_type: "number" },
                { trait_type: "NAND gates", value: claim.gateCount, display_type: "number" },
                { trait_type: "Logic depth", value: claim.depth, display_type: "number" },
                { trait_type: "State bits", value: claim.stateBits, display_type: "number" },
                { trait_type: "Circuit hash", value: claim.circuitHash },
              ]
            : [
                { trait_type: "Migration", value: "Legacy ERC-1155 to unified ERC-721" },
              ]),
      ],
    },
    {
      headers: {
        "Cache-Control": "public, max-age=300, s-maxage=300",
      },
    },
  );
}

