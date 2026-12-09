import { ARENA_HALF, ARENA_RADIUS, CHIP_CATALOG, PART_CATALOG, SPAWN_WARN_SEC } from "@/sim/expedition/catalog";
import { untargetable, weaponMount, weaponTier } from "@/sim/expedition/engine";
import type { EnemyEntity, ExpeditionState, ProjectileEntity } from "@/sim/expedition/types";

/*
 * Brotato-style 2D renderer (Canvas 2D).
 *
 * The look, borrowed from Brotato on purpose:
 * - a big square arena with a quiet textured floor, the camera following the hero
 * - every creature is an upright, front-facing cartoon sprite with a thick dark
 *   outline; it bobs and squashes as it walks and flips left/right to face its way
 * - eyes track the player; hits flash white; kills pop into shards and leave a splat
 * - the guns float at fixed spots around the hero, each turning to its own target
 * - red crosses mark where enemies are about to appear; sugar drops are green gems
 *
 * Render-only: it reads the deterministic sim and never writes to it, so
 * Math.random is fine here (particles, shake, splats).
 * Same public surface as LabRenderer3D, so the client swaps it in place.
 */

type Vec = { x: number; z: number };

interface Particle {
  x: number; z: number; vx: number; vz: number;
  life: number; max: number; size: number; color: string;
  kind: "shard" | "puff" | "spark" | "ring" | "text" | "slash" | "thrust";
  spin?: number; rot?: number; text?: string; big?: boolean; lift?: number;
}

interface Splat { x: number; z: number; r: number; color: string; rot: number; life: number; blobs: { dx: number; dz: number; r: number }[] }

const INK = "#1a1220";
/** sprites stand on their shadow; the "air" layer (guns, bullets) floats this high */
const LIFT = 0.55;

const C = {
  outside: "#17131c",
  floor: "#4b5a52",
  floorDark: "#435148",
  floorLight: "#58695f",
  wall: "#2b2230",
  wallTop: "#6f7f74",
  fly: "#e9c27a",
  flyStripe: "#6b4a2b",
  flyEye: "#e3303e",
  wing: "rgba(222,246,255,0.62)",
  mite: "#f08a3c",
  miteBelly: "#ffc98a",
  charger: "#e0384a",
  chargerDark: "#a8243a",
  horn: "#ffd15a",
  scarab: "#4f86e8",
  scarabLight: "#9cc0ff",
  spitter: "#8fd14f",
  spitterSac: "#d4f7a0",
  spitterDark: "#4e7a2a",
  boss: "#7a4a96",
  bossDark: "#4f2c66",
  bossRed: "#ff4d5c",
  gun: "#5b6470",
  brass: "#f2b64b",
  sugar: "#7ee05a",
  danger: "#ff4d58",
  amber: "#f2b64b",
  frost: "#86a7d6",
  yeast: "#a3e36a",
  gold: "#ffd15a",
};

const SPLAT_COLOR: Record<string, string> = {
  mite: "#b4612a",
  charger: "#9c2636",
  scarab: "#2f5aa8",
  spitter: "#5f9a2e",
  matriarch: "#5a3270",
  swarmling: "#9c7a20",
  brood: "#7a2f5a",
  burrower: "#7a5a3a",
  sniper: "#3a6a7a",
};

/** Brotato tier colours: grey, blue, purple, red */
const TIER_COLOR = ["#9aa5ad", "#9aa5ad", "#4f9df0", "#b06cf0", "#ff5a5a"];

