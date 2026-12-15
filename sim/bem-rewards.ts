/* BEM boss-kill rewards: server-signed EIP-712 vouchers + anti-farm ledger.

   The client never chooses an amount. The server derives the amount
   deterministically from the runId (HMAC), enforces one reward per run and
   per-wallet daily/total caps, then signs a `RewardClaim` that the on-chain
   TapeFlyBEMClaim contract can pay out (bounded by its caps and balance).

   Anti-farm is layered:
     - one runId -> one reward (dedup, persisted)
     - per-wallet daily run count + total BEM caps (persisted)
     - IP + wallet rate limits (see claim-rate-limit)
     - on-chain maxPerClaim / maxPerUser / maxTotal (contract)
   This is the "soft" layer: it bounds a farmer but does not prove a human
   played. The hard layer is the action-log replay in sim/expedition/replay.ts;
   the voucher route requires its proof before signing anything.
*/
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getAddress, keccak256, parseAbiParameters, encodeAbiParameters, createPublicClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { XLAYER_CLAIM_CHAIN, configuredPassport721Contract } from "./circuit-claims";

/** BEM token on X Layer (8 decimals) — the `bem` sybil gate reads its balance. */
const BEM_TOKEN = "0x60e62efa9405d6873c5deabd4e6cc91c25363952" as const;

export const BEM_REWARD_TYPES = {
  RewardClaim: [
    { name: "recipient", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "deadline", type: "uint64" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export interface SerializableBemReward {
  recipient: `0x${string}`;
  amount: string; // smallest unit (8 decimals)
  deadline: number;
  nonce: `0x${string}`;
}

const VOUCHER_TTL_SECONDS = 15 * 60;
const RUN_TTL_SECONDS = 30 * 60;

/** BEM has 8 decimals on X Layer (decimals() == 8, verified on chain). */
export const BEM_DECIMALS = 8;

// ---- configuration -------------------------------------------------------

export function bemRewardContractAddress(): `0x${string}` | null {
  const value = (
    process.env.NEXT_PUBLIC_BEMCLAIM_CONTRACT ??
    process.env.TAPEFLY_BEMCLAIM_CONTRACT ??
    ""
  ).trim();
  return /^0x[0-9a-fA-F]{40}$/.test(value) ? (value as `0x${string}`) : null;
}

export function claimSignerAccount() {
  const key = process.env.TAPEFLY_CLAIM_SIGNER_KEY?.trim();
  if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) return null;
  return privateKeyToAccount(key as `0x${string}`);
}

export function bemRewardDomain(): {
  name: string;
  version: string;
  chainId: number;
  verifyingContract: `0x${string}`;
} | null {
  const verifyingContract = bemRewardContractAddress();
  if (!verifyingContract) return null;
  return {
    name: "TapeFly BEM Reward",
    version: "1",
    chainId: XLAYER_CLAIM_CHAIN.id,
    verifyingContract,
  };
}

function rewardSecret(): Buffer | null {
  const raw = (
    process.env.TAPEFLY_BEM_REWARD_SECRET ??
    process.env.TAPEFLY_CLAIM_SIGNER_KEY ??
    ""
  ).trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(raw)) return null;
  return Buffer.from(raw.slice(2), "hex");
}

// ---- caps (server-side defaults; the contract caps are the hard ceiling) --

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Reward tiers are shares of the *current* prize pool, not fixed amounts.
 * A fixed table pays 1 BEM out of a 0.38 BEM pool and reverts on chain; a share
 * scales with whatever is actually in the contract, so the payout can never
 * exceed what is there. Basis points of the pool, weighted the same way as
 * before (70/25/5). The danger bonus multiplies the share afterwards, and the
 * whole thing is clamped to the pool balance and the contract's `maxPerClaim`.
 */
const TIERS = [
  { weight: 70, bps: 100n }, // 1% of the pool
  { weight: 25, bps: 300n }, // 3% of the pool
  { weight: 5, bps: 800n }, // 8% of the pool
] as const;

export type RewardGate = "none" | "passport" | "bem";

export interface RewardPolicy {
  dailyRunsPerWallet: number;
  dailyBemPerWallet: bigint;
  totalBemPerWallet: bigint;
  dangerBonus: number; // e.g. 0.25 => +25% per danger level
  /** A run must be at least this old before it can pay out (blocks start+claim in one breath). */
  minRunSeconds: number;
  /** ...and no older than this, so a registered run cannot be banked forever. */
  maxRunSeconds: number;
  /** Sybil gate: who is allowed to claim at all. */
  gate: RewardGate;
  /** For gate "bem": the smallest BEM balance that counts as a holder. */
  gateMinBem: bigint;
}

export function rewardPolicy(): RewardPolicy {
  const configuredGate = (process.env.TAPEFLY_BEM_GATE ?? "").trim().toLowerCase();
  const gate: RewardGate =
    configuredGate === "passport" || configuredGate === "bem" || configuredGate === "none"
      ? configuredGate
      // Default: hold BEM. Playing is gated on holding the token, not merely on
      // having a wallet — that is the whole point of the barrier, so it is the
      // default rather than something an operator has to remember to switch on.
      : "bem";
  return {
    dailyRunsPerWallet: intFromEnv("TAPEFLY_BEM_DAILY_RUNS", 3),
    dailyBemPerWallet: BigInt(intFromEnv("TAPEFLY_BEM_DAILY_WALLET", 150_000_000)), // 1.5 BEM
    totalBemPerWallet: BigInt(intFromEnv("TAPEFLY_BEM_TOTAL_WALLET", 500_000_000)), // 5 BEM
    dangerBonus: Number(process.env.TAPEFLY_BEM_DANGER_BONUS ?? "0.25") || 0.25,
    minRunSeconds: intFromEnv("TAPEFLY_BEM_MIN_RUN_SEC", 180),
    maxRunSeconds: intFromEnv("TAPEFLY_BEM_MAX_RUN_SEC", 6 * 60 * 60),
    gate,
    // 1 BEM: cheap enough that a real holder is never blocked, still a
    // non-zero cost per account so a farm cannot spin up wallets for free.
    gateMinBem: BigInt(intFromEnv("TAPEFLY_BEM_GATE_MIN", 100_000_000)), // 1 BEM
  };
}

/**
 * What is actually in the prize pool right now, plus the contract's per-claim
 * ceiling. Both are read from chain because both can move: the pool shrinks as
 * it pays out and `setCaps` can lower the ceiling at any time. A reward derived
 * from a stale or invented number is exactly the bug this replaces — the old
 * fixed table paid 1 BEM out of a 0.38 BEM pool and would revert.
 */
export interface PoolSnapshot {
  /** BEM held by the claim contract. */
  pool: bigint;
  /** The contract's `maxPerClaim`; nothing may be signed above it. */
  maxPerClaim: bigint;
}

/**
 * Test seam: replaces the on-chain pool read. Production never sets this.
 */
let poolProbe: (() => Promise<PoolSnapshot>) | null = null;
export function __setPoolProbe(fn: (() => Promise<PoolSnapshot>) | null): void {
  poolProbe = fn;
  poolCache = null;
}

let poolCache: { at: number; value: PoolSnapshot } | null = null;
const POOL_CACHE_MS = 15_000;

const MAX_PER_CLAIM_ABI = [
  { type: "function", name: "maxPerClaim", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "uint256" }] },
] as const;

