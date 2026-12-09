import { CHIP_CATALOG, MAX_CHIPS, POD_CHASSIS_AREA, POD_COST_CAP, TRIGGER_EVENTS } from "./catalog";
import type { ChipRuntime, CompiledBrainReport, NandChipDef, PlacedPart } from "./types";
import type { Netlist } from "../netlist";
import { evalWord, checkNetlist } from "../netlist";
import { sha256BytesHex } from "../hash";

/**
 * TapeOut public processor pricing on X Layer (matches config/tapeout.json):
 * 0.01 BEM per raw NAND unit on processor 0x484f232CdDF96E57F40527D947cbB67eb99F5AB8.
 */
export const BEM_PER_NAND = 0.01;
export const XLAYER_PROCESSOR_ADDRESS = "0x484f232CdDF96E57F40527D947cbB67eb99F5AB8";

/**
 * Netlist interface. The chip rack is a pure combinational decision core:
 *
 *   inputs  = one bit per trigger event (7), then one "slot ready" bit per slot (4)
 *   outputs = one "fire this slot" bit per slot (4)
 *
 * `fire[slot] = event_bit(chip[slot].event) AND ready[slot]`, clocked on the
 * instant the event is sensed; cooldown timers live in the engine because they
 * are wall-clock state, not logic. Everything the netlist computes can be
 * enumerated — 2^11 = 2,048 input words, each checked bit for bit.
 */
const N_IN = TRIGGER_EVENTS.length + MAX_CHIPS; // 7 + 4 = 11
const N_OUT = MAX_CHIPS; // 4
const EVENT_BITS = TRIGGER_EVENTS.length; // 7

/** Encode one TapeOut 7-byte NAND record: opcode 0x00 + two 3-byte signal ids, big-endian. */
function gateRecord(a: number, b: number): number[] {
  return [0x00, (a >> 16) & 0xff, (a >> 8) & 0xff, a & 0xff, (b >> 16) & 0xff, (b >> 8) & 0xff, b & 0xff];
}

/** The reference behavior the netlist must reproduce, evaluated directly from
    the chip definitions: slot k fires iff its chip's trigger event is present
    in the word and slot k is ready. This is the exact game rule in
    `fireNandEvent` minus the engine's cooldown timer. */
function referenceFiring(chips: ChipRuntime[], word: number): number {
  let out = 0;
  for (let slot = 0; slot < N_OUT; slot++) {
    const rt = chips[slot];
    if (!rt) continue;
    const def: NandChipDef | undefined = CHIP_CATALOG[rt.chipId];
    if (!def) continue;
    const eventBit = TRIGGER_EVENTS.indexOf(def.event);
    if (eventBit < 0) continue;
    const eventOn = ((word >>> eventBit) & 1) === 1;
    const ready = ((word >>> (EVENT_BITS + slot)) & 1) === 1;
    if (eventOn && ready) out |= 1 << slot;
  }
  return out;
}

/**
 * Build a real NAND netlist that computes `referenceFiring` for this loadout.
 * Every slot output is `event_k AND ready_k`, built from NAND gates the same
 * way the Workshop compiler builds its logic. Empty slots are constant 0.
 * Dead gates are dropped and duplicate gates shared.
 */
export function buildExpeditionNetlist(chips: ChipRuntime[]): Netlist {
  const base = 2 + N_IN;
  const gates: [number, number][] = [];
  const cache = new Map<string, number>();
  const nand = (a: number, b: number): number => {
    if (a > b) [a, b] = [b, a];
    if (a === 0) return 1; // 0 NAND x = 1
    const k = a + "," + b;
    const hit = cache.get(k);
    if (hit !== undefined) return hit;
    gates.push([a, b]);
    const s = base + gates.length - 1;
    cache.set(k, s);
    return s;
  };

  // Body pass: NAND(event, ready) for every occupied slot, shared through the
  // cache. The output's final gate consumes this signal, so nothing is emitted
  // twice: a used slot costs one NAND body + one final gate, an empty slot only
  // a constant-zero final gate. Adding a chip therefore always adds gates.
  const bodies: number[] = []; // signal id of NAND(event, ready), or -1
  for (let slot = 0; slot < N_OUT; slot++) {
    const rt = chips[slot];
    const def = rt ? CHIP_CATALOG[rt.chipId] : null;
    if (!def) { bodies.push(-1); continue; }
    const eventBit = TRIGGER_EVENTS.indexOf(def.event);
    if (eventBit < 0) { bodies.push(-1); continue; }
    let sig = nand(2 + eventBit, 2 + EVENT_BITS + slot);
    // Upgrade buffer stages: each is an inverter pair NAND(x,x) -> NAND(y,y),
    // two real gates on this slot's output path. Logically the identity, so the
    // exhaustive check still proves the slot fires exactly when the rule says;
    // physically they are bytes TapeOut must fabricate and BEM must pay for
    // (the report's stageGates counts exactly these).
    const stages = Math.max(0, Math.floor(rt.stages ?? 0));
    for (let k = 0; k < stages; k++) {
      const inv = nand(sig, sig);
      sig = nand(inv, inv);
    }
    bodies.push(sig);
  }

  // Final pass: the last nOut signals are the outputs, so every slot must own
  // one gate here. Output k = AND(event, ready) = NAND(body, body); an empty
  // slot is a constant zero = NAND(1, 1).
  const out: [number, number][] = gates.slice();
  for (const body of bodies) {
    out.push(body < 0 ? [1, 1] : [body, body]);
  }

  const netlist: Netlist = { version: "TAPEFLY-EXPEDITION/1", nIn: N_IN, nOut: N_OUT, gates: out };
  checkNetlist(netlist);
  return netlist;
}

