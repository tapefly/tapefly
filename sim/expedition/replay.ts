/* ── sim/expedition/replay.ts ─────────────────────────────────────────────────
   Server-side replay: re-run a logged fight and see how it actually ended.

   This is the difference between "the client says it won" and "the run was
   won". The client can be edited, the console can be opened, `state.phase` can
   be assigned — none of which survive a replay on our side, because we re-run
   the engine ourselves from the recorded inputs and read the phase it reaches.

   What it does and does not prove:
     · proves the logged inputs really produce a VICTORY under stock rules
       (no invincibility, no skipped waves, no typed-in phase);
     · does not prove a *human* played it — a bot emits a valid log too.
       That is what the minimum run duration, the per-wallet caps and the
       sybil gate are for.

   Determinism note: the engine keeps a module-level entity counter. It was
   checked to not influence outcomes (ids are only ever compared for
   equality), so replaying inside a busy server process is safe.
   --------------------------------------------------------------------------- */
import {
  createInitialState,
  stepExpedition,
  applyDraftPick,
  startNextWave,
  retryWave,
  setPilotBrain,
  setBrainPilot,
  setPilotNetlist,
  buyShopOffer,
  combineWeapons,
  rerollWithSugar,
  rerollWithNand,
  sellPart,
  movePart,
  removeChip,
  toggleLock,
} from "./engine";
import { pilotById } from "./pilot";
import {
  decodeRunLog,
  FLAG_UP,
  FLAG_DOWN,
  FLAG_LEFT,
  FLAG_RIGHT,
  FLAG_FIRE,
  FLAG_AI,
  FLAG_AUTO_AIM,
  type RunLog,
} from "./action-log";
import type { InputState, RunPhase } from "./types";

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

/** Hard ceiling so a hostile log cannot pin a server core for minutes. */
export const MAX_REPLAY_STEPS = 60 * 60 * 40; // 40 simulated minutes

export interface ReplayResult {
  ok: boolean;
  phase: RunPhase;
  steps: number;
  /** Present only when `ok` is false. */
  reason?: string;
  /** Final run stats, when the replay got far enough to have them. */
  stats?: { wave: number; kills: number; timeSec: number };
}

class Reader {
  i = 0;
  constructor(private readonly b: Uint8Array) {}
  get eof(): boolean {
    return this.i >= this.b.length;
  }
  u8(): number {
    if (this.i >= this.b.length) throw new Error("action log truncated");
    return this.b[this.i++];
  }
  /** Big-endian int16, sign-extended. */
  i16(): number {
    const hi = this.u8();
    const lo = this.u8();
    const v = (hi << 8) | lo;
    return v & 0x8000 ? v - 0x10000 : v;
  }
  str(): string {
    const len = this.u8();
    if (this.i + len > this.b.length) throw new Error("action log truncated (string)");
    const s = new TextDecoder().decode(this.b.subarray(this.i, this.i + len));
    this.i += len;
    return s;
  }
}

function freshInput(): InputState {
  return {
    up: false,
    down: false,
    left: false,
    right: false,
    fire: false,
    dashQueued: false,
    overclockQueued: false,
    aimX: 0,
    aimZ: 0,
    aiAutopilot: false,
    autoAim: false,
  };
}

/**
 * Re-run a logged fight from scratch. `ok` is true only when the log parsed,
 * stayed within the step ceiling, and the engine reached VICTORY on its own.
 */