export async function prizePool(): Promise<PoolSnapshot> {
  if (poolProbe) return poolProbe();
  const contract = bemRewardContractAddress();
  if (!contract) throw new Error("NEXT_PUBLIC_BEMCLAIM_CONTRACT is not configured");
  if (poolCache && Date.now() - poolCache.at < POOL_CACHE_MS) return poolCache.value;

  const client = createPublicClient({
    chain: XLAYER_CLAIM_CHAIN,
    transport: http(XLAYER_CLAIM_CHAIN.rpcUrls.default.http[0]),
  });
  const [pool, maxPerClaim] = await Promise.all([
    client.readContract({
      address: BEM_TOKEN,
      abi: ERC721_ABI,
      functionName: "balanceOf",
      args: [contract],
    }),
    client.readContract({ address: contract, abi: MAX_PER_CLAIM_ABI, functionName: "maxPerClaim" }),
  ]);
  const value: PoolSnapshot = { pool, maxPerClaim };
  poolCache = { at: Date.now(), value };
  return value;
}

/**
 * Reward for a run: a weighted-random *share of the current pool* (HMAC of the
 * runId picks the tier, so the client cannot choose), multiplied by the danger
 * bonus, then clamped to `maxPerClaim` and to the pool itself. Same runId and
 * same pool => same amount; the pool shrinking between calls is the only thing
 * that changes it, and it only ever changes it downward.
 */
