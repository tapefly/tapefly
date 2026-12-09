"use client";

import { ITEM_CATALOG, PART_CATALOG, STAT_KEYS } from "@/sim/expedition/catalog";
import type { StatKey } from "@/sim/expedition/types";

/*
 * Small Brotato-style icons, drawn in SVG: a rounded tile in the tier colour
 * with a chunky outlined glyph. Items pick a glyph from their effect (or their
 * biggest stat); weapons and stats have their own.
 */

const INK = "#1a1220";
const TIER_BG = ["#3a3644", "#3a3644", "#22406a", "#43286a", "#6a2430"];
const TIER_EDGE = ["#9aa5ad", "#9aa5ad", "#4f9df0", "#b06cf0", "#ff5a5a"];

type Glyph = { d?: string; fill: string; circles?: [number, number, number][]; extra?: string; circleFill?: string };

const G: Record<string, Glyph> = {
  heart: { d: "M12 20 L4.5 12.5 A4 4 0 0 1 12 7 A4 4 0 0 1 19.5 12.5 Z", fill: "#ff5a6a" },
  plus: { d: "M10 5h4v5h5v4h-5v5h-4v-5H5v-4h5z", fill: "#8fe36a" },
  drop: { d: "M12 4 C16 10 18 13 18 15.5 A6 6 0 0 1 6 15.5 C6 13 8 10 12 4Z", fill: "#e0384a" },
  burst: { d: "M12 3l2.2 5.2 5.6-1.6-3 5 4.2 3.6-5.6.6.3 5.6-3.7-4.2-3.7 4.2.3-5.6-5.6-.6 4.2-3.6-3-5 5.6 1.6z", fill: "#ffb347" },
  blade: { d: "M5 19 C9 13 13 8 19 4 C17 10 13 15 7 20 Z", fill: "#e8edf0", extra: "M5 19 l-1.5 1.5" },
  needle: { d: "M3 19 L14 8 L13 5 L21 3 L19 11 L16 10 L5 21 Z", fill: "#f2b64b" },
  bolt: { d: "M13 3 L6 13 h5 l-2 8 L18 10 h-5 l2-7z", fill: "#86d6ff" },
  gear: { d: "M10.5 3h3l.5 2.3 2 .9 2-1.3 2.1 2.1-1.3 2 .9 2 2.3.5v3l-2.3.5-.9 2 1.3 2-2.1 2.1-2-1.3-2 .9-.5 2.3h-3l-.5-2.3-2-.9-2 1.3-2.1-2.1 1.3-2-.9-2L3 13.5v-3l2.3-.5.9-2-1.3-2 2.1-2.1 2 1.3 2-.9z", fill: "#c9d6e8", circles: [[12, 12, 3]] },
  chevrons: { d: "M5 6l6 6-6 6V6zm7 0l6 6-6 6V6z", fill: "#ffd15a" },
  target: { fill: "#ff6b6b", circles: [[12, 12, 7.5], [12, 12, 4.5], [12, 12, 1.6]] },
  antenna: { d: "M8 20 C8 12 6 8 3 5 M16 20 C16 12 18 8 21 5", fill: "none" },
  shield: { d: "M12 3 L19 6 V11 C19 16 16 19 12 21 C8 19 5 16 5 11 V6 Z", fill: "#86a7d6" },
  wing: { d: "M4 16 C6 8 13 4 20 5 C18 11 12 16 4 16 Z", fill: "rgba(222,246,255,.9)" },
  speed: { d: "M8 6h10l-4 6h5L9 21l3-7H7z", fill: "#a3e36a" },
  clover: { fill: "#7ee05a", circles: [[9, 9, 3.6], [15, 9, 3.6], [9, 15, 3.6], [15, 15, 3.6]] },
  cube: { d: "M12 3l8 4.5v9L12 21l-8-4.5v-9z", fill: "#c6f29a", extra: "M4 7.5l8 4.5 8-4.5M12 12v9" },
  chip: { d: "M7 7h10v10H7z", fill: "#f2b64b", extra: "M9 4v3M12 4v3M15 4v3M9 17v3M12 17v3M15 17v3M4 9h3M4 12h3M4 15h3M17 9h3M17 12h3M17 15h3" },
  magnet: { d: "M6 4h4v8a2 2 0 0 0 4 0V4h4v8a6 6 0 0 1-12 0z", fill: "#ff6b6b", extra: "M6 7h4M14 7h4" },
  turret: { circleFill: "#e6c27a", d: "M6 20h12l-2-6H8z", fill: "#e6c27a", circles: [[12, 11, 4]], extra: "M12 11 L19 6" },
  egg: { d: "M12 3 C17 3 19 10 19 14 A7 7 0 0 1 5 14 C5 10 7 3 12 3Z", fill: "#f7ecd0", circles: [[12, 14, 1.6]] },
  fly: { circleFill: "#e3303e", d: "M12 9 a3 4 0 1 1 0 8 a3 4 0 1 1 0-8z", fill: "#e9c27a", circles: [[9.5, 8, 2], [14.5, 8, 2]], extra: "M9 13 C5 10 3 12 4 15 M15 13 C19 10 21 12 20 15" },
  jar: { d: "M7 7h10v12a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z", fill: "#c6f29a", extra: "M6 5h12v2H6z" },
  hex: { d: "M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z", fill: "#f2b64b", extra: "M12 8l3.5 2v4L12 16l-3.5-2v-4z" },
  spikes: { d: "M12 3l2 5 5-2-2 5 5 1-5 2 2 5-5-2-2 5-2-5-5 2 2-5-5-2 5-1-2-5 5 2z", fill: "#86a7d6" },
  bubbles: { fill: "#a3e36a", circles: [[8, 15, 3.5], [15, 10, 4], [16, 17, 2.4], [9, 7, 2]] },
  flame: { d: "M12 3 C15 8 18 10 18 15 A6 6 0 0 1 6 15 C6 11 9 10 9 6 C11 8 11 10 12 11 C13 8 12 5 12 3Z", fill: "#ff8a3d" },
  snow: { d: "M11 3h2v18h-2zM3 11h18v2H3zM5.6 4.2l14.2 14.2-1.4 1.4L4.2 5.6zM18.4 4.2l1.4 1.4L5.6 19.8l-1.4-1.4z", fill: "#bfe9ff" },
  battery: { d: "M5 8h12v10H5z", fill: "#86a7d6", extra: "M17 11h2v4h-2M8 13h6M11 10v6" },
  crown: { d: "M4 18V8l4 4 4-7 4 7 4-4v10z", fill: "#ffd15a" },
  cocoon: { d: "M12 3 C17 5 18 11 18 13 C18 18 15 21 12 21 C9 21 6 18 6 13 C6 11 7 5 12 3Z", fill: "#e8e0c8", extra: "M7 9l10 3M7 13l10 3M8 17l8 2" },
  split: { d: "M11 21V12L6 5h3l3 4 3-4h3l-5 7v9z", fill: "#f2b64b" },
  shotgun: { fill: "#7ac25a", circles: [[7, 8, 2.4], [12, 12, 2.4], [7, 16, 2.4], [17, 8, 2.4], [17, 16, 2.4]] },
  sniper: { circleFill: "#bfe9ff", d: "M3 13h18v2H3z", fill: "#bfe9ff", circles: [[9, 9, 2.6]] },
  saw: { d: "M12 3l2 3 3-1 0 3 3 1-2 3 2 3-3 1 0 3-3-1-2 3-2-3-3 1 0-3-3-1 2-3-2-3 3-1 0-3 3 1z", fill: "#e8edf0", circles: [[12, 12, 2.4]] },
  flask: { d: "M10 3h4v6l5 9a2 2 0 0 1-2 3H7a2 2 0 0 1-2-3l5-9z", fill: "#a3e36a" },
  claw: { d: "M4 18 C6 10 10 5 16 4 C14 7 13 9 13 11 C16 9 19 9 21 11 C17 12 14 15 12 20 Z", fill: "#c9a46a" },
  spear: { d: "M3 21 L17 7 L15 5 L21 3 L19 9 L17 7", fill: "#e8edf0" },
  drill: { d: "M4 20 L8 12 L20 4 L12 16 Z", fill: "#d9d2c0", extra: "M7 14l3 3M9 11l4 4M12 9l3 3" },
  beam: { circleFill: "#7dff9a", d: "M3 10h18v4H3z", fill: "#7dff9a", circles: [[5, 12, 3]] },
  twin: { d: "M3 17L16 4l2 2L5 19zM8 20L19 9l2 2L10 22z", fill: "#f2b64b" },
};

