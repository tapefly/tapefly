/* ── app/homeBrainBus.ts ─────────────────────────────────────────────────────
   One live expedition runs on the home page (HomeLiveRun). Every time its NAND
   brain decides (10 times a game-second), the decision goes out on this bus,
   and every chip, label and panel on the page listens. So the hero plate, the
   live panel and the chip die all show the *same* real decision of the same
   real circuit — nothing on the page animates a fake signal.

   Before the run starts (server render, reduced motion, or a slow device) the
   listeners fall back to STATIC_FRAME: one honest evaluation of the official
   netlist on a fixed input word.
   --------------------------------------------------------------------------- */
import { BRAIN, evalTrace, gateDepth } from "@/sim/netlist";
import { encodeInputs } from "@/sim/encode";

export interface BrainFrame {
  /** the 12-bit input word (sim/encode.ts bit layout) */
  word: number;
  /** the 3-bit output word: behaviour (bits 0-1) | giant fibre (bit 2) */
  out: number;
  /** every signal of the evaluation: [const0, const1, 12 inputs, one per gate] */
  trace: ArrayLike<number>;
  decisions: number;
  /** who holds the controls on the live run */
  pilot: "brain" | "you";
  wave: number;
  kills: number;
  phase: string;
}

type Listener = (f: BrainFrame) => void;
const listeners = new Set<Listener>();
let last: BrainFrame | null = null;

export function publishBrain(f: BrainFrame): void {
  last = f;
  listeners.forEach((l) => l(f));
}

/** Subscribe; the latest frame (if any) is delivered at once. */
export function subscribeBrain(l: Listener): () => void {
  listeners.add(l);
  if (last) l(last);
  return () => {
    listeners.delete(l);
  };
}

/** A calm scene: some sugar nearby, no threat, healthy, a little hungry, was exploring. */
const STATIC_WORD = encodeInputs({ food: 500, threat: 0, light: 800, novelty: 200, hunger: 400 }, 2);
const staticTrace = evalTrace(BRAIN, STATIC_WORD);
let staticOut = 0;
for (let k = 0; k < BRAIN.nOut; k++) staticOut |= staticTrace[staticTrace.length - BRAIN.nOut + k] << k;

export const STATIC_FRAME: BrainFrame = {
  word: STATIC_WORD,
  out: staticOut,
  trace: staticTrace,
  decisions: 0,
  pilot: "brain",
  wave: 1,
  kills: 0,
  phase: "COMBAT",
};

/* ── the official circuit, laid out by depth ─────────────────────────────── */

export const N_IN = BRAIN.nIn;
export const N_OUT = BRAIN.nOut;
export const GATE_BASE = 2 + BRAIN.nIn;
const layout = gateDepth(BRAIN);
/** columns 1..depth, each a list of signal indices (column 0 holds the inputs) */
export const COLUMNS: number[][] = layout.cols.slice(1);
export const DEPTH = COLUMNS.length;
export const GATE_COUNT = BRAIN.gates.length;
/** signal index -> depth (1..DEPTH) for every gate */
export const SIGNAL_DEPTH: number[] = layout.depth;
/** the signals that drive the three output pins */
export const OUTPUT_SIGNALS: number[] = Array.from({ length: BRAIN.nOut }, (_, k) => GATE_BASE + BRAIN.gates.length - BRAIN.nOut + k);

/** level 0..3 of each sense in a word: food, threat, light, novelty, hunger */
export function senseLevels(word: number): number[] {
  return [0, 1, 2, 3, 4].map((i) => (word >> (i * 2)) & 3);
}
