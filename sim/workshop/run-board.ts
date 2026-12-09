/* ── sim/workshop/run-board.ts ────────────────────────────────────────────────
    The expedition's server-side score board. One JSONL file, appended by the
    verify route after a headless re-run cleared all four rooms. Client scores
    are never trusted; the server recomputes gates, depth and ticks itself.
    --------------------------------------------------------------------------- */
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

export interface RunBoardRecord {
  seed: string;
  mode: "standard" | "daily";
  branch: number;
  gates: number;
  depth: number;
  ticks: number;
  /** the design code, so any score can be replayed and checked */
  code: string;
  at: number;
}

export const BOARD_MAX = 50;

let shared: RunBoard | null = null;

export function runBoard(): RunBoard {
  if (!shared) shared = new RunBoard(process.env.WORKSHOP_DATA_DIR ?? join(process.cwd(), ".data", "workshop"));
  return shared;
}

export class RunBoard {
  private file: string;

  constructor(dir: string) {
    this.file = join(dir, "expedition-board.jsonl");
  }

  async append(r: RunBoardRecord): Promise<void> {
    await mkdir(join(this.file, ".."), { recursive: true });
    await appendFile(this.file, JSON.stringify(r) + "\n", "utf8");
  }

  /** The three daily boards for one seed, best first. */
  async daily(seed: string): Promise<{ gates: RunBoardRecord[]; depth: RunBoardRecord[]; ticks: RunBoardRecord[] }> {
    if (!existsSync(this.file)) return { gates: [], depth: [], ticks: [] };
    const rows: RunBoardRecord[] = [];
    for (const line of (await readFile(this.file, "utf8")).split("\n")) {
      if (!line.trim()) continue;
      try {
        const r = JSON.parse(line) as RunBoardRecord;
        if (r.seed === seed && r.mode === "daily") rows.push(r);
      } catch {}
    }
    const pick = (key: "gates" | "depth" | "ticks") => rows.slice().sort((a, b) => a[key] - b[key] || a.at - b.at).slice(0, BOARD_MAX);
    return { gates: pick("gates"), depth: pick("depth"), ticks: pick("ticks") };
  }
}

/** The UTC day a daily seed names, as `exp-YYYY-MM-DD`. */
export const dailySeedOf = (at: Date = new Date()): string => `exp-${at.toISOString().slice(0, 10)}`;