export async function amountForRun(runId: string, danger: number): Promise<bigint> {
  const secret = rewardSecret();
  if (!secret) throw new Error("TAPEFLY_BEM_REWARD_SECRET is not configured");
  const { pool, maxPerClaim } = await prizePool();
  if (pool <= 0n) throw new Error("the prize pool is empty");

  const digest = createHmac("sha256", secret).update(`bem-amount:${runId}`).digest();
  const roll = BigInt(`0x${digest.subarray(0, 8).toString("hex")}`) % 100n;

  let cumulative = 0n;
  let bps: bigint = TIERS[0].bps;
  for (const tier of TIERS) {
    cumulative += BigInt(tier.weight);
    if (roll < cumulative) {
      bps = tier.bps;
      break;
    }
  }

  const bonus = 1 + Math.max(0, danger) * rewardPolicy().dangerBonus;
  let amount = ((pool * bps) / 10_000n) * BigInt(Math.round(bonus * 100)) / 100n;

  if (amount > maxPerClaim) amount = maxPerClaim;
  if (amount > pool) amount = pool;
  // Never sign a zero-value claim: below one smallest unit the roll is noise.
  if (amount < 1n) amount = 1n;
  return amount;
}

// ---- run tickets (HMAC-signed, stateless carrier) ------------------------

export interface BemRunTicket {
  v: 1;
  recipient: `0x${string}`;
  runId: string;
  /**
   * The seed this run was registered with. The action log has to carry the same
   * one, which is what stops a danger-0 victory from being re-labelled danger-5
   * and paid at the top tier: the replay would run those inputs at the higher
   * difficulty and lose. Client-supplied, but fixed for the life of the run.
   */
  seed: number;
  issuedAt: number;
  expiresAt: number;
}

function hmac(body: string): string | null {
  const secret = rewardSecret();
  if (!secret) return null;
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function issueRunTicket(recipient: string, runId: string, seed = 0): { runToken: string; expiresAt: number } {
  const now = Math.floor(Date.now() / 1000);
  const ticket: BemRunTicket = {
    v: 1,
    recipient: getAddress(recipient),
    runId,
    seed: Number.isFinite(seed) ? Math.floor(seed) : 0,
    issuedAt: now,
    expiresAt: now + RUN_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(ticket), "utf8").toString("base64url");
  const signature = hmac(encoded);
  if (!signature) throw new Error("TAPEFLY_BEM_REWARD_SECRET is not configured");
  return { runToken: `${encoded}.${signature}`, expiresAt: ticket.expiresAt };
}

export function verifyRunTicket(token: string): BemRunTicket {
  const [encoded, supplied, extra] = token.split(".");
  if (!encoded || !supplied || extra) throw new Error("invalid run ticket");
  const expected = hmac(encoded);
  if (!expected) throw new Error("run ticket verification is not configured");
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Error("invalid run ticket signature");

  let parsed: BemRunTicket;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as BemRunTicket;
  } catch {
    throw new Error("invalid run ticket payload");
  }
  if (parsed.v !== 1 || !parsed.runId || !parsed.recipient) throw new Error("unsupported run ticket");
  // Tokens minted before seeds were bound carry none; treat that as seed 0 so a
  // log can never match one by accident.
  if (typeof parsed.seed !== "number" || !Number.isFinite(parsed.seed)) parsed.seed = 0;
  const now = Math.floor(Date.now() / 1000);
  if (parsed.expiresAt < now || parsed.issuedAt > now + 60) throw new Error("run ticket expired");
  return parsed;
}

// ---- replay proof ----------------------------------------------------------

/**
 * The server's own word that it re-ran this fight and watched it end in a
 * victory. Signed rather than stored, so `verify` and `voucher` need no shared
 * state and a proof cannot be forged by editing the request.
 *
 * This is also the only place `danger` is allowed to come from. `amountForRun`
 * scales the payout by danger, and the client sends its own — trusting that
 * number would let anyone claim the top tier with `danger: 5`. The proof pins
 * the value the replayed log actually carried.
 */
export interface BemReplayProof {
  v: 2;
  runId: string;
  danger: number;
  seed: number;
  nand: number;
  waveMode: "timer" | "clear";
  character: string;
  /** Simulated steps the replay ran; also the proof it reached the end. */
  steps: number;
  issuedAt: number;
  expiresAt: number;
}

export function issueReplayProof(p: {
  runId: string;
  danger: number;
  seed: number;
  nand: number;
  waveMode: "timer" | "clear";
  character: string;
  steps: number;
}): { replayToken: string; expiresAt: number } {
  const now = Math.floor(Date.now() / 1000);
  const proof: BemReplayProof = { v: 2, ...p, issuedAt: now, expiresAt: now + RUN_TTL_SECONDS };
  const encoded = Buffer.from(JSON.stringify(proof), "utf8").toString("base64url");
  const signature = hmac(encoded);
  if (!signature) throw new Error("TAPEFLY_BEM_REWARD_SECRET is not configured");
  return { replayToken: `${encoded}.${signature}`, expiresAt: proof.expiresAt };
}