/** mix a #rrggbb colour toward white */
function lighten(hex: string, k: number): string {
  if (hex[0] !== "#" || hex.length !== 7) return hex;
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(v + (255 - v) * k);
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

export class LabRenderer2D {
  /** player preference: screen shake on/off */
  shakeEnabled = true;
  showDamageNumbers = true;
  lang: "zh" | "en" = "en";
  colorblind = false;
  /** under auto-aim there is nothing to point at, so the reticle is hidden */
  autoAim = true;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private floorSquare: HTMLCanvasElement | null = null;
  private floorDish: HTMLCanvasElement | null = null;
  private dpr = 1;
  private W = 1;
  private H = 1;
  private S = 36; // px per world unit
  private cam: Vec = { x: 0, z: 2 };
  private shake: Vec = { x: 0, z: 0 };
  private t = 0;
  private lowQuality = false;
  private particles: Particle[] = [];
  private splats: Splat[] = [];
  private seenShots = new Set<number>();
  private nextSeen = new Set<number>();
  private spawnAge = new Map<number, number>();
  private facing = new Map<number, number>();
  private playerFacing = 1;
  private lastEnemies = new Map<number, { x: number; z: number; kind: string; r: number }>();
  private recoil = new Map<string, number>();
  private flashRed = 0;
  private chipLabel: { text: string; life: number } | null = null;
  private killSpots: Vec[] = [];
  private popAll = false;

  constructor(private mount: HTMLElement) {
    this.canvas = document.createElement("canvas");
    this.canvas.style.display = "block";
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.canvas.style.cursor = "crosshair";
    mount.appendChild(this.canvas);
    const ctx = this.canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("2D canvas unavailable");
    this.ctx = ctx;
    this.resize();
  }

  // ---------------------------------------------------------------- setup

  resize() {
    const rect = this.mount.getBoundingClientRect();
    this.dpr = this.lowQuality ? 1 : Math.min(2, window.devicePixelRatio || 1);
    this.W = Math.max(1, Math.round(rect.width || window.innerWidth));
    this.H = Math.max(1, Math.round(rect.height || window.innerHeight));
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    // ~18 world units over the short side: Brotato-close, the hero and the bugs read at a glance
    this.S = Math.min(this.H / 18, this.W / 28);
  }

  setQuality(q: "high" | "low") {
    this.lowQuality = q === "low";
    this.resize();
  }

  setColorblind(on: boolean) {
    this.colorblind = on;
  }

  /** danger red -> orange, acid green -> cyan in colour-blind mode */
  private cb(hex: string): string {
    if (!this.colorblind) return hex;
    if (hex === C.danger || hex === C.flyEye || hex === C.charger || hex === C.bossRed) return "#ff8a00";
    if (hex === C.yeast || hex === C.spitter) return "#22c8ff";
    return hex;
  }

  screenToWorldAim(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.W / 2) / this.S + this.cam.x + this.shake.x,
      z: (clientY - rect.top - this.H / 2) / this.S + this.cam.z + this.shake.z,
    };
  }

  dispose() {
    this.canvas.remove();
  }

  // ---------------------------------------------------------------- static floors

  /** Square arena floor: quiet tiles, scattered colonies and crumbs, a thick wall. Painted once. */
  private paintSquare(): HTMLCanvasElement {
    const PX = 24;
    const M = 3; // margin around the wall
    const size = Math.ceil((ARENA_HALF + M) * 2 * PX);
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d")!;
    const o = size / 2;
    const w = (u: number) => o + u * PX;
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

    g.fillStyle = C.outside;
    g.fillRect(0, 0, size, size);
    // wall: drop shadow, dark body, light lip
    const H = ARENA_HALF;
    g.fillStyle = "rgba(0,0,0,0.45)";
    g.fillRect(w(-H - 0.9), w(-H - 0.4), (2 * H + 1.8) * PX, (2 * H + 1.8) * PX);
    g.fillStyle = C.wall;
    g.fillRect(w(-H - 0.9), w(-H - 0.9), (2 * H + 1.8) * PX, (2 * H + 1.8) * PX);
    g.fillStyle = C.wallTop;
    g.fillRect(w(-H - 0.9), w(-H - 0.9), (2 * H + 1.8) * PX, 0.28 * PX);
    // floor
    g.fillStyle = C.floor;
    g.fillRect(w(-H), w(-H), 2 * H * PX, 2 * H * PX);
    g.save();
    g.beginPath();
    g.rect(w(-H), w(-H), 2 * H * PX, 2 * H * PX);
    g.clip();
    // large soft patches so the floor is not flat
    for (let i = 0; i < 40; i++) {
      g.fillStyle = rnd() < 0.5 ? C.floorDark : C.floorLight;
      g.globalAlpha = 0.18 + rnd() * 0.17;
      g.beginPath();
      g.ellipse(w((rnd() * 2 - 1) * H), w((rnd() * 2 - 1) * H), (1.5 + rnd() * 4) * PX, (1 + rnd() * 2.5) * PX, rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    // tile seams, very faint
    g.strokeStyle = "rgba(0,0,0,0.10)";
    g.lineWidth = 2;
    for (let v = -H; v <= H; v += 3.9) {
      g.beginPath();
      g.moveTo(w(v), w(-H));
      g.lineTo(w(v), w(H));
      g.moveTo(w(-H), w(v));
      g.lineTo(w(H), w(v));
      g.stroke();
    }
    // decorations: colonies (cream dots w/ dark rim), crumbs, little tufts
    for (let i = 0; i < 90; i++) {
      const x = w((rnd() * 2 - 1) * (H - 0.5));
      const y = w((rnd() * 2 - 1) * (H - 0.5));
      const kind = rnd();
      if (kind < 0.18) {
        const r = (0.1 + rnd() * 0.18) * PX;
        g.fillStyle = "rgba(226,214,160,0.38)";
        g.strokeStyle = "rgba(26,18,32,0.3)";
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      } else if (kind < 0.7) {
        g.fillStyle = "rgba(26,18,32,0.22)";
        g.beginPath();
        g.arc(x, y, (0.05 + rnd() * 0.08) * PX, 0, Math.PI * 2);
        g.fill();
      } else {
        // tuft: three short strokes
        g.strokeStyle = "rgba(120,150,120,0.55)";
        g.lineWidth = 2.5;
        g.lineCap = "round";
        for (let k = -1; k <= 1; k++) {
          g.beginPath();
          g.moveTo(x + k * 4, y);
          g.lineTo(x + k * 7, y - 8 - rnd() * 4);
          g.stroke();
        }
      }
    }
    // inner shade along the wall
    const shade = 1.2 * PX;
    const grads: [number, number, number, number, number, number, number, number][] = [
      [w(-H), w(-H), w(-H), w(-H) + shade, w(-H), w(-H), 2 * H * PX, shade],
      [w(-H), w(H), w(-H), w(H) - shade, w(-H), w(H) - shade, 2 * H * PX, shade],
      [w(-H), w(-H), w(-H) + shade, w(-H), w(-H), w(-H), shade, 2 * H * PX],
      [w(H), w(-H), w(H) - shade, w(-H), w(H) - shade, w(-H), shade, 2 * H * PX],
    ];
    for (const [x0, y0, x1, y1, rx, ry, rw, rh] of grads) {
      const gr = g.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, "rgba(0,0,0,0.35)");
      gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr;
      g.fillRect(rx, ry, rw, rh);
    }
    g.restore();
    // ink edge
    g.strokeStyle = INK;
    g.lineWidth = 5;
    g.strokeRect(w(-H), w(-H), 2 * H * PX, 2 * H * PX);
    (c as unknown as { px: number }).px = PX;
    return c;
  }

  /** Round dish for the older "clear" mode. */
  private paintDish(): HTMLCanvasElement {
    const PX = 24;
    const R = ARENA_RADIUS + 1.6;
    const size = Math.ceil(R * 2 * PX);
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d")!;
    const cx = size / 2;
    g.fillStyle = C.outside;
    g.fillRect(0, 0, size, size);
    g.fillStyle = C.wall;
    g.beginPath();
    g.arc(cx, cx, (ARENA_RADIUS + 0.9) * PX, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = C.floor;
    g.beginPath();
    g.arc(cx, cx, ARENA_RADIUS * PX, 0, Math.PI * 2);
    g.fill();
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 60; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * (ARENA_RADIUS - 1) * PX;
      g.fillStyle = rnd() < 0.5 ? C.floorDark : C.floorLight;
      g.globalAlpha = 0.5;
      g.beginPath();
      g.arc(cx + Math.cos(a) * r, cx + Math.sin(a) * r, (0.8 + rnd() * 2.5) * PX, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    g.strokeStyle = INK;
    g.lineWidth = 5;
    g.beginPath();
    g.arc(cx, cx, ARENA_RADIUS * PX, 0, Math.PI * 2);
    g.stroke();
    (c as unknown as { px: number }).px = PX;
    return c;
  }

  // ---------------------------------------------------------------- frame

  render(state: ExpeditionState, dtIn: number, aimX: number, aimZ: number) {
    // the first rAF timestamp can trail performance.now(): never run time backwards
    const dt = Math.max(0, Math.min(0.1, dtIn));
    this.t += dt;
    const g = this.ctx;
    const p = state.player;
    const square = state.arena === "square";

    // camera: follow the hero, keep the view mostly inside the arena (Brotato does the same)
    const boss = state.enemies.find((e) => e.kind === "matriarch");
    let fx = boss ? p.x * 0.75 + boss.x * 0.25 : p.x;
    let fz = boss ? p.z * 0.75 + boss.z * 0.25 : p.z;
    if (!this.autoAim) {
      fx += Math.max(-2.5, Math.min(2.5, (aimX - p.x) * 0.15));
      fz += Math.max(-2.5, Math.min(2.5, (aimZ - p.z) * 0.15));
    }
    const halfW = this.W / this.S / 2;
    const halfH = this.H / this.S / 2;
    const edge = (square ? ARENA_HALF : ARENA_RADIUS) + 1.5;
    const limX = Math.max(0, edge - halfW);
    const limZ = Math.max(0, edge - halfH);
    fx = Math.max(-limX, Math.min(limX, fx));
    fz = Math.max(-limZ, Math.min(limZ, fz));
    const k = 1 - Math.exp(-8 * Math.max(dt, 0.0001));
    this.cam.x += (fx - this.cam.x) * k;
    this.cam.z += (fz - this.cam.z) * k;
    const tr = this.shakeEnabled ? state.cameraTrauma * state.cameraTrauma * 0.5 : 0;
    this.shake.x = (Math.random() - 0.5) * tr;
    this.shake.z = (Math.random() - 0.5) * tr;
    if (Math.abs(p.vx) > 0.4) this.playerFacing = p.vx > 0 ? 1 : -1;

    this.ingestEvents(state);
    this.updateParticles(dt);

    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = C.outside;
    g.fillRect(0, 0, this.W, this.H);

    const ox = this.W / 2 - (this.cam.x + this.shake.x) * this.S;
    const oz = this.H / 2 - (this.cam.z + this.shake.z) * this.S;
    g.setTransform(this.S * this.dpr, 0, 0, this.S * this.dpr, ox * this.dpr, oz * this.dpr);

    const floor = square ? (this.floorSquare ??= this.paintSquare()) : (this.floorDish ??= this.paintDish());
    const PX = (floor as unknown as { px: number }).px;
    const half = floor.width / PX / 2;
    g.imageSmoothingEnabled = true;
    g.drawImage(floor, -half, -half, half * 2, half * 2);

    if (this.flashRed > 0) {
      g.strokeStyle = `rgba(255,77,88,${this.flashRed * 0.45})`;
      g.lineWidth = 0.6;
      if (square) g.strokeRect(-ARENA_HALF + 0.3, -ARENA_HALF + 0.3, ARENA_HALF * 2 - 0.6, ARENA_HALF * 2 - 0.6);
      else {
        g.beginPath();
        g.arc(0, 0, ARENA_RADIUS - 0.3, 0, Math.PI * 2);
        g.stroke();
      }
    }

    this.drawSplats(dt);
    this.drawPools(state);
    this.drawSpawnMarks(state);
    this.drawSugar(state);
    g.save();
    g.beginPath();
    if (square) g.rect(-ARENA_HALF, -ARENA_HALF, ARENA_HALF * 2, ARENA_HALF * 2);
    else g.arc(0, 0, ARENA_RADIUS, 0, Math.PI * 2);
    g.clip();
    this.drawTelegraphs(state);
    g.restore();
    for (const pil of state.pillars) this.drawPillar(pil.x, pil.z, pil.radius);

    // shadows under everything that stands on the floor
    g.fillStyle = "rgba(10,6,14,0.32)";
    for (const e of state.enemies) this.oval(e.x, e.z + e.radius * 0.15, e.radius * 0.95, e.radius * 0.38);
    this.oval(p.x, p.z + 0.12, 0.7, 0.26);
    for (const b of state.projectiles) if (!b.fromPlayer) this.oval(b.x, b.z, b.radius * 0.8, b.radius * 0.35);

    // y-sort: lower on screen draws later
    const live = new Set<number>();
    const enemies = [...state.enemies].sort((a, b) => a.z - b.z);
    for (const e of enemies) {
      live.add(e.id);
      const age = (this.spawnAge.get(e.id) ?? 0) + dt;
      this.spawnAge.set(e.id, age);
      this.lastEnemies.set(e.id, { x: e.x, z: e.z, kind: e.kind, r: e.radius });
      this.drawEnemy(state, e, age);
    }
    // the hero always draws on top, with a bright ring, so you never lose it in a swarm
    this.drawHeroMarker(state);
    this.drawHero(state);

    // vanished enemies: killed -> pop + splat (at the bell, everything pops)
    for (const [id, last] of this.lastEnemies) {
      if (live.has(id)) continue;
      this.lastEnemies.delete(id);
      this.spawnAge.delete(id);
      this.facing.delete(id);
      const killed = this.popAll || this.killSpots.some((s) => Math.hypot(s.x - last.x, s.z - last.z) < 3.5);
      if (killed) this.pop(last.x, last.z, last.kind, last.r);
    }
    this.popAll = false;

    this.drawStructures(state);
    this.drawSaws(state);
    this.drawWeapons(state);
    this.drawArcs(state);
    this.drawProjectiles(state);
    this.drawParticles();
    if (!this.autoAim) this.drawReticle(aimX, aimZ);

    // screen-space overlays
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawHpBars(state, ox, oz);
    this.drawTexts(ox, oz);
    this.drawChipLabel(state, ox, oz);
    this.drawPilotTag(state, ox, oz);
    if (p.hitFlash > 0) {
      const a = Math.min(1, p.hitFlash * 3) * 0.3;
      const vg = g.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.3, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.7);
      vg.addColorStop(0, "rgba(255,77,88,0)");
      vg.addColorStop(1, `rgba(255,77,88,${a})`);
      g.fillStyle = vg;
      g.fillRect(0, 0, this.W, this.H);
    }
  }

  // ---------------------------------------------------------------- events + particles

  private ingestEvents(state: ExpeditionState) {
    this.killSpots.length = 0;
    const p = state.player;
    for (const ev of state.events) {
      switch (ev.type) {
        case "HIT":
          this.spark(ev.x, ev.z - LIFT, "#ffffff", 3);
          if (this.showDamageNumbers && ev.intensity) this.text(ev.x, ev.z - 1, String(Math.round(ev.intensity)), false, "#ffffff");
          break;
        case "CRIT":
          this.spark(ev.x, ev.z - LIFT, C.gold, 6);
          if (this.showDamageNumbers && ev.intensity) this.text(ev.x, ev.z - 1, String(Math.round(ev.intensity)), true, C.gold);
          break;
        case "KILL":
          this.killSpots.push({ x: ev.x, z: ev.z });
          break;
        case "SHIELD_BLOCK":
          this.spark(ev.x, ev.z - LIFT, C.frost, 4);
          break;
        case "PLAYER_HIT":
          this.ring(p.x, p.z - LIFT, this.cb(C.danger), 1.8);
          if (this.showDamageNumbers && ev.intensity) this.text(p.x, p.z - 1.6, `-${Math.round(ev.intensity)}`, true, this.cb(C.danger));
          this.flashRed = 1;
          break;
        case "DASH":
          this.puff(ev.x, ev.z, 5);
          break;
        case "GRAZE":
          this.spark(ev.x, ev.z - LIFT, this.cb(C.yeast), 6);
          break;
        case "OVERCLOCK":
          this.ring(ev.x, ev.z - LIFT, C.amber, 5);
          break;
        case "PILLAR_SLAM":
          this.ring(ev.x, ev.z, this.cb(C.danger), 2.4);
          this.puff(ev.x, ev.z, 6);
          break;
        case "BOSS_PHASE":
          this.ring(ev.x, ev.z, this.cb(C.danger), 8);
          break;
        case "CHIP_FIRE": {
          this.ring(p.x, p.z - LIFT, C.amber, 2);
          const rt = ev.slotIndex !== undefined ? state.chips[ev.slotIndex] : undefined;
          const def = rt ? CHIP_CATALOG[rt.chipId] : undefined;
          if (def) this.chipLabel = { text: this.lang === "zh" ? def.nameZh : def.nameEn, life: 1.1 };
          break;
        }
        case "LEVEL_UP":
          this.text(p.x, p.z - 2.2, this.lang === "zh" ? "升级！" : "LEVEL UP!", true, "#8fe36a");
          this.ring(p.x, p.z - LIFT, "#8fe36a", 2.6);
          break;
        case "WAVE_END":
          this.popAll = true;
          break;
        case "DODGE":
          this.text(p.x, p.z - 1.6, this.lang === "zh" ? "闪避" : "Dodge", false, "#bfe9ff");
          break;
        case "HEAL":
          this.text(p.x, p.z - 1.6, `+${Math.round(ev.intensity ?? 0)}`, true, "#8fe36a");
          this.ring(p.x, p.z - LIFT, "#8fe36a", 1.4);
          break;
        case "CRATE":
          this.text(p.x, p.z - 1.8, this.lang === "zh" ? "道具箱！" : "Crate!", true, C.gold);
          break;
        case "BURROW":
          this.puff(ev.x, ev.z, 5);
          break;
        case "SWING":
          this.particles.push({ x: ev.x, z: ev.z, vx: 0, vz: 0, life: 0.16, max: 0.16, size: ev.intensity ?? 2.5, color: "#ffffff", kind: ev.label === "thrust" ? "thrust" : "slash", rot: ev.angle ?? 0 });
          break;
        case "EXPLOSION":
          this.ring(ev.x, ev.z, "#ffb347", (ev.intensity ?? 2) + 0.4);
          this.ring(ev.x, ev.z, "#fff4d6", (ev.intensity ?? 2) * 0.6);
          this.puff(ev.x, ev.z, this.lowQuality ? 2 : 6);
          this.spark(ev.x, ev.z - LIFT, "#ffb347", 8);
          break;
        case "SURFACE":
          this.ring(ev.x, ev.z, "#a87a4f", 2);
          this.puff(ev.x, ev.z, 7);
          break;
        case "SUGAR":
          if (!this.lowQuality) this.spark(p.x, p.z - LIFT, C.sugar, 1);
          break;
        default:
          break;
      }
    }
    // new player shots: weapon recoil
    this.nextSeen.clear();
    const guns = this.guns(state);
    for (const b of state.projectiles) {
      this.nextSeen.add(b.id);
      if (this.seenShots.has(b.id) || !b.fromPlayer) continue;
      // which gun fired it: the nearest mount
      let best = 9;
      let uid = "";
      guns.forEach((pl, i) => {
        const m = weaponMount(i, guns.length);
        const d = Math.hypot(state.player.x + m.x - b.x, state.player.z + m.z - b.z);
        if (d < best) {
          best = d;
          uid = pl.uid;
        }
      });
      if (uid) this.recoil.set(uid, 1);
      if (!this.lowQuality) this.spark(b.x, b.z - LIFT, "#fff4d6", 2);
    }
    const swap = this.seenShots;
    this.seenShots = this.nextSeen;
    this.nextSeen = swap;
  }

  private spark(x: number, z: number, color: string, n: number) {
    const count = this.lowQuality ? Math.ceil(n / 2) : n;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 4 + Math.random() * 7;
      this.particles.push({ x, z, vx: Math.cos(a) * s, vz: Math.sin(a) * s, life: 0.16, max: 0.16, size: 0.08, color, kind: "spark" });
    }
  }

  private ring(x: number, z: number, color: string, size: number) {
    this.particles.push({ x, z, vx: 0, vz: 0, life: 0.3, max: 0.3, size, color, kind: "ring" });
  }

  private puff(x: number, z: number, n: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 1 + Math.random() * 2;
      this.particles.push({ x, z, vx: Math.cos(a) * s, vz: Math.sin(a) * s * 0.6, life: 0.45, max: 0.45, size: 0.3 + Math.random() * 0.3, color: "#e3ece6", kind: "puff" });
    }
  }

  /** a kill: body shards fly, a puff, and a splat stays on the floor for a while */
  private pop(x: number, z: number, kind: string, r: number) {
    const body = this.bodyColor(kind);
    const n = this.lowQuality ? 5 : Math.round(7 + r * 5);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 3 + Math.random() * 6;
      this.particles.push({
        x, z: z - r * 0.6, vx: Math.cos(a) * s, vz: Math.sin(a) * s - 2, life: 0.45 + Math.random() * 0.3, max: 0.75,
        size: 0.1 + Math.random() * 0.14 * r, color: i % 3 === 0 ? INK : body, kind: "shard",
        spin: (Math.random() - 0.5) * 16, rot: Math.random() * 6,
      });
    }
    this.puff(x, z - r * 0.4, this.lowQuality ? 1 : 3);
    const blobs = Array.from({ length: 5 }, () => ({ dx: (Math.random() - 0.5) * r * 1.6, dz: (Math.random() - 0.5) * r * 0.9, r: r * (0.18 + Math.random() * 0.3) }));
    this.splats.push({ x, z, r: r * 0.7, color: SPLAT_COLOR[kind] ?? "#6a4a3a", rot: Math.random() * 3, life: 7, blobs });
    if (this.splats.length > (this.lowQuality ? 40 : 140)) this.splats.shift();
  }

  private text(x: number, z: number, text: string, big: boolean, color: string) {
    let texts = 0;
    for (const q of this.particles) if (q.kind === "text") texts++;
    if (texts > 26 && !big) return;
    this.particles.push({ x: x + (Math.random() - 0.5) * 1.0, z: z - Math.random() * 0.4, vx: (Math.random() - 0.5) * 1.2, vz: -2.6, life: big ? 0.9 : 0.6, max: big ? 0.9 : 0.6, size: 1, color, kind: "text", text, big });
  }

  private updateParticles(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const q = this.particles[i];
      q.life -= dt;
      if (q.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      q.x += q.vx * dt;
      q.z += q.vz * dt;
      if (q.kind === "shard") q.vz += 14 * dt; // shards arc back down to the floor
      const drag = q.kind === "text" ? 2.5 : q.kind === "puff" ? 3 : q.kind === "shard" ? 1.5 : 5;
      q.vx *= Math.exp(-drag * dt);
      if (q.kind !== "shard") q.vz *= Math.exp(-drag * dt);
      if (q.rot !== undefined && q.spin) q.rot += q.spin * dt;
    }
    if (this.particles.length > 800) this.particles.splice(0, this.particles.length - 800);
    for (const [uid, v] of this.recoil) this.recoil.set(uid, Math.max(0, v - dt * 9));
    this.flashRed = Math.max(0, this.flashRed - dt * 3);
    if (this.chipLabel) {
      this.chipLabel.life -= dt;
      if (this.chipLabel.life <= 0) this.chipLabel = null;
    }
  }

  // ---------------------------------------------------------------- primitives (world units)

  private oval(x: number, z: number, rx: number, rz: number) {
    const g = this.ctx;
    g.beginPath();
    g.ellipse(x, z, Math.max(0.001, rx), Math.max(0.001, rz), 0, 0, Math.PI * 2);
    g.fill();
  }

  /** filled + inked ellipse in local sprite space */
  private blob(x: number, y: number, rx: number, ry: number, fill: string, rot = 0) {
    const g = this.ctx;
    g.fillStyle = fill;
    g.beginPath();
    g.ellipse(x, y, Math.max(0.001, rx), Math.max(0.001, ry), rot, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }

  private ink(width = 0.09) {
    const g = this.ctx;
    g.strokeStyle = INK;
    g.lineWidth = width;
    g.lineJoin = "round";
    g.lineCap = "round";
  }

  private bodyColor(kind: string): string {
    return kind === "mite" ? C.mite : kind === "charger" ? C.charger : kind === "scarab" ? C.scarab : kind === "spitter" ? C.spitter
      : kind === "swarmling" ? "#f2c94c" : kind === "brood" ? "#c0508a" : kind === "burrower" ? "#a87a4f" : kind === "sniper" ? "#5fb0c4" : C.boss;
  }

  // ---------------------------------------------------------------- floor layers

  private drawSplats(dt: number) {
    const g = this.ctx;
    for (let i = this.splats.length - 1; i >= 0; i--) {
      const s = this.splats[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.splats.splice(i, 1);
        continue;
      }
      g.globalAlpha = Math.min(0.55, s.life / 4);
      g.fillStyle = s.color;
      this.oval(s.x, s.z, s.r, s.r * 0.55);
      for (const b of s.blobs) this.oval(s.x + b.dx, s.z + b.dz, b.r, b.r * 0.6);
    }
    g.globalAlpha = 1;
  }

  private drawPillar(x: number, z: number, r: number) {
    const g = this.ctx;
    this.ink(0.12);
    g.fillStyle = "rgba(10,6,14,0.35)";
    this.oval(x + 0.2, z + 0.35, r, r * 0.6);
    this.blob(x, z - 0.3, r, r * 0.75, "#6f7f74");
    this.blob(x, z - 0.55, r * 0.92, r * 0.62, "#93a596");
  }

  private drawPools(state: ExpeditionState) {
    const g = this.ctx;
    for (const pool of state.acidPools) {
      const fade = Math.min(1, pool.life / 0.6);
      const col = pool.fromPlayer ? this.cb(C.yeast) : "#c04aa8";
      // your own acid stays quiet; enemy acid (danger) stays loud
      g.globalAlpha = (pool.fromPlayer ? 0.15 : 0.32) * fade;
      g.fillStyle = col;
      const wob = Math.sin(this.t * 4 + pool.id) * 0.06;
      this.oval(pool.x, pool.z, pool.radius * (1 + wob), pool.radius * (0.7 - wob));
      g.globalAlpha = (pool.fromPlayer ? 0.4 : 0.75) * fade;
      g.strokeStyle = col;
      g.lineWidth = 0.1;
      g.beginPath();
      g.ellipse(pool.x, pool.z, pool.radius, pool.radius * 0.7, 0, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
    }
  }

  /** Brotato's red cross: "something will be here in a moment" */
  private drawSpawnMarks(state: ExpeditionState) {
    const g = this.ctx;
    g.lineCap = "round";
    for (const ps of state.pendingSpawns) {
      const k = 1 - Math.max(0, ps.timer) / SPAWN_WARN_SEC; // 0 -> 1
      const s = 0.32 + 0.12 * Math.sin(this.t * 16 + ps.id) + k * 0.1;
      g.globalAlpha = 0.55 + 0.45 * k;
      g.strokeStyle = INK;
      g.lineWidth = 0.32;
      this.cross(ps.x, ps.z, s);
      g.strokeStyle = this.cb(C.danger);
      g.lineWidth = 0.18;
      this.cross(ps.x, ps.z, s);
    }
    g.globalAlpha = 1;
  }

  private cross(x: number, z: number, s: number) {
    const g = this.ctx;
    g.beginPath();
    g.moveTo(x - s, z - s * 0.8);
    g.lineTo(x + s, z + s * 0.8);
    g.moveTo(x + s, z - s * 0.8);
    g.lineTo(x - s, z + s * 0.8);
    g.stroke();
  }

  /** sugar drops: little green gems that bob and glint */
  private drawSugar(state: ExpeditionState) {
    const g = this.ctx;
    this.ink(0.06);
    for (const s of state.sugars) {
      if (s.kind === "fruit" || s.kind === "crate") {
        const bob = Math.sin(this.t * 5 + s.id) * 0.08;
        g.fillStyle = "rgba(10,6,14,0.25)";
        this.oval(s.x, s.z + 0.15, 0.35, 0.14);
        if (s.kind === "fruit") {
          this.blob(s.x, s.z - 0.2 + bob, 0.28, 0.26, "#ff6b6b");
          g.fillStyle = "rgba(255,255,255,0.8)";
          this.oval(s.x - 0.09, s.z - 0.3 + bob, 0.07, 0.05);
          this.ink(0.05);
          g.beginPath();
          g.moveTo(s.x, s.z - 0.45 + bob);
          g.lineTo(s.x + 0.08, s.z - 0.6 + bob);
          g.stroke();
          this.blob(s.x + 0.12, s.z - 0.55 + bob, 0.08, 0.04, "#7ee05a");
        } else {
          g.fillStyle = "#c8873a";
          g.fillRect(s.x - 0.32, s.z - 0.5 + bob, 0.64, 0.5);
          g.strokeRect(s.x - 0.32, s.z - 0.5 + bob, 0.64, 0.5);
          g.fillStyle = C.gold;
          g.fillRect(s.x - 0.32, s.z - 0.3 + bob, 0.64, 0.1);
          g.strokeRect(s.x - 0.32, s.z - 0.3 + bob, 0.64, 0.1);
        }
        this.ink(0.06);
        continue;
      }
      const bob = Math.sin(this.t * 6 + s.id) * 0.06;
      const big = s.value >= 2 ? 1.25 : 1;
      const r = 0.2 * big;
      g.fillStyle = "rgba(10,6,14,0.25)";
      this.oval(s.x, s.z + 0.12, r * 0.9, r * 0.35);
      g.fillStyle = this.cb(C.sugar);
      g.beginPath();
      g.moveTo(s.x, s.z - r * 1.3 + bob);
      g.lineTo(s.x + r, s.z - r * 0.3 + bob);
      g.lineTo(s.x, s.z + r * 0.5 + bob);
      g.lineTo(s.x - r, s.z - r * 0.3 + bob);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = "rgba(255,255,255,0.85)";
      this.oval(s.x - r * 0.3, s.z - r * 0.55 + bob, r * 0.2, r * 0.14);
    }
  }

  private drawTelegraphs(state: ExpeditionState) {
    const g = this.ctx;
    const pulse = 0.55 + Math.sin(this.t * 18) * 0.2;
    const danger = this.cb(C.danger);
    for (const e of state.enemies) {
      if (e.kind === "sniper" && e.aiState === "TELEGRAPH") {
        // the red sight line: thin while it tracks, thick and bright once it locks
        const locked = e.stateTimer <= 0.3;
        g.save();
        g.translate(e.x, e.z - LIFT);
        g.rotate(e.telegraphAngle);
        g.strokeStyle = danger;
        // tracking: a short faint stub at the sniper; locked: the full bright line (that is the one to dodge)
        g.globalAlpha = locked ? 0.95 : 0.22;
        g.lineWidth = locked ? 0.16 : 0.06;
        g.setLineDash(locked ? [] : [0.3, 0.3]);
        g.beginPath();
        g.moveTo(0.8, 0);
        g.lineTo(locked ? 26 : 4, 0);
        g.stroke();
        g.setLineDash([]);
        g.restore();
        g.globalAlpha = 1;
        continue;
      }
      if (e.kind === "burrower" && e.aiState === "STRIKE") {
        // the ground cracks where it will burst out
        const k = 1 - Math.max(0, e.stateTimer) / 0.75;
        g.fillStyle = danger;
        g.globalAlpha = 0.18 + 0.3 * k;
        this.oval(e.x, e.z, 1.9, 1.3);
        g.globalAlpha = 0.9;
        g.strokeStyle = INK;
        g.lineWidth = 0.1;
        g.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + 0.3;
          g.moveTo(e.x, e.z);
          g.lineTo(e.x + Math.cos(a) * 1.4 * k, e.z + Math.sin(a) * 1.0 * k);
        }
        g.stroke();
        g.globalAlpha = 1;
        continue;
      }
      if (e.aiState !== "TELEGRAPH" && !(e.kind === "matriarch" && e.aiState === "STRIKE" && e.attackIndex === 0)) continue;
      if (e.kind === "charger" && e.aiState === "TELEGRAPH") {
        g.save();
        g.translate(e.x, e.z);
        g.rotate(e.telegraphAngle);
        g.fillStyle = danger;
        g.globalAlpha = 0.22 * pulse + 0.08;
        g.fillRect(0, -0.6, 14.5, 1.2);
        g.globalAlpha = 0.85;
        g.strokeStyle = danger;
        g.lineWidth = 0.07;
        g.setLineDash([0.5, 0.3]);
        g.strokeRect(0, -0.6, 14.5, 1.2);
        g.setLineDash([]);
        g.restore();
      } else if (e.kind === "mite" && e.aiState === "TELEGRAPH") {
        g.save();
        g.translate(e.x, e.z);
        g.rotate(e.telegraphAngle);
        g.fillStyle = danger;
        g.globalAlpha = 0.3;
        g.beginPath();
        g.moveTo(0, -0.4);
        g.lineTo(4.6, -0.18);
        g.lineTo(4.6, 0.18);
        g.lineTo(0, 0.4);
        g.fill();
        g.restore();
      } else if (e.kind === "matriarch") {
        const next = (e.attackIndex + 1) % 3;
        if (e.aiState === "TELEGRAPH" && next === 0) {
          for (const off of [0, Math.PI]) {
            g.save();
            g.translate(e.x, e.z);
            g.rotate(e.telegraphAngle + off);
            g.fillStyle = C.amber;
            g.globalAlpha = 0.22 * pulse + 0.06;
            g.fillRect(0, -0.95, 30, 1.9);
            g.restore();
          }
        } else if (e.aiState === "TELEGRAPH" && next === 1) {
          g.strokeStyle = danger;
          g.globalAlpha = pulse;
          g.lineWidth = 0.3;
          g.beginPath();
          g.ellipse(e.x, e.z, 2.45, 2.0, 0, 0, Math.PI * 2);
          g.stroke();
        } else if (e.aiState === "TELEGRAPH" && next === 2) {
          g.strokeStyle = this.cb(C.yeast);
          g.globalAlpha = pulse;
          g.lineWidth = 0.22;
          g.setLineDash([0.5, 0.35]);
          g.beginPath();
          g.ellipse(e.telegraphTargetX, e.telegraphTargetZ, 2.9, 2.3, 0, 0, Math.PI * 2);
          g.stroke();
          g.setLineDash([]);
        } else if (e.aiState === "STRIKE" && e.attackIndex === 0) {
          for (const off of [0, Math.PI]) {
            g.save();
            g.translate(e.x, e.z);
            g.rotate(e.telegraphAngle + off);
            g.fillStyle = danger;
            g.globalAlpha = 0.5;
            g.fillRect(0, -0.95, 30, 1.9);
            g.globalAlpha = 1;
            g.fillStyle = "#fff3d8";
            g.fillRect(0, -0.25, 30, 0.5);
            g.restore();
          }
        }
        g.globalAlpha = 1;
      }
      g.globalAlpha = 1;
    }
  }

  // ---------------------------------------------------------------- creatures (upright sprites)

  /** pupils that look at the player */
  private eye(x: number, y: number, r: number, lookX: number, lookY: number, angry = false) {
    const g = this.ctx;
    this.blob(x, y, r, r * 1.1, "#ffffff");
    g.fillStyle = INK;
    g.beginPath();
    g.arc(x + lookX * r * 0.38, y + lookY * r * 0.38, r * 0.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.arc(x + lookX * r * 0.38 - r * 0.16, y + lookY * r * 0.38 - r * 0.18, r * 0.15, 0, Math.PI * 2);
    g.fill();
    if (angry) {
      g.beginPath();
      g.moveTo(x - r * 1.05, y - r * 1.25);
      g.lineTo(x + r * 0.9, y - r * 0.85);
      g.lineWidth = r * 0.45;
      g.strokeStyle = INK;
      g.stroke();
      this.ink();
    }
  }

  private drawEnemy(state: ExpeditionState, e: EnemyEntity, age: number) {
    const g = this.ctx;
    const p = state.player;
    const pop = Math.min(1, age / 0.25);
    const spawnScale = pop < 1 ? 0.3 + 0.7 * (1 + 2.70158 * Math.pow(pop - 1, 3) + 1.70158 * Math.pow(pop - 1, 2)) : 1;
    const speed = Math.hypot(e.vx, e.vz);
    const walk = this.t * (9 + speed * 1.2) + e.id * 1.7;
    const step = Math.abs(Math.sin(walk));
    // a hit lightens the bug for an instant instead of painting it solid white, so a bug under
    // constant fire (the boss!) keeps its colours; small bugs flash harder than big ones
    const flash = e.hitFlash > 0.08;
    const flashK = flash ? (e.kind === "matriarch" ? 0.3 : e.radius > 1.1 ? 0.45 : 0.65) : 0;
    const stunned = e.aiState === "STUNNED" || e.aiState === "OVERHEAT";
    const winding = e.aiState === "TELEGRAPH";
    const r = e.radius;
    // face the way it walks; when standing, face the player
    const dirX = Math.abs(e.vx) > 0.3 ? e.vx : p.x - e.x;
    const prev = this.facing.get(e.id) ?? 1;
    const face = Math.abs(dirX) > 0.15 ? (dirX > 0 ? 1 : -1) : prev;
    this.facing.set(e.id, face);
    const lookX = Math.max(-1, Math.min(1, (p.x - e.x) / 4)) * face;
    const lookY = Math.max(-1, Math.min(1, (p.z - e.z) / 4));
    const squashX = 1 + (winding ? 0.14 : 0) + (flash ? 0.12 : 0) - step * 0.05;
    const squashY = 1 - (winding ? 0.12 : 0) - (flash ? 0.1 : 0) + step * 0.06;
    const hop = stunned ? 0 : step * (e.kind === "matriarch" ? 0.05 : 0.14);
    const col = (c: string) => (flashK ? lighten(c, flashK) : c);

    // elite: gold ring on the floor
    if (e.elite) {
      g.strokeStyle = C.gold;
      g.lineWidth = 0.12;
      g.globalAlpha = 0.85;
      g.beginPath();
      g.ellipse(e.x, e.z + r * 0.15, r * 1.25, r * 0.5, 0, this.t * 2, this.t * 2 + Math.PI * 1.6);
      g.stroke();
      g.globalAlpha = 1;
    }

    g.save();
    g.translate(e.x, e.z + r * 0.15 - hop);
    g.scale(1.15 * spawnScale * squashX * face, 1.15 * spawnScale * squashY);
    this.ink(e.kind === "matriarch" ? 0.14 : 0.09);

    if (e.kind === "mite") {
      // round orange bug: little legs, big eyes, tiny fangs
      const legs = Math.sin(walk) * 0.12;
      g.beginPath();
      for (const s of [-1, 1]) {
        g.moveTo(s * r * 0.45, -r * 0.25);
        g.lineTo(s * r * 0.85, -r * 0.05 + legs * s);
        g.moveTo(s * r * 0.4, -r * 0.1);
        g.lineTo(s * r * 0.75, r * 0.05 - legs * s);
      }
      g.stroke();
      this.blob(0, -r * 0.55, r * 0.68, r * 0.6, col(C.mite));
      g.fillStyle = col(C.miteBelly);
      this.oval(0, -r * 0.35, r * 0.4, r * 0.25);
      this.eye(-r * 0.24, -r * 0.72, r * 0.2, lookX, lookY, winding);
      this.eye(r * 0.24, -r * 0.72, r * 0.2, lookX, lookY, winding);
      g.beginPath();
      g.moveTo(-r * 0.12, -r * 0.3);
      g.lineTo(-r * 0.06, -r * 0.18);
      g.moveTo(r * 0.12, -r * 0.3);
      g.lineTo(r * 0.06, -r * 0.18);
      g.stroke();
    } else if (e.kind === "charger") {
      // red beetle with a gold horn and angry brows
      const legs = Math.sin(walk) * 0.1;
      g.beginPath();
      for (const s of [-1, 1]) for (const k of [0, 1, 2]) {
        g.moveTo(s * r * 0.5, -r * (0.2 + k * 0.18));
        g.lineTo(s * r * 0.9, -r * (0.05 + k * 0.2) + legs * (k % 2 ? s : -s));
      }
      g.stroke();
      this.blob(0, -r * 0.6, r * 0.72, r * 0.6, col(C.charger));
      g.beginPath();
      g.moveTo(0, -r * 1.15);
      g.lineTo(0, -r * 0.05);
      g.stroke();
      g.fillStyle = col(C.horn);
      g.beginPath();
      g.moveTo(-r * 0.16, -r * 1.05);
      g.lineTo(0, -r * 1.55);
      g.lineTo(r * 0.16, -r * 1.05);
      g.closePath();
      g.fill();
      g.stroke();
      this.eye(-r * 0.28, -r * 0.7, r * 0.17, lookX, lookY, true);
      this.eye(r * 0.28, -r * 0.7, r * 0.17, lookX, lookY, true);
    } else if (e.kind === "scarab") {
      // chunky blue beetle; its frontal shield is drawn as an arc on the floor
      const legs = Math.sin(walk) * 0.08;
      g.beginPath();
      for (const s of [-1, 1]) for (const k of [0, 1]) {
        g.moveTo(s * r * 0.55, -r * (0.2 + k * 0.25));
        g.lineTo(s * r * 0.95, -r * (0.02 + k * 0.25) + legs * s);
      }
      g.stroke();
      this.blob(0, -r * 0.62, r * 0.8, r * 0.66, col(C.scarab));
      g.fillStyle = col(C.scarabLight);
      this.oval(-r * 0.3, -r * 0.92, r * 0.22, r * 0.12);
      g.beginPath();
      g.moveTo(0, -r * 1.25);
      g.lineTo(0, -r * 0.4);
      g.stroke();
      this.blob(0, -r * 0.22, r * 0.42, r * 0.22, col("#2f4f8f"));
      this.eye(-r * 0.2, -r * 0.24, r * 0.12, lookX, lookY);
      this.eye(r * 0.2, -r * 0.24, r * 0.12, lookX, lookY);
    } else if (e.kind === "spitter") {
      // green slug with a bloated sac and a spout
      const swell = winding ? 1.18 : 1 + Math.sin(this.t * 5 + e.id) * 0.05;
      this.blob(-r * 0.25, -r * 0.62 * swell, r * 0.5 * swell, r * 0.5 * swell, col(C.spitterSac));
      this.blob(r * 0.12, -r * 0.42, r * 0.62, r * 0.42, col(C.spitter));
      g.fillStyle = col(C.spitterDark);
      g.fillRect(r * 0.55, -r * 0.62, r * 0.38, r * 0.24);
      g.strokeRect(r * 0.55, -r * 0.62, r * 0.38, r * 0.24);
      this.eye(r * 0.18, -r * 0.62, r * 0.16, lookX, lookY);
      this.eye(r * 0.46, -r * 0.6, r * 0.13, lookX, lookY);
    } else if (e.kind === "swarmling") {
      // tiny yellow grub with wings that buzz
      const buzz = Math.abs(Math.sin(this.t * 40 + e.id));
      g.fillStyle = "rgba(240,250,255,0.6)";
      g.beginPath();
      g.ellipse(-r * 0.45, -r * 1.05, r * 0.4, r * 0.25 * (0.5 + buzz * 0.5), -0.5, 0, Math.PI * 2);
      g.ellipse(r * 0.45, -r * 1.05, r * 0.4, r * 0.25 * (0.5 + buzz * 0.5), 0.5, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      this.blob(0, -r * 0.6, r * 0.62, r * 0.55, col("#f2c94c"));
      g.strokeStyle = col("#7a5a10");
      g.lineWidth = 0.06;
      g.beginPath();
      g.moveTo(-r * 0.5, -r * 0.45);
      g.lineTo(r * 0.5, -r * 0.45);
      g.stroke();
      this.ink(0.07);
      this.eye(-r * 0.2, -r * 0.72, r * 0.18, lookX, lookY);
      this.eye(r * 0.2, -r * 0.72, r * 0.18, lookX, lookY);
    } else if (e.kind === "brood") {
      // bloated pink mother with egg sacs that pulse before a hatch
      const pulse = 1 + Math.max(0, 1 - (e.hatchTimer ?? 3)) * 0.15;
      for (const [ex, ey] of [[-0.55, -0.35], [0.55, -0.35], [0, -0.15]] as const) this.blob(ex * r, ey * r, r * 0.28 * pulse, r * 0.24 * pulse, col("#f7c6dd"));
      this.blob(0, -r * 0.7, r * 0.72, r * 0.6, col("#c0508a"));
      g.fillStyle = col("#8a2f62");
      this.oval(0, -r * 0.55, r * 0.4, r * 0.22);
      this.eye(-r * 0.22, -r * 0.92, r * 0.15, lookX, lookY);
      this.eye(r * 0.22, -r * 0.92, r * 0.15, lookX, lookY);
    } else if (e.kind === "burrower") {
      if (untargetable(e)) {
        // underground: only a moving dirt mound shows
        g.restore();
        g.fillStyle = "#6b5236";
        this.ink(0.08);
        const wob = Math.sin(this.t * 20 + e.id) * 0.06;
        this.blob(e.x, e.z - 0.05, 0.75 + wob, 0.32, "#6b5236");
        g.fillStyle = "#8a6a46";
        for (let i = 0; i < 3; i++) this.oval(e.x + (i - 1) * 0.35, e.z - 0.2 - (i % 2) * 0.08, 0.1, 0.07);
        return;
      }
      // brown worm-beetle with a drill snout
      this.blob(0, -r * 0.55, r * 0.66, r * 0.55, col("#a87a4f"));
      for (const y of [-0.75, -0.5, -0.3]) {
        g.beginPath();
        g.moveTo(-r * 0.55, y * r);
        g.lineTo(r * 0.55, y * r);
        g.stroke();
      }
      g.fillStyle = col("#d9d2c0");
      g.beginPath();
      g.moveTo(-r * 0.2, -r * 1.0);
      g.lineTo(0, -r * 1.45);
      g.lineTo(r * 0.2, -r * 1.0);
      g.closePath();
      g.fill();
      g.stroke();
      this.eye(-r * 0.2, -r * 0.82, r * 0.14, lookX, lookY, true);
      this.eye(r * 0.2, -r * 0.82, r * 0.14, lookX, lookY, true);
    } else if (e.kind === "sniper") {
      // lanky cyan bug with one big scope eye
      const legs = Math.sin(walk) * 0.1;
      g.beginPath();
      for (const s of [-1, 1]) {
        g.moveTo(s * r * 0.3, -r * 0.3);
        g.lineTo(s * r * 0.55, r * 0.05 + legs * s);
      }
      g.stroke();
      this.blob(0, -r * 0.7, r * 0.5, r * 0.6, col("#5fb0c4"));
      this.blob(0, -r * 0.88, r * 0.3, r * 0.3, "#ffffff");
      g.fillStyle = winding ? this.cb(C.danger) : INK;
      g.beginPath();
      g.arc(lookX * r * 0.1, -r * 0.88 + lookY * r * 0.1, r * 0.15, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = C.gun;
      g.fillRect(r * 0.35, -r * 0.75, r * 0.6, r * 0.14);
      g.strokeRect(r * 0.35, -r * 0.75, r * 0.6, r * 0.14);
    } else {
      // MATRIARCH-08: a big purple spider, eight legs, a row of red eyes, glowing vent
      const legs = Math.sin(walk * 0.7) * 0.08;
      this.ink(0.16);
      g.beginPath();
      for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
        const y0 = -r * (0.35 + k * 0.12);
        g.moveTo(s * r * 0.4, y0);
        g.lineTo(s * r * (0.85 + k * 0.08), y0 - r * 0.35 + (k % 2 ? legs : -legs) * r);
        g.lineTo(s * r * (1.05 + k * 0.1), y0 + r * 0.2);
      }
      g.stroke();
      const hot = e.aiState === "OVERHEAT";
      this.blob(0, -r * 0.95, r * 0.62, r * 0.55, col(C.boss));
      g.fillStyle = col(C.bossDark);
      this.oval(0, -r * 1.05, r * 0.35, r * 0.25);
      g.fillStyle = hot ? "#ffe08a" : col("#5a2a30");
      if (hot) {
        g.shadowColor = C.amber;
        g.shadowBlur = 20;
      }
      this.blob(0, -r * 1.15, r * 0.16, r * 0.14, g.fillStyle as string);
      g.shadowBlur = 0;
      this.blob(0, -r * 0.42, r * 0.48, r * 0.36, col(C.boss));
      g.fillStyle = this.cb(C.bossRed);
      for (const [ex, ey, er] of [[-0.22, -0.48, 0.09], [0.22, -0.48, 0.09], [-0.09, -0.56, 0.06], [0.09, -0.56, 0.06], [-0.34, -0.4, 0.05], [0.34, -0.4, 0.05]] as const) {
        g.beginPath();
        g.arc(ex * r, ey * r, er * r, 0, Math.PI * 2);
        g.fill();
      }
      this.ink(0.1);
      g.beginPath();
      g.moveTo(-r * 0.1, -r * 0.2);
      g.lineTo(-r * 0.05, -r * 0.08);
      g.moveTo(r * 0.1, -r * 0.2);
      g.lineTo(r * 0.05, -r * 0.08);
      g.stroke();
    }
    g.restore();

    // scarab shield: an arc on the floor facing where it guards
    if (e.kind === "scarab" && !stunned && e.shieldHalfAngle > 0) {
      g.strokeStyle = C.frost;
      g.lineWidth = 0.2;
      g.globalAlpha = 0.9;
      g.beginPath();
      g.ellipse(e.x, e.z - r * 0.3, r * 1.3, r * 1.05, 0, e.angle - e.shieldHalfAngle, e.angle + e.shieldHalfAngle);
      g.stroke();
      g.strokeStyle = "#e4eeff";
      g.lineWidth = 0.06;
      g.stroke();
      g.globalAlpha = 1;
    }
    if (e.slowTimer && e.slowTimer > 0) {
      g.fillStyle = "rgba(191,233,255,0.35)";
      this.oval(e.x, e.z - r * 0.6, r * 0.9, r * 0.75);
    }
    if (e.poisonStacks > 0) {
      g.fillStyle = this.cb(C.yeast);
      for (let i = 0; i < Math.min(3, e.poisonStacks); i++) {
        const a = this.t * 3 + i * 2.1 + e.id;
        g.beginPath();
        g.arc(e.x + Math.cos(a) * r * 0.5, e.z - r * (1.2 + ((this.t * 0.8 + i * 0.3) % 0.6)), 0.08, 0, Math.PI * 2);
        g.fill();
      }
    }
    if (e.elite) this.crown(e.x, e.z - r * 1.55 - (e.kind === "charger" ? r * 0.35 : 0));
    if (stunned && e.kind !== "matriarch") {
      g.fillStyle = C.gold;
      for (let i = 0; i < 3; i++) {
        const a = this.t * 5 + (i * Math.PI * 2) / 3;
        g.beginPath();
        g.arc(e.x + Math.cos(a) * r * 0.6, e.z - r * 1.4 + Math.sin(a) * r * 0.18, 0.08, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  private crown(x: number, z: number) {
    const g = this.ctx;
    g.save();
    g.translate(x, z);
    g.fillStyle = C.gold;
    this.ink(0.06);
    g.beginPath();
    g.moveTo(-0.3, 0.12);
    g.lineTo(-0.3, -0.08);
    g.lineTo(-0.15, 0.02);
    g.lineTo(0, -0.18);
    g.lineTo(0.15, 0.02);
    g.lineTo(0.3, -0.08);
    g.lineTo(0.3, 0.12);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  }

  private drawHeroMarker(state: ExpeditionState) {
    const g = this.ctx;
    const p = state.player;
    const crowd = Math.min(1, state.enemies.length / 30);
    const pulse = 0.5 + Math.sin(this.t * 5) * 0.15;
    g.strokeStyle = INK;
    g.lineWidth = 0.22;
    g.beginPath();
    g.ellipse(p.x, p.z + 0.12, 0.95, 0.38, 0, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = `rgba(255,214,90,${0.75 + pulse * 0.25})`;
    g.lineWidth = 0.12;
    g.stroke();
    if (crowd > 0.3) {
      // in a crowd, a soft light behind the fly lifts it off the swarm
      const glow = g.createRadialGradient(p.x, p.z - 0.6, 0.2, p.x, p.z - 0.6, 1.8);
      glow.addColorStop(0, `rgba(255,236,170,${0.35 * crowd})`);
      glow.addColorStop(1, "rgba(255,236,170,0)");
      g.fillStyle = glow;
      this.oval(p.x, p.z - 0.6, 1.8, 1.8);
    }
  }

  /** The hero: a chubby fruit fly — tan striped body, huge red eyes, buzzing wings. */
  private drawHero(state: ExpeditionState) {
    const g = this.ctx;
    const p = state.player;
    const moving = Math.hypot(p.vx, p.vz) > 0.5;
    const dashing = p.dashTimer > 0;
    const hurt = p.hitFlash > 0.02;
    const blink = p.invulnTimer > 0 && !dashing && Math.floor(this.t * 18) % 2 === 0;
    const hover = Math.sin(this.t * 7) * 0.05 + (moving ? Math.abs(Math.sin(this.t * 13)) * 0.08 : 0);
    const face = this.playerFacing;
    const col = (c: string) => (hurt ? "#ffffff" : c);

    if (p.overclockTimer > 0) {
      g.fillStyle = `rgba(242,182,75,${0.16 + Math.sin(this.t * 14) * 0.06})`;
      this.oval(p.x, p.z - LIFT, 1.5, 1.3);
    }
    if (p.shield > 0) {
      g.strokeStyle = C.frost;
      g.globalAlpha = Math.min(0.6, 0.15 + (p.shield / Math.max(1, p.maxShield)) * 0.45);
      g.lineWidth = 0.07;
      g.beginPath();
      g.ellipse(p.x, p.z - LIFT, 1.15, 1.05, 0, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
    }
    // dash streaks
    if (dashing) {
      g.strokeStyle = "rgba(255,255,255,0.6)";
      g.lineWidth = 0.08;
      for (let i = -1; i <= 1; i++) {
        g.beginPath();
        g.moveTo(p.x - p.dashDirX * 0.6, p.z - LIFT + i * 0.3 - p.dashDirZ * 0.6);
        g.lineTo(p.x - p.dashDirX * 2.2, p.z - LIFT + i * 0.3 - p.dashDirZ * 2.2);
        g.stroke();
      }
    }

    g.save();
    if (blink) g.globalAlpha = 0.4;
    g.translate(p.x, p.z + 0.1 - hover);
    const sx = (dashing ? 1.15 : 1) * (hurt ? 1.1 : 1);
    const sy = (dashing ? 0.88 : 1) * (hurt ? 0.9 : 1);
    g.scale(sx * face * 1.25, sy * 1.25);
    this.ink(0.085);

    // wings behind the body (fast flap = squashed ellipses)
    const flap = 0.55 + Math.abs(Math.sin(p.wingPhase)) * 0.45;
    g.fillStyle = C.wing;
    for (const s of [-1, 1]) {
      g.save();
      g.translate(s * 0.28, -1.0);
      g.rotate(s * (0.55 + (1 - flap) * 0.4));
      g.scale(1, flap);
      g.beginPath();
      g.ellipse(s * 0.32, -0.12, 0.5, 0.26, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.restore();
    }
    // legs
    const legSwing = moving ? Math.sin(this.t * 16) * 0.08 : 0;
    g.beginPath();
    for (const s of [-1, 1]) {
      g.moveTo(s * 0.22, -0.25);
      g.lineTo(s * 0.34, 0.0 + legSwing * s);
      g.moveTo(s * 0.32, -0.38);
      g.lineTo(s * 0.52, -0.12 - legSwing * s);
    }
    g.stroke();
    // body: round, tan, with dark stripes on the lower half
    this.blob(0, -0.6, 0.48, 0.46, col(C.fly));
    g.save();
    g.beginPath();
    g.ellipse(0, -0.6, 0.48, 0.46, 0, 0, Math.PI * 2);
    g.clip();
    g.strokeStyle = col(C.flyStripe);
    g.lineWidth = 0.09;
    for (const y of [-0.42, -0.28]) {
      g.beginPath();
      g.moveTo(-0.5, y);
      g.quadraticCurveTo(0, y + 0.08, 0.5, y);
      g.stroke();
    }
    g.restore();
    this.ink(0.085);
    g.beginPath();
    g.ellipse(0, -0.6, 0.48, 0.46, 0, 0, Math.PI * 2);
    g.stroke();
    // amber NAND core on the chest
    g.fillStyle = C.amber;
    if (p.overclockTimer > 0) {
      g.shadowColor = C.amber;
      g.shadowBlur = 14;
    }
    this.blob(0, -0.62, 0.1, 0.1, C.amber);
    g.shadowBlur = 0;
    // antennae
    g.beginPath();
    g.moveTo(-0.1, -1.18);
    g.quadraticCurveTo(-0.18, -1.42, -0.3, -1.45);
    g.moveTo(0.1, -1.18);
    g.quadraticCurveTo(0.18, -1.42, 0.3, -1.45);
    g.stroke();
    // head + the huge red compound eyes that make it a fruit fly
    this.blob(0, -1.05, 0.3, 0.24, col("#5a4636"));
    for (const s of [-1, 1]) {
      this.blob(s * 0.24 + 0.04, -1.08, 0.2, 0.23, col(this.cb(C.flyEye)));
      g.fillStyle = "rgba(255,255,255,0.9)";
      this.oval(s * 0.24 + 0.0, -1.16, 0.06, 0.05);
    }
    g.restore();
  }

  private guns(state: ExpeditionState) {
    return state.chassis.filter((pl) => {
      const def = PART_CATALOG[pl.partId];
      return def && def.category === "weapon" && !def.stats.orbitSaw;
    });
  }

  /** Brotato's signature: guns float at fixed spots around the hero, each aiming on its own. */
  private drawWeapons(state: ExpeditionState) {
    const g = this.ctx;
    const p = state.player;
    const guns = this.guns(state);
    guns.forEach((pl, i) => {
      const def = PART_CATALOG[pl.partId];
      const m = weaponMount(i, guns.length);
      const ang = p.weaponAim?.[pl.uid] ?? p.aimAngle;
      const wx = p.x + m.x;
      const wz = p.z + m.z - LIFT + Math.sin(this.t * 5 + i) * 0.04;
      const kick = (this.recoil.get(pl.uid) ?? 0) * 0.18;
      g.save();
      g.translate(wx, wz);
      g.rotate(ang);
      if (Math.cos(ang) < 0) g.scale(1, -1); // keep guns upright when aiming left
      g.translate(-kick, 0);
      g.scale(1.5, 1.5);
      const tier = weaponTier(pl);
      // tier rim (grey / blue / purple / red) under the gun
      if (tier > 1) {
        g.fillStyle = TIER_COLOR[tier];
        g.globalAlpha = 0.55;
        this.oval(0, 0, 0.34, 0.2);
        g.globalAlpha = 1;
      }
      this.ink(0.06);
      if (def.melee) {
        if (def.id === "wing_blade") {
          g.fillStyle = "#e8edf0";
          g.beginPath();
          g.moveTo(-0.15, 0.05);
          g.quadraticCurveTo(0.35, -0.3, 0.75, -0.05);
          g.quadraticCurveTo(0.35, 0.02, -0.15, 0.12);
          g.closePath();
          g.fill();
          g.stroke();
        } else if (def.id === "foreleg_claw") {
          g.fillStyle = "#c9a46a";
          g.beginPath();
          g.moveTo(-0.15, -0.06);
          g.lineTo(0.45, -0.16);
          g.lineTo(0.3, 0);
          g.lineTo(0.45, 0.16);
          g.lineTo(-0.15, 0.06);
          g.closePath();
          g.fill();
          g.stroke();
        } else if (def.id === "ovipositor_drill") {
          g.fillStyle = "#d9d2c0";
          g.beginPath();
          g.moveTo(-0.1, -0.14);
          g.lineTo(0.8, 0);
          g.lineTo(-0.1, 0.14);
          g.closePath();
          g.fill();
          g.stroke();
        } else {
          g.fillStyle = "#e8edf0";
          g.fillRect(-0.2, -0.04, 0.85, 0.08);
          g.strokeRect(-0.2, -0.04, 0.85, 0.08);
          g.beginPath();
          g.moveTo(0.65, -0.1);
          g.lineTo(0.9, 0);
          g.lineTo(0.65, 0.1);
          g.closePath();
          g.fill();
          g.stroke();
        }
      } else if (def.builds) {
        // a little seed pod that plants / launches what it builds
        this.blob(0, 0, 0.2, 0.17, def.builds === "turret" ? "#e6c27a" : def.builds === "mine" ? "#f7ecd0" : "#c9d6e8");
        g.fillStyle = INK;
        this.oval(0.08, -0.03, 0.04, 0.04);
      } else if (def.id === "gfp_beam") {
        g.fillStyle = C.gun;
        g.fillRect(-0.18, -0.1, 0.34, 0.2);
        g.strokeRect(-0.18, -0.1, 0.34, 0.2);
        this.blob(0.3, 0, 0.13, 0.13, "#7dff9a");
      } else if (def.meshKind === "arc_coil") {
        this.blob(0, 0, 0.2, 0.15, C.gun);
        for (const x of [0.16, 0.28, 0.4]) this.blob(x, 0, 0.05, 0.12, "#c9d6e8");
        this.blob(0.5, 0, 0.1, 0.1, C.frost);
      } else if (def.meshKind === "acid_mortar") {
        this.blob(-0.05, 0.02, 0.2, 0.17, this.cb(C.yeast));
        g.fillStyle = C.gun;
        g.fillRect(0.08, -0.09, 0.36, 0.18);
        g.strokeRect(0.08, -0.09, 0.36, 0.18);
      } else {
        g.fillStyle = C.gun;
        g.beginPath();
        g.roundRect(-0.22, -0.1, 0.38, 0.2, 0.05);
        g.fill();
        g.stroke();
        g.fillStyle = C.gun;
        g.fillRect(-0.16, 0.06, 0.1, 0.14);
        g.strokeRect(-0.16, 0.06, 0.1, 0.14);
        g.fillStyle = C.brass;
        if (def.id === "spore_shotgun") {
          g.fillStyle = "#7ac25a";
          g.fillRect(0.12, -0.1, 0.34, 0.2);
          g.strokeRect(0.12, -0.1, 0.34, 0.2);
        } else if (def.id === "sniper_needle") {
          g.fillRect(0.12, -0.04, 0.78, 0.08);
          g.strokeRect(0.12, -0.04, 0.78, 0.08);
          this.blob(0.05, -0.16, 0.1, 0.06, "#bfe9ff");
        } else if (def.id === "twin_stinger") {
          g.fillRect(0.12, -0.09, 0.42, 0.07);
          g.strokeRect(0.12, -0.09, 0.42, 0.07);
          g.fillRect(0.12, 0.02, 0.42, 0.07);
          g.strokeRect(0.12, 0.02, 0.42, 0.07);
        } else {
          g.fillRect(0.12, -0.05, 0.46, 0.1);
          g.strokeRect(0.12, -0.05, 0.46, 0.1);
        }
        if (kick > 0.05) {
          g.fillStyle = "#fff4d6";
          this.blob(0.68, 0, 0.12 * kick * 6, 0.08 * kick * 6, "#fff4d6");
        }
      }
      g.restore();
    });
  }

  /** yeast turrets, egg mines, drone flies */
  private drawStructures(state: ExpeditionState) {
    const g = this.ctx;
    for (const st of state.structures) {
      this.ink(0.07);
      if (st.kind === "mine") {
        g.fillStyle = "rgba(10,6,14,0.3)";
        this.oval(st.x, st.z + 0.05, 0.32, 0.12);
        this.blob(st.x, st.z - 0.2, 0.26, 0.32, "#f7ecd0");
        const armed = st.timer <= 0;
        g.fillStyle = armed && Math.floor(this.t * 4 + st.id) % 2 === 0 ? this.cb(C.danger) : "#b89a6a";
        this.oval(st.x, st.z - 0.25, 0.08, 0.08);
      } else if (st.kind === "turret") {
        g.fillStyle = "rgba(10,6,14,0.3)";
        this.oval(st.x, st.z + 0.1, 0.6, 0.22);
        this.blob(st.x, st.z - 0.25, 0.55, 0.36, "#d9b66a");
        this.blob(st.x, st.z - 0.6, 0.38, 0.32, "#e6c27a");
        g.save();
        g.translate(st.x, st.z - 0.6);
        g.rotate(st.angle);
        g.fillStyle = C.gun;
        g.fillRect(0.1, -0.08, 0.55, 0.16);
        g.strokeRect(0.1, -0.08, 0.55, 0.16);
        g.restore();
        g.fillStyle = INK;
        this.oval(st.x - 0.1, st.z - 0.66, 0.05, 0.06);
        this.oval(st.x + 0.1, st.z - 0.66, 0.05, 0.06);
      } else {
        // a tiny mechanical fly
        const bob = Math.sin(this.t * 9 + st.id) * 0.06;
        g.fillStyle = "rgba(10,6,14,0.25)";
        this.oval(st.x, st.z + 0.1, 0.3, 0.1);
        g.fillStyle = "rgba(222,246,255,0.6)";
        const flap = 0.5 + Math.abs(Math.sin(this.t * 40 + st.id)) * 0.5;
        g.beginPath();
        g.ellipse(st.x - 0.22, st.z - 1.05 + bob, 0.22, 0.12 * flap, -0.4, 0, Math.PI * 2);
        g.ellipse(st.x + 0.22, st.z - 1.05 + bob, 0.22, 0.12 * flap, 0.4, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        this.blob(st.x, st.z - 0.9 + bob, 0.2, 0.18, "#c9d6e8");
        this.blob(st.x, st.z - 0.98 + bob, 0.1, 0.08, this.cb(C.flyEye));
      }
    }
  }

  private drawSaws(state: ExpeditionState) {
    const g = this.ctx;
    const p = state.player;
    const n = state.chassis.filter((pl) => PART_CATALOG[pl.partId]?.stats.orbitSaw).length;
    for (let i = 0; i < n; i++) {
      const a = p.sawAngle + (i * Math.PI * 2) / n;
      const x = p.x + Math.cos(a) * 2.65;
      const z = p.z + Math.sin(a) * 2.65 - LIFT * 0.5;
      g.save();
      g.translate(x, z);
      g.rotate(this.t * 22);
      g.fillStyle = "#e8edf0";
      this.ink(0.07);
      g.beginPath();
      for (let k = 0; k < 16; k++) {
        const rr = k % 2 === 0 ? 0.55 : 0.4;
        const aa = (k / 16) * Math.PI * 2;
        if (k === 0) g.moveTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
        else g.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
      }
      g.closePath();
      g.fill();
      g.stroke();
      this.blob(0, 0, 0.14, 0.14, C.brass);
      g.restore();
    }
  }

  private drawArcs(state: ExpeditionState) {
    const g = this.ctx;
    for (const arc of state.arcs) {
      g.globalAlpha = Math.min(1, arc.life * 6);
      for (const [w, col] of [[0.26, arc.color], [0.08, "#ffffff"]] as const) {
        g.strokeStyle = col;
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(arc.x1, arc.z1 - LIFT);
        for (let i = 1; i < 6; i++) {
          const t = i / 6;
          g.lineTo(arc.x1 + (arc.x2 - arc.x1) * t + (Math.random() - 0.5) * 0.5, arc.z1 + (arc.z2 - arc.z1) * t - LIFT + (Math.random() - 0.5) * 0.5);
        }
        g.lineTo(arc.x2, arc.z2 - LIFT);
        g.stroke();
      }
      g.globalAlpha = 1;
    }
  }

  private drawProjectiles(state: ExpeditionState) {
    for (const b of state.projectiles) this.drawShot(b);
  }

  private drawShot(b: ProjectileEntity) {
    const g = this.ctx;
    const ang = Math.atan2(b.vz, b.vx);
    if (!b.fromPlayer) {
      // enemy orb: pink core in a red rim, big and unmistakable
      // drawn a bit smaller than the hitbox: errs in the player's favour and keeps swarms readable
      const pulse = 0.8 + Math.sin(this.t * 20 + b.id) * 0.06;
      g.fillStyle = "rgba(255,77,88,0.22)";
      this.oval(b.x, b.z - LIFT, b.radius * 1.6 * pulse, b.radius * 1.6 * pulse);
      this.ink(0.09);
      g.strokeStyle = this.cb(C.danger);
      this.blob(b.x, b.z - LIFT, b.radius * pulse, b.radius * pulse, "#ffd6dc");
      return;
    }
    g.save();
    const arcLift = b.kind === "acid_lob" ? (b.y - 1.2) * 0.7 : 0;
    g.translate(b.x, b.z - LIFT - arcLift);
    g.rotate(ang);
    if (b.kind === "acid_lob") {
      this.ink(0.07);
      this.blob(0, 0, 0.3, 0.26, this.cb(C.yeast));
    } else if (b.kind === "homing" || b.kind === "arc_bolt") {
      this.ink(0.06);
      this.blob(0, 0, 0.34, 0.13, C.frost);
    } else {
      g.fillStyle = b.crit ? C.gold : "#fff4d6";
      g.strokeStyle = b.crit ? "#b8720c" : "#a8803a";
      g.lineWidth = 0.05;
      g.beginPath();
      g.ellipse(0, 0, 0.36, 0.1, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    g.restore();
  }

  private drawParticles() {
    const g = this.ctx;
    for (const q of this.particles) {
      const k = q.life / q.max;
      if (q.kind === "spark") {
        g.strokeStyle = q.color;
        g.globalAlpha = k;
        g.lineWidth = q.size;
        g.beginPath();
        g.moveTo(q.x, q.z);
        g.lineTo(q.x - q.vx * 0.04, q.z - q.vz * 0.04);
        g.stroke();
      } else if (q.kind === "ring") {
        g.strokeStyle = q.color;
        g.globalAlpha = k * 0.9;
        g.lineWidth = 0.12 * k + 0.03;
        const rr = Math.max(0.05, q.size * (1 - k * k) + 0.2);
        g.beginPath();
        g.ellipse(q.x, q.z, rr, rr * 0.8, 0, 0, Math.PI * 2);
        g.stroke();
      } else if (q.kind === "puff") {
        g.fillStyle = q.color;
        g.globalAlpha = 0.5 * k;
        const s = q.size * (k > 0.7 ? (1 - k) / 0.3 : 1);
        this.oval(q.x, q.z, s, s);
      } else if (q.kind === "slash" || q.kind === "thrust") {
        // the melee arc: a bright crescent that sweeps out and fades
        g.save();
        g.translate(q.x, q.z - LIFT);
        g.rotate(q.rot ?? 0);
        g.globalAlpha = k;
        if (q.kind === "slash") {
          const sweep = 1 - k;
          g.strokeStyle = "rgba(255,255,255,0.9)";
          g.lineWidth = 0.35 * k + 0.08;
          g.beginPath();
          g.arc(0, 0, q.size * 0.85, -1.0 + sweep * 0.3, 1.0 - sweep * 0.3);
          g.stroke();
          g.strokeStyle = "rgba(255,230,160,0.6)";
          g.lineWidth = 0.12;
          g.beginPath();
          g.arc(0, 0, q.size * 0.6, -0.8, 0.8);
          g.stroke();
        } else {
          g.fillStyle = "rgba(255,255,255,0.85)";
          g.beginPath();
          g.moveTo(0.4, -0.18);
          g.lineTo(q.size * (1.15 - k * 0.15), 0);
          g.lineTo(0.4, 0.18);
          g.closePath();
          g.fill();
        }
        g.restore();
      } else if (q.kind === "shard") {
        g.save();
        g.globalAlpha = Math.min(1, k * 2);
        g.translate(q.x, q.z);
        g.rotate(q.rot ?? 0);
        g.fillStyle = q.color;
        this.ink(0.04);
        g.beginPath();
        g.moveTo(-q.size, -q.size * 0.6);
        g.lineTo(q.size, 0);
        g.lineTo(-q.size * 0.4, q.size * 0.7);
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
      }
    }
    g.globalAlpha = 1;
  }

  private drawReticle(x: number, z: number) {
    const g = this.ctx;
    g.strokeStyle = C.amber;
    g.lineWidth = 0.07;
    g.globalAlpha = 0.9;
    g.beginPath();
    g.arc(x, z, 0.38, 0, Math.PI * 2);
    g.moveTo(x - 0.6, z);
    g.lineTo(x - 0.22, z);
    g.moveTo(x + 0.22, z);
    g.lineTo(x + 0.6, z);
    g.moveTo(x, z - 0.6);
    g.lineTo(x, z - 0.22);
    g.moveTo(x, z + 0.22);
    g.lineTo(x, z + 0.6);
    g.stroke();
    g.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- screen-space overlays

  private toScreen(x: number, z: number, ox: number, oz: number) {
    return { sx: x * this.S + ox, sy: z * this.S + oz };
  }

  private drawHpBars(state: ExpeditionState, ox: number, oz: number) {
    const g = this.ctx;
    for (const e of state.enemies) {
      // like Brotato: no bars on the rank and file, only on elites worth tracking
      if (e.kind === "matriarch" || !e.elite || e.hp >= e.maxHp) continue;
      const { sx, sy } = this.toScreen(e.x, e.z - e.radius * 1.9, ox, oz);
      const w = Math.max(28, e.radius * this.S * 1.3);
      const f = Math.max(0, e.hp / e.maxHp);
      g.fillStyle = INK;
      g.fillRect(sx - w / 2 - 2, sy - 4, w + 4, 8);
      g.fillStyle = C.gold;
      g.fillRect(sx - w / 2, sy - 2, w * f, 4);
    }
  }

  private drawTexts(ox: number, oz: number) {
    const g = this.ctx;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    for (const q of this.particles) {
      if (q.kind !== "text" || !q.text) continue;
      const age = q.max - q.life;
      const punch = age < 0.07 ? 0.6 + (age / 0.07) * 0.7 : 1 + Math.max(0, 0.3 - (age - 0.07) * 3);
      const size = (q.big ? 24 : 16) * punch;
      const { sx, sy } = this.toScreen(q.x, q.z, ox, oz);
      g.globalAlpha = q.life / q.max < 0.4 ? q.life / q.max / 0.4 : 1;
      g.font = `900 ${size}px system-ui, sans-serif`;
      g.lineWidth = q.big ? 6 : 4.5;
      g.strokeStyle = INK;
      g.strokeText(q.text, sx, sy);
      g.fillStyle = q.color;
      g.fillText(q.text, sx, sy);
    }
    g.globalAlpha = 1;
  }

  /** While a NAND brain flies: its current decision floats over the fly. */
  private drawPilotTag(state: ExpeditionState, ox: number, oz: number) {
    const pl = state.pilot;
    if (!pl || !pl.flying || state.phase !== "COMBAT") return;
    const g = this.ctx;
    const b = pl.out & 3;
    const gf = ((pl.out >> 2) & 1) === 1;
    const zh = this.lang === "zh";
    const names = zh ? ["觅食", "逃离", "追猎", "驻守"] : ["FORAGE", "EVADE", "HUNT", "HOLD"];
    const cols = ["#a3e36a", "#f0454f", "#f2b64b", "#86a7d6"];
    const { sx, sy } = this.toScreen(state.player.x, state.player.z + 1.55, ox, oz);
    const text = `NAND · ${names[b]}${gf ? (zh ? " · 逃逸!" : " · ESCAPE!") : ""}`;
    g.font = "800 12px system-ui, sans-serif";
    const w = g.measureText(text).width + 16;
    g.fillStyle = "rgba(23,19,28,0.82)";
    g.strokeStyle = cols[b];
    g.lineWidth = 1.5;
    g.beginPath();
    g.roundRect(sx - w / 2, sy - 10, w, 20, 6);
    g.fill();
    g.stroke();
    g.fillStyle = cols[b];
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, sx, sy + 1);
  }

  private drawChipLabel(state: ExpeditionState, ox: number, oz: number) {
    if (!this.chipLabel) return;
    const g = this.ctx;
    const k = this.chipLabel.life / 1.1;
    const { sx, sy } = this.toScreen(state.player.x, state.player.z - 2.4 - (1 - k) * 0.6, ox, oz);
    g.globalAlpha = k < 0.3 ? k / 0.3 : 1;
    g.font = "800 14px system-ui, sans-serif";
    const text = `NAND · ${this.chipLabel.text}`;
    const w = g.measureText(text).width + 22;
    g.fillStyle = "rgba(23,19,28,0.92)";
    g.strokeStyle = C.amber;
    g.lineWidth = 2;
    g.beginPath();
    g.roundRect(sx - w / 2, sy - 13, w, 26, 8);
    g.fill();
    g.stroke();
    g.fillStyle = "#ffe2a0";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, sx, sy + 1);
    g.globalAlpha = 1;
  }
}
