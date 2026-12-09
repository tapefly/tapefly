/*
 * Adaptive procedural soundtrack for the expedition (pure WebAudio, no files).
 *
 * Moods, each its own composed loop:
 *   title     96 bpm  A minor, pads + plucked arp + a slow theme melody
 *   brief     keeps the current loop, adds a rising sweep into combat
 *   combat   120 bpm  Am-F-C-G | Am-F-G-E, layers unlock with intensity:
 *                     kick+bass -> snare -> arp -> lead melody -> 16th hats
 *   boss     140 bpm  A phrygian (Am-Bb-Am-E), galloping bass, stabs, toms
 *   workshop  86 bpm  lo-fi Fmaj7-Em7-Dm7-Cmaj7, swung drums, bells
 *   victory / defeat  one-shot jingles, then a calm loop
 * A lookahead scheduler queues notes ~120ms ahead on the AudioContext clock,
 * so timing is sample-accurate even when frames drop.
 */

export type MusicMood = "title" | "brief" | "combat" | "boss" | "workshop" | "victory" | "defeat";

interface LeadNote {
  bar: number;
  step: number;
  midi: number;
  len: number;
}

interface Section {
  bpm: number;
  bars: number;
  chords: number[][];
  bassRoots: number[];
  kick: string;
  snare: string;
  hat: string;
  hat16?: string;
  bassPat: string;
  arp?: { order: number[]; every: number; octave: number; wave: OscillatorType; vol: number };
  lead?: LeadNote[];
  leadWave?: OscillatorType;
  leadOctave?: number;
  padVol: number;
  bells?: boolean;
  stabs?: string;
  toms?: string;
  swing: number;
  /** drums/bass volume scale for calm moods */
  drumVol: number;
}

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

// chord voicings (MIDI)
const Am = [57, 60, 64];
const F = [53, 57, 60];
const C = [55, 60, 64];
const G = [55, 59, 62];
const E = [56, 59, 64];
const Bb = [58, 62, 65];
const Am9 = [57, 60, 64, 71];
const Fmaj7 = [53, 57, 60, 64];
const Cmaj7 = [55, 59, 60, 64];
const G6 = [55, 59, 62, 64];
const Em7 = [52, 55, 59, 62];
const Dm7 = [50, 53, 57, 60];

/** compact melody writer: [step, midi, len] per bar */
function melody(bars: [number, number, number][][]): LeadNote[] {
  const out: LeadNote[] = [];
  bars.forEach((notes, bar) => notes.forEach(([step, midi, len]) => out.push({ bar, step, midi, len })));
  return out;
}

const COMBAT: Section = {
  bpm: 120,
  bars: 8,
  chords: [Am, F, C, G, Am, F, G, E],
  bassRoots: [45, 41, 48, 43, 45, 41, 43, 40],
  kick: "X...X...X...X.x.",
  snare: "....X.......X...",
  hat: "x.x.x.x.x.x.x.x.",
  hat16: "xxXxxxXxxxXxxxXx",
  bassPat: "x.O.x.OxX.O.x.Ox",
  arp: { order: [0, 1, 2, 3, 2, 1, 0, 1], every: 1, octave: 12, wave: "square", vol: 0.045 },
  lead: melody([
    [[0, 76, 3], [3, 81, 3], [6, 79, 2], [8, 76, 4], [12, 74, 2], [14, 76, 2]],
    [[0, 72, 3], [3, 77, 3], [6, 76, 2], [8, 72, 6], [14, 69, 2]],
    [[0, 67, 3], [3, 72, 3], [6, 76, 2], [8, 79, 4], [12, 76, 2], [14, 79, 2]],
    [[0, 83, 4], [4, 81, 2], [6, 79, 2], [8, 74, 8]],
    [[0, 76, 2], [2, 76, 1], [3, 81, 3], [6, 83, 2], [8, 84, 4], [12, 83, 2], [14, 81, 2]],
    [[0, 81, 4], [4, 79, 2], [6, 77, 2], [8, 76, 4], [12, 77, 2], [14, 79, 2]],
    [[0, 79, 3], [3, 74, 3], [6, 79, 2], [8, 83, 4], [12, 81, 2], [14, 79, 2]],
    [[0, 80, 4], [4, 83, 4], [8, 86, 4], [12, 83, 4]],
  ]),
  leadWave: "sawtooth",
  leadOctave: 0,
  padVol: 0.035,
  swing: 0,
  drumVol: 1,
};