export function verifyReplayProof(token: string): BemReplayProof {
  const [encoded, supplied, extra] = token.split(".");
  if (!encoded || !supplied || extra) throw new Error("invalid replay proof");
  const expected = hmac(encoded);
  if (!expected) throw new Error("replay proof verification is not configured");
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Error("invalid replay proof signature");

  let parsed: BemReplayProof;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as BemReplayProof;
  } catch {
    throw new Error("invalid replay proof payload");
  }
  if (parsed.v !== 2 || !parsed.runId) throw new Error("unsupported replay proof");
  const now = Math.floor(Date.now() / 1000);
  if (parsed.expiresAt < now || parsed.issuedAt > now + 60) throw new Error("replay proof expired");
  return parsed;
}

// ---- ledger (one process, file-backed; matches TapeFly's single-process run)

interface RunRecord {
  /** Lowercase address, or "" when the run was registered before a wallet was chosen. */
  recipient: string;
  day: string;
  amount: string;
  /** When the run began. The minimum-duration clock starts here. */
  issuedAt: number;
  claimed: boolean;
  seed?: number;
  character?: string;
  danger?: number;
  result?: RunResult;
  /** Server-side replay proof data, kept so a win can be claimed after a refresh. */
  verification?: RunVerification;
}

export interface RunVerification {
  danger: number;
  seed: number;
  nand: number;
  character: string;
  waveMode: "timer" | "clear";
  steps: number;
  at: number;
}

/** What happened in a run. `verified` is true only for a victory our replay produced. */
export interface RunResult {
  outcome: "victory" | "defeat";
  wave: number;
  kills: number;
  timeSec: number;
  verified: boolean;
  at: number;
}

interface Ledger {
  runs: Record<string, RunRecord>;
  daily: Record<string, { count: number; amount: string }>;
  total: Record<string, string>;
}

function ledgerPath(): string {
  const dir = process.env.TAPEFLY_BEM_DATA_DIR?.trim() || path.join(process.cwd(), ".data", "bem");
  return path.join(dir, "ledger.json");
}

interface LedgerCache {
  path: string;
  promise: Promise<Ledger>;
}

const root = globalThis as typeof globalThis & { __tapeflyBemLedger?: LedgerCache };

// The cache is keyed by file path so a changed data directory (or a test
// isolation boundary) always loads a fresh ledger instead of reusing one.
async function loadLedger(): Promise<Ledger> {
  const file = ledgerPath();
  if (!root.__tapeflyBemLedger || root.__tapeflyBemLedger.path !== file) {
    root.__tapeflyBemLedger = {
      path: file,
      promise: (async () => {
        try {
          const raw = await readFile(file, "utf8");
          const parsed = JSON.parse(raw) as Partial<Ledger>;
          return { runs: parsed.runs ?? {}, daily: parsed.daily ?? {}, total: parsed.total ?? {} };
        } catch {
          // fresh objects: a shallow spread would share nested maps across loads
          return { runs: {}, daily: {}, total: {} };
        }
      })(),
    };
  }
  return root.__tapeflyBemLedger.promise;
}

async function saveLedger(ledger: Ledger): Promise<void> {
  const file = ledgerPath();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(ledger), "utf8");
}