export async function replayRun(log: RunLog): Promise<ReplayResult> {
  let bytes: Uint8Array;
  try {
    bytes = await decodeRunLog(log);
  } catch (error) {
    return { ok: false, phase: "DEFEAT", steps: 0, reason: error instanceof Error ? error.message : "unreadable log" };
  }

  const nand = Number.isFinite(log.nand) ? Math.max(0, Math.floor(log.nand)) : 25;
  const danger = Number.isFinite(log.danger) ? Math.max(0, Math.min(5, Math.floor(log.danger))) : 0;
  const waveMode = log.waveMode === "clear" ? "clear" : "timer";
  const character = typeof log.character === "string" && log.character ? log.character : "standard";

  let state;
  try {
    state = createInitialState(log.seed, nand, { waveMode, character, danger });
  } catch (error) {
    return { ok: false, phase: "DEFEAT", steps: 0, reason: error instanceof Error ? error.message : "bad run options" };
  }

  const input = freshInput();
  const r = new Reader(bytes);
  let steps = 0;
  let pendingDash = false;
  let pendingOverclock = false;

  try {
    while (!r.eof) {
      const first = r.u8();
      if ((first & 0x80) === 0) {
        // STEP
        if (steps >= MAX_REPLAY_STEPS) {
          return { ok: false, phase: state.phase, steps, reason: "action log exceeds the step ceiling" };
        }
        input.up = (first & FLAG_UP) !== 0;
        input.down = (first & FLAG_DOWN) !== 0;
        input.left = (first & FLAG_LEFT) !== 0;
        input.right = (first & FLAG_RIGHT) !== 0;
        input.fire = (first & FLAG_FIRE) !== 0;
        input.aiAutopilot = (first & FLAG_AI) !== 0;
        input.autoAim = (first & FLAG_AUTO_AIM) !== 0;
        input.aimX = r.i16() / 64;
        input.aimZ = r.i16() / 64;
        // The client sets these on keypress and clears them after every step,
        // so a DASH/OVERCLOCK record belongs to exactly the step that follows.
        input.dashQueued = pendingDash;
        input.overclockQueued = pendingOverclock;
        pendingDash = false;
        pendingOverclock = false;
        stepExpedition(state, input, 1 / 60);
        steps++;
        continue;
      }

      switch (first & 0x7f) {
        case CODE_DASH:
          pendingDash = true;
          break;
        case CODE_OVERCLOCK:
          pendingOverclock = true;
          break;
        case CODE_DRAFT:
          applyDraftPick(state, r.u8());
          break;
        case CODE_WAVE:
          startNextWave(state);
          break;
        case CODE_RETRY:
          if (!retryWave(state)) {
            return { ok: false, phase: state.phase, steps, reason: "retry recorded outside a defeat" };
          }
          break;
        case CODE_BRAIN_PILOT:
          setBrainPilot(state, !!r.u8());
          break;
        case CODE_PILOT: {
          const brainId = r.str();
          setPilotBrain(state, brainId ? (pilotById(brainId) ?? null) : null);
          break;
        }
        case CODE_PILOT_NETLIST: {
          const nIn = r.u8();
          const nOut = r.u8();
          const count = (r.u8() << 8) | r.u8();
          const gates: [number, number][] = [];
          for (let g = 0; g < count; g++) gates.push([(r.u8() << 8) | r.u8(), (r.u8() << 8) | r.u8()]);
          setPilotNetlist(state, "code:replay", { version: "FFW-PROGRAM/1", nIn, nOut, gates });
          break;
        }
        case CODE_BUY:
          buyShopOffer(state, r.str());
          break;
        case CODE_COMBINE:
          combineWeapons(state, r.str());
          break;
        case CODE_REROLL_SUGAR:
          rerollWithSugar(state);
          break;
        case CODE_REROLL_NAND:
          rerollWithNand(state);
          break;
        case CODE_SELL:
          sellPart(state, r.str());
          break;
        case CODE_MOVE: {
          const uid = r.str();
          const gx = r.u8() << 24 >> 24; // sign-extend a byte
          const gy = r.u8() << 24 >> 24;
          const rot = r.u8() ? 1 : 0;
          movePart(state, uid, gx, gy, rot as 0 | 1);
          break;
        }
        case CODE_REMOVE_CHIP:
          removeChip(state, r.str());
          break;
        case CODE_LOCK:
          toggleLock(state, r.str());
          break;
        default:
          return { ok: false, phase: state.phase, steps, reason: `unknown action code ${first & 0x7f}` };
      }
    }
  } catch (error) {
    return { ok: false, phase: state.phase, steps, reason: error instanceof Error ? error.message : "malformed log" };
  }

  if (steps === 0) return { ok: false, phase: state.phase, steps, reason: "action log contains no steps" };
  const stats = { wave: state.wave, kills: state.kills, timeSec: Math.round(state.timeSec) };
  if (state.phase !== "VICTORY") {
    return { ok: false, phase: state.phase, steps, reason: `replay ended in ${state.phase}, not VICTORY`, stats };
  }
  return { ok: true, phase: state.phase, steps, stats };
}
