"use client";

import { useEffect, useRef } from "react";
import { CHIP_CATALOG } from "@/sim/expedition/catalog";
import type { ExpeditionState } from "@/sim/expedition/types";

/*
 * The fly's NAND brain, live. One row per chip:
 *   [sensor event] --wire--> [NAND gates, laid out by logic depth] --wire--> [action]
 * When a chip fires, a pulse travels the wire and lights each gate column in turn,
 * so the player can see the circuit they built doing the work.
 * Runs its own animation loop so the pulse is smooth (the React HUD only re-renders ~12x/s).
 */

const W = 300;
const ROW = 34;
const PULSE_SEC = 0.5;
const HOLD_SEC = 0.35;

const EVENT_LABEL: Record<string, [string, string]> = {
  DASH_END: ["冲刺结束", "DASH END"],
  PROXIMITY_THREAT: ["危险迫近", "THREAT NEAR"],
  KILL: ["击杀", "ON KILL"],
  SHIELD_HIT: ["护盾受击", "SHIELD HIT"],
  GRAZE: ["擦弹", "GRAZE"],
  LOW_HP: ["低血量", "LOW HP"],
  SUGAR_PICKUP: ["拾取糖", "SUGAR PICKUP"],
};

/** A classic NAND symbol: D-shaped body + inversion bubble. */
function nandGlyph(g: CanvasRenderingContext2D, x: number, y: number, lit: number) {
  const w = 13;
  const h = 12;
  g.beginPath();
  g.moveTo(x - w / 2, y - h / 2);
  g.lineTo(x, y - h / 2);
  g.arc(x, y, h / 2, -Math.PI / 2, Math.PI / 2);
  g.lineTo(x - w / 2, y + h / 2);
  g.closePath();
  g.fillStyle = lit > 0 ? `rgba(242,182,75,${0.35 + lit * 0.65})` : "rgba(16,40,45,0.95)";
  g.fill();
  g.lineWidth = 1.4;
  g.strokeStyle = lit > 0 ? "#FFE2A0" : "#4E8A8E";
  g.stroke();
  g.beginPath();
  g.arc(x + h / 2 + 2.2, y, 2.2, 0, Math.PI * 2);
  g.fillStyle = lit > 0 ? "#FFE2A0" : "#0B1C20";
  g.fill();
  g.stroke();
}

