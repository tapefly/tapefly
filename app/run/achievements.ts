import type { ExpeditionState } from "@/sim/expedition/types";

/*
 * Local achievements for the expedition. Stored in localStorage so they survive
 * refreshes; the ids are stable so they can be mapped 1:1 onto Steam
 * achievements later (SteamUserStats.SetAchievement(id)).
 */

export interface AchievementDef {
  id: string;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "FIRST_BLOOD", nameZh: "第一滴酸", nameEn: "First Blood", descZh: "击杀第一只虫", descEn: "Kill your first bug" },
  { id: "SWARM_BREAKER", nameZh: "虫潮粉碎机", nameEn: "Swarm Breaker", descZh: "单局击杀 100 只", descEn: "Kill 100 bugs in one run" },
  { id: "ELITE_HUNTER", nameZh: "精英猎手", nameEn: "Elite Hunter", descZh: "击杀一只精英", descEn: "Kill an elite" },
  { id: "BRAIN_AT_WORK", nameZh: "大脑在工作", nameEn: "Brain at Work", descZh: "单局 NAND 芯片触发 25 次", descEn: "NAND chips fire 25 times in one run" },
  { id: "UNTOUCHABLE", nameZh: "毫发无伤", nameEn: "Untouchable", descZh: "无伤清完一波", descEn: "Clear a wave without getting hit" },
  { id: "GRAZE_ARTIST", nameZh: "擦弹艺术家", nameEn: "Graze Artist", descZh: "单局擦弹 50 次", descEn: "Graze 50 bullets in one run" },
  { id: "OVERCLOCKED", nameZh: "超频成瘾", nameEn: "Overclocked", descZh: "单局超频 3 次", descEn: "Overclock 3 times in one run" },
  { id: "MATRIARCH_DOWN", nameZh: "蛛母陨落", nameEn: "Matriarch Down", descZh: "击败 MATRIARCH-08", descEn: "Defeat MATRIARCH-08" },
  { id: "LEAN_BRAIN", nameZh: "精简大脑", nameEn: "Lean Brain", descZh: "大脑不超过 18 门通关", descEn: "Win with a brain of 18 gates or fewer" },
  { id: "ONE_PART_ARMY", nameZh: "一件封神", nameEn: "One-Part Army", descZh: "单个零件单局造成 3000 伤害", descEn: "One part deals 3,000 damage in a run" },
];

const KEY = "tapefly.run.achievements.v1";

export function loadUnlocked(): Set<string> {
  try {
    const raw = localStorage.getItem(KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function save(ids: Set<string>) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...ids]));
  } catch {
    // storage unavailable (private mode / sandbox): achievements stay session-only
  }
}

/** Per-run counters the sim does not keep. */
export interface AchievementTracker {
  chipFires: number;
  overclocks: number;
  hitsAtWaveStart: number;
  wave: number;
  phase: string;
}

export function newTracker(): AchievementTracker {
  return { chipFires: 0, overclocks: 0, hitsAtWaveStart: 0, wave: 1, phase: "COMBAT" };
}

/**
 * Check after each sim step. Returns achievements unlocked just now.
 * `gates` is the compiled brain size (for LEAN_BRAIN).
 */
export function checkAchievements(state: ExpeditionState, tr: AchievementTracker, unlocked: Set<string>, gates: number): AchievementDef[] {
  const fresh: AchievementDef[] = [];
  const give = (id: string) => {
    if (unlocked.has(id)) return;
    unlocked.add(id);
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (def) fresh.push(def);
  };

  for (const ev of state.events) {
    if (ev.type === "CHIP_FIRE") tr.chipFires += 1;
    if (ev.type === "OVERCLOCK") tr.overclocks += 1;
    if (ev.type === "KILL" && (ev.intensity ?? 0) > 2) give("MATRIARCH_DOWN");
  }

  // wave boundaries: a wave that ended in WORKSHOP/VICTORY with no new hits is clean
  if (state.phase !== tr.phase) {
    if (tr.phase === "COMBAT" && (state.phase === "WORKSHOP" || state.phase === "VICTORY") && state.stats.hitsTaken === tr.hitsAtWaveStart) {
      give("UNTOUCHABLE");
    }
    if (state.phase === "COMBAT") tr.hitsAtWaveStart = state.stats.hitsTaken;
    if (state.phase === "VICTORY" && gates <= 18) give("LEAN_BRAIN");
    tr.phase = state.phase;
  }
  if (state.wave !== tr.wave) {
    tr.wave = state.wave;
    tr.hitsAtWaveStart = state.stats.hitsTaken;
  }

  if (state.kills >= 1) give("FIRST_BLOOD");
  if (state.kills >= 100) give("SWARM_BREAKER");
  if (state.stats.elitesKilled >= 1) give("ELITE_HUNTER");
  if (tr.chipFires >= 25) give("BRAIN_AT_WORK");
  if (state.grazes >= 50) give("GRAZE_ARTIST");
  if (tr.overclocks >= 3) give("OVERCLOCKED");
  if (Object.values(state.stats.damageBySource).some((v) => v >= 3000)) give("ONE_PART_ARMY");

  if (fresh.length) save(unlocked);
  return fresh;
}
