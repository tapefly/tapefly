/* Collect every wallet that claimed the legacy ERC-1155 Passport.
   Output is a deduplicated address list plus owner-airdrop batches. */

import { writeFileSync } from "node:fs";
import { createPublicClient, fallback, http, parseAbiItem } from "viem";
import { xLayer } from "viem/chains";
import config from "../config/tapeout.json";

function arg(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

const address = (arg("contract") ?? config.legacyClaimsContract ?? config.claimsContract) as `0x${string}`;
const fromBlock = BigInt(arg("from") ?? config.claimsDeployBlock);
const batchSize = Math.max(1, Math.min(200, Number(arg("batch") ?? 40)));
const out = arg("out");
const rpc = arg("rpc") ?? config.rpc;

const client = createPublicClient({
  chain: xLayer,
  transport: fallback([http(rpc), http("https://xlayerrpc.okx.com")]),
});

const claimed = parseAbiItem(
  "event CircuitClaimed(address indexed recipient,uint256 indexed tokenId,uint8 indexed mode,uint32 activityCode,bytes32 activityId,bytes32 circuitHash,uint16 gateCount)",
);

async function logs(start: bigint, end: bigint) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await client.getLogs({ address, event: claimed, fromBlock: start, toBlock: end });
    } catch (error) {
      if (attempt === 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }
  return [];
}

async function main() {
  const toBlock = arg("to") ? BigInt(arg("to")!) : await client.getBlockNumber();
  const all = [];
  const ranges: [bigint, bigint][] = [];
  for (let start = fromBlock; start <= toBlock; start += 100n) {
    ranges.push([start, start + 99n > toBlock ? toBlock : start + 99n]);
  }
  for (let i = 0; i < ranges.length; i += 8) {
    const chunks = await Promise.all(ranges.slice(i, i + 8).map(([start, end]) => logs(start, end)));
    for (const chunk of chunks) all.push(...chunk);
  }

  const holders = [...new Set(all.map((log) => log.args.recipient!.toLowerCase()))].sort();
  const batches: string[][] = [];
  for (let i = 0; i < holders.length; i += batchSize) batches.push(holders.slice(i, i + batchSize));
  const result = {
    version: "TAPEFLY-PASSPORT721-SNAPSHOT/1",
    generatedAt: new Date().toISOString(),
    chainId: 196,
    legacyContract: address,
    fromBlock: fromBlock.toString(),
    toBlock: toBlock.toString(),
    claims: all.length,
    uniqueWallets: holders.length,
    batchSize,
    holders,
    batches,
  };
  if (out) writeFileSync(out, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ ...result, holders: undefined, batches: undefined }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
