"use client";

/* [04] The official circuit as a chip layout. Nothing here is decorative:
   every pad is one of the 12 input bits or 3 output bits, every cell is one of
   the 50 NAND gates placed in its depth column, and every wire is one of the
   100 gate inputs in the netlist (sim/netlist.ts), routed left to right.
   The live brain drives it: a wire carrying 1 glows, and when a signal flips
   a packet of light runs along each wire it feeds, column after column. */

import { useEffect, useRef } from "react";
import { useLang } from "./i18n/client";
import { BRAIN } from "@/sim/netlist";
import { SENSE_EN, SENSE_ZH } from "@/sim/expedition/pilot";
import { COLUMNS, N_IN, OUTPUT_SIGNALS, SIGNAL_DEPTH, STATIC_FRAME, subscribeBrain, type BrainFrame } from "./homeBrainBus";

const W = 1000;
const H = 470;
const TOP = 36;
const BOT = H - 30;
const PAD_X = 96;
const COL_X0 = 176;
const COL_DX = 80;
const OUT_X = COL_X0 + COLUMNS.length * COL_DX + 8;
const GW = 20;
const GH = 13;
const BASE = 2 + N_IN;

type Pt = { x: number; y: number };
const spread = (n: number, i: number) => TOP + ((i + 0.5) * (BOT - TOP)) / n;

/* where every signal comes out (right edge), and every gate sits */
const src = new Map<number, Pt>();
const cell = new Map<number, Pt & { c: number }>();
for (let i = 0; i < N_IN; i++) src.set(2 + i, { x: PAD_X + 14, y: spread(N_IN, i) });
COLUMNS.forEach((col, c) => {
  const x = COL_X0 + c * COL_DX;
  col.forEach((sig, k) => {
    const y = spread(col.length, k);
    cell.set(sig, { x, y, c });
    src.set(sig, { x: x + GW, y });
  });
});

type Wire = { d: string; from: number; depth: number };
const WIRES: Wire[] = [];
{
  const slots = new Map<number, number>();
  BRAIN.gates.forEach(([a, b], i) => {
    const sig = BASE + i;
    const g = cell.get(sig)!;
    [a, b].forEach((s, j) => {
      const dy = g.y + (j ? 3.5 : -3.5);
      const k = slots.get(g.c) ?? 0;
      slots.set(g.c, k + 1);
      const mx = g.x - 8 - ((k * 11) % 44);
      if (s < 2) {
        // a constant: dropped from the supply rail at the top
        WIRES.push({ d: `M ${mx} ${TOP - 18} V ${dy} H ${g.x}`, from: s, depth: 0 });
        return;
      }
      const p = src.get(s)!;
      WIRES.push({ d: `M ${p.x} ${p.y} H ${mx} V ${dy} H ${g.x}`, from: s, depth: SIGNAL_DEPTH[s] ?? 0 });
    });
  });
  OUTPUT_SIGNALS.forEach((s, k) => {
    const p = src.get(s)!;
    const y = spread(OUTPUT_SIGNALS.length + 4, k + 2);
    WIRES.push({ d: `M ${p.x} ${p.y} H ${OUT_X - 22} V ${y} H ${OUT_X}`, from: s, depth: SIGNAL_DEPTH[s] ?? 0 });
  });
}
const USES_CONST = BRAIN.gates.some(([a, b]) => a < 2 || b < 2);
const OUT_Y = OUTPUT_SIGNALS.map((_, k) => spread(OUTPUT_SIGNALS.length + 4, k + 2));