const STAT_GLYPH: Record<StatKey, string> = {
  maxHp: "heart", regen: "plus", lifesteal: "drop", damage: "burst", melee: "blade", ranged: "needle", elemental: "bolt",
  engineering: "gear", attackSpeed: "chevrons", crit: "target", range: "antenna", armor: "shield", dodge: "wing", speed: "speed",
  luck: "clover", harvest: "cube", logic: "chip", pickup: "magnet",
};
const EFFECT_GLYPH: Record<string, string> = {
  spore_bomb: "burst", nest_beacon: "turret", egg_layer: "egg", sugar_hoard: "jar", interest: "hex", thorns: "spikes", static: "bolt",
  acid_aura: "bubbles", drone: "fly", frenzy: "flame", lucky_crit: "clover", frost: "snow", venom: "drop", berserk: "flame",
  battery: "battery", afterburner: "flame", bounty: "crown", cocoon: "cocoon", hive_mind: "hex", split: "split", acid_corpse: "bubbles",
};
const WEAPON_GLYPH: Record<string, string> = {
  needle_stinger: "needle", twin_stinger: "twin", spore_shotgun: "shotgun", sniper_needle: "sniper", saw_wing: "saw", arc_coil: "bolt",
  acid_mortar: "flask", wing_blade: "blade", foreleg_claw: "claw", proboscis_spear: "spear", ovipositor_drill: "drill", yeast_turret: "turret",
  egg_mine: "egg", drone_fly: "fly", gfp_beam: "beam",
};

