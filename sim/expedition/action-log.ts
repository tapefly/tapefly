/* ── sim/expedition/action-log.ts ─────────────────────────────────────────────
   A complete, replayable record of one run.

   The engine is a pure function of (seed, options, inputs). If we log every
   input it was fed, anyone can re-run the exact same fight and check that it
   really ended in VICTORY — which is the only way to know the victory was
   earned rather than typed into a console.

   Wire format
   -----------
   RunLog.log = base64url( [u8 codec][records] )
     codec 0 = raw records
     codec 1 = deflate-raw(records)     (CompressionStream / DecompressionStream)

   Records are a byte stream:
     STEP   : byte0 bit7 = 0, bits0..6 = flags (up|down|left|right|fire|aiAutopilot|autoAim)
              then int16 aimX, int16 aimZ  — big-endian, value = round(world * 64)
              → 5 bytes
     ACTION : byte0 = 0x80 | code, then action-specific args

   Aim is quantised to 1/64 world units (±512 range) BEFORE it reaches the
   engine, so the sim and the replay always see the identical number. Without
   that, a float printed by one runtime and parsed by another could drift a
   hair and cascade into a different fight.

   Pure: no DOM, no clock, no engine import. The client records; the server
   decodes and replays.
   --------------------------------------------------------------------------- */
import type { InputState } from "./types";
import type { WaveMode } from "./catalog";

export interface RunLog {
  v: 1;
  seed: number;
  nand: number;
  waveMode: WaveMode;
  character: string;
  danger: number;
  /** base64url([codec][records]) */
  log: string;
}

/** One thing the player did that changed the sim outside of a step. */
export type RunAction =
  | { op: "dash" }
  | { op: "overclock" }
  | { op: "draft"; index: number }
  | { op: "wave" }
  | { op: "retry" }
  | { op: "brainPilot"; on: boolean }
  | { op: "pilot"; brainId: string }
  | { op: "pilotNetlist"; nIn: number; nOut: number; gates: [number, number][] }
  | { op: "buy"; uid: string }
  | { op: "combine"; uid: string }
  | { op: "rerollSugar" }
  | { op: "rerollNand" }
  | { op: "sell"; uid: string }
  | { op: "move"; uid: string; gx: number; gy: number; rot: 0 | 1 }
  | { op: "removeChip"; chipId: string }
  | { op: "lock"; uid: string };

export const FLAG_UP = 1 << 0;
export const FLAG_DOWN = 1 << 1;
export const FLAG_LEFT = 1 << 2;
export const FLAG_RIGHT = 1 << 3;
export const FLAG_FIRE = 1 << 4;
export const FLAG_AI = 1 << 5;
export const FLAG_AUTO_AIM = 1 << 6;

const CODE_DASH = 1;
const CODE_OVERCLOCK = 2;
const CODE_DRAFT = 3;
const CODE_WAVE = 4;
const CODE_BUY = 5;
const CODE_COMBINE = 6;
const CODE_REROLL_SUGAR = 7;
const CODE_REROLL_NAND = 8;
const CODE_SELL = 9;
const CODE_MOVE = 10;
const CODE_REMOVE_CHIP = 11;
const CODE_LOCK = 12;
const CODE_RETRY = 13;
const CODE_BRAIN_PILOT = 14;
const CODE_PILOT = 15;
const CODE_PILOT_NETLIST = 16;

const AIM_SCALE = 64;
const AIM_MAX = 32767;

/**
 * Round an aim coordinate to the 1/64 grid the log will carry. The engine must
 * be handed the *result*, never the raw pointer value — that is what makes the
 * client and the server agree bit for bit.
 */
export function quantizeAim(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const n = Math.max(-AIM_MAX, Math.min(AIM_MAX, Math.round(v * AIM_SCALE)));
  return n / AIM_SCALE;
}

const flagsOf = (input: InputState): number =>
  (input.up ? FLAG_UP : 0) |
  (input.down ? FLAG_DOWN : 0) |
  (input.left ? FLAG_LEFT : 0) |
  (input.right ? FLAG_RIGHT : 0) |
  (input.fire ? FLAG_FIRE : 0) |
  (input.aiAutopilot ? FLAG_AI : 0) |
  (input.autoAim ? FLAG_AUTO_AIM : 0);

const utf8 = new TextEncoder();
const utf8Decode = new TextDecoder();

function pushStr(out: number[], s: string): void {
  const bytes = utf8.encode(s);
  if (bytes.length > 255) throw new Error("action argument too long");
  out.push(bytes.length, ...bytes);
}

