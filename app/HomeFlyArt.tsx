/* The fly on the hero plate, drawn as a natural-history engraving: one line
   language (hairline outlines, hatching for tone), true Drosophila anatomy —
   wing venation L1–L5 with both cross-veins, compound eyes with ommatidia,
   feathered arista on the antennae, macrochaetae on the thorax, halteres,
   jointed legs with tarsal claws, banded abdominal tergites.
   Left half is drawn once and mirrored. Coordinates share the plate's viewBox
   (0 40 1000 560) so the leader lines in HomePlate land on real anatomy. */

import type { ReactNode } from "react";

type P = [number, number];

const LEGS: P[][] = [
  [[474, 268], [446, 250], [418, 226], [398, 192], [390, 168]],
  [[466, 298], [436, 300], [396, 316], [356, 334], [328, 346]],
  [[470, 326], [448, 350], [424, 392], [404, 438], [396, 468]],
];
const LEG_W = [2.4, 2.4, 1.7, 1.1];

/* macrochaetae: base point, pointing backwards and slightly out */
const BRISTLES: [number, number, number, number][] = [
  [484, 262, -3, 14], [483, 288, -3, 15], [470, 256, -6, 12], [456, 272, -8, 12],
  [452, 300, -9, 12], [462, 326, -6, 13], [480, 318, -3, 14], [472, 180, -8, -10],
  [486, 176, -4, -12], [462, 226, -10, 6],
];
const SCUTELLAR: [number, number, number, number][] = [[488, 362, -10, 26], [478, 356, -18, 18]];

const TERGITES = [394, 428, 462, 496, 528];

/* the wing, in its own frame: hinge at 0,0, tip at +x, costa (leading edge) on +y */
const WING = "M 0 6 C 60 22, 180 40, 262 34 C 292 30, 306 8, 300 -12 C 292 -40, 240 -62, 170 -66 C 110 -68, 60 -54, 30 -30 C 14 -18, 4 -8, 0 6 Z";
const VEINS = [
  { d: "M 0 6 C 60 22, 180 40, 262 34", k: "costa" },
  { d: "M 8 6 C 40 14, 70 20, 96 23", k: "" },
  { d: "M 10 4 C 80 16, 150 27, 198 31", k: "" },
  { d: "M 14 2 C 90 8, 170 18, 246 26 C 262 27, 272 28, 282 26", k: "" },
  { d: "M 18 -2 C 100 -4, 200 -8, 300 -10", k: "" },
  { d: "M 22 -8 C 100 -20, 200 -36, 288 -38", k: "" },
  { d: "M 24 -14 C 80 -34, 150 -52, 186 -64", k: "" },
  { d: "M 22 -20 C 44 -34, 64 -44, 82 -50", k: "" },
  { d: "M 120 -5 L 122 -22", k: "cross" },
  { d: "M 206 -36 L 190 -60", k: "cross" },
];

const THORAX = "M 500 246 C 540 246, 560 268, 560 298 C 560 330, 540 352, 500 354 C 460 352, 440 330, 440 298 C 440 268, 460 246, 500 246 Z";
const SCUTELLUM = "M 468 349 C 474 374, 526 374, 532 349";
const ABDOMEN = "M 500 356 C 548 360, 566 410, 562 460 C 558 516, 530 558, 500 562 C 470 558, 442 516, 438 460 C 434 410, 452 360, 500 356 Z";
const HEAD = "M 500 170 C 538 170, 556 186, 556 206 C 556 228, 532 242, 500 242 C 468 242, 444 228, 444 206 C 444 186, 462 170, 500 170 Z";

/** half width of the abdomen outline at height y (for the tergite arcs) */
function abHalf(y: number): number {
  const t = (y - 356) / (562 - 356);
  return 62 * Math.sin(Math.PI * Math.min(0.98, Math.max(0.04, 0.12 + t * 0.86)));
}

const legPath = (p: P[]) => p.map(([x, y], i) => `${i ? "L" : "M"} ${x} ${y}`).join(" ");

