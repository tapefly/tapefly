/* Server-side verification for the two commemorative Passport paths.
   Nothing here trusts the browser's score: Workshop designs are re-run and
   exhaustively sealed, and Brawl action logs are reconstructed from the day's
   deterministic run. */

import { isAddress } from "viem";
import { decodeDesign } from "./workshop/codec";
import { WLEVELS } from "./workshop/levels";
import { gradeDesign } from "./workshop/game";
import { sealWorkshopBrain } from "./workshop/seal";
import { compileWiring } from "./workshop/compile";
import { gateDepth } from "./netlist";
import { netlistBytes } from "./tapeout";
import { sha256BytesHex, sha256Hex, stableStringify } from "./hash";
import {
  BODY_SLOTS,
  report,
  replayRunActions,
  type Run,
  type RunAction,
  programOf,
} from "./arena";
import { compileFighter } from "./duel";
import { brawlClaimReady, CLAIM_MODE, seasonActivityId } from "./circuit-claims";
import { seasonDates, seasonOf } from "./seasons";

export interface VerifiedClaimProof {
  v: 1;
  mode: number;
  seasonId: number;
  activityCode: number;
  activityId: `0x${string}`;
  circuitHash: `0x${string}`;
  gateCount: number;
  depth: number;
  stateBits: number;
  score: number;
  payloadHash: string;
  summary: Record<string, unknown>;
}

function integer(value: unknown, min: number, max: number): number | null {
  return Number.isInteger(value) && Number(value) >= min && Number(value) <= max ? Number(value) : null;
}

function parseActions(value: unknown): RunAction[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 200) return null;
  const actions: RunAction[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const action = item as Record<string, unknown>;
    switch (action.kind) {
      case "buy": {
        const slot = integer(action.slot, 0, 4);
        if (slot === null) return null;
        actions.push({ kind: "buy", slot });
        break;
      }
      case "sellChip": {
        const index = integer(action.index, 0, 10);
        if (index === null) return null;
        actions.push({ kind: "sellChip", index });
        break;
      }
      case "sellPart": {
        const index = integer(action.index, 0, BODY_SLOTS - 1);
        if (index === null) return null;
        actions.push({ kind: "sellPart", index });
        break;
      }
      case "move": {
        const index = integer(action.index, 0, 10);
        const dir = action.dir === -1 || action.dir === 1 ? action.dir : null;
        if (index === null || dir === null) return null;
        actions.push({ kind: "move", index, dir });
        break;
      }
      case "reroll":
        actions.push({ kind: "reroll" });
        break;
      case "fight":
        actions.push({ kind: "fight" });
        break;
      default:
        return null;
    }
  }
  return actions;
}

function bytesFromHex(hex: string): Uint8Array {
  const body = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (body.length % 2 !== 0) throw new Error("odd hex");
  const bytes = new Uint8Array(body.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    const value = Number.parseInt(body.slice(i * 2, i * 2 + 2), 16);
    if (!Number.isFinite(value)) throw new Error("invalid hex");
    bytes[i] = value;
  }
  return bytes;
}

function utcDayStart(date: string): number {
  return Date.parse(`${date}T00:00:00.000Z`);
}

function currentSeason(now: Date): { seasonId: number; from: string; through: string; startMs: number; nowMs: number } | null {
  const today = now.toISOString().slice(0, 10);
  const seasonId = seasonOf(today);
  if (seasonId < 1) return null;
  const dates = seasonDates(seasonId);
  return { seasonId, ...dates, startMs: utcDayStart(dates.from), nowMs: now.getTime() };
}

export class ClaimProofError extends Error {
  constructor(message: string, readonly status = 422) {
    super(message);
    this.name = "ClaimProofError";
  }
}

