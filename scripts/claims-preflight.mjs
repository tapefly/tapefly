import {
  createPublicClient,
  http,
  isAddress,
  parseAbi,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const RPC = process.env.XLAYER_RPC || "https://rpc.xlayer.tech";
const passport721Value = (process.env.NEXT_PUBLIC_PASSPORT721_CONTRACT || "").trim();
const legacyContractValue = (process.env.NEXT_PUBLIC_TAPEFLY_CLAIMS_CONTRACT || "").trim();
const standard = isAddress(passport721Value) ? "erc721" : "erc1155";
const contractValue = standard === "erc721" ? passport721Value : legacyContractValue;
const signerValue = (process.env.TAPEFLY_CLAIM_SIGNER_KEY || "").trim();
const attemptValue = (process.env.TAPEFLY_CLAIM_ATTEMPT_SECRET || "").trim();
const deployBlockValue = (
  (standard === "erc721"
    ? process.env.TAPEFLY_PASSPORT721_DEPLOY_BLOCK
    : process.env.TAPEFLY_CLAIMS_DEPLOY_BLOCK) || ""
).trim();

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exitCode = 1;
}

if (!isAddress(contractValue)) {
  fail(standard === "erc721"
    ? "NEXT_PUBLIC_PASSPORT721_CONTRACT is missing or invalid"
    : "NEXT_PUBLIC_TAPEFLY_CLAIMS_CONTRACT is missing or invalid");
}
if (!/^0x[0-9a-fA-F]{64}$/.test(signerValue)) fail("TAPEFLY_CLAIM_SIGNER_KEY is missing or invalid");
if (!/^0x[0-9a-fA-F]{64}$/.test(attemptValue) && !/^0x[0-9a-fA-F]{64}$/.test(signerValue)) {
  fail("TAPEFLY_CLAIM_ATTEMPT_SECRET is missing or invalid");
}
if (!/^\d+$/.test(deployBlockValue)) {
  fail(standard === "erc721"
    ? "TAPEFLY_PASSPORT721_DEPLOY_BLOCK is missing or invalid"
    : "TAPEFLY_CLAIMS_DEPLOY_BLOCK is missing or invalid");
}

const client = createPublicClient({ transport: http(RPC) });
const chainId = await client.getChainId();
if (chainId !== 196) fail(`RPC returned chain ${chainId}, expected X Layer 196`);

if (process.exitCode) process.exit();

const signer = privateKeyToAccount(signerValue);
const bytecode = await client.getBytecode({ address: contractValue });
if (!bytecode || bytecode === "0x") {
  fail(`no contract bytecode at ${contractValue}`);
  process.exit();
}

const commonAbi = [
  "function signer() view returns (address)",
  "function owner() view returns (address)",
  "function paused() view returns (bool)",
];
const abi = parseAbi(standard === "erc721"
  ? [
      ...commonAbi,
      "function totalMinted() view returns (uint256)",
      "function MAX_SUPPLY() view returns (uint256)",
    ]
  : [
      ...commonAbi,
      "function totalClaims() view returns (uint256)",
    ]);

const [onchainSigner, owner, paused, minted] = await Promise.all([
  client.readContract({ address: contractValue, abi, functionName: "signer" }),
  client.readContract({ address: contractValue, abi, functionName: "owner" }),
  client.readContract({ address: contractValue, abi, functionName: "paused" }),
  client.readContract({
    address: contractValue,
    abi,
    functionName: standard === "erc721" ? "totalMinted" : "totalClaims",
  }),
]);

if (onchainSigner.toLowerCase() !== signer.address.toLowerCase()) {
  fail(`configured signer ${signer.address} does not match on-chain signer ${onchainSigner}`);
}
if (paused) fail("claims contract is paused");

console.log(JSON.stringify({
  ok: process.exitCode !== 1,
  chainId,
  contract: contractValue,
  standard,
  signer: signer.address,
  owner,
  paused,
  totalMinted: minted.toString(),
  maxSupply: standard === "erc721"
    ? (await client.readContract({ address: contractValue, abi, functionName: "MAX_SUPPLY" })).toString()
    : null,
  attemptSecretConfigured: true,
  deployBlock: deployBlockValue,
}, null, 2));