function Under() {
  return (
    <>
      <g transform="translate(472 296) rotate(152)">
        <path d={WING} fill="url(#h3-wingtone)" className="h3-membrane" />
        <path className="h3-ol draw" style={{ ["--t" as string]: "120ms" }} d={WING} pathLength={1} />
        {VEINS.map((v, i) => (
          <path key={i} className={`h3-vein draw ${v.k}`} style={{ ["--t" as string]: `${300 + i * 35}ms` }} d={v.d} pathLength={1} />
        ))}
      </g>
      {LEGS.map((leg, li) => (
        <g key={li} className="h3-leg">
          {leg.slice(1).map((pt, si) => (
            <path
              key={si}
              className="draw"
              style={{ ["--t" as string]: `${420 + li * 40 + si * 50}ms`, strokeWidth: LEG_W[si] }}
              d={legPath([leg[si], pt])}
              pathLength={1}
            />
          ))}
          {leg.slice(1, 4).map(([x, y], j) => <circle key={j} className="h3-joint" cx={x} cy={y} r="1.8" />)}
          {[0.3, 0.55, 0.8].map((f) => {
            const [ax, ay] = leg[3], [bx, by] = leg[4];
            const x = ax + (bx - ax) * f, y = ay + (by - ay) * f;
            return <path key={f} className="h3-tick" d={`M ${x - 2.5} ${y} l 5 0`} />;
          })}
          <path className="h3-tick" d={`M ${leg[4][0]} ${leg[4][1]} l -5 -3 M ${leg[4][0]} ${leg[4][1]} l -1 -6`} />
        </g>
      ))}
      <path className="h3-ol thin draw" style={{ ["--t" as string]: "560ms" }} d="M 462 346 L 446 356" pathLength={1} />
      <circle className="h3-haltere" cx="444" cy="358" r="5" />
    </>
  );
}

function Over() {
  return (
    <>
      <ellipse className="h3-ol h3-eyerim" cx="458" cy="200" rx="27" ry="33" transform="rotate(-14 458 200)" />
      <g className="h3-ant">
        <ellipse cx="486" cy="168" rx="4.5" ry="6.5" transform="rotate(-20 486 168)" />
        <ellipse cx="479" cy="157" rx="5.5" ry="9" transform="rotate(-26 479 157)" />
        <path className="draw" style={{ ["--t" as string]: "640ms" }} d="M 475 149 C 469 139, 463 130, 458 122" pathLength={1} />
        <path d="M 471 144 l 6 -5 M 467 137 l 6 -5 M 463 130 l 6 -4 M 470 142 l -7 -3 M 466 135 l -7 -3 M 462 128 l -6 -3" />
      </g>
      {[...BRISTLES, ...SCUTELLAR].map(([x, y, dx, dy], i) => (
        <g key={i} className="h3-bristle">
          <path d={`M ${x} ${y} q ${dx * 0.2} ${dy * 0.6} ${dx} ${dy}`} />
          <circle cx={x} cy={y} r="1.3" />
        </g>
      ))}
    </>
  );
}

const MIRROR = "matrix(-1 0 0 1 1000 0)";
const both = (C: () => ReactNode) => (<><C /><g transform={MIRROR}><C /></g></>);

export function FlyDefs() {
  return (
    <defs>
      <pattern id="h3-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(38)">
        <line x1="0" y1="0" x2="0" y2="5" stroke="rgba(232,240,235,.2)" strokeWidth="1" />
      </pattern>
      <pattern id="h3-hatch2" width="2.6" height="2.6" patternUnits="userSpaceOnUse" patternTransform="rotate(-42)">
        <line x1="0" y1="0" x2="0" y2="2.6" stroke="rgba(10,8,4,.55)" strokeWidth="1.1" />
      </pattern>
      <pattern id="h3-omm" width="4.6" height="4" patternUnits="userSpaceOnUse">
        <circle cx="1.2" cy="1" r="1.05" fill="rgba(255,214,200,.42)" />
        <circle cx="3.5" cy="3" r="1.05" fill="rgba(255,214,200,.42)" />
      </pattern>
      <radialGradient id="h3-eyeshade" cx="35%" cy="30%" r="75%">
        <stop offset="0" stopColor="#e2574a" />
        <stop offset="1" stopColor="#7d1f1b" />
      </radialGradient>
      <linearGradient id="h3-wingtone" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="rgba(190,232,222,.10)" />
        <stop offset="1" stopColor="rgba(190,232,222,.03)" />
      </linearGradient>
      <radialGradient id="h3-bodytone" cx="45%" cy="35%" r="70%">
        <stop offset="0" stopColor="rgba(222,152,62,.42)" />
        <stop offset="1" stopColor="rgba(150,88,30,.22)" />
      </radialGradient>
      <clipPath id="h3-abclip"><path d={ABDOMEN} /></clipPath>
    </defs>
  );
}

