/* ── sim/expedition/pilot.ts ─────────────────────────────────────────────────
   Brain pilot: a real 12-in / 3-out NAND circuit flies the expedition fly.

   This is the same brain interface every TapeFly brain speaks (sim/encode.ts,
   profile FLY-12x3/1): five senses at four levels plus the previous behaviour
   go in, a behaviour (approach · avoid · explore · freeze) and the Giant Fibre
   escape bit come out. By default the pilot is the official FFW-NAND/1 netlist,
   byte-for-byte the circuit taped out on X Layer as circuit #1 (the test suite
   checks its SHA-256 against config/tapeout.json). Any program written in
   /build (a "p1." brain code) compiles to the same kind of netlist and can fly
   instead.

   Who decides what:
     the circuit   which behaviour, and whether to fire the Giant Fibre escape
                   (= a dash). It is evaluated gate by gate (evalTrace), every
                   DECIDE_TICKS, on a word built only from the senses below.
     the body      how a behaviour is carried out (motor patterns: run to the
                   nearest sugar, flee the swarm, hunt and orbit, hold still) and
                   aiming the guns. The body never overrides the circuit.

   Senses are integers 0..1000 binned by levelInt(), so two machines can never
   disagree about a decision.
   --------------------------------------------------------------------------- */
import { BRAIN, evalTrace, checkNetlist, type Netlist } from "../netlist";
import { decideWord } from "../rules";
import { decodeProgram, runProgram, encodeProgram, type Program } from "../program";
import { compileProgram, netDepth } from "../compile";
import { encodeInputs, levelInt, type Senses } from "../encode";
import { sha256BytesHex } from "../hash";
import wandererJson from "../../challengers/house/wanderer.json";
import greedyJson from "../../challengers/house/greedy.json";
import chain from "../../config/tapeout.json";
import type { EnemyEntity, ExpeditionState } from "./types";

/** SHA-256 of circuit #1's stored bytes on X Layer (config/tapeout.json). */
export const OFFICIAL_BYTES_SHA256: string = chain.bytesSha256;
export const OFFICIAL_CIRCUIT_ID: number = chain.circuitId;

/** How often the circuit decides: every 6 ticks = 10 decisions a second. */
export const DECIDE_TICKS = 6;
export const BEHAVIOR_ZH = ["觅食", "逃离", "追猎", "驻守"] as const;
export const BEHAVIOR_EN = ["FORAGE", "EVADE", "HUNT", "HOLD"] as const;
export const SENSE_ZH = ["食物", "威胁", "光照", "新奇", "饥饿"] as const;
export const SENSE_EN = ["food", "threat", "light", "novelty", "hunger"] as const;

export interface PilotBrain {
  id: string;
  nameZh: string;
  nameEn: string;
  noteZh: string;
  noteEn: string;
  /** "onchain": the official circuit #1 · "house": a built-in brain · "yours": a pasted p1. code */
  source: "onchain" | "house" | "yours";
  netlist: Netlist;
  /** what the netlist must compute, used for the exhaustive check */
  reference: (word: number) => number;
  /** the p1. brain code, when the brain came from a program */
  code?: string;
}

export interface PilotReport {
  gates: number;
  depth: number;
  bytesLength: number;
  sha256: string;
  checked: number;
  total: number;
  /** first input word where the netlist disagrees with its reference, or null */
  mismatch: number | null;
}

/** Packed 7-byte TapeOut records, the bytes `tapeout()` takes. */
export function pilotBytes(n: Netlist): Uint8Array {
  const out = new Uint8Array(n.gates.length * 7);
  n.gates.forEach(([a, b], i) => {
    out.set([0x00, (a >> 16) & 255, (a >> 8) & 255, a & 255, (b >> 16) & 255, (b >> 8) & 255, b & 255], i * 7);
  });
  return out;
}

/** Evaluate every one of the 4,096 input words and compare with the reference. */
export function verifyPilot(b: PilotBrain): PilotReport {
  checkNetlist(b.netlist);
  let checked = 0;
  let mismatch: number | null = null;
  for (let w = 0; w < 4096; w++) {
    const got = outOf(evalTrace(b.netlist, w), b.netlist);
    checked++;
    if (got !== b.reference(w)) {
      mismatch = w;
      break;
    }
  }
  const bytes = pilotBytes(b.netlist);
  return {
    gates: b.netlist.gates.length,
    depth: netDepth(b.netlist),
    bytesLength: bytes.length,
    sha256: sha256BytesHex(bytes),
    checked,
    total: 4096,
    mismatch,
  };
}

