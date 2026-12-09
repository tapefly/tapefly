/* Verify that every address in a migration snapshot is marked as claimed. */

import { readFileSync } from "node:fs";
import {
  createPublicClient,
  fallback,
  http,
  isAddress,
  parseAbi,
} from "viem";
import { xLayer } from "viem/chains";
import config from "../config/tapeout.json";

function arg(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

async function main() {
const snapshotPath = arg("snapshot");
if (!snapshotPath) {
  console.error("Missing --snapshot <path>.");
  process.exit(1);
}
const contract = (
  arg("contract") ??
  process.env.NEXT_PUBLIC_PASSPORT721_CONTRACT ??
  config.passport721Contract ??
  ""
).trim();
if (!isAddress(contract)) {
  console.error("Missing or invalid ERC-721 contract.");
  process.exit(1);
}

const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8")) as {
  holders?: string[];
};
const holders = (snapshot.holders ?? []).filter((value): value is `0x${string}` => isAddress(value));
if (holders.length === 0) {
  console.error("Snapshot contains no valid holders.");
  process.exit(1);
}

const client = createPublicClient({
  chain: xLayer,
  transport: fallback([http(arg("rpc") ?? config.rpc), http("https://xlayerrpc.okx.com")]),
});
const abi = parseAbi([
  "function claimed(address wallet) view returns (bool)",
  "function tokenIdFor(address recipient) view returns (uint256)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function totalMinted() view returns (uint256)",
]);

const checks = holders.map((address) => ({
  address: contract as `0x${string}`,
  abi,
  functionName: "claimed" as const,
  args: [address] as const,
}));
const results = await client.multicall({ contracts: checks, allowFailure: true, batchSize: 50 });
const missing: `0x${string}`[] = [];
for (let index = 0; index < holders.length; index++) {
  const result = results[index];
  if (result.status === "success") {
    if (result.result !== true) missing.push(holders[index]);
    continue;
  }
  const directlyClaimed = await client.readContract({
    address: contract,
    abi,
    functionName: "claimed",
    args: [holders[index]],
  }).catch(() => false);
  if (!directlyClaimed) missing.push(holders[index]);
}
const [firstToken, lastToken, totalMinted] = await Promise.all([
  client.readContract({ address: contract, abi, functionName: "tokenIdFor", args: [holders[0]] }),
  client.readContract({ address: contract, abi, functionName: "tokenIdFor", args: [holders[holders.length - 1]] }),
  client.readContract({ address: contract, abi, functionName: "totalMinted" }),
]);
const [firstOwner, lastOwner] = await Promise.all([
  client.readContract({ address: contract, abi, functionName: "ownerOf", args: [firstToken] }),
  client.readContract({ address: contract, abi, functionName: "ownerOf", args: [lastToken] }),
]);

console.log(JSON.stringify({
  network: "X Layer",
  chainId: 196,
  contract,
  snapshotHolders: holders.length,
  claimed: holders.length - missing.length,
  missing,
  totalMinted: totalMinted.toString(),
  first: { wallet: holders[0], tokenId: firstToken.toString(), owner: firstOwner },
  last: {
    wallet: holders[holders.length - 1],
    tokenId: lastToken.toString(),
    owner: lastOwner,
  },
}, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