const BOSS: Section = {
  bpm: 140,
  bars: 4,
  chords: [Am, Bb, Am, E],
  bassRoots: [45, 46, 45, 40],
  kick: "X..xX..xX..xX.xx",
  snare: "....X.......X..X",
  hat: "x.x.x.x.x.x.x.x.",
  hat16: "xxXxxxXxxxXxxxXx",
  bassPat: "x.xxx.xxx.xxO.xx",
  arp: { order: [0, 3, 1, 3, 2, 3, 1, 3], every: 1, octave: 12, wave: "sawtooth", vol: 0.03 },
  lead: melody([
    [[0, 69, 6], [6, 70, 2], [8, 69, 6], [14, 67, 2]],
    [[0, 70, 4], [4, 69, 4], [8, 67, 4], [12, 65, 4]],
    [[0, 69, 3], [3, 72, 3], [6, 70, 2], [8, 69, 4], [12, 76, 4]],
    [[0, 76, 4], [4, 77, 4], [8, 80, 4], [12, 81, 4]],
  ]),
  leadWave: "sawtooth",
  leadOctave: 0,
  padVol: 0.04,
  stabs: "X.....X.....X...",
  toms: "............XxXx",
  swing: 0,
  drumVol: 1.05,
};

const WORKSHOP: Section = {
  bpm: 86,
  bars: 4,
  chords: [Fmaj7, Em7, Dm7, Cmaj7],
  bassRoots: [41, 40, 38, 36],
  kick: "X......X..X.....",
  snare: "....x.......x...",
  hat: "..x...x...x...x.",
  bassPat: "x.......x.....x.",
  arp: { order: [0, 2, 1, 3, 2, 1, 3, 2], every: 2, octave: 12, wave: "triangle", vol: 0.05 },
  padVol: 0.04,
  bells: true,
  swing: 0.14,
  drumVol: 0.55,
};

const TITLE: Section = {
  bpm: 96,
  bars: 8,
  chords: [Am9, Fmaj7, Cmaj7, G6, Am9, Fmaj7, Cmaj7, G6],
  bassRoots: [45, 41, 48, 43, 45, 41, 48, 43],
  kick: "X.......X.......",
  snare: "............x...",
  hat: "..x...x...x...x.",
  bassPat: "x.....x.x.......",
  arp: { order: [0, 1, 2, 3, 2, 1, 2, 3], every: 2, octave: 12, wave: "triangle", vol: 0.045 },
  lead: melody([
    [],
    [],
    [],
    [],
    [[0, 76, 6], [6, 74, 2], [8, 72, 4], [12, 71, 4]],
    [[0, 69, 6], [6, 72, 2], [8, 77, 8]],
    [[0, 76, 4], [4, 79, 4], [8, 84, 6], [14, 83, 2]],
    [[0, 81, 4], [4, 79, 4], [8, 74, 8]],
  ]),
  leadWave: "triangle",
  leadOctave: 0,
  padVol: 0.045,
  bells: true,
  swing: 0.08,
  drumVol: 0.5,
};

const DEFEAT_LOOP: Section = { ...WORKSHOP, kick: "................", snare: "................", hat: "................", bells: false, drumVol: 0.3, padVol: 0.035 };

export class MusicEngine {
  private out: GainNode;
  private drums: GainNode;
  private synth: GainNode;
  private duck: GainNode;
  private delay: DelayNode;
  private delayIn: GainNode;
  private reverbIn: GainNode;