export default function BrainCircuitView({ state, lang }: { state: ExpeditionState; lang: "zh" | "en" }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const cv = ref.current;
      const st = stateRef.current;
      if (!cv || !st) return;
      const rows = Math.max(1, Math.min(4, st.chips.length));
      const H = rows * ROW + 6;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== W * dpr || cv.height !== H * dpr) {
        cv.width = W * dpr;
        cv.height = H * dpr;
        cv.style.height = `${H}px`;
      }
      const g = cv.getContext("2d");
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      g.font = "600 9.5px ui-monospace, monospace";
      g.textBaseline = "middle";

      if (st.chips.length === 0) {
        g.fillStyle = "#6F9A9C";
        g.fillText(lang === "zh" ? "未装 NAND 芯片" : "No NAND chips installed", 8, H / 2);
        return;
      }

      for (let r = 0; r < rows; r++) {
        const rt = st.chips[r];
        const def = CHIP_CATALOG[rt.chipId];
        if (!def) continue;
        const y = 4 + r * ROW + ROW / 2;
        const since = st.timeSec - rt.lastFireTime;
        const firing = since >= 0 && since < PULSE_SEC + HOLD_SEC;
        const p = firing ? Math.min(1, since / PULSE_SEC) : -1; // pulse progress 0..1
        const fade = firing ? (since < PULSE_SEC ? 1 : 1 - (since - PULSE_SEC) / HOLD_SEC) : 0;

        // sensor pill
        const ev = EVENT_LABEL[def.event] ?? [def.event, def.event];
        const sensor = lang === "zh" ? ev[0] : ev[1];
        g.fillStyle = firing ? "#F2B64B" : "#173C44";
        g.strokeStyle = firing ? "#FFE2A0" : "#416E70";
        g.lineWidth = 1;
        g.beginPath();
        g.roundRect(4, y - 8, 66, 16, 8);
        g.fill();
        g.stroke();
        g.fillStyle = firing ? "#0B1C20" : "#BFE9E3";
        g.textAlign = "center";
        g.fillText(sensor.slice(0, 11), 37, y + 0.5);

        // gate grid: `depth` columns, gates spread across them
        const x0 = 84;
        const x1 = 214;
        const cols = Math.max(1, def.depth);
        const perCol: number[] = Array.from({ length: cols }, (_, c) => Math.floor(def.gates / cols) + (c < def.gates % cols ? 1 : 0));
        const colX = (c: number) => x0 + ((c + 0.5) / cols) * (x1 - x0);

        // wires: sensor -> each column -> action
        const wire = (ax: number, ay: number, bx: number, by: number, lit: boolean) => {
          g.strokeStyle = lit ? `rgba(255,226,160,${0.4 + fade * 0.6})` : "rgba(78,138,142,0.55)";
          g.lineWidth = lit ? 1.8 : 1;
          g.beginPath();
          g.moveTo(ax, ay);
          const mx = (ax + bx) / 2;
          g.lineTo(mx, ay);
          g.lineTo(mx, by);
          g.lineTo(bx, by);
          g.stroke();
        };
        const stage = (c: number) => (c + 1) / (cols + 1); // where along the path column c sits
        for (let c = 0; c < cols; c++) {
          const n = Math.min(3, perCol[c]);
          for (let k = 0; k < n; k++) {
            const gy = y + (k - (n - 1) / 2) * 9;
            const prevX = c === 0 ? 70 : colX(c - 1) + 10;
            wire(prevX, y, colX(c) - 7, gy, p >= stage(c) - 0.12);
          }
        }
        wire(colX(cols - 1) + 10, y, 226, y, p >= 0.92);

        for (let c = 0; c < cols; c++) {
          const n = Math.min(3, perCol[c]);
          for (let k = 0; k < n; k++) {
            const gy = y + (k - (n - 1) / 2) * 9;
            const lit = p >= stage(c) ? fade : 0;
            nandGlyph(g, colX(c), gy, lit);
          }
          if (perCol[c] > 3) {
            g.fillStyle = "#6F9A9C";
            g.textAlign = "center";
            g.fillText(`+${perCol[c] - 3}`, colX(c), y + 15);
          }
        }

        // the travelling pulse dot
        if (p >= 0 && p < 1) {
          const px = 70 + p * (226 - 70);
          g.fillStyle = "#FFF4D6";
          g.shadowColor = "#F2B64B";
          g.shadowBlur = 10;
          g.beginPath();
          g.arc(px, y, 3, 0, Math.PI * 2);
          g.fill();
          g.shadowBlur = 0;
        }

        // action box with gate count
        const done = p >= 0.92 && firing;
        g.fillStyle = done ? "#F2B64B" : "#10282D";
        g.strokeStyle = done ? "#FFE2A0" : "#416E70";
        g.beginPath();
        g.roundRect(228, y - 9, 68, 18, 4);
        g.fill();
        g.stroke();
        g.fillStyle = done ? "#0B1C20" : "#E8F0EB";
        g.textAlign = "center";
        const name = lang === "zh" ? def.nameZh : def.nameEn;
        g.fillText(name.length > 11 ? `${name.slice(0, 10)}…` : name, 262, y - 1);
        g.font = "500 8px ui-monospace, monospace";
        g.fillStyle = done ? "#3A2A10" : "#6F9A9C";
        g.fillText(`${def.gates}G · D${def.depth}`, 262, y + 7.5);
        g.font = "600 9.5px ui-monospace, monospace";
        // cooldown sliver under the action box
        if (rt.cooldown > 0 && def.cooldownSec > 0) {
          g.fillStyle = "rgba(242,182,75,0.6)";
          g.fillRect(228, y + 10, 68 * (1 - rt.cooldown / def.cooldownSec), 1.5);
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [lang]);

  return <canvas ref={ref} className="run-brain-canvas" width={W} height={ROW + 6} aria-label={lang === "zh" ? "实时 NAND 电路" : "Live NAND circuit"} />;
}