function actionBytes(a: RunAction): number[] {
  switch (a.op) {
    case "dash":
      return [0x80 | CODE_DASH];
    case "overclock":
      return [0x80 | CODE_OVERCLOCK];
    case "draft":
      return [0x80 | CODE_DRAFT, a.index & 0xff];
    case "wave":
      return [0x80 | CODE_WAVE];
    case "retry":
      return [0x80 | CODE_RETRY];
    case "brainPilot":
      return [0x80 | CODE_BRAIN_PILOT, a.on ? 1 : 0];
    case "pilot":
      return [0x80 | CODE_PILOT, ...(() => {
        const out: number[] = [];
        pushStr(out, a.brainId);
        return out;
      })()];
    case "pilotNetlist": {
      // A player-built brain's id is its whole program, which can exceed the
      // 255-byte string limit — carry the netlist itself instead. 2 bytes per
      // gate index keeps a 50-gate brain at ~200 bytes.
      const out = [0x80 | CODE_PILOT_NETLIST, a.nIn & 0xff, a.nOut & 0xff, (a.gates.length >> 8) & 0xff, a.gates.length & 0xff];
      for (const [x, y] of a.gates) out.push((x >> 8) & 0xff, x & 0xff, (y >> 8) & 0xff, y & 0xff);
      return out;
    }
    case "rerollSugar":
      return [0x80 | CODE_REROLL_SUGAR];
    case "rerollNand":
      return [0x80 | CODE_REROLL_NAND];
    case "removeChip": {
      const out = [0x80 | CODE_REMOVE_CHIP];
      pushStr(out, a.chipId);
      return out;
    }
    case "buy": {
      const out = [0x80 | CODE_BUY];
      pushStr(out, a.uid);
      return out;
    }
    case "combine": {
      const out = [0x80 | CODE_COMBINE];
      pushStr(out, a.uid);
      return out;
    }
    case "sell": {
      const out = [0x80 | CODE_SELL];
      pushStr(out, a.uid);
      return out;
    }
    case "lock": {
      const out = [0x80 | CODE_LOCK];
      pushStr(out, a.uid);
      return out;
    }
    case "move": {
      const out = [0x80 | CODE_MOVE];
      pushStr(out, a.uid);
      out.push(a.gx & 0xff, a.gy & 0xff, a.rot ? 1 : 0);
      return out;
    }
  }
}

/**
 * Collects a run's records. Held for the length of one run, then handed to
 * `encodeRunLog`. Appends only — the log order is the real-time order of the
 * player's inputs, and replay depends on it.
 */
export class RunRecorder {
  private bytes: number[] = [];
  private steps = 0;

  /** Record one `stepExpedition` call. Call after the step, before inputs are cleared. */
  step(input: InputState): void {
    this.bytes.push(flagsOf(input));
    const x = Math.max(-AIM_MAX, Math.min(AIM_MAX, Math.round((input.aimX || 0) * AIM_SCALE)));
    const z = Math.max(-AIM_MAX, Math.min(AIM_MAX, Math.round((input.aimZ || 0) * AIM_SCALE)));
    this.bytes.push((x >> 8) & 0xff, x & 0xff, (z >> 8) & 0xff, z & 0xff);
    this.steps++;
  }

  action(a: RunAction): void {
    this.bytes.push(...actionBytes(a));
  }

  get stepCount(): number {
    return this.steps;
  }

  get byteLength(): number {
    return this.bytes.length;
  }

  get raw(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

/** The recorder a run is currently writing to, or null when no run is live. */
let active: RunRecorder | null = null;

export function setActiveRecorder(recorder: RunRecorder | null): void {
  active = recorder;
}

export function activeRecorder(): RunRecorder | null {
  return active;
}

/** Record a discrete action against the live run. No-op when no run is recording. */
export function recordAction(a: RunAction): void {
  active?.action(a);
}

/**
 * Record one step against the live run. No-op when no run is recording, so the
 * engine can call it unconditionally without costing tests anything.
 */
export function recordStep(input: InputState): void {
  active?.step(input);
}

// ---- base64url (portable: no Buffer, no btoa) ------------------------------

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export function toBase64Url(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[b0 >> 2];
    out += B64[((b0 & 3) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += B64[((b1 & 15) << 2) | (b2 >> 6)];
    if (i + 2 < bytes.length) out += B64[b2 & 63];
  }
  return out;
}

export function fromBase64Url(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9\-_]/g, "");
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const v = B64.indexOf(ch);
    if (v < 0) continue;
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

// ---- compression -----------------------------------------------------------

const CODEC_RAW = 0;
const CODEC_DEFLATE_RAW = 1;

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  // Both halves of this codec run on runtimes that ship the web streams
  // compression API — every browser we support, and Node 18+ on the server.
  // There is deliberately no `node:zlib` fallback: this module is imported by
  // the client, and a static `import("node:zlib")` gets pulled into the browser
  // bundle and fails the build. Failing loudly is also the right answer — if
  // the server cannot decompress, it cannot read the log at all, and a run it
  // cannot read must not be paid for.
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream is unavailable; cannot read this action log");
  }
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

/** Pack a finished recorder into the wire format. */
export async function encodeRunLog(
  recorder: RunRecorder,
  meta: { seed: number; nand: number; waveMode: WaveMode; character: string; danger: number },
): Promise<RunLog> {
  const raw = recorder.raw;
  const packed = await deflateRaw(raw);
  const payload = packed && packed.length < raw.length ? packed : raw;
  const codec = payload === packed ? CODEC_DEFLATE_RAW : CODEC_RAW;
  const body = new Uint8Array(payload.length + 1);
  body[0] = codec;
  body.set(payload, 1);
  return { v: 1, ...meta, log: toBase64Url(body) };
}

/** Unpack the records from a wire-format log. Throws on anything malformed. */
export async function decodeRunLog(log: RunLog): Promise<Uint8Array> {
  if (log.v !== 1) throw new Error("unsupported action log version");
  if (typeof log.log !== "string" || log.log.length === 0) throw new Error("empty action log");
  const body = fromBase64Url(log.log);
  if (body.length < 2) throw new Error("action log too short");
  const codec = body[0];
  const payload = body.subarray(1);
  if (codec === CODEC_RAW) return payload;
  if (codec === CODEC_DEFLATE_RAW) return await inflateRaw(payload);
  throw new Error(`unknown action log codec ${codec}`);
}
