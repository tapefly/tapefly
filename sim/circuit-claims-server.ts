import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  encodeAbiParameters,
  getAddress,
  keccak256,
  parseAbiParameters,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  CIRCUIT_CLAIM_TYPES,
  configuredClaimStandard,
  configuredPassport721Contract,
  XLAYER_CLAIM_CHAIN,
  type CircuitClaimData,
  type ClaimTokenStandard,
  type SerializableCircuitClaim,
} from "./circuit-claims";
import type { VerifiedClaimProof } from "./circuit-claim-proof";
import config from "@/config/tapeout.json";

const CLAIM_TTL_SECONDS = 15 * 60;
const ATTEMPT_TTL_SECONDS = 10 * 60;

export interface ClaimAttemptToken {
  v: 1;
  recipient: `0x${string}`;
  issuedAt: number;
  expiresAt: number;
  nonce: `0x${string}`;
  proof: VerifiedClaimProof;
}

export function claimContractAddress(): `0x${string}` | null {
  const passport721 = configuredPassport721Contract();
  if (passport721) return passport721;
  const value = (
    process.env.NEXT_PUBLIC_TAPEFLY_CLAIMS_CONTRACT ??
    process.env.TAPEFLY_CLAIMS_CONTRACT ??
    config.claimsContract ??
    ""
  ).trim();
  return /^0x[0-9a-fA-F]{40}$/.test(value) ? value as `0x${string}` : null;
}

export function claimSignerAccount() {
  const key = process.env.TAPEFLY_CLAIM_SIGNER_KEY?.trim();
  if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) return null;
  return privateKeyToAccount(key as `0x${string}`);
}

export function claimDomain(): {
  name: string;
  version: string;
  chainId: number;
  verifyingContract: `0x${string}`;
} | null {
  const verifyingContract = claimContractAddress();
  if (!verifyingContract) return null;
  return {
    name: "TapeFly Genesis Passport",
    version: "1",
    chainId: XLAYER_CLAIM_CHAIN.id,
    verifyingContract,
  };
}

function attemptSecret(): Buffer | null {
  const raw = (
    process.env.TAPEFLY_CLAIM_ATTEMPT_SECRET ??
    process.env.TAPEFLY_CLAIM_SIGNER_KEY ??
    ""
  ).trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(raw)) return null;
  return Buffer.from(raw.slice(2), "hex");
}

function attemptSignature(body: string): string | null {
  const secret = attemptSecret();
  if (!secret) return null;
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function issueClaimAttempt(recipient: string, proof: VerifiedClaimProof): { attemptToken: string; expiresAt: number } {
  const now = Math.floor(Date.now() / 1000);
  const token: ClaimAttemptToken = {
    v: 1,
    recipient: getAddress(recipient),
    issuedAt: now,
    expiresAt: now + ATTEMPT_TTL_SECONDS,
    nonce: `0x${randomBytes(32).toString("hex")}`,
    proof,
  };
  const encoded = Buffer.from(JSON.stringify(token), "utf8").toString("base64url");
  const signature = attemptSignature(encoded);
  if (!signature) throw new Error("TAPEFLY_CLAIM_ATTEMPT_SECRET is not configured");
  return { attemptToken: `${encoded}.${signature}`, expiresAt: token.expiresAt };
}

export function verifyClaimAttempt(token: string): ClaimAttemptToken {
  const [encoded, supplied, extra] = token.split(".");
  if (!encoded || !supplied || extra) throw new Error("invalid claim attempt token");
  const expected = attemptSignature(encoded);
  if (!expected) throw new Error("claim attempt verification is not configured");
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Error("invalid claim attempt signature");

  let parsed: ClaimAttemptToken;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as ClaimAttemptToken;
  } catch {
    throw new Error("invalid claim attempt payload");
  }
  if (parsed.v !== 1 || !parsed.proof || parsed.proof.v !== 1) throw new Error("unsupported claim attempt");
  const now = Math.floor(Date.now() / 1000);
  if (parsed.expiresAt < now || parsed.issuedAt > now + 60) throw new Error("claim attempt expired");
  return parsed;
}

export function circuitClaimTokenId(input: {
  recipient: `0x${string}`;
  mode: number;
  seasonId: number;
  activityId: `0x${string}`;
}, standard: ClaimTokenStandard = "erc1155"): bigint {
  if (standard === "erc721") {
    return BigInt(keccak256(encodeAbiParameters(parseAbiParameters("address"), [input.recipient])));
  }
  return BigInt(
    keccak256(
      encodeAbiParameters(
        parseAbiParameters("address,uint8,uint16,bytes32"),
        [
          input.recipient,
          input.mode,
          input.seasonId,
          input.activityId,
        ],
      ),
    ),
  );
}

export async function signCircuitClaim(input: {
  recipient: string;
  mode: number;
  seasonId: number;
  activityCode: number;
  activityId: `0x${string}`;
  circuitHash: `0x${string}`;
  gateCount: number;
  depth: number;
  stateBits: number;
  score: number;
}): Promise<{
  claim: SerializableCircuitClaim;
  signature: `0x${string}`;
  tokenId: string;
  signer: `0x${string}`;
  contract: `0x${string}`;
}> {
  const account = claimSignerAccount();
  const domain = claimDomain();
  const contract = claimContractAddress();
  if (!account) throw new Error("TAPEFLY_CLAIM_SIGNER_KEY is not configured");
  if (!domain || !contract) {
    throw new Error("NEXT_PUBLIC_PASSPORT721_CONTRACT is not configured");
  }

  const claim: CircuitClaimData = {
    recipient: getAddress(input.recipient),
    mode: input.mode,
    seasonId: input.seasonId,
    activityCode: input.activityCode,
    activityId: input.activityId,
    circuitHash: input.circuitHash,
    gateCount: input.gateCount,
    depth: input.depth,
    stateBits: input.stateBits,
    score: input.score,
    deadline: BigInt(Math.floor(Date.now() / 1000) + CLAIM_TTL_SECONDS),
    nonce: `0x${randomBytes(32).toString("hex")}`,
  };

  const signature = await account.signTypedData({
    domain,
    types: CIRCUIT_CLAIM_TYPES,
    primaryType: "CircuitClaim",
    message: claim,
  });
  const tokenId = circuitClaimTokenId({
    recipient: claim.recipient,
    mode: claim.mode,
    seasonId: claim.seasonId,
    activityId: claim.activityId,
  }, configuredClaimStandard());

  return {
    claim: { ...claim, deadline: Number(claim.deadline) },
    signature,
    tokenId: tokenId.toString(),
    signer: account.address,
    contract,
  };
}