/** wings and legs: they sit under the body */
export function FlyUnder() {
  return <g className="h3-under">{both(Under)}</g>;
}

/** the toned body: an opaque base so nothing shows through, then colour and hatching */
export function FlyInk() {
  return (
    <g className="h3-ink">
      {[ABDOMEN, THORAX, HEAD].map((d) => <path key={d} d={d} fill="#140f09" />)}
      <path d={ABDOMEN} fill="url(#h3-bodytone)" />
      <g clipPath="url(#h3-abclip)">
        {TERGITES.map((y) => <rect key={y} x="430" y={y + 14} width="140" height="15" fill="url(#h3-hatch2)" />)}
      </g>
      <path d={ABDOMEN} fill="url(#h3-hatch)" />
      <path d={THORAX} fill="url(#h3-bodytone)" />
      <path d={THORAX} fill="url(#h3-hatch)" />
      <path d="M 470 254 C 476 290, 476 320, 480 346 M 530 254 C 524 290, 524 320, 520 346 M 500 248 L 500 350" stroke="rgba(70,40,12,.55)" strokeWidth="5" fill="none" />
      <path d={HEAD} fill="url(#h3-bodytone)" />
      <path d={HEAD} fill="url(#h3-hatch)" />
      {[1, -1].map((m) => (
        <g key={m} transform={m < 0 ? MIRROR : undefined}>
          <ellipse cx="458" cy="200" rx="27" ry="33" transform="rotate(-14 458 200)" fill="url(#h3-eyeshade)" />
          <ellipse cx="458" cy="200" rx="27" ry="33" transform="rotate(-14 458 200)" fill="url(#h3-omm)" />
        </g>
      ))}
    </g>
  );
}

/** the line layer: every outline draws itself in during the intro */
export function FlyLines() {
  return (
    <g className="h3-lines">
      <path className="h3-ol draw" style={{ ["--t" as string]: "260ms" }} d={ABDOMEN} pathLength={1} />
      {TERGITES.map((y, i) => {
        const h = abHalf(y);
        return <path key={y} className="h3-ol thin draw" style={{ ["--t" as string]: `${380 + i * 40}ms` }} d={`M ${500 - h} ${y} Q 500 ${y + 12} ${500 + h} ${y}`} pathLength={1} />;
      })}
      <path className="h3-ol draw" style={{ ["--t" as string]: "220ms" }} d={THORAX} pathLength={1} />
      <path className="h3-ol thin draw" style={{ ["--t" as string]: "300ms" }} d={SCUTELLUM} pathLength={1} />
      <path className="h3-ol draw" style={{ ["--t" as string]: "180ms" }} d={HEAD} pathLength={1} />
      <g className="h3-ocelli"><circle cx="500" cy="180" r="2.6" /><circle cx="493" cy="189" r="2.6" /><circle cx="507" cy="189" r="2.6" /></g>
      {both(Over)}
    </g>
  );
}

/** outlines only, for the X-ray under the lens */
export function FlyGhost() {
  return (
    <g fill="none" stroke="rgba(190,232,222,.26)" strokeWidth="1">
      <g transform="translate(472 296) rotate(152)"><path d={WING} />{VEINS.map((v, i) => <path key={i} d={v.d} opacity=".5" />)}</g>
      <g transform="matrix(-1 0 0 1 1000 0)"><g transform="translate(472 296) rotate(152)"><path d={WING} />{VEINS.map((v, i) => <path key={i} d={v.d} opacity=".5" />)}</g></g>
      <path d={ABDOMEN} /><path d={THORAX} /><path d={HEAD} />
      <ellipse cx="458" cy="200" rx="27" ry="33" transform="rotate(-14 458 200)" />
      <ellipse cx="542" cy="200" rx="27" ry="33" transform="rotate(14 542 200)" />
      {LEGS.map((l, i) => <path key={i} d={legPath(l)} opacity=".6" />)}
      {LEGS.map((l, i) => <path key={`r${i}`} d={legPath(l)} opacity=".6" transform="matrix(-1 0 0 1 1000 0)" />)}
    </g>
  );
}
