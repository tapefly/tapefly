import { NextResponse } from "next/server";
import {
  createPublicClient,
  fallback,
  http,
  isAddress,
  parseAbiItem,
  zeroAddress,
} from "viem";
import {
  CIRCUIT_CLAIMS_ABI,
  PASSPORT721_ABI,
  XLAYER_CLAIM_CHAIN,
  configuredClaimStandard,
} from "@/sim/circuit-claims";
import { claimContractAddress } from "@/sim/circuit-claims-server";
import config from "@/config/tapeout.json";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TRANSFER_SINGLE = parseAbiItem(
  "event TransferSingle(address indexed operator,address indexed from,address indexed to,uint256 id,uint256 value)",
);
const TRANSFER_721 = parseAbiItem(
  "event Transfer(address indexed from,address indexed to,uint256 indexed tokenId)",
);

const client = createPublicClient({
  transport: fallback([
    http(XLAYER_CLAIM_CHAIN.rpcUrls.default.http[0]),
    http("https://xlayerrpc.okx.com"),
  ]),
});

export async function GET(req: Request) {
  const contract = claimContractAddress();
  if (!contract) return NextResponse.json({ error: "claim contract is not configured" }, { status: 503 });
  const standard = configuredClaimStandard();
  const abi = standard === "erc721" ? PASSPORT721_ABI : CIRCUIT_CLAIMS_ABI;

  const addressValue = new URL(req.url).searchParams.get("address");
  if (!addressValue || !isAddress(addressValue)) {
    return NextResponse.json({ error: "a valid wallet address is required" }, { status: 400 });
  }

  const configuredStart = (
    (standard === "erc721"
      ? process.env.TAPEFLY_PASSPORT721_DEPLOY_BLOCK ?? config.passport721DeployBlock
      : process.env.TAPEFLY_CLAIMS_DEPLOY_BLOCK ?? config.claimsDeployBlock) ??
    ""
  ).trim();
  const latest = await client.getBlockNumber();
  const fromBlock = configuredStart && /^\d+$/.test(configuredStart)
    ? BigInt(configuredStart)
    : latest > 2_500_000n ? latest - 2_500_000n : 0n;

  const logs = [];
  const chunkSize = 100n;
  for (let start = fromBlock; start <= latest; start += chunkSize) {
    const end = start + chunkSize - 1n > latest ? latest : start + chunkSize - 1n;
    const chunk = standard === "erc721"
      ? await client.getLogs({
          address: contract,
          event: TRANSFER_721,
          args: { to: addressValue },
          fromBlock: start,
          toBlock: end,
        })
      : await client.getLogs({
          address: contract,
          event: TRANSFER_SINGLE,
          args: { from: zeroAddress, to: addressValue },
          fromBlock: start,
          toBlock: end,
        });
    logs.push(...chunk);
    if (start + chunkSize <= latest) await new Promise((resolve) => setTimeout(resolve, 150));
  }

  const discovered = new Map<string, { tokenId: string; txHash: `0x${string}`; blockNumber: string }>();
  for (const log of logs) {
    const id = "id" in log.args ? log.args.id : "tokenId" in log.args ? log.args.tokenId : undefined;
    if (id === undefined) continue;
    const tokenId = id.toString();
    discovered.set(tokenId, {
      tokenId,
      txHash: log.transactionHash,
      blockNumber: log.blockNumber.toString(),
    });
  }

  const items = await Promise.all([...discovered.values()].map(async (entry) => {
    if (standard === "erc721") {
      const owner = await client.readContract({
        address: contract,
        abi: PASSPORT721_ABI,
        functionName: "ownerOf",
        args: [BigInt(entry.tokenId)],
      }).catch(() => null);
      if (!owner || owner.toLowerCase() !== addressValue.toLowerCase()) return null;
    }
    const claim = await client.readContract({
      address: contract,
      abi,
      functionName: "claims",
      args: [BigInt(entry.tokenId)],
    });
    return {
      ...entry,
      recipient: claim[0],
      mode: Number(claim[1]),
      seasonId: Number(claim[2]),
      activityCode: Number(claim[3]),
      circuitHash: claim[5],
      gateCount: Number(claim[6]),
      depth: Number(claim[7]),
      stateBits: Number(claim[8]),
      score: Number(claim[9]),
    };
  }));
  const heldItems = items.filter((item): item is NonNullable<typeof item> => item !== null);

  heldItems.sort((a, b) => Number(BigInt(b.blockNumber) - BigInt(a.blockNumber)));
  return NextResponse.json({ contract, chainId: XLAYER_CLAIM_CHAIN.id, items: heldItems }, {
    headers: { "cache-control": "no-store" },
  });
}
