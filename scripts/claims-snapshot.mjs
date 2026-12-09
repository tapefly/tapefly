import { createPublicClient, http, isAddress, parseAbiItem, zeroAddress } from "viem";

const rpc = process.env.XLAYER_RPC || "https://rpc.xlayer.tech";
const passport721 = (process.env.NEXT_PUBLIC_PASSPORT721_CONTRACT || "").trim();
const standard = isAddress(passport721) ? "erc721" : "erc1155";
const contract = standard === "erc721"
  ? passport721
  : (process.env.NEXT_PUBLIC_TAPEFLY_CLAIMS_CONTRACT || "").trim();
const fromBlock = standard === "erc721"
  ? process.env.TAPEFLY_PASSPORT721_DEPLOY_BLOCK
  : process.env.TAPEFLY_CLAIMS_DEPLOY_BLOCK;

if (!isAddress(contract)) {
  console.error(standard === "erc721"
    ? "FAIL: NEXT_PUBLIC_PASSPORT721_CONTRACT is missing or invalid"
    : "FAIL: NEXT_PUBLIC_TAPEFLY_CLAIMS_CONTRACT is missing or invalid");
  process.exit(1);
}
if (!fromBlock || !/^\d+$/.test(fromBlock)) {
  console.error(standard === "erc721"
    ? "FAIL: TAPEFLY_PASSPORT721_DEPLOY_BLOCK must be the deployment block"
    : "FAIL: TAPEFLY_CLAIMS_DEPLOY_BLOCK must be the deployment block");
  process.exit(1);
}

const client = createPublicClient({ transport: http(rpc) });
if (await client.getChainId() !== 196) {
  console.error("FAIL: RPC is not X Layer mainnet (196)");
  process.exit(1);
}

const claimEvent = parseAbiItem(
  "event CircuitClaimed(address indexed recipient,uint256 indexed tokenId,uint8 indexed mode,uint32 activityCode,bytes32 activityId,bytes32 circuitHash,uint16 gateCount)",
);
const transferEvent = parseAbiItem(
  "event Transfer(address indexed from,address indexed to,uint256 indexed tokenId)",
);
const latest = await client.getBlockNumber();
const chunkSize = 100n;
const logs = [];
for (let start = BigInt(fromBlock); start <= latest; start += chunkSize) {
  const end = start + chunkSize - 1n > latest ? latest : start + chunkSize - 1n;
  const chunk = await client.getLogs({
    address: contract,
    event: standard === "erc721" ? transferEvent : claimEvent,
    fromBlock: start,
    toBlock: end,
  });
  logs.push(...chunk);
}

if (standard === "erc721") {
  const ownership = new Map();
  const firstSeen = new Map();
  for (const log of logs) {
    const tokenId = log.args.tokenId.toString();
    const owner = log.args.to;
    if (!firstSeen.has(tokenId)) firstSeen.set(tokenId, log.blockNumber.toString());
    if (owner === zeroAddress) ownership.delete(tokenId);
    else ownership.set(tokenId, owner);
  }
  const holders = [...ownership.entries()]
    .map(([tokenId, address]) => ({
      address,
      tokenId,
      firstBlock: firstSeen.get(tokenId),
    }))
    .sort((a, b) => a.address.toLowerCase().localeCompare(b.address.toLowerCase()));
  console.log(JSON.stringify({
    network: "X Layer",
    chainId: 196,
    standard,
    contract,
    fromBlock,
    toBlock: latest.toString(),
    uniqueHolders: holders.length,
    holders,
  }, null, 2));
  process.exit(0);
}

const holders = new Map();
for (const log of logs) {
  const address = log.args.recipient.toLowerCase();
  const entry = holders.get(address) || {
    address: log.args.recipient,
    tokenIds: [],
    modes: [],
    firstBlock: log.blockNumber.toString(),
    lastBlock: log.blockNumber.toString(),
  };
  entry.tokenIds.push(log.args.tokenId.toString());
  const mode = Number(log.args.mode);
  if (!entry.modes.includes(mode)) entry.modes.push(mode);
  if (log.blockNumber < BigInt(entry.firstBlock)) entry.firstBlock = log.blockNumber.toString();
  if (log.blockNumber > BigInt(entry.lastBlock)) entry.lastBlock = log.blockNumber.toString();
  holders.set(address, entry);
}

const rows = [...holders.values()]
  .map((entry) => ({
    address: entry.address,
    modes: entry.modes.sort(),
    tokenIds: entry.tokenIds.sort(),
    bothModes: entry.modes.includes(1) && entry.modes.includes(2),
    firstBlock: entry.firstBlock,
    lastBlock: entry.lastBlock,
  }))
  .sort((a, b) => a.address.toLowerCase().localeCompare(b.address.toLowerCase()));

console.log(JSON.stringify({
  network: "X Layer",
  chainId: 196,
  contract,
  fromBlock,
  toBlock: latest.toString(),
  uniqueHolders: rows.length,
  bothModes: rows.filter((row) => row.bothModes).length,
  holders: rows,
}, null, 2));