export function utcDay(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** Would this reward violate the per-run / per-wallet caps? Pure read. */
export async function checkRewardAllowed(
  recipient: string,
  runId: string,
  amount: bigint,
  now = Date.now(),
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const ledger = await loadLedger();
  const wallet = getAddress(recipient).toLowerCase();
  const day = utcDay(now);
  const policy = rewardPolicy();

  const run = ledger.runs[runId];
  if (!run) return { ok: false, reason: "this run was never started on the server" };
  if (run.claimed) return { ok: false, reason: "this run already claimed a reward" };
  if (run.recipient && run.recipient !== wallet) return { ok: false, reason: "this run belongs to a different wallet" };
  // A run registered before a wallet was chosen binds to the first claimer.
  if (!run.recipient && !(await bindRunRecipient(runId, wallet))) {
    return { ok: false, reason: "this run belongs to a different wallet" };
  }

  // Minimum run length: a run registered and claimed in the same breath never
  // happened. The clock starts at `start`, not at `voucher`.
  const ageMs = now - run.issuedAt;
  if (ageMs < policy.minRunSeconds * 1000) {
    const wait = Math.ceil((policy.minRunSeconds * 1000 - ageMs) / 1000);
    return { ok: false, reason: `this run is too short — wait ${wait}s before claiming` };
  }
  if (ageMs > policy.maxRunSeconds * 1000) {
    return { ok: false, reason: "this run expired before it was claimed" };
  }

  const daily = ledger.daily[`${wallet}:${day}`];
  if (daily && daily.count >= policy.dailyRunsPerWallet) {
    return { ok: false, reason: "daily reward limit reached for this wallet" };
  }
  const dailyAmount = daily ? BigInt(daily.amount) : 0n;
  if (dailyAmount + amount > policy.dailyBemPerWallet) {
    return { ok: false, reason: "daily BEM limit reached for this wallet" };
  }
  const total = ledger.total[wallet] ? BigInt(ledger.total[wallet]) : 0n;
  if (total + amount > policy.totalBemPerWallet) {
    return { ok: false, reason: "total BEM limit reached for this wallet" };
  }
  return { ok: true };
}

/** Store the proof of a replayed victory so it can be claimed later. */
export async function recordVerification(runId: string, v: RunVerification): Promise<boolean> {
  const ledger = await loadLedger();
  const run = ledger.runs[runId];
  if (!run?.result?.verified || run.result.outcome !== "victory") return false;
  run.verification = v;
  await saveLedger(ledger);
  return true;
}

export interface PendingReward {
  runId: string;
  issuedAt: number;
  wave: number;
  kills: number;
  timeSec: number;
  danger: number;
  verifiedAt: number;
}

/** Verified victories for this wallet that have not been claimed yet. */
export async function pendingRewards(wallet: string): Promise<PendingReward[]> {
  const ledger = await loadLedger();
  const w = getAddress(wallet).toLowerCase();
  const out: PendingReward[] = [];
  for (const [runId, r] of Object.entries(ledger.runs)) {
    if (r.recipient !== w || r.claimed) continue;
    if (!r.result?.verified || r.result.outcome !== "victory" || !r.verification) continue;
    out.push({
      runId,
      issuedAt: r.issuedAt,
      wave: r.result.wave,
      kills: r.result.kills,
      timeSec: r.result.timeSec,
      danger: r.verification.danger,
      verifiedAt: r.verification.at,
    });
  }
  return out.sort((a, b) => b.verifiedAt - a.verifiedAt);
}

/** Read a verified run that is still claimable by this wallet. */
export async function claimableRun(wallet: string, runId: string): Promise<RunVerification | null> {
  const ledger = await loadLedger();
  const w = getAddress(wallet).toLowerCase();
  const r = ledger.runs[runId];
  if (!r || r.recipient !== w || r.claimed) return null;
  if (!r.result?.verified || r.result.outcome !== "victory") return null;
  return r.verification ?? null;
}

/** Persist a claimed reward. Call only after the voucher is signed. */
export async function recordClaim(
  recipient: string,
  runId: string,
  amount: bigint,
  now = Date.now(),
): Promise<void> {
  const ledger = await loadLedger();
  const wallet = getAddress(recipient).toLowerCase();
  const day = utcDay(now);

  const previous = ledger.runs[runId];
  ledger.runs[runId] = {
    ...previous,
    recipient: wallet,
    day,
    amount: amount.toString(),
    // keep the original start time so the audit trail shows how long the run was
    issuedAt: previous?.issuedAt ?? now,
    claimed: true,
  };
  const key = `${wallet}:${day}`;
  const daily = ledger.daily[key] ?? { count: 0, amount: "0" };
  daily.count += 1;
  daily.amount = (BigInt(daily.amount) + amount).toString();
  ledger.daily[key] = daily;
  ledger.total[wallet] = ((ledger.total[wallet] ? BigInt(ledger.total[wallet]) : 0n) + amount).toString();
  await saveLedger(ledger);
}

/** Record that a run started (so a runId cannot be minted at claim time). */
export interface RunMeta {
  seed?: number;
  character?: string;
  danger?: number;
}

export async function recordRunStart(
  runId: string,
  recipient?: string | null,
  now = Date.now(),
  meta?: RunMeta,
): Promise<void> {
  const ledger = await loadLedger();
  const wallet = recipient ? getAddress(recipient).toLowerCase() : "";
  const existing = ledger.runs[runId];
  if (existing?.claimed) throw new Error("this run already claimed a reward");
  // Idempotent: registering the same run twice is a no-op. Crucially, the
  // original issuedAt is preserved — otherwise a re-register would reset the
  // minimum-duration clock and defeat it.
  if (existing) {
    if (!existing.recipient && wallet) existing.recipient = wallet;
    await saveLedger(ledger);
    return;
  }
  ledger.runs[runId] = {
    recipient: wallet,
    day: utcDay(now),
    amount: "0",
    issuedAt: now,
    claimed: false,
    ...(meta?.seed !== undefined ? { seed: meta.seed } : {}),
    ...(meta?.character ? { character: meta.character } : {}),
    ...(meta?.danger !== undefined ? { danger: meta.danger } : {}),
  };
  await saveLedger(ledger);
}

/**
 * Store what happened in a run. A verified victory can never be overwritten
 * (a client could otherwise report "defeat" over its own win, or replay a
 * victory as a defeat); anything unverified can be replaced by a newer report.
 */
export async function recordRunResult(runId: string, result: RunResult): Promise<boolean> {
  const ledger = await loadLedger();
  const run = ledger.runs[runId];
  if (!run) return false;
  if (run.result?.verified) return false;
  run.result = {
    outcome: result.outcome,
    wave: Math.max(1, Math.min(9_999, Math.floor(result.wave) || 1)),
    kills: Math.max(0, Math.min(10_000_000, Math.floor(result.kills) || 0)),
    timeSec: Math.max(0, Math.min(1_000_000, Math.floor(result.timeSec) || 0)),
    verified: !!result.verified,
    at: result.at,
  };
  await saveLedger(ledger);
  return true;
}

export interface PublicRun {
  runId: string;
  wallet: string;
  day: string;
  amount: string;
  issuedAt: number;
  character?: string;
  danger?: number;
  result?: RunResult;
}

export interface PlayerSummary {
  wallet: string;
  runs: number;
  victories: number;
  kills: number;
  bem: string;
  lastAt: number;
}

export interface LedgerSummary {
  totals: {
    wallets: number;
    runs: number;
    victories: number;
    claimed: number;
    bemPaid: string;
  };
  runs: PublicRun[];
  players: PlayerSummary[];
}

/**
 * Everything the public records page shows, derived from the same ledger the
 * reward path writes. Verified victories and claimed rewards come from our own
 * replay/claim path; defeat reports are marked `verified: false`.
 */
export async function ledgerSummary(limit = 120): Promise<LedgerSummary> {
  const ledger = await loadLedger();
  const all = Object.entries(ledger.runs).map(([runId, r]) => ({ runId, ...r }));

  const players = new Map<string, PlayerSummary>();
  let victories = 0;
  let claimed = 0;
  let bem = 0n;
  for (const r of all) {
    const wallet = r.recipient;
    if (wallet) {
      const p = players.get(wallet) ?? { wallet, runs: 0, victories: 0, kills: 0, bem: "0", lastAt: 0 };
      p.runs += 1;
      // A historic run may predate result recording but still be claimed — the
      // server only signs a voucher after its own replay, so a claim is proof
      // of a verified victory.
      const won = r.result
        ? r.result.outcome === "victory" && r.result.verified
        : r.claimed;
      if (won) {
        p.victories += 1;
        victories += 1;
      }
      p.kills += r.result?.kills ?? 0;
      p.lastAt = Math.max(p.lastAt, r.issuedAt);
      players.set(wallet, p);
    }
    if (r.claimed) {
      claimed += 1;
      bem += BigInt(r.amount || "0");
      if (wallet) {
        const p = players.get(wallet)!;
        p.bem = (BigInt(p.bem) + BigInt(r.amount || "0")).toString();
      }
    }
  }

  const runs: PublicRun[] = all
    .filter((r) => !!r.recipient)
    .sort((a, b) => b.issuedAt - a.issuedAt)
    .slice(0, Math.max(1, Math.min(500, limit)))
    .map((r) => ({
      runId: r.runId,
      wallet: r.recipient,
      day: r.day,
      amount: r.amount,
      issuedAt: r.issuedAt,
      ...(r.character ? { character: r.character } : {}),
      ...(r.danger !== undefined ? { danger: r.danger } : {}),
      ...(r.result ? { result: r.result } : {}),
    }));

  return {
    totals: {
      wallets: players.size,
      runs: all.length,
      victories,
      claimed,
      bemPaid: bem.toString(),
    },
    runs,
    players: [...players.values()].sort(
      (a, b) => b.victories - a.victories || b.runs - a.runs || b.lastAt - a.lastAt,
    ),
  };
}

/** Mark a run's reward as paid (used by the voucher path). */
export async function markRunClaimed(runId: string): Promise<void> {
  const ledger = await loadLedger();
  const run = ledger.runs[runId];
  if (!run) return;
  run.claimed = true;
  await saveLedger(ledger);
}

/**
 * Bind an unregistered wallet to a run, at claim time. Returns false when the
 * run is already bound to somebody else — that is a stolen runId.
 */
async function bindRunRecipient(runId: string, wallet: string): Promise<boolean> {
  const ledger = await loadLedger();
  const run = ledger.runs[runId];
  if (!run) return false;
  if (run.recipient && run.recipient !== wallet) return false;
  if (!run.recipient) {
    run.recipient = wallet;
    await saveLedger(ledger);
  }
  return true;
}

// ---- sybil gate (who may claim at all) -----------------------------------

const ERC721_ABI = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "owner", type: "address" }], outputs: [{ name: "", type: "uint256" }] },
] as const;