function Tile({ glyph, tier, size, title }: { glyph: string; tier: number; size: number; title?: string }) {
  const g = G[glyph] ?? G.cube;
  return (
    <svg className="run-icon" width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={title}>
      {title && <title>{title}</title>}
      <rect x="0.75" y="0.75" width="22.5" height="22.5" rx="5" fill={TIER_BG[tier] ?? TIER_BG[1]} stroke={TIER_EDGE[tier] ?? TIER_EDGE[1]} strokeWidth="1.5" />
      <g transform="translate(2.4 2.4) scale(0.8)" stroke={INK} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
        {g.d && <path d={g.d} fill={g.fill} />}
        {g.circles?.map(([cx, cy, r], i) => <circle key={i} cx={cx} cy={cy} r={r} fill={g.circleFill ?? (g.d ? INK : g.fill)} />)}
        {g.extra && <path d={g.extra} fill="none" />}
        {g.fill === "none" && g.d && <path d={g.d} fill="none" stroke="#bfe9ff" strokeWidth="2" />}
      </g>
    </svg>
  );
}

export function ItemIcon({ id, size = 34 }: { id: string; size?: number }) {
  const d = ITEM_CATALOG[id];
  if (!d) return null;
  let glyph = d.effect ? EFFECT_GLYPH[d.effect] : undefined;
  if (!glyph) {
    // the item's biggest positive stat picks the picture
    let best: StatKey = "maxHp";
    let bv = -Infinity;
    for (const k of STAT_KEYS) {
      const v = d.mods[k] ?? 0;
      if (v > bv) {
        bv = v;
        best = k;
      }
    }
    glyph = STAT_GLYPH[best];
  }
  return <Tile glyph={glyph} tier={d.tier} size={size} title={d.nameEn} />;
}

export function WeaponIcon({ id, tier = 1, size = 34 }: { id: string; tier?: number; size?: number }) {
  const d = PART_CATALOG[id];
  return <Tile glyph={WEAPON_GLYPH[id] ?? "needle"} tier={tier} size={size} title={d?.nameEn} />;
}

export function StatIcon({ stat, tier = 1, size = 34 }: { stat: StatKey; tier?: number; size?: number }) {
  return <Tile glyph={STAT_GLYPH[stat]} tier={tier} size={size} title={stat} />;
}

export function ChipIcon({ size = 34 }: { size?: number }) {
  return <Tile glyph="chip" tier={2} size={size} title="NAND chip" />;
}

/* ---------- fly-mutant portraits for the character picker ---------- */
type FlyLook = {
  body: string;
  stripe: string;
  eye: string;
  wings: "normal" | "curly" | "four" | "glow";
  head?: "legs" | "mushroom";
  eyes?: "bar";
  mouth?: "proboscis";
  holds?: "yeast";
  glow?: string;
};
const LOOKS: Record<string, FlyLook> = {
  standard: { body: "#e9c27a", stripe: "#6b4a2b", eye: "#e3303e", wings: "normal" },
  brute: { body: "#3e322c", stripe: "#1a1220", eye: "#e3303e", wings: "normal" },
  rogue: { body: "#f6e27a", stripe: "#b89a3a", eye: "#e3303e", wings: "normal" },
  curly: { body: "#e9c27a", stripe: "#6b4a2b", eye: "#e3303e", wings: "curly" },
  antennapedia: { body: "#e9c27a", stripe: "#6b4a2b", eye: "#e3303e", wings: "normal", head: "legs" },
  gfp: { body: "#9dffb0", stripe: "#3fae5f", eye: "#2fdc7a", wings: "glow", glow: "#7dff9a" },
  vampire: { body: "#c98a7a", stripe: "#6b2a2a", eye: "#9a1420", wings: "normal", mouth: "proboscis" },
  yeastfarmer: { body: "#e9c27a", stripe: "#6b4a2b", eye: "#e3303e", wings: "normal", holds: "yeast" },
  logician: { body: "#e9c27a", stripe: "#6b4a2b", eye: "#e3303e", wings: "normal", head: "mushroom" },
  bithorax: { body: "#e9c27a", stripe: "#6b4a2b", eye: "#e3303e", wings: "four" },
  lone: { body: "#e9c27a", stripe: "#6b4a2b", eye: "#e3303e", wings: "normal", eyes: "bar" },
};