function outOf(sig: Uint8Array, n: Netlist): number {
  let out = 0;
  const first = sig.length - n.nOut;
  for (let k = 0; k < n.nOut; k++) out |= sig[first + k] << k;
  return out;
}

function fromProgram(id: string, p: Program, meta: Omit<PilotBrain, "id" | "netlist" | "reference" | "source" | "code">, source: PilotBrain["source"]): PilotBrain {
  return { id, ...meta, source, netlist: compileProgram(p), reference: (w) => runProgram(p, w).out, code: encodeProgram(p) };
}

/* Two extra house brains written for the expedition. Both are ordinary
   programs, compiled to NAND exactly like a player's. */
const HUNTER: Program = {
  rules: [
    { when: { threat: [3, 3] }, then: 1, gf: true, label: "only a bug in your face makes it flinch" },
    { when: { light: [0, 0], threat: [1, 3] }, then: 1, label: "nearly dead: back off" },
  ],
  otherwise: { then: 2 },
};
const SCAVENGER: Program = {
  rules: [
    { when: { threat: [2, 3] }, then: 1, gf: true, label: "danger close: escape" },
    { when: { food: [1, 3], threat: [0, 0] }, then: 0, label: "sugar and no threat: go eat" },
    { when: { hunger: [2, 3], food: [1, 3] }, then: 0, label: "lots of sugar on the floor: go eat" },
  ],
  otherwise: { then: 2 },
};

let cache: PilotBrain[] | null = null;

/** The built-in pilots: official circuit #1 first. */
export function housePilots(): PilotBrain[] {
  if (cache) return cache;
  cache = [
    {
      id: "official",
      nameZh: "官方 #1 号大脑",
      nameEn: "Official brain #1",
      noteZh: "X Layer 上的 1 号电路，50 个 NAND 门。七条反射：危险就逃、饿了就吃、其余时间出去找事。",
      noteEn: "Circuit #1 on X Layer, 50 NAND gates. Seven reflexes: escape danger, eat when hungry, otherwise go looking for trouble.",
      source: "onchain",
      netlist: BRAIN,
      reference: (w) => decideWord(w).out,
    },
    fromProgram("hunter", HUNTER, {
      nameZh: "猎手",
      nameEn: "Hunter",
      noteZh: "几乎不退，只有虫子贴脸才闪。近战构筑的好搭档，血少时会吃亏。",
      noteEn: "Barely retreats; only flinches when a bug is in its face. Great with melee, costly when hurt.",
    }, "house"),
    fromProgram("scavenger", SCAVENGER, {
      nameZh: "拾荒者",
      nameEn: "Scavenger",
      noteZh: "危险就逃，安全就捡糖。经济最好，打得最少。",
      noteEn: "Escapes danger, grabs sugar when safe. Best economy, fewest kills.",
    }, "house"),
    fromProgram("wanderer", decodeProgram(wandererJson.program), {
      nameZh: "漫游者",
      nameEn: "Wanderer",
      noteZh: "闻到糖就去，其余时间乱逛，完全无视危险。",
      noteEn: "Eats when it smells sugar, wanders otherwise, ignores danger entirely.",
    }, "house"),
    fromProgram("greedy", decodeProgram(greedyJson.program), {
      nameZh: "贪吃鬼",
      nameEn: "Greedy",
      noteZh: "永远冲向最近的糖。无所畏惧，下场你懂的。",
      noteEn: "Always heads for the nearest sugar. Fearless, and it shows.",
    }, "house"),
  ];
  return cache;
}

/** A brain from a /build brain code ("p1.…"). Throws on a bad code. */
export function pilotFromCode(code: string): PilotBrain {
  const trimmed = code.trim();
  const p = decodeProgram(trimmed);
  return fromProgram("code:" + trimmed, p, {
    nameZh: "我的大脑",
    nameEn: "My brain",
    noteZh: `来自 /build 的大脑码，${p.rules.length} 条规则。`,
    noteEn: `From a /build brain code, ${p.rules.length} rules.`,
  }, "yours");
}

