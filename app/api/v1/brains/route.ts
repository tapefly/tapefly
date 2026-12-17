import { NextResponse } from "next/server";
import { isAddress, createPublicClient, http } from "viem";
import { XLAYER_CLAIM_CHAIN } from "@/sim/circuit-claims";
import { PROCESSOR_ABI } from "@/sim/onchain";
import { addBrain, readBrains, type BrainEntry } from "@/sim/brain-index";

export const dynamic = "force-dynamic";

const pub = createPublicClient({ chain: XLAYER_CLAIM_CHAIN, transport: http(XLAYER_CLAIM_CHAIN.rpcUrls.default.http[0]) }) as ReturnType<typeof createPublicClient>;

export async function GET() {
  return NextResponse.json({ brains: await readBrains() });
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try { body = await req.json() as Record<string, unknown>; } catch { return NextResponse.json({ error: "body must be JSON" }, { status: 400 }); }
  const processor = typeof body.processor === "string" && isAddress(body.processor) ? body.processor : null;
  const owner = typeof body.owner === "string" && isAddress(body.owner) ? body.owner : null;
  const tx = typeof body.tx === "string" && /^0x[0-9a-fA-F]{64}$/.test(body.tx) ? body.tx : null;
  const circuitId = typeof body.circuitId === "string" && /^\d+$/.test(body.circuitId) ? body.circuitId : null;
  if (!processor || !owner || !tx || !circuitId) return NextResponse.json({ error: "invalid tape-out record" }, { status: 400 });

  try {
    // Verify the circuit really exists and is owned by this wallet before indexing it.
    const [onChainNetlist, onChainOwner] = await Promise.all([
      pub.readContract({ address: processor, abi: PROCESSOR_ABI, functionName: "netlist", args: [BigInt(circuitId)] }) as Promise<`0x${string}`>,
      pub.readContract({ address: processor, abi: PROCESSOR_ABI, functionName: "ownerOf", args: [BigInt(circuitId)] }) as Promise<`0x${string}`>,
    ].map((p) => p.catch(() => null)));
    if (!onChainNetlist || onChainNetlist === "0x") return NextResponse.json({ error: "circuit not found on chain" }, { status: 422 });
    if (!onChainOwner || onChainOwner.toLowerCase() !== owner.toLowerCase()) return NextResponse.json({ error: "owner does not match the chain" }, { status: 422 });

    const entry: BrainEntry = {
      processor: processor as `0x${string}`, circuitId, owner: owner as `0x${string}`, tx: tx as `0x${string}`,
      gates: typeof body.gates === "number" && Number.isFinite(body.gates) ? Math.floor(body.gates) : 0,
      netlistSha256: typeof body.netlistSha256 === "string" ? body.netlistSha256.slice(0, 64) : "",
      at: Date.now(),
    };
    return NextResponse.json({ brains: await addBrain(entry) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "could not index this tape-out" }, { status: 500 });
  }
}