const gateCache = new Map<string, { at: number; ok: boolean; reason: string }>();
const GATE_CACHE_MS = 60_000;

export interface SybilGateResult {
  ok: boolean;
  /** Why not, in a form safe to show the player. Empty when `ok`. */
  reason: string;
}

/**
 * Test seam: replaces the on-chain balance read. Production never sets this;
 * it exists so the route can be tested for both sides of the gate without a
 * live RPC (and so a wallet can be proven to be rejected, not just trusted).
 */
let gateProbe: ((address: string) => Promise<bigint>) | null = null;
export function __setGateProbe(fn: ((address: string) => Promise<bigint>) | null): void {
  gateProbe = fn;
  gateCache.clear();
}

/**
 * On-chain sybil gate. `passport` requires holding any Passport721; `bem`
 * requires holding at least `gateMinBem` BEM; `none` is open (caps still apply).
 * A read failure is treated as "not eligible" — we never fail open on a gate.
 *
 * Checked when a run *starts*, not only when it pays: a wallet that cannot
 * claim should not be able to farm a run either.
 */
export async function sybilGateStatus(address: string): Promise<SybilGateResult> {
  const policy = rewardPolicy();
  if (policy.gate === "none") return { ok: true, reason: "" };

  const wallet = getAddress(address);
  const cached = gateCache.get(wallet);
  if (cached && Date.now() - cached.at < GATE_CACHE_MS) return { ok: cached.ok, reason: cached.reason };

  const contract = policy.gate === "passport" ? configuredPassport721Contract() : BEM_TOKEN;
  if (!contract) {
    // A gate we cannot evaluate is a gate we must not silently skip.
    console.warn(`[bem] sybil gate "${policy.gate}" has no configured contract; denying entry`);
    const denied = { ok: false, reason: "the holding requirement could not be checked" };
    gateCache.set(wallet, { at: Date.now(), ...denied });
    return denied;
  }

  try {
    const balance = gateProbe
      ? await gateProbe(wallet)
      : ((await (async () => {
          const client = createPublicClient({ chain: XLAYER_CLAIM_CHAIN, transport: http(XLAYER_CLAIM_CHAIN.rpcUrls.default.http[0]) });
          return client.readContract({
            address: contract,
            abi: ERC721_ABI,
            functionName: "balanceOf",
            args: [wallet],
          });
        })()) as bigint);

    if (policy.gate === "passport") {
      const ok = balance > 0n;
      const result = { ok, reason: ok ? "" : "hold a TapeFly Passport to play" };
      gateCache.set(wallet, { at: Date.now(), ...result });
      return result;
    }

    const required = policy.gateMinBem;
    const ok = balance >= required;
    const result = ok
      ? { ok, reason: "" }
      : {
          ok,
          reason: `hold at least ${formatBem(required)} BEM in this wallet to play (you have ${formatBem(balance)})`,
        };
    gateCache.set(wallet, { at: Date.now(), ...result });
    return result;
  } catch (error) {
    console.warn(`[bem] sybil gate read failed for ${wallet}:`, error instanceof Error ? error.message : error);
    const result = { ok: false, reason: "the holding requirement could not be checked — try again shortly" };
    gateCache.set(wallet, { at: Date.now(), ...result });
    return result;
  }
}

