/* ── sim/hatch/registry.ts ──────────────────────────────────────────────────
   The shared petri dish: every fly anyone has hatched.

   Nothing a visitor sends is trusted. The server rebuilds the signed message
   from the name and the official brain's hash, and keeps a fly only if its
   ML-DSA-65 signature verifies against the public key that came with it. The
   looks are re-derived here from the signature, never taken from the client.

   Storage follows the workshop gallery (DEPLOY.md: one Node process, so appends
   never interleave): a small append-only index (`flies.jsonl`) that the dish is
   drawn from, and one proof file per fly (`proofs/<id>.json`, ~7 KB) that
   anyone can fetch and verify for themselves.
   --------------------------------------------------------------------------- */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { BRAIN } from "../netlist";
import { netlistBytes } from "../tapeout";
import { cleanName, hatchMessage, fromB64, toHex, PK_BYTES, SIG_BYTES, SEED_BYTES } from "./traits";

/** SHA-256 of the official brain's TapeOut bytes: the value on chain (config/tapeout.json). */
export const BRAIN_SHA256 = createHash("sha256").update(Buffer.from(netlistBytes(BRAIN).slice(2), "hex")).digest("hex");

export interface HatchedFly {
  id: string;     // first 12 hex of SHA-256(public key): one fly per key
  name: string;
  at: string;
  seed: string;   // hex of the signature's first SEED_BYTES bytes: the fly's looks
}
export interface FlyProof extends HatchedFly {
  message: string;
  publicKey: string;  // base64
  signature: string;  // base64
  algorithm: "ML-DSA-65";
  brainSha256: string;
}

export type HatchResult =
  | { ok: true; fly: HatchedFly; existed: boolean }
  | { ok: false; error: "name" | "encoding" | "signature" | "rate" | "full" };

export const MAX_FLIES = 100_000;
const RATE = { n: 6, ms: 10 * 60_000 };

export class Hatchery {
  private rows: HatchedFly[] | null = null;
  private byId = new Map<string, HatchedFly>();
  private hits = new Map<string, number[]>();
  constructor(private dir: string) {}

  private file() { return join(this.dir, "flies.jsonl"); }
  private proofFile(id: string) { return join(this.dir, "proofs", `${id}.json`); }

  private load(): HatchedFly[] {
    if (this.rows) return this.rows;
    const rows: HatchedFly[] = [];
    if (existsSync(this.file())) {
      for (const line of readFileSync(this.file(), "utf8").split("\n")) {
        if (!line.trim()) continue;
        try { const r = JSON.parse(line) as HatchedFly; if (!this.byId.has(r.id)) { rows.push(r); this.byId.set(r.id, r); } } catch { /* a torn last line is skipped */ }
      }
    }
    this.rows = rows;
    return rows;
  }

  count(): number { return this.load().length; }

  /** Newest first; with `since`, only flies hatched after that ISO time. */
  list(limit = 80, since?: string): HatchedFly[] {
    const rows = this.load();
    const picked = since ? rows.filter((r) => r.at > since) : rows;
    return picked.slice(-limit).reverse();
  }

  get(id: string): HatchedFly | undefined { this.load(); return this.byId.get(id); }

  proof(id: string): FlyProof | null {
    if (!this.get(id) || !existsSync(this.proofFile(id))) return null;
    try { return JSON.parse(readFileSync(this.proofFile(id), "utf8")) as FlyProof; } catch { return null; }
  }

  private limited(who: string, now: number): boolean {
    const recent = (this.hits.get(who) ?? []).filter((t) => now - t < RATE.ms);
    if (recent.length >= RATE.n) { this.hits.set(who, recent); return true; }
    recent.push(now);
    this.hits.set(who, recent);
    return false;
  }

  submit(input: { name?: unknown; publicKey?: unknown; signature?: unknown }, who = "anon", now = Date.now()): HatchResult {
    const name = cleanName(input.name);
    if (!name) return { ok: false, error: "name" };
    const pk = typeof input.publicKey === "string" ? fromB64(input.publicKey) : null;
    const sig = typeof input.signature === "string" ? fromB64(input.signature) : null;
    if (!pk || !sig || pk.length !== PK_BYTES || sig.length !== SIG_BYTES) return { ok: false, error: "encoding" };
    const id = createHash("sha256").update(pk).digest("hex").slice(0, 12);
    const have = this.get(id);
    if (have) return { ok: true, fly: have, existed: true };
    if (this.load().length >= MAX_FLIES) return { ok: false, error: "full" };
    if (this.limited(who, now)) return { ok: false, error: "rate" };
    const message = hatchMessage(name, BRAIN_SHA256);
    let valid = false;
    try { valid = ml_dsa65.verify(sig, new TextEncoder().encode(message), pk); } catch { valid = false; }
    if (!valid) return { ok: false, error: "signature" };

    const fly: HatchedFly = { id, name, at: new Date(now).toISOString(), seed: toHex(sig.slice(0, SEED_BYTES)) };
    const proof: FlyProof = { ...fly, message, publicKey: input.publicKey as string, signature: input.signature as string, algorithm: "ML-DSA-65", brainSha256: BRAIN_SHA256 };
    mkdirSync(join(this.dir, "proofs"), { recursive: true });
    writeFileSync(this.proofFile(id), JSON.stringify(proof));
    appendFileSync(this.file(), JSON.stringify(fly) + "\n");
    this.load().push(fly);
    this.byId.set(id, fly);
    return { ok: true, fly, existed: false };
  }
}

let shared: Hatchery | null = null;
/** The server's one dish. `HATCH_DATA_DIR` moves it; the default sits next to the app. */
export function hatchery(): Hatchery {
  if (!shared) shared = new Hatchery(process.env.HATCH_DATA_DIR ?? join(process.cwd(), ".data", "hatch"));
  return shared;
}
