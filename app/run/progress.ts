/** Run progress kept in localStorage: unlocks for characters and danger levels. */
import { CHARACTER_ORDER, DANGER_MAX } from "@/sim/expedition/catalog";
import type { ExpeditionState } from "@/sim/expedition/types";

export interface RunProgress {
  bestWave: number;
  /** character -> highest danger level won with it */
  wins: Record<string, number>;
  last: { character: string; danger: number };
  /** best result per brain that flew a whole run (key = brain id), for the brain board */
  brains?: Record<string, BrainRecord>;
}

export interface BrainRecord {
  wave: number;
  won: boolean;
  kills: number;
  character: string;
  danger: number;
  gates: number;
}

const KEY = "tapefly.run.progress.v1";
const EMPTY: RunProgress = { bestWave: 0, wins: {}, last: { character: "standard", danger: 0 } };

export function loadProgress(): RunProgress {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<RunProgress>) } : { ...EMPTY };
  } catch {
    return { ...EMPTY };
  }
}

export function saveProgress(p: RunProgress) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // storage unavailable: progress lasts for this session only
  }
}

const anyWin = (p: RunProgress, minDanger = 0) => Object.values(p.wins).some((d) => d >= minDanger);

/** How each character unlocks (Brotato-style: play to open more). */
export const UNLOCKS: Record<string, { zh: string; en: string; test: (p: RunProgress) => boolean }> = {
  standard: { zh: "", en: "", test: () => true },
  // four open from the start (Brotato starts you with a handful too)
  brute: { zh: "", en: "", test: () => true },
  rogue: { zh: "", en: "", test: () => true },
  logician: { zh: "通关一次解锁", en: "Win once", test: (p) => anyWin(p) },
  curly: { zh: "", en: "", test: () => true },
  antennapedia: { zh: "到达第 5 波解锁", en: "Reach wave 5", test: (p) => p.bestWave >= 5 },
  gfp: { zh: "到达第 7 波解锁", en: "Reach wave 7", test: (p) => p.bestWave >= 7 },
  vampire: { zh: "到达第 8 波解锁", en: "Reach wave 8", test: (p) => p.bestWave >= 8 },
  yeastfarmer: { zh: "到达第 10 波解锁", en: "Reach wave 10", test: (p) => p.bestWave >= 10 },
  bithorax: { zh: "在危险 1 以上通关解锁", en: "Win at danger 1+", test: (p) => anyWin(p, 1) },
  lone: { zh: "在危险 2 以上通关解锁", en: "Win at danger 2+", test: (p) => anyWin(p, 2) },
};

export function isUnlocked(p: RunProgress, character: string): boolean {
  return UNLOCKS[character]?.test(p) ?? false;
}

/** Danger d opens for a character after winning at d - 1 with it. */
export function maxDangerFor(p: RunProgress, character: string): number {
  return Math.min(DANGER_MAX, (p.wins[character] ?? -1) + 1);
}

/** Fold a finished run into progress; returns what it newly unlocked. */
export function recordRun(p: RunProgress, s: ExpeditionState): { progress: RunProgress; unlocked: string[] } {
  const before = new Set(CHARACTER_ORDER.filter((c) => isUnlocked(p, c)));
  const next: RunProgress = { ...p, wins: { ...p.wins }, bestWave: Math.max(p.bestWave, s.wave) };
  if (s.phase === "VICTORY") next.wins[s.character] = Math.max(next.wins[s.character] ?? -1, s.danger);
  // a brain gets a record when it flew most of the run by itself
  const pl = s.pilot;
  if (pl && pl.brainId && pl.netlist && pl.ticks > s.tick * 0.8) {
    const won = s.phase === "VICTORY";
    const prev = p.brains?.[pl.brainId];
    const better = !prev || (won && !prev.won) || (won === prev.won && (s.wave > prev.wave || (s.wave === prev.wave && s.kills > prev.kills)));
    if (better) next.brains = { ...(p.brains ?? {}), [pl.brainId]: { wave: s.wave, won, kills: s.kills, character: s.character, danger: s.danger, gates: pl.netlist.gates.length } };
  }
  const unlocked = CHARACTER_ORDER.filter((c) => !before.has(c) && isUnlocked(next, c));
  return { progress: next, unlocked };
}
