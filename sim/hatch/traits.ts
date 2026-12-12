/* ── sim/hatch/traits.ts ────────────────────────────────────────────────────
   The hatchery's shared rules, used by the page and the server alike.

   A visitor signs one message with ML-DSA-65 (NIST FIPS 204, the post-quantum
   signature X Layer verifies natively on testnet). The message names the visitor
   and the SHA-256 of the official brain's 350 TapeOut bytes, so the signature
   covers the brain as well as the name. The fly's looks are read from the first
   bytes of that signature: a different signature is a different fly.

   Pure functions only: no Node, no DOM.
   --------------------------------------------------------------------------- */

export const HATCH_VERSION = "TAPEFLY-HATCH/1";
export const NAME_MAX = 24;
/** ML-DSA-65 sizes, FIPS 204 table 2. */
export const PK_BYTES = 1952;
export const SIG_BYTES = 3309;
/** How many leading signature bytes decide a fly's looks. */
export const SEED_BYTES = 64;

export function cleanName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const s = raw.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim();
  return Array.from(s).slice(0, NAME_MAX).join("");
}

/** The exact bytes a visitor signs. Server and page must build it identically. */
export function hatchMessage(name: string, brainSha256: string): string {
  return `TapeFly x X Layer | fly of ${name} | brain FFW-NAND/1 sha256 ${brainSha256}`;
}

export const BODY_COLORS = ["#8a5a2b", "#a8742f", "#6b4520", "#b98a3e", "#7a3f1f", "#94692e"] as const;
export const EYE_COLORS = ["#c8102e", "#e4002b", "#d4471a", "#a3123a", "#ff3b5c", "#c2185b"] as const;
export const BODY_NAMES: readonly (readonly [string, string])[] = [["栗棕", "chestnut"], ["金棕", "golden"], ["深棕", "dark brown"], ["琥珀", "amber"], ["赤棕", "rust"], ["茶褐", "tea brown"]];
export const EYE_NAMES: readonly (readonly [string, string])[] = [["宝石红", "ruby"], ["正红", "scarlet"], ["橙红", "vermilion"], ["酒红", "wine"], ["珊瑚红", "coral"], ["玫红", "rose"]];

export interface FlyTraits {
  body: number;      // index into BODY_COLORS
  eye: number;       // index into EYE_COLORS
  stripes: number;   // 2..4
  dots: number[];    // 48 bits: 24 per wing, 4 columns × 6 rows
}

/** Wing cells that fall inside the drawn wing (an ellipse); only these can show a dot. */
export const VISIBLE_DOTS: number[] = (() => {
  const v: number[] = [];
  for (let i = 0; i < 24; i++) {
    const gx = ((i % 4) - 1.5) * 0.24 / 0.58, gy = (Math.floor(i / 4) - 2.5) * 0.34 / 1.3;
    if (gx * gx + gy * gy < 0.8) v.push(i);
  }
  return v;
})();

export function traitsFromSeed(seed: Uint8Array): FlyTraits {
  if (seed.length < 8 + 48) throw new Error("seed too short");
  const dots: number[] = [];
  for (let i = 0; i < 48; i++) dots.push((seed[8 + i] >> (i % 8)) & 1);
  return { body: seed[0] % BODY_COLORS.length, eye: seed[1] % EYE_COLORS.length, stripes: 2 + (seed[2] % 3), dots };
}

/** How many differently-drawn flies there are, and how many dots this one shows. */
export function rarity(t: FlyTraits): { combos: number; mantissa: string; exponent: number; dotsOn: number; wingBits: number } {
  const wingBits = VISIBLE_DOTS.length * 2;
  const combos = BODY_COLORS.length * EYE_COLORS.length * 3 * 2 ** wingBits;
  const exponent = Math.floor(Math.log10(combos));
  const mantissa = (combos / 10 ** exponent).toFixed(1);
  const dotsOn = VISIBLE_DOTS.reduce((n, i) => n + t.dots[i] + t.dots[i + 24], 0);
  return { combos, mantissa, exponent, dotsOn, wingBits };
}

export function describe(t: FlyTraits, lang: "zh" | "en"): string {
  const k = lang === "zh" ? 0 : 1, dots = rarity(t).dotsOn;
  return lang === "zh"
    ? `${EYE_NAMES[t.eye][k]}眼 · ${BODY_NAMES[t.body][k]}身体 · ${t.stripes} 道条纹 · 翅膀 ${dots} 个点`
    : `${EYE_NAMES[t.eye][k]} eyes · ${BODY_NAMES[t.body][k]} body · ${t.stripes} stripes · ${dots} wing dots`;
}

/* byte helpers that work in the browser and in Node */
export const toHex = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, "0")).join("");
export function fromHex(h: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{2})*$/i.test(h)) return null;
  const u = new Uint8Array(h.length / 2);
  for (let i = 0; i < u.length; i++) u[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return u;
}
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function toB64(u: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u.length; i += 3) {
    const n = (u[i] << 16) | ((u[i + 1] ?? 0) << 8) | (u[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < u.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < u.length ? B64[n & 63] : "=");
  }
  return s;
}
export function fromB64(s: string): Uint8Array | null {
  if (typeof s !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4) return null;
  const pad = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  const u = new Uint8Array((s.length / 4) * 3 - pad);
  let j = 0;
  for (let i = 0; i < s.length; i += 4) {
    const n = (B64.indexOf(s[i]) << 18) | (B64.indexOf(s[i + 1]) << 12) | ((s[i + 2] === "=" ? 0 : B64.indexOf(s[i + 2])) << 6) | (s[i + 3] === "=" ? 0 : B64.indexOf(s[i + 3]));
    if (j < u.length) u[j++] = (n >> 16) & 255;
    if (j < u.length) u[j++] = (n >> 8) & 255;
    if (j < u.length) u[j++] = n & 255;
  }
  return u;
}