export async function verifyClaimPayload(
  recipientInput: unknown,
  modeInput: unknown,
  payload: unknown,
  now = new Date(),
): Promise<VerifiedClaimProof> {
  const recipient = typeof recipientInput === "string" && isAddress(recipientInput) ? recipientInput : null;
  if (!recipient) throw new ClaimProofError("a valid wallet address is required", 400);
  if (!payload || typeof payload !== "object") throw new ClaimProofError("payload is required", 400);
  const season = currentSeason(now);
  if (!season) throw new ClaimProofError("the Passport season has not started");

  if (modeInput === "workshop" || modeInput === CLAIM_MODE.workshop) {
    const body = payload as { levels?: unknown };
    if (!Array.isArray(body.levels) || body.levels.length !== 3) {
      throw new ClaimProofError("exactly three unique current-season Workshop levels are required");
    }

    const input = body.levels.map((item) => {
      const entry = item && typeof item === "object"
        ? item as { level?: unknown; code?: unknown; clearedAt?: unknown }
        : {};
      const level = typeof entry.level === "string"
        ? WLEVELS.find((candidate) => candidate.id === entry.level && candidate.chapter > 0)
        : undefined;
      const design = typeof entry.code === "string" ? decodeDesign(entry.code) : null;
      const clearedAt = Number(entry.clearedAt);
      return { level, design, clearedAt };
    });
    if (input.some((item) => !item.level || !item.design || !Number.isFinite(item.clearedAt))) {
      throw new ClaimProofError("each Workshop entry must contain a formal level, a decodable design and a clear time");
    }
    if (new Set(input.map((item) => item.level!.id)).size !== 3) {
      throw new ClaimProofError("the three Workshop levels must be unique");
    }
    for (const item of input) {
      if (item.clearedAt < season.startMs || item.clearedAt > season.nowMs + 5 * 60_000) {
        throw new ClaimProofError(`${item.level!.id} was not cleared in the current season; replay it`);
      }
    }

    let totalSeconds = 0;
    let totalGates = 0;
    let maxDepth = 0;
    let stateBits = 0;
    const proofHashes: string[] = [];
    const levels: { level: string; title: { zh: string; en: string }; gates: number; depth: number; checkedInputs: number }[] = [];

    for (const item of input) {
      const level = item.level!;
      const design = item.design!;
      const evaluation = gradeDesign(level, design);
      if (!evaluation.cleared || evaluation.problems.length > 0) {
        throw new ClaimProofError(`${level.id} is not cleared`);
      }
      const seal = sealWorkshopBrain(level, design);
      if (!seal.eligible || seal.mismatch || seal.checkedInputs !== (1 << seal.nIn)) {
        throw new ClaimProofError(`${level.id} did not pass exhaustive verification`);
      }
      const depth = gateDepth(compileWiring(design)).cols.length - 1;
      totalSeconds += evaluation.seconds;
      totalGates += seal.gates;
      maxDepth = Math.max(maxDepth, depth);
      stateBits += seal.state.length;
      proofHashes.push(seal.bytesSha256);
      levels.push({
        level: level.id,
        title: level.title,
        gates: seal.gates,
        depth,
        checkedInputs: seal.checkedInputs,
      });
    }

    const normalized = {
      mode: "workshop",
      seasonId: season.seasonId,
      levels: input.map((item) => ({
        level: item.level!.id,
        codeHash: sha256Hex(stableStringify(item.design!)),
        clearedAt: Math.floor(item.clearedAt),
      })),
    };
    return {
      v: 1,
      mode: CLAIM_MODE.workshop,
      seasonId: season.seasonId,
      activityCode: 3,
      activityId: `0x${sha256Hex(seasonActivityId("workshop", season.seasonId))}`,
      circuitHash: `0x${sha256Hex(stableStringify(proofHashes))}`,
      gateCount: totalGates,
      depth: maxDepth,
      stateBits,
      score: Math.min(65_535, Math.round(totalSeconds * 10)),
      payloadHash: sha256Hex(stableStringify(normalized)),
      summary: {
        mode: "workshop",
        levels,
        clearedLevels: 3,
        gates: totalGates,
        depth: maxDepth,
        stateBits,
        seconds: totalSeconds,
        season: season.seasonId,
      },
    };
  }

  if (modeInput === "brawl" || modeInput === CLAIM_MODE.brawl) {
    const body = payload as { date?: unknown; actions?: unknown };
    const date = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null;
    const actions = parseActions(body.actions);
    if (!date || !actions) throw new ClaimProofError("a valid Brawl date and action log are required", 400);
    const today = now.toISOString().slice(0, 10);
    if (date > today) throw new ClaimProofError("a Brawl result cannot come from a future date");
    const runSeason = seasonOf(date);
    if (runSeason !== season.seasonId) {
      throw new ClaimProofError("only the current Brawl season can be claimed");
    }

    let run: Run;
    try {
      run = replayRunActions(date, actions);
    } catch (error) {
      throw new ClaimProofError(error instanceof Error ? error.message : "the Brawl action log does not replay");
    }
    if (!brawlClaimReady(run)) {
      throw new ClaimProofError("win at least three verified Brawl fights before claiming");
    }

    const compiled = compileFighter(programOf(run.chips));
    const stats = report(run.chips);
    const bytes = netlistBytes(compiled.net);
    const actionHash = sha256Hex(stableStringify(actions));
    return {
      v: 1,
      mode: CLAIM_MODE.brawl,
      seasonId: season.seasonId,
      activityCode: Number.parseInt(date.replaceAll("-", ""), 10),
      activityId: `0x${sha256Hex(seasonActivityId("brawl", season.seasonId))}`,
      circuitHash: `0x${sha256BytesHex(bytesFromHex(bytes))}`,
      gateCount: compiled.gates,
      depth: compiled.depth,
      stateBits: 0,
      score: run.wins,
      payloadHash: sha256Hex(stableStringify({ mode: "brawl", seasonId: season.seasonId, date, actionHash })),
      summary: {
        mode: "brawl",
        date,
        season: season.seasonId,
        outcome: run.over,
        wins: run.wins,
        lives: run.lives,
        gates: stats.gates,
        depth: stats.depth,
        fights: run.history.length,
        actionHash,
      },
    };
  }

  throw new ClaimProofError("mode must be workshop or brawl", 400);
}
