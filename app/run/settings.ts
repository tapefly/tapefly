/** Player settings for the expedition, persisted in localStorage. */
export interface RunSettings {
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  screenShake: boolean;
  quality: "high" | "low";
  colorblind: boolean;
  damageNumbers: boolean;
  /** "2d" = Brotato-style top-down canvas (default); "3d" = the older toon 3D scene */
  view: "2d" | "3d";
  /** "auto" (Brotato): guns aim and fire by themselves; "manual": aim with the mouse */
  aim: "auto" | "manual";
  /** "timer" (Brotato): timed swarm waves in a square arena; "clear": the older quota waves. Next run. */
  waveMode: "timer" | "clear";
  /** who flies: "you" (keyboard / pad) or "brain" (the chosen NAND circuit flies; you build) */
  pilot: "you" | "brain";
  /** which brain flies when pilot = "brain": a sim/expedition/pilot.ts id or "code:p1.…" */
  pilotBrain: string;
}

export const DEFAULT_SETTINGS: RunSettings = {
  musicVolume: 0.8,
  sfxVolume: 0.9,
  screenShake: true,
  quality: "high",
  colorblind: false,
  damageNumbers: true,
  view: "2d",
  aim: "auto",
  waveMode: "timer",
  pilot: "you",
  pilotBrain: "official",
};

const KEY = "tapefly.run.settings.v1";

export function loadSettings(): RunSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<RunSettings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: RunSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage unavailable: settings last for this session only
  }
}