  private mood: MusicMood | null = null;
  private pending: MusicMood | null = null;
  /** the mood the game last asked for (one-shots fire only when this changes) */
  private requested: MusicMood | null = null;
  private section: Section = TITLE;
  private step = 0;
  private bar = 0;
  private nextTime = 0;
  private intensity = 0;
  private targetIntensity = 0;
  private lowHp = false;
  private holdUntil = 0;
  private layers = { snare: true, arp: true, lead: true, hat16: false, drums: true };
  private volume = 1;

  constructor(private ctx: AudioContext, destination: AudioNode, private noise: AudioBuffer) {
    this.out = ctx.createGain();
    this.out.gain.value = 0.0001;
    this.out.connect(destination);

    this.drums = ctx.createGain();
    this.drums.gain.value = 0.6;
    this.drums.connect(this.out);

    this.duck = ctx.createGain();
    this.duck.connect(this.out);
    this.synth = ctx.createGain();
    this.synth.connect(this.duck);

    // tempo-synced echo (re-timed per section)
    this.delayIn = ctx.createGain();
    this.delayIn.gain.value = 0.32;
    this.delay = ctx.createDelay(1.5);
    const fb = ctx.createGain();
    fb.gain.value = 0.34;
    const damp = ctx.createBiquadFilter();
    damp.type = "lowpass";
    damp.frequency.value = 2600;
    this.delayIn.connect(this.delay);
    this.delay.connect(damp).connect(fb).connect(this.delay);
    damp.connect(this.duck);

    // generated hall reverb
    const conv = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 2.4);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    conv.buffer = ir;
    this.reverbIn = ctx.createGain();
    this.reverbIn.gain.value = 0.28;
    const revOut = ctx.createGain();
    revOut.gain.value = 0.55;
    this.reverbIn.connect(conv).connect(revOut).connect(this.out);
  }

  /** Called every frame by the game. */
  update(mood: MusicMood, intensity: number, lowHp: boolean) {
    const ctx = this.ctx;
    this.targetIntensity = Math.max(0, Math.min(1, intensity));
    this.lowHp = lowHp;

    if (this.mood === null) {
      this.requested = mood;
      this.enter(mood === "brief" ? "combat" : mood, ctx.currentTime + 0.06);
      this.out.gain.setTargetAtTime(0.34 * this.volume + 0.0001, ctx.currentTime, 0.4);
    } else if (mood !== this.requested) {
      this.requested = mood;
      if (mood === "victory") this.jingle(true);
      if (mood === "defeat") this.jingle(false);
      // the briefing keeps the current loop and sweeps up into the fight
      if (mood === "brief") this.riser();
      else if (mood !== this.mood) this.pending = mood;
    }

    // after a long stall (tab hidden), resync instead of machine-gunning notes
    if (this.nextTime < ctx.currentTime - 0.25) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + 0.12) {
      this.scheduleStep(this.nextTime);
      this.advance();
    }
  }

  private enter(mood: MusicMood, at: number) {
    this.mood = mood;
    this.pending = null;
    this.section =
      mood === "combat" || mood === "brief" ? COMBAT
      : mood === "boss" ? BOSS
      : mood === "workshop" || mood === "victory" ? WORKSHOP
      : mood === "defeat" ? DEFEAT_LOOP
      : TITLE;
    this.step = 0;
    this.bar = 0;
    this.nextTime = Math.max(at, this.holdUntil);
    const beat = 60 / this.section.bpm;
    this.delay.delayTime.setValueAtTime(beat * 0.75, this.ctx.currentTime);
    this.pickLayers();
  }

  private advance() {
    const stepDur = 60 / this.section.bpm / 4;
    this.nextTime += stepDur;
    this.step += 1;
    if (this.step >= 16) {
      this.step = 0;
      this.bar = (this.bar + 1) % this.section.bars;
      this.intensity += (this.targetIntensity - this.intensity) * 0.6;
      this.pickLayers();
    }
    // mood changes land on musical boundaries: the beat for action, the bar for calm
    if (this.pending) {
      const urgent = this.pending === "combat" || this.pending === "boss";
      const jingle = this.pending === "victory" || this.pending === "defeat";
      if ((urgent && this.step % 4 === 0) || this.step === 0 || jingle) {
        this.enter(this.pending, this.nextTime);
      }
    }
  }

  private pickLayers() {
    const i = this.mood === "combat" ? this.intensity : 1;
    const calm = this.mood === "title" || this.mood === "workshop" || this.mood === "victory" || this.mood === "defeat";
    this.layers = {
      drums: this.mood !== "brief",
      snare: calm || i > 0.12,
      arp: calm || i > 0.25 || this.mood === "boss",
      lead: calm || this.mood === "boss" || i > 0.4,
      hat16: !calm && (i > 0.6 || this.mood === "boss"),
    };
    // the combat lead rests every other 8-bar pass at medium intensity
    if (this.mood === "combat" && i < 0.7 && this.bar === 0 && Math.random() < 0.35) this.layers.lead = false;
  }

  private scheduleStep(t0: number) {
    const s = this.section;
    const st = this.step;
    const stepDur = 60 / s.bpm / 4;
    const t = t0 + (st % 2 === 1 ? s.swing * stepDur : 0);
    const chord = s.chords[this.bar % s.chords.length];
    const root = s.bassRoots[this.bar % s.bassRoots.length];
    const dv = s.drumVol;

    if (this.layers.drums) {
      const k = s.kick[st];
      if (k !== ".") this.kick(t, (k === "X" ? 1 : 0.75) * dv);
      const sn = s.snare[st];
      if (sn !== "." && this.layers.snare) this.snare(t, (sn === "X" ? 1 : 0.55) * dv);
      const hp = this.layers.hat16 && s.hat16 ? s.hat16 : s.hat;
      const h = hp[st];
      if (h !== ".") this.hat(t, (h === "X" ? 0.9 : 0.55) * dv, h === "X" && st % 8 === 6);
      if (s.toms && this.bar === s.bars - 1 && s.toms[st] !== ".") this.tom(t, 0.9 - (st - 12) * 0.12);
    }
    // low-HP heartbeat under everything
    if (this.lowHp && (this.mood === "combat" || this.mood === "boss") && (st === 0 || st === 3)) this.kick(t, 0.6, 70);

    if (this.mood !== "brief" || st % 4 === 0) {
      const b = s.bassPat[st];
      if (b !== ".") this.bass(t, mtof(b === "O" ? root + 12 : root), stepDur * (s.bpm < 100 ? 3.5 : 1.6), b === "X" ? 1.15 : 1);
    }

    if (st === 0) this.pad(t, chord, (60 / s.bpm) * 4, s.padVol);

    if (s.arp && this.layers.arp && this.mood !== "brief" && st % s.arp.every === 0) {
      const tones = [...chord, chord[0] + 12];
      const idx = s.arp.order[(st / s.arp.every) % s.arp.order.length] % tones.length;
      this.pluck(t, mtof(tones[idx] + s.arp.octave), stepDur * 2.2, s.arp.wave, s.arp.vol);
    }

    if (s.stabs && s.stabs[st] !== ".") this.stab(t, chord);

    if (s.lead && this.layers.lead && this.mood !== "brief") {
      for (const n of s.lead) {
        if (n.bar === this.bar && n.step === st) this.lead(t, mtof(n.midi + (s.leadOctave ?? 0)), n.len * stepDur, s.leadWave ?? "sawtooth");
      }
    }

    if (s.bells && (st === 6 || st === 14) && Math.random() < 0.55) {
      const tone = chord[Math.floor(Math.random() * chord.length)] + 24;
      this.bell(t, mtof(tone));
    }
  }

  // ---- instruments -------------------------------------------------------

  private env(g: GainNode, t: number, a: number, peak: number, d: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  private kick(t: number, vol: number, top = 150) {
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(top, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    this.env(g, t, 0.003, 0.95 * vol, 0.28);
    o.connect(g).connect(this.drums);
    o.start(t);
    o.stop(t + 0.32);
    // sidechain: synths breathe with the kick
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setValueAtTime(0.5, t);
    this.duck.gain.setTargetAtTime(1, t + 0.02, 0.07);
  }

  private noiseHit(t: number, type: BiquadFilterType, freq: number, q: number, vol: number, dur: number, dest: AudioNode) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    this.env(g, t, 0.002, vol, dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.3);
    src.stop(t + dur + 0.05);
  }

  private snare(t: number, vol: number) {
    this.noiseHit(t, "bandpass", 1900, 0.8, 0.42 * vol, 0.16, this.drums);
    this.noiseHit(t, "highpass", 5000, 0.5, 0.18 * vol, 0.09, this.drums);
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "triangle";
    o.frequency.setValueAtTime(210, t);
    o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
    this.env(g, t, 0.002, 0.25 * vol, 0.09);
    o.connect(g).connect(this.drums);
    o.start(t);
    o.stop(t + 0.12);
    const send = c.createGain();
    send.gain.value = 0.25;
    g.connect(send).connect(this.reverbIn);
  }

  private hat(t: number, vol: number, open: boolean) {
    this.noiseHit(t, "highpass", 8200, 0.7, 0.13 * vol, open ? 0.16 : 0.035, this.drums);
  }

  private tom(t: number, vol: number) {
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(160 * vol + 60, t);
    o.frequency.exponentialRampToValueAtTime(70, t + 0.2);
    this.env(g, t, 0.003, 0.55, 0.22);
    o.connect(g).connect(this.drums);
    o.start(t);
    o.stop(t + 0.26);
  }

  private bass(t: number, freq: number, dur: number, vol: number) {
    const c = this.ctx;
    const o = c.createOscillator();
    const sub = c.createOscillator();
    const f = c.createBiquadFilter();
    const g = c.createGain();
    o.type = "sawtooth";
    sub.type = "square";
    o.frequency.value = freq;
    sub.frequency.value = freq / 2;
    f.type = "lowpass";
    f.Q.value = 6;
    f.frequency.setValueAtTime(260, t);
    f.frequency.linearRampToValueAtTime(1100 * vol, t + 0.015);
    f.frequency.exponentialRampToValueAtTime(240, t + dur);
    const subG = c.createGain();
    subG.gain.value = 0.35;
    this.env(g, t, 0.004, 0.16 * vol, dur);
    o.connect(f);
    sub.connect(subG).connect(f);
    f.connect(g).connect(this.synth);
    o.start(t);
    sub.start(t);
    o.stop(t + dur + 0.05);
    sub.stop(t + dur + 0.05);
  }

  private pad(t: number, chord: number[], dur: number, vol: number) {
    const c = this.ctx;
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(700, t);
    f.frequency.linearRampToValueAtTime(1500, t + dur * 0.5);
    f.frequency.linearRampToValueAtTime(800, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.6, dur * 0.3));
    g.gain.setValueAtTime(vol, t + dur * 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur * 1.15);
    f.connect(g);
    g.connect(this.synth);
    const send = c.createGain();
    send.gain.value = 0.8;
    g.connect(send).connect(this.reverbIn);
    for (const m of chord) {
      for (const det of [-9, 8]) {
        const o = c.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = mtof(m);
        o.detune.value = det;
        o.connect(f);
        o.start(t);
        o.stop(t + dur * 1.2);
      }
    }
  }

  private pluck(t: number, freq: number, dur: number, wave: OscillatorType, vol: number) {
    const c = this.ctx;
    const o = c.createOscillator();
    const f = c.createBiquadFilter();
    const g = c.createGain();
    o.type = wave;
    o.frequency.value = freq;
    f.type = "lowpass";
    f.frequency.setValueAtTime(4200, t);
    f.frequency.exponentialRampToValueAtTime(700, t + dur);
    this.env(g, t, 0.003, vol, dur);
    o.connect(f).connect(g);
    g.connect(this.synth);
    g.connect(this.delayIn);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private lead(t: number, freq: number, dur: number, wave: OscillatorType) {
    const c = this.ctx;
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = wave === "triangle" ? 5000 : 3000;
    f.Q.value = 1.5;
    const g = c.createGain();
    const vol = wave === "triangle" ? 0.1 : 0.075;
    const rel = 0.09;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.setValueAtTime(vol * 0.85, t + Math.max(0.02, dur - 0.02));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + rel);
    // vibrato that blooms on held notes
    const lfo = c.createOscillator();
    const lfoG = c.createGain();
    lfo.frequency.value = 5.5;
    lfoG.gain.setValueAtTime(0, t);
    lfoG.gain.linearRampToValueAtTime(dur > 0.25 ? 9 : 0, t + Math.min(dur, 0.35));
    lfo.connect(lfoG);
    for (const det of [-6, 6]) {
      const o = c.createOscillator();
      o.type = wave;
      o.frequency.value = freq;
      o.detune.value = det;
      lfoG.connect(o.detune);
      o.connect(f);
      o.start(t);
      o.stop(t + dur + rel + 0.05);
    }
    lfo.start(t);
    lfo.stop(t + dur + rel + 0.05);
    f.connect(g);
    g.connect(this.synth);
    g.connect(this.delayIn);
    const send = c.createGain();
    send.gain.value = 0.5;
    g.connect(send).connect(this.reverbIn);
  }

  private stab(t: number, chord: number[]) {
    const c = this.ctx;
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(3200, t);
    f.frequency.exponentialRampToValueAtTime(500, t + 0.16);
    const g = c.createGain();
    this.env(g, t, 0.003, 0.06, 0.18);
    f.connect(g).connect(this.synth);
    for (const m of chord) {
      const o = c.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = mtof(m);
      o.connect(f);
      o.start(t);
      o.stop(t + 0.22);
    }
  }

  private bell(t: number, freq: number) {
    const c = this.ctx;
    const g = c.createGain();
    this.env(g, t, 0.002, 0.05, 1.1);
    for (const [ratio, amp] of [[1, 1], [2.76, 0.35], [5.4, 0.12]] as const) {
      const o = c.createOscillator();
      const og = c.createGain();
      o.type = "sine";
      o.frequency.value = freq * ratio;
      og.gain.value = amp;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + 1.2);
    }
    g.connect(this.synth);
    g.connect(this.delayIn);
    g.connect(this.reverbIn);
  }

  /** Rising noise sweep + snare roll into a wave. */
  private riser() {
    const c = this.ctx;
    const t = c.currentTime + 0.02;
    const dur = 2.0;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 2.5;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(6000, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + dur * 0.95);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
    src.connect(f).connect(g).connect(this.out);
    src.start(t);
    src.stop(t + dur + 0.1);
    // snare roll accelerating into the drop
    for (let i = 0; i < 12; i++) {
      const k = i / 12;
      this.snare(t + dur * (1 - Math.pow(1 - k, 1.8)) * 0.98, 0.25 + k * 0.6);
    }
  }

  /** Short one-shot fanfare (victory) or lament (defeat); the loops hold off until it ends. */
  private jingle(win: boolean) {
    const c = this.ctx;
    const t = c.currentTime + 0.05;
    const notes: [number, number, number][] = win
      ? [[0, 69, 0.14], [0.14, 72, 0.14], [0.28, 76, 0.14], [0.42, 81, 0.5], [0.95, 79, 0.14], [1.1, 81, 0.14], [1.25, 85, 1.1]]
      : [[0, 76, 0.35], [0.38, 74, 0.35], [0.76, 72, 0.35], [1.14, 71, 0.5], [1.7, 69, 1.4]];
    for (const [dt, m, d] of notes) this.lead(t + dt, mtof(m), d, "triangle");
    const chordAt = win ? 1.25 : 1.7;
    this.pad(t + chordAt, win ? [57, 61, 64, 69] : [57, 60, 64], 2.4, 0.06);
    if (win) {
      this.kick(t + 0.42, 0.9);
      this.kick(t + 1.25, 1);
      this.snare(t + 1.25, 0.8);
    }
    this.holdUntil = t + chordAt + 1.6;
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.mood !== null) this.out.gain.setTargetAtTime(0.34 * this.volume + 0.0001, this.ctx.currentTime, 0.05);
  }

  dispose() {
    this.out.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
    window.setTimeout(() => this.out.disconnect(), 300);
  }
}