export default function HomeDieLayout() {
  const { t, lang } = useLang();
  const root = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const nodes = Array.from(el.querySelectorAll<SVGElement>("[data-s]"));
    const pins = Array.from(el.querySelectorAll<SVGElement>("[data-pin]"));
    const prev = new Map<SVGElement, number>();
    const apply = (f: BrainFrame) => {
      for (const n of nodes) {
        const s = Number(n.dataset.s);
        const v = s === 1 ? 1 : s === 0 ? 0 : f.trace[s] ? 1 : 0;
        const before = prev.get(n);
        n.dataset.v = String(v);
        if (before !== undefined && before !== v) n.dataset.f = n.dataset.f === "a" ? "b" : "a";
        prev.set(n, v);
      }
      for (const p of pins) p.dataset.v = String((f.word >> Number(p.dataset.pin)) & 1);
    };
    apply(STATIC_FRAME);
    return subscribeBrain(apply);
  }, []);

  const senses = lang === "zh" ? SENSE_ZH : SENSE_EN;
  const pinName = (i: number) => (i >= 10 ? t("上一步", "prev") : senses[i >> 1]) + (i & 1 ? " ·1" : " ·0");
  const outNames = [t("行为 0", "move 0"), t("行为 1", "move 1"), t("逃逸", "escape")];

  return (
    <svg ref={root} className="h3-lay" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("官方电路版图：12 个输入、50 个 NAND 门、100 根导线、3 个输出", "The official circuit's layout: 12 inputs, 50 NAND gates, 100 wires, 3 outputs")}>
      <defs>
        <pattern id="h3-lay-grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="rgba(190,232,222,.045)" /></pattern>
      </defs>
      <rect className="h3-lay-sub" x={PAD_X - 40} y={TOP - 28} width={OUT_X - PAD_X + 112} height={BOT - TOP + 48} />
      <rect x={PAD_X - 40} y={TOP - 28} width={OUT_X - PAD_X + 112} height={BOT - TOP + 48} fill="url(#h3-lay-grid)" />
      {USES_CONST && (
        <>
          <path className="h3-lay-rail" d={`M ${COL_X0 - 60} ${TOP - 18} H ${OUT_X - 30}`} />
          <text className="h3-lay-t dim" x={COL_X0 - 60} y={TOP - 23}>CONST</text>
        </>
      )}

      <g className="h3-lay-wires">
        {WIRES.map((w, i) => (
          <path key={i} className="h3-w" data-s={w.from} d={w.d} pathLength={1} style={{ ["--d" as string]: w.depth, ["--c" as string]: Math.max(0, w.depth - 1) }} />
        ))}
      </g>
      <g className="h3-lay-pulses" aria-hidden="true">
        {WIRES.map((w, i) => (
          <path key={i} className="h3-wp" data-s={w.from} d={w.d} pathLength={1} style={{ ["--d" as string]: w.depth }} />
        ))}
      </g>

      {Array.from({ length: N_IN }, (_, i) => {
        const y = spread(N_IN, i);
        return (
          <g key={i} className="h3-lay-pad" data-pin={i} style={{ ["--c" as string]: 0 }}>
            <rect x={PAD_X} y={y - 6} width="14" height="12" rx="1.5" />
            <text className="h3-lay-t" x={PAD_X - 8} y={y + 3.5} textAnchor="end">{pinName(i)}</text>
          </g>
        );
      })}

      {COLUMNS.map((col, c) => (
        <g key={c} className="h3-lay-col" style={{ ["--c" as string]: c + 1 }}>
          <text className="h3-lay-t dim" x={COL_X0 + c * COL_DX + GW / 2} y={BOT + 22} textAnchor="middle">D{c + 1}</text>
          {col.map((sig) => {
            const g = cell.get(sig)!;
            return (
              <g key={sig} className="h3-cell" data-s={sig} style={{ ["--d" as string]: SIGNAL_DEPTH[sig] }}>
                <rect x={g.x} y={g.y - GH / 2} width={GW - 5} height={GH} rx="2" />
                <circle cx={g.x + GW - 2.5} cy={g.y} r="2.5" />
              </g>
            );
          })}
        </g>
      ))}

      {OUTPUT_SIGNALS.map((s, k) => (
        <g key={s} className="h3-lay-pad out" data-s={s} style={{ ["--c" as string]: COLUMNS.length + 1, ["--d" as string]: (SIGNAL_DEPTH[s] ?? 0) + 1 }}>
          <rect x={OUT_X} y={OUT_Y[k] - 7} width="16" height="14" rx="1.5" />
          <text className="h3-lay-t" x={OUT_X + 24} y={OUT_Y[k] + 3.5}>{outNames[k]}</text>
        </g>
      ))}
    </svg>
  );
}