export function FlyPortrait({ id, size = 56 }: { id: string; size?: number }) {
  const L = LOOKS[id] ?? LOOKS.standard;
  const wing = (x: number, y: number, rot: number, key: string) =>
    L.wings === "curly" ? (
      <path key={key} d={`M${x} ${y} C ${x + 14 * Math.sign(rot)} ${y - 14}, ${x + 22 * Math.sign(rot)} ${y - 2}, ${x + 12 * Math.sign(rot)} ${y - 6}`} fill="rgba(222,246,255,.75)" stroke={INK} strokeWidth="1.6" />
    ) : (
      <ellipse key={key} cx={x} cy={y} rx="11" ry="5.5" transform={`rotate(${rot} ${x} ${y})`} fill={L.wings === "glow" ? "rgba(157,255,176,.55)" : "rgba(222,246,255,.7)"} stroke={INK} strokeWidth="1.6" />
    );
  return (
    <svg className="run-portrait" width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={id}>
      <rect x="1" y="1" width="62" height="62" rx="12" fill="#2b2533" stroke="#1a1220" strokeWidth="2" />
      {L.glow && <circle cx="32" cy="36" r="24" fill={L.glow} opacity="0.18" />}
      {/* wings */}
      {wing(20, 28, -30, "wl")}
      {wing(44, 28, 30, "wr")}
      {L.wings === "four" && [wing(18, 38, -10, "wl2"), wing(46, 38, 10, "wr2")]}
      {/* legs */}
      <path d="M24 46 l-6 8 M28 48 l-3 9 M40 46 l6 8 M36 48 l3 9" stroke={INK} strokeWidth="2" strokeLinecap="round" />
      {/* body */}
      <ellipse cx="32" cy="40" rx="12" ry="11" fill={L.body} stroke={INK} strokeWidth="2" />
      <path d="M21 42 Q32 46 43 42 M22 47 Q32 51 42 47" stroke={L.stripe} strokeWidth="2.4" fill="none" />
      <circle cx="32" cy="37" r="2.6" fill="#f2b64b" stroke={INK} strokeWidth="1.2" />
      {/* head */}
      <ellipse cx="32" cy="24" rx="9" ry="7" fill={L.stripe === "#1a1220" ? "#2a221e" : "#5a4636"} stroke={INK} strokeWidth="2" />
      {L.head === "mushroom" && <path d="M24 20 C24 10 30 9 32 15 C34 9 40 10 40 20 Z" fill="#f2d0e0" stroke={INK} strokeWidth="1.8" />}
      {L.head === "legs" ? (
        <path d="M28 18 l-5 -6 l-4 2 M36 18 l5 -6 l4 2" stroke={INK} strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        L.head !== "mushroom" && <path d="M29 18 Q26 11 22 10 M35 18 Q38 11 42 10" stroke={INK} strokeWidth="1.8" fill="none" strokeLinecap="round" />
      )}
      {/* eyes */}
      {L.eyes === "bar" ? (
        <>
          <rect x="22.5" y="19" width="4" height="10" rx="2" fill={L.eye} stroke={INK} strokeWidth="1.4" />
          <rect x="37.5" y="19" width="4" height="10" rx="2" fill={L.eye} stroke={INK} strokeWidth="1.4" />
        </>
      ) : (
        <>
          <ellipse cx="25" cy="24" rx="5" ry="5.5" fill={L.eye} stroke={INK} strokeWidth="1.6" />
          <ellipse cx="39" cy="24" rx="5" ry="5.5" fill={L.eye} stroke={INK} strokeWidth="1.6" />
          <circle cx="23.6" cy="22.2" r="1.4" fill="#fff" />
          <circle cx="37.6" cy="22.2" r="1.4" fill="#fff" />
        </>
      )}
      {L.mouth === "proboscis" && <path d="M32 30 L32 40" stroke="#9a1420" strokeWidth="2.6" strokeLinecap="round" />}
      {L.holds === "yeast" && (
        <g stroke={INK} strokeWidth="1.4" fill="#f3e6c4">
          <circle cx="47" cy="47" r="4" />
          <circle cx="52" cy="43" r="3" />
          <circle cx="51" cy="50" r="2.6" />
        </g>
      )}
    </svg>
  );
}