export function pilotById(id: string): PilotBrain | null {
  if (id.startsWith("code:")) {
    try {
      return pilotFromCode(id.slice(5));
    } catch {
      return null;
    }
  }
  return housePilots().find((b) => b.id === id) ?? null;
}

/* ---------------------------------------------------------------------------
   Senses: what the circuit is allowed to know, each 0..1000.
   --------------------------------------------------------------------------- */
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const i1000 = (v: number) => Math.round(clamp01(v) * 1000);

/** Same rule as the engine's untargetable(): a burrower underground is not there to sense. */
function liveTarget(e: EnemyEntity): boolean {
  return e.hp > 0 && !(e.kind === "burrower" && (e.aiState === "TELEGRAPH" || e.aiState === "STRIKE"));
}

export function senseExpedition(state: ExpeditionState): Senses {
  const p = state.player;
  // food: how close the nearest sugar is (gone at 9 units)
  let nearSugar = 99;
  let sugarCount = 0;
  for (const s of state.sugars) {
    if (s.kind === "crate") continue;
    sugarCount++;
    const d = Math.hypot(s.x - p.x, s.z - p.z);
    if (d < nearSugar) nearSugar = d;
  }
  const food = sugarCount ? 1 - nearSugar / 9 : 0;

  // threat: the closest bug (edge to edge, gone at 5 units) plus a little for the
  // rest of the crowd, or a bullet about to cross the fly's path
  let tMax = 0;
  let tSum = 0;
  for (const e of state.enemies) {
    if (!liveTarget(e)) continue;
    const edge = Math.hypot(e.x - p.x, e.z - p.z) - e.radius - 0.45;
    const w = clamp01(1 - edge / 5);
    tSum += w;
    if (w > tMax) tMax = w;
  }
  let tBullet = 0;
  for (const b of state.projectiles) {
    if (b.fromPlayer) continue;
    const rx = p.x - b.x;
    const rz = p.z - b.z;
    const vv = b.vx * b.vx + b.vz * b.vz;
    if (vv < 1e-6) continue;
    const tStar = Math.max(0, Math.min(0.6, (rx * b.vx + rz * b.vz) / vv));
    const cx = rx - b.vx * tStar;
    const cz = rz - b.vz * tStar;
    const miss = Math.hypot(cx, cz);
    const w = clamp01(1 - miss / 1.6) * (1 - tStar / 1.2);
    if (w > tBullet) tBullet = w;
  }
  const threat = Math.max(tMax + 0.15 * (tSum - tMax), tBullet);

  // light: the fly's own health (a hurt fly sees the world darker)
  const light = p.hp / Math.max(1, p.maxHp);

  // novelty: something worth chasing: the boss, an elite nearby, or a crowd in range
  let novelty = 0;
  let crowd = 0;
  for (const e of state.enemies) {
    if (!liveTarget(e)) continue;
    if (e.kind === "matriarch") novelty = Math.max(novelty, 1);
    const d = Math.hypot(e.x - p.x, e.z - p.z);
    if ((e.elite || e.miniBoss) && d < 12) novelty = Math.max(novelty, 0.7);
    if (d < 9) crowd++;
  }
  novelty = Math.max(novelty, Math.min(0.6, crowd * 0.08));

  // hunger: how much sugar is lying on the floor
  const hunger = sugarCount * 0.045;

  return { food: i1000(food), threat: i1000(threat), light: i1000(light), novelty: i1000(novelty), hunger: i1000(hunger) };
}

export function senseLevels(s: Senses): number[] {
  return [levelInt(s.food), levelInt(s.threat), levelInt(s.light), levelInt(s.novelty), levelInt(s.hunger)];
}

/** Build this tick's input word and run the circuit, gate by gate. */
export function decide(state: ExpeditionState, netlist: Netlist): { word: number; out: number; trace: Uint8Array } {
  const word = encodeInputs(senseExpedition(state), state.pilot.prev);
  const trace = evalTrace(netlist, word);
  return { word, out: outOf(trace, netlist), trace };
}
