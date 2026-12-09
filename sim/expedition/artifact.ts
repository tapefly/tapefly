/* ── sim/expedition/artifact.ts ───────────────────────────────────────────────
   The bridge between the 3D expedition and TapeOut.

   A run's NAND trigger core is compiled locally (sim/expedition/compiler.ts),
   exhaustively verified on all 2^11 input words, and — when it passes — copied
   into localStorage as a self-contained artifact. The /tapeout panel then reads
   that artifact and lets the player sign the *same* bytes onto X Layer, so the
   circuit that was verified in the game is the circuit that goes on chain.

   Pure: no clock, no RNG, no DOM. The client writes the string; this module only
   builds and parses it.
   --------------------------------------------------------------------------- */
import type { Netlist } from "../netlist";
import { checkNetlist } from "../netlist";
import type { ExpeditionState } from "./types";
import { buildExpeditionNetlist, compileExpeditionBrain } from "./compiler";

export const EXPEDITION_KEY = "tapefly.expedition";
export const EXPEDITION_PROFILE = "EXPEDITION-11x4/1";

export interface ExpeditionArtifact {
  version: "TAPEFLY-EXPEDITION/1";
  profile: typeof EXPEDITION_PROFILE;
  seed: number;
  wave: number;
  kills: number;
  nIn: number;
  nOut: number;
  gates: [number, number][];
  /** TapeOut wire bytes: 0x00 | u24 a | u24 b per NAND. */
  bytes: string;
  bytesLength: number;
  sha256: string;
  checkedStates: number;
  checkedTotal: number;
}

/**
 * Build the artifact for a finished run. Returns null unless the compiled
 * netlist verified cleanly against every input word — we never seal a brain
 * that disagreed with its own rules.
 */
export function expeditionArtifact(state: ExpeditionState): ExpeditionArtifact | null {
  const brain = compileExpeditionBrain(state.chips, state.chassis);
  if (brain.mismatch) return null;
  const netlist = buildExpeditionNetlist(state.chips);
  return {
    version: "TAPEFLY-EXPEDITION/1",
    profile: EXPEDITION_PROFILE,
    seed: state.seed,
    wave: state.wave,
    kills: state.kills,
    nIn: netlist.nIn,
    nOut: netlist.nOut,
    gates: netlist.gates,
    bytes: brain.hexBytes,
    bytesLength: brain.bytesLength,
    sha256: brain.sha256,
    checkedStates: brain.checkedStates,
    checkedTotal: brain.checkedTotal,
  };
}

/** Parse and sanity-check an artifact read back from storage. Null on any damage. */
export function parseExpeditionArtifact(raw: string | null): ExpeditionArtifact | null {
  if (!raw) return null;
  try {
    const a = JSON.parse(raw) as ExpeditionArtifact;
    if (a.version !== "TAPEFLY-EXPEDITION/1") return null;
    if (!Array.isArray(a.gates) || a.gates.length === 0) return null;
    const n: Netlist = { version: "TAPEFLY-EXPEDITION/1", nIn: a.nIn, nOut: a.nOut, gates: a.gates };
    checkNetlist(n);
    return a;
  } catch {
    return null;
  }
}

export function artifactNetlist(a: ExpeditionArtifact): Netlist {
  return { version: "TAPEFLY-EXPEDITION/1", nIn: a.nIn, nOut: a.nOut, gates: a.gates };
}