/** BEM has 8 decimals; show players whole tokens, not raw units. */
function formatBem(units: bigint): string {
  const whole = units / 100_000_000n;
  const frac = units % 100_000_000n;
  return frac === 0n ? whole.toString() : `${whole}.${frac.toString().padStart(8, "0").replace(/0+$/, "")}`;
}

export async function passesSybilGate(address: string): Promise<boolean> {
  return (await sybilGateStatus(address)).ok;
}

// ---- signer health (key-rotation alert) ----------------------------------

export interface SignerHealth {
  configured: boolean;
  localSigner: string | null;
  onChainSigner: string | null;
  /** false means the contract was rotated to a key this server does not hold:
      every voucher we sign would revert, or worse, a stale key still works. */
  matches: boolean;
  checkedAt: number | null;
  error: string | null;
}

const SIGNER_HEALTH_TTL_MS = 5 * 60_000;
let signerHealthCache: { at: number; value: SignerHealth } | null = null;

/**
 * Compares the signer this server holds against `signer()` on the deployed
 * contract. Run at startup and before signing; a mismatch is the key-rotation
 * alarm — it means either we rotated and forgot this box, or someone else did.
 */
export async function signerHealth(force = false): Promise<SignerHealth> {
  const account = claimSignerAccount();
  const contract = bemRewardContractAddress();
  const base: SignerHealth = {
    configured: !!account && !!contract,
    localSigner: account?.address ?? null,
    onChainSigner: null,
    matches: false,
    checkedAt: null,
    error: null,
  };
  if (!account || !contract) {
    base.error = "signer key or claim contract is not configured";
    return base;
  }
  if (!force && signerHealthCache && Date.now() - signerHealthCache.at < SIGNER_HEALTH_TTL_MS) {
    return signerHealthCache.value;
  }

  try {
    const client = createPublicClient({ chain: XLAYER_CLAIM_CHAIN, transport: http(XLAYER_CLAIM_CHAIN.rpcUrls.default.http[0]) });
    const onChain = (await client.readContract({
      address: contract,
      abi: [{ type: "function", name: "signer", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "address" }] }] as const,
      functionName: "signer",
    })) as `0x${string}`;
    const value: SignerHealth = {
      ...base,
      onChainSigner: onChain,
      matches: onChain.toLowerCase() === account.address.toLowerCase(),
      checkedAt: Date.now(),
    };
    if (!value.matches) {
      // Loud on purpose: this is the one condition that silently bricks payouts.
      console.error(
        `[bem] SIGNER MISMATCH — contract ${contract} expects ${onChain} but this server holds ${account.address}. ` +
          `Vouchers signed here will revert. Rotate TAPEFLY_CLAIM_SIGNER_KEY or call setSigner().`,
      );
    }
    signerHealthCache = { at: Date.now(), value };
    return value;
  } catch (error) {
    const value: SignerHealth = {
      ...base,
      matches: false,
      checkedAt: Date.now(),
      error: error instanceof Error ? error.message : String(error),
    };
    // Do not cache failures: a transient RPC blip must not pin us to "unhealthy".
    return value;
  }
}

