import type { SimEventFX } from "@/sim/expedition/types";
import { MusicEngine, type MusicMood } from "./music";

export class LabAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterFilter: BiquadFilterNode | null = null;
  /** effects bus, so music and SFX have separate volume sliders */
  private sfxGain: GainNode | null = null;
  private sfxVol = 1;
  private musicVol = 1;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private sugarCombo = 0;
  private lastSugarTime = 0;
  /** per-sound throttle so a full screen of guns stays musical, not a wall of noise */
  private lastPlayed = new Map<string, number>();

  private gate(key: string, gapMs: number, now: number): boolean {
    const t = this.lastPlayed.get(key) ?? -1e9;
    if (now - t < gapMs) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  /** Shop / menu sounds (Brotato's shop clicks and coin chimes). */
  ui(kind: "buy" | "reroll" | "lock" | "combine" | "pick" | "deny" | "start") {
    if (this.muted || !this.ensureCtx()) return;
    switch (kind) {
      case "buy":
        [988, 1319].forEach((f, i) => this.osc(f, f, 0.09, "square", 0.04, i * 0.05));
        this.osc(2637, 2637, 0.12, "sine", 0.02, 0.1);
        break;
      case "reroll":
        for (let i = 0; i < 5; i++) this.osc(500 + i * 120, 520 + i * 120, 0.03, "triangle", 0.035, i * 0.025);
        break;
      case "lock":
        this.osc(420, 380, 0.05, "square", 0.05);
        this.noiseBurst(0.03, 2500, 3, 0.04, 0.03);
        break;
      case "combine":
        [523, 659, 784, 1047].forEach((f, i) => this.osc(f, f, 0.14, "triangle", 0.05, i * 0.06));
        this.sweep(0.4, 800, 5000, 2, 0.05, 0.1);
        break;
      case "pick":
        this.osc(784, 1175, 0.1, "triangle", 0.05);
        this.osc(1568, 1568, 0.12, "sine", 0.02, 0.06);
        break;
      case "deny":
        this.osc(200, 150, 0.12, "square", 0.05);
        this.osc(150, 110, 0.12, "square", 0.04, 0.08);
        break;
      case "start":
        [392, 523, 659].forEach((f, i) => this.osc(f, f * 1.01, 0.16, "triangle", 0.05, i * 0.07));
        break;
    }
  }
  private music: MusicEngine | null = null;
  private onVisibility = () => {
    // the whole soundtrack pauses with the tab and picks up where it was
    if (!this.ctx) return;
    if (document.hidden) void this.ctx.suspend();
    else if (!this.muted) void this.ctx.resume();
  };

  constructor() {
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.onVisibility);
  }

  /** Create/resume the audio context from a user gesture so the title music can start. */
  unlock() {
    this.ensureCtx();
  }

  /** 0..1 volumes from the settings menu. */
  setVolumes(music: number, sfx: number) {
    this.musicVol = music;
    this.sfxVol = sfx;
    if (this.ctx && this.sfxGain) this.sfxGain.gain.setTargetAtTime(sfx, this.ctx.currentTime, 0.05);
    this.music?.setVolume(music);
  }

  /** Drive the adaptive soundtrack once per frame. */
  tickMusic(mood: MusicMood, intensity: number, lowHp: boolean) {
    if (!this.ctx || this.muted || document.hidden || !this.music) return;
    if (this.ctx.state !== "running") return;
    this.music.update(mood, intensity, lowHp);
  }

  dispose() {
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.onVisibility);
    this.music?.dispose();
    const ctx = this.ctx;
    this.ctx = null;
    this.music = null;
    if (ctx) window.setTimeout(() => void ctx.close(), 350);
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0.0001 : 0.72, this.ctx.currentTime, 0.03);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  private ensureCtx(): AudioContext | null {
    if (this.muted || typeof window === "undefined" || document.hidden) return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.masterFilter = this.ctx.createBiquadFilter();
      this.masterFilter.type = "lowpass";
      this.masterFilter.frequency.value = 18000;
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.72;
      this.masterFilter.connect(this.masterGain).connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVol;
      this.sfxGain.connect(this.masterFilter);

      const len = Math.floor(this.ctx.sampleRate * 0.5);
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.music = new MusicEngine(this.ctx, this.masterFilter, this.noiseBuffer);
      this.music.setVolume(this.musicVol);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  tickAtmosphere(dt: number, inCombat: boolean, bossActive: boolean, lowHp: boolean) {
    const ctx = this.ctx;
    if (!ctx || !this.masterFilter || this.muted || document.hidden) return;

    const targetCutoff = lowHp && inCombat ? 1600 : 18000;
    this.masterFilter.frequency.setTargetAtTime(targetCutoff, ctx.currentTime, 0.14);

    // the old single-note pulse is replaced by the full soundtrack in music.ts
    void dt;
    void bossActive;
  }

  private osc(freq: number, endFreq: number, dur: number, type: OscillatorType, vol: number, delay = 0) {
    const ctx = this.ensureCtx();
    if (!ctx || !this.masterFilter) return;
    const now = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(35, freq), now);
    o.frequency.exponentialRampToValueAtTime(Math.max(28, endFreq), now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g).connect(this.sfxGain ?? this.masterFilter);
    o.start(now);
    o.stop(now + dur + 0.02);
  }

  private noiseBurst(dur: number, centerHz: number, q: number, vol: number, delay = 0) {
    const ctx = this.ensureCtx();
    if (!ctx || !this.masterFilter || !this.noiseBuffer) return;
    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = ctx.createBiquadFilter();
    flt.type = "bandpass";
    flt.frequency.setValueAtTime(centerHz, now);
    flt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(flt).connect(g).connect(this.sfxGain ?? this.masterFilter);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  /** Filtered noise whose band sweeps from a to b: whooshes, zaps, risers. */
  private sweep(dur: number, fromHz: number, toHz: number, q: number, vol: number, delay = 0) {
    const ctx = this.ensureCtx();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = ctx.createBiquadFilter();
    flt.type = "bandpass";
    flt.Q.value = q;
    flt.frequency.setValueAtTime(fromHz, now);
    flt.frequency.exponentialRampToValueAtTime(toHz, now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(flt).connect(g).connect(this.sfxGain ?? this.masterFilter!);
    src.start(now, Math.random() * 0.2);
    src.stop(now + dur + 0.02);
  }

  /**
   * Every event is built from 2-4 layers (transient + body + tail) so hits feel
   * physical instead of beeping. Per-frame caps keep dense fights from clipping.
   */
  playEvents(events: SimEventFX[]) {
    if (this.muted || events.length === 0) return;
    const now = performance.now();
    let hits = 0;
    let kills = 0;

    for (const ev of events) {
      const j = 0.92 + Math.random() * 0.16;
      switch (ev.type) {
        case "HIT":
          if (hits++ < 2) {
            this.noiseBurst(0.025, 3200 * j, 2.5, 0.045); // tick
            this.osc(210 * j, 90, 0.06, "triangle", 0.05); // body
          }
          break;
        case "CRIT":
          this.noiseBurst(0.03, 4200, 2, 0.06);
          this.osc(620 * j, 200, 0.1, "sawtooth", 0.06);
          this.osc(1320 * j, 1320, 0.22, "sine", 0.045, 0.01); // bright ping tail
          this.osc(1980 * j, 1980, 0.16, "sine", 0.02, 0.01);
          break;
        case "SHIELD_BLOCK":
          this.osc(1180 * j, 1580, 0.05, "square", 0.035);
          this.osc(2360 * j, 2100, 0.18, "sine", 0.03, 0.005); // metallic ring
          this.noiseBurst(0.04, 5200, 4, 0.04);
          break;
        case "KILL": {
          if (kills++ >= 3) break;
          const big = (ev.intensity ?? 1) > 2;
          this.noiseBurst(big ? 0.4 : 0.09, big ? 700 : 1600 * j, 1.0, big ? 0.16 : 0.08); // crunch
          this.osc(big ? 110 : 190 * j, 40, big ? 0.6 : 0.14, "sawtooth", big ? 0.14 : 0.07); // drop
          this.osc(big ? 60 : 95, 32, big ? 0.8 : 0.18, "sine", big ? 0.2 : 0.09); // sub thump
          this.osc(880 * j, 1760, 0.08, "triangle", 0.03, 0.03); // pop sparkle
          if (big) this.sweep(1.2, 4000, 300, 1.2, 0.08, 0.05);
          break;
        }
        case "DASH":
          this.sweep(0.22, 600, 3800, 1.6, 0.12); // whoosh
          this.osc(420, 160, 0.14, "triangle", 0.05);
          break;
        case "GRAZE":
          this.osc(1040 * j, 1900, 0.07, "sine", 0.06);
          this.osc(1560 * j, 2400, 0.06, "sine", 0.03, 0.03);
          break;
        case "PILLAR_SLAM":
          this.osc(90, 30, 0.4, "sawtooth", 0.13);
          this.osc(55, 28, 0.5, "sine", 0.18);
          this.noiseBurst(0.3, 500, 0.8, 0.12);
          break;
        case "CHIP_FIRE": {
          // the NAND brain "computes": a quick run of logic blips, then the zap
          const label = ev.label ?? "";
          const steps = 3 + (label.length % 3);
          for (let i = 0; i < steps; i++) this.osc(660 * Math.pow(1.19, i), 660 * Math.pow(1.19, i), 0.035, "square", 0.025, i * 0.028);
          this.sweep(0.18, 2500, 7000, 3, 0.06, steps * 0.028);
          this.osc(990, 1480, 0.08, "square", 0.04, steps * 0.028);
          break;
        }
        case "OVERCLOCK":
          [440, 554.4, 659.3, 880].forEach((f, idx) => this.osc(f, f * 1.04, 0.24, "triangle", 0.06, idx * 0.045));
          this.sweep(0.5, 300, 6000, 1.4, 0.09);
          break;
        case "SUGAR":
          if (now - this.lastSugarTime > 750) this.sugarCombo = 0;
          this.lastSugarTime = now;
          this.sugarCombo = Math.min(10, this.sugarCombo + 1);
          this.osc(540 + this.sugarCombo * 55, 800 + this.sugarCombo * 68, 0.075, "sine", 0.05);
          this.osc((540 + this.sugarCombo * 55) * 2, (800 + this.sugarCombo * 68) * 2, 0.05, "sine", 0.015, 0.01);
          break;
        case "PLAYER_HIT":
          this.osc(150, 44, 0.26, "sawtooth", 0.12);
          this.osc(70, 35, 0.3, "sine", 0.16);
          this.noiseBurst(0.18, 900, 1.0, 0.12);
          this.osc(1800, 600, 0.12, "square", 0.025, 0.02); // alarm chirp
          break;
        case "BOSS_PHASE":
          this.osc(210, 68, 0.6, "sawtooth", 0.12);
          this.osc(52, 30, 0.9, "sine", 0.2);
          this.noiseBurst(0.35, 800, 0.8, 0.1);
          this.sweep(1.0, 200, 3000, 2, 0.08, 0.1);
          break;
        case "FIRE": {
          // every weapon family has its own voice
          const id = ev.label ?? "";
          if (!this.gate(`fire:${id}`, id === "foreleg_claw" ? 90 : 60, now)) break;
          if (id === "needle_stinger" || id === "twin_stinger") {
            this.osc(1500 * j, 700, 0.05, "square", 0.022);
            this.noiseBurst(0.02, 5000, 3, 0.02);
          } else if (id === "spore_shotgun") {
            this.noiseBurst(0.12, 900 * j, 0.8, 0.07);
            this.osc(160, 60, 0.12, "sawtooth", 0.05);
          } else if (id === "sniper_needle") {
            this.osc(2400 * j, 300, 0.09, "sawtooth", 0.05);
            this.noiseBurst(0.06, 6000, 2, 0.05);
            this.osc(90, 40, 0.3, "sine", 0.08, 0.01);
            this.sweep(0.5, 3000, 600, 3, 0.02, 0.08); // tail
          } else if (id === "arc_coil" || id === "gfp_beam") {
            this.sweep(0.1, id === "gfp_beam" ? 1800 : 4000, id === "gfp_beam" ? 3600 : 9000, 6, 0.04);
            this.osc(id === "gfp_beam" ? 880 : 1320, id === "gfp_beam" ? 990 : 1100, 0.08, "sawtooth", 0.02);
          } else if (id === "acid_mortar") {
            this.osc(220, 110, 0.14, "sine", 0.06);
            this.noiseBurst(0.06, 600, 1.5, 0.03);
          }
          break;
        }
        case "SWING":
          if (!this.gate(`swing:${ev.label}`, 70, now)) break;
          if (ev.label === "thrust") {
            this.sweep(0.12, 900, 3200, 3, 0.06);
            this.osc(300 * j, 140, 0.08, "triangle", 0.04);
          } else {
            this.sweep(0.16, 2600 * j, 700, 1.4, 0.07);
            this.noiseBurst(0.05, 3500, 2, 0.03, 0.03);
          }
          break;
        case "TURRET":
          if (!this.gate(`turret:${ev.label}`, 90, now)) break;
          this.osc(ev.label === "drone" ? 1900 : 1100, ev.label === "drone" ? 1300 : 600, 0.05, "square", 0.025);
          break;
        case "EXPLOSION":
          if (!this.gate("boom", 50, now)) break;
          this.noiseBurst(0.3, 500 * j, 0.9, 0.13);
          this.osc(120, 35, 0.35, "sawtooth", 0.09);
          this.osc(60, 30, 0.45, "sine", 0.15);
          break;
        case "ZAP":
          this.sweep(0.08, 3000, 8000, 8, 0.04);
          this.osc(2200, 1600, 0.05, "square", 0.02);
          break;
        case "LEVEL_UP":
          [523, 659, 784, 1047, 1319].forEach((f, idx) => this.osc(f, f, 0.18, "triangle", 0.05, idx * 0.055));
          this.osc(2093, 2093, 0.4, "sine", 0.025, 0.28);
          break;
        case "DODGE":
          this.sweep(0.12, 4000, 1500, 2, 0.05);
          break;
        case "HEAL":
          [880, 1109, 1319].forEach((f, idx) => this.osc(f, f * 1.02, 0.12, "sine", 0.05, idx * 0.05));
          break;
        case "CRATE":
          [784, 988, 1175, 1568].forEach((f, idx) => this.osc(f, f, 0.12, "square", 0.035, idx * 0.06));
          break;
        case "BURROW":
          if (!this.gate("burrow", 120, now)) break;
          this.noiseBurst(0.35, 300, 0.7, 0.07);
          this.osc(70, 50, 0.3, "sine", 0.06);
          break;
        case "SURFACE":
          if (!this.gate("surface", 80, now)) break;
          this.noiseBurst(0.22, 450, 0.8, 0.11);
          this.osc(95, 30, 0.3, "sawtooth", 0.1);
          break;
        case "AIM":
          if (!this.gate("aim", 150, now)) break;
          this.osc(2800, 2800, 0.06, "sine", 0.025);
          this.osc(2800, 2800, 0.06, "sine", 0.025, 0.1);
          break;
        case "WAVE_END":
          // the bell: everything pops, a short fanfare
          this.noiseBurst(0.4, 1200, 0.8, 0.08);
          [523, 659, 784, 1047].forEach((f, idx) => this.osc(f, f, 0.22, "square", 0.04, 0.1 + idx * 0.08));
          this.osc(1047, 1047, 0.6, "triangle", 0.04, 0.42);
          break;
      }
    }
  }
}