function netlistToBytes(n: Netlist): Uint8Array {
  const bytes = new Uint8Array(n.gates.length * 7);
  n.gates.forEach(([a, b], i) => bytes.set(gateRecord(a, b), i * 7));
  return bytes;
}

function bytesHex(bytes: Uint8Array): string {
  return "0x" + Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function netlistDepth(n: Netlist): number {
  const base = 2 + n.nIn;
  const depth = new Array<number>(base + n.gates.length).fill(0);
  let maxD = 0;
  n.gates.forEach(([a, b], i) => {
    const d = 1 + Math.max(depth[a], depth[b]);
    depth[base + i] = d;
    if (d > maxD) maxD = d;
  });
  return maxD;
}

/**
 * Compile the equipped NAND trigger chips into a real TapeOut-compatible netlist,
 * encode it to the 7-byte-per-gate wire format, then exhaustively evaluate it on
 * all 2^11 = 2,048 input words and compare every output bit to the reference
 * firing rule. `checkedStates`/`mismatch` report exactly what was verified;
 * nothing is claimed that was not computed.
 */
export function compileExpeditionBrain(
  chips: ChipRuntime[],
  chassis: PlacedPart[]
): CompiledBrainReport {
  const netlist = buildExpeditionNetlist(chips);
  const bytes = netlistToBytes(netlist);
  const gates = netlist.gates.length;
  const depth = netlistDepth(netlist);
  const total = 1 << N_IN; // 2,048

  // PoD cost, the same shape TapeOut's Proof of Design uses to score circuits:
  //   A = Σ(chip gates) + 6 × latches     (expedition chips carry no LATCH yet)
  //   d = max(chip depth)                 (the deepest path in the build)
  //   C = A × max(d, 1)³                  (depth is punished cubically)
  // plus a small per-part area term so a wider chassis also costs more. The
  // in-game overclock premium goes to builds that stay cheap by this math, so
  // "a shallow, lean brain is a powerful brain" comes from the ecosystem's own
  // scoring rule rather than an arbitrary gate count.
  let area = 0;
  let deepest = 1;
  for (const rt of chips) {
    const def = CHIP_CATALOG[rt.chipId];
    if (!def) continue;
    area += def.gates;
    if (def.depth > deepest) deepest = def.depth;
  }
  const podCost = area * Math.pow(Math.max(deepest, 1), 3) + POD_CHASSIS_AREA * chassis.length;

  let mismatch: CompiledBrainReport["mismatch"] = null;
  let checkedStates = 0;
  for (let word = 0; word < total; word++) {
    const actual = evalWord(netlist, word);
    const expected = referenceFiring(chips, word);
    checkedStates++;
    if (actual !== expected) {
      mismatch = { word, output: actual, expected };
      break;
    }
  }

  const refRoyalties: CompiledBrainReport["refRoyalties"] = [];
  for (const rt of chips) {
    const def = CHIP_CATALOG[rt.chipId];
    if (def && def.rarity === "ref" && def.refAuthor && def.royaltyBps) {
      refRoyalties.push({ chipName: def.nameEn, author: def.refAuthor, bps: def.royaltyBps });
    }
  }

  return {
    gates,
    depth,
    nIn: N_IN,
    nOut: N_OUT,
    podCost,
    overclockBonus: podCost <= POD_COST_CAP,
    bytesLength: bytes.length,
    hexBytes: bytesHex(bytes),
    sha256: sha256BytesHex(bytes),
    checkedStates,
    checkedTotal: total,
    mismatch,
    bemCost: Number((gates * BEM_PER_NAND).toFixed(2)),
    // Buffer stages from mid-wave picks are part of `gates` (buildExpeditionNetlist
    // reads rt.stages). Report them so the TapeOut modal can show what the
    // player paid for, without charging twice.
    stageGates: chips.reduce((s, rt) => s + (rt.stages ?? 0) * 2, 0),
    stageBem: Number((chips.reduce((s, rt) => s + (rt.stages ?? 0) * 2, 0) * BEM_PER_NAND).toFixed(2)),
    refRoyalties,
  };
}