/** Test hook: drop the memoised signer health. */
export function __resetSignerHealth(): void {
  signerHealthCache = null;
  gateCache.clear();
}

/**
 * Test seam: pin the signer health rather than let it hit an RPC. The route
 * refuses to pay out when the contract's signer is not the key this server
 * holds — exactly right in production, and impossible to satisfy against a
 * fake address from a test.
 */
export function __setSignerHealth(value: SignerHealth | null): void {
  signerHealthCache = value ? { at: Date.now(), value } : null;
}

// ---- signing -------------------------------------------------------------

export interface SignedBemReward {
  claim: SerializableBemReward;
  signature: `0x${string}`;
  signer: `0x${string}`;
  contract: `0x${string}`;
}

export async function signBemReward(input: {
  recipient: string;
  amount: bigint;
}): Promise<SignedBemReward> {
  const account = claimSignerAccount();
  const domain = bemRewardDomain();
  const contract = bemRewardContractAddress();
  if (!account) throw new Error("TAPEFLY_CLAIM_SIGNER_KEY is not configured");
  if (!domain || !contract) throw new Error("NEXT_PUBLIC_BEMCLAIM_CONTRACT is not configured");

  const now = Math.floor(Date.now() / 1000);
  const claim: SerializableBemReward = {
    recipient: getAddress(input.recipient),
    amount: input.amount.toString(),
    deadline: now + VOUCHER_TTL_SECONDS,
    nonce: `0x${randomBytes(32).toString("hex")}`,
  };

  const signature = await account.signTypedData({
    domain,
    types: BEM_REWARD_TYPES,
    primaryType: "RewardClaim",
    message: {
      recipient: claim.recipient,
      amount: BigInt(claim.amount),
      deadline: BigInt(claim.deadline),
      nonce: claim.nonce,
    },
  });

  return { claim, signature, signer: account.address, contract };
}

/** tokenId-style helper kept for parity with circuit claims (not used to mint). */
export function rewardKey(recipient: string, runId: string): string {
  return keccak256(
    encodeAbiParameters(parseAbiParameters("address,string"), [getAddress(recipient), runId]),
  );
}
