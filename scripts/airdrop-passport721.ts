/* Prepare or execute owner-only TapeFlyPassport721 airdrop batches.

   Dry run:
     npm run passport:airdrop -- --snapshot /tmp/tapefly-passport721-holders.json

   Broadcast:
     TAPEFLY_OWNER_PRIVATE_KEY=0x... npm run passport:airdrop -- \
       --snapshot /tmp/tapefly-passport721-holders.json \
       --contract 0x... \
       --send
*/

import { readFileSync, writeFileSync } from "node:fs";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  fallback,
  http,
  isAddress,
  parseAbi,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { xLayer } from "viem/chains";
import config from "../config/tapeout.json";

function arg(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

type Snapshot = {
  holders?: string[];
  batches?: string[][];
  uniqueWallets?: number;
};

async function main() {
const snapshotPath = arg("snapshot");
if (!snapshotPath) {
  console.error("Missing --snapshot <path>. Generate it with npm run passport:holders.");
  process.exit(1);
}

const contractValue = (
  arg("contract") ??
  process.env.NEXT_PUBLIC_PASSPORT721_CONTRACT ??
  config.passport721Contract ??
  ""
).trim();
if (!isAddress(contractValue)) {
  console.error("Missing or invalid ERC-721 contract. Pass --contract 0x... after deployment.");
  process.exit(1);
}

const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8")) as Snapshot;
const batchSize = Math.max(1, Math.min(100, Number(arg("batch") ?? 40)));
const recipients = (snapshot.holders ?? []).filter((value): value is `0x${string}` => isAddress(value));
if (snapshot.batches?.length) {
  recipients.splice(
    0,
    recipients.length,
    ...snapshot.batches.flat().filter((value): value is `0x${string}` => isAddress(value)),
  );
}
const batches: `0x${string}`[][] = [];
for (let i = 0; i < recipients.length; i += batchSize) {
  batches.push(recipients.slice(i, i + batchSize) as `0x${string}`[]);
}
if (batches.length === 0) {
  console.error("Snapshot contains no valid recipient addresses.");
  process.exit(1);
}

const rpc = arg("rpc") ?? config.rpc;
const publicClient = createPublicClient({
  chain: xLayer,
  transport: fallback([http(rpc), http("https://xlayerrpc.okx.com")]),
});
const abi = parseAbi([
  "function airdropBatch(address[] recipients) returns (uint256 minted)",
  "function owner() view returns (address)",
  "function totalMinted() view returns (uint256)",
  "function MAX_SUPPLY() view returns (uint256)",
]);
const calldata = batches.map((batch) => encodeFunctionData({
  abi,
  functionName: "airdropBatch",
  args: [batch],
}));
const transactions = batches.map((batch, index) => ({
  index: index + 1,
  count: batch.length,
  recipients: batch,
  to: contractValue,
  data: calldata[index],
}));
const outPath = arg("out");
if (outPath) {
  writeFileSync(outPath, JSON.stringify({
    version: "TAPEFLY-PASSPORT721-AIRDROP/1",
    contract: contractValue,
    chainId: 196,
    recipients: recipients.length,
    batches: transactions.length,
    batchSize,
    transactions,
  }, null, 2));
}

if (!process.argv.includes("--send")) {
  console.log(JSON.stringify({
    mode: "prepared",
    contract: contractValue,
    network: "X Layer",
    chainId: 196,
    recipients: recipients.length,
    batches: transactions.length,
    batchSize,
    calldataFile: outPath ?? null,
    totalMinted: (await publicClient.readContract({
      address: contractValue,
      abi,
      functionName: "totalMinted",
    }).catch(() => 0n)).toString(),
  }, null, 2));
  process.exit(0);
}

const key = process.env.TAPEFLY_OWNER_PRIVATE_KEY?.trim();
if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) {
  console.error("TAPEFLY_OWNER_PRIVATE_KEY is required for --send.");
  process.exit(1);
}

const account = privateKeyToAccount(key as `0x${string}`);
const owner = await publicClient.readContract({ address: contractValue, abi, functionName: "owner" });
if (owner.toLowerCase() !== account.address.toLowerCase()) {
  console.error(`Configured signer ${account.address} is not the contract owner ${owner}.`);
  process.exit(1);
}

const walletClient = createWalletClient({ account, chain: xLayer, transport: http(rpc) });
const sent: Array<{ index: number; hash: `0x${string}`; count: number }> = [];
for (let index = 0; index < batches.length; index++) {
  const hash = await walletClient.writeContract({
    address: contractValue,
    abi,
    functionName: "airdropBatch",
    args: [batches[index]],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") {
    console.error(`Batch ${index + 1} reverted: ${hash}`);
    process.exit(1);
  }
  sent.push({ index: index + 1, hash, count: batches[index].length });
  console.log(`batch ${index + 1}/${batches.length}: ${hash} (${batches[index].length} addresses)`);
}

console.log(JSON.stringify({
  mode: "sent",
  contract: contractValue,
  recipients: recipients.length,
  batches: sent.length,
  totalMinted: (await publicClient.readContract({
    address: contractValue,
    abi,
    functionName: "totalMinted",
  })).toString(),
  sent,
}, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
