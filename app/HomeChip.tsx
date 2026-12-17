"use client";

/* The official circuit drawn as a chip: 12 input pins, the 50 NAND gates in
   their 9 depth columns, 3 output pins. Every decision of the live run lights
   it up column by column (CSS delays by depth), so one decision reads as one
   signal travelling from the senses to the wings. "inset" is the small chip in
   the hero's magnifier; "die" is the large one in the chip section. */

import { useEffect, useRef } from "react";
import { useLang } from "./i18n/client";
import { SENSE_EN, SENSE_ZH } from "@/sim/expedition/pilot";
import {
  COLUMNS,
  N_IN,
  OUTPUT_SIGNALS,
  SIGNAL_DEPTH,
  STATIC_FRAME,
  subscribeBrain,
  type BrainFrame,
} from "./homeBrainBus";

const PIN_ZH = [...SENSE_ZH.flatMap((s) => [s, s]), "上一步", "上一步"];
const PIN_EN = [...SENSE_EN.flatMap((s) => [s, s]), "prev", "prev"];

export default function HomeChip({ variant }: { variant: "inset" | "die" }) {
  const { t, lang } = useLang();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const gates = Array.from(el.querySelectorAll<HTMLElement>("[data-sig]"));
    const pins = Array.from(el.querySelectorAll<HTMLElement>("[data-pin]"));
    const outs = Array.from(el.querySelectorAll<HTMLElement>("[data-out]"));
    const prev = new Map<HTMLElement, number>();
    const apply = (f: BrainFrame) => {
      for (const g of gates) {
        const v = f.trace[Number(g.dataset.sig)] ? 1 : 0;
        const before = prev.get(g);
        g.dataset.v = String(v);
        if (before !== undefined && before !== v) g.dataset.f = g.dataset.f === "a" ? "b" : "a";
        prev.set(g, v);
      }
      for (const p of pins) p.dataset.v = String((f.word >> Number(p.dataset.pin)) & 1);
      for (const o of outs) {
        const v = f.trace[Number(o.dataset.out)] ? 1 : 0;
        const before = prev.get(o);
        o.dataset.v = String(v);
        if (before !== undefined && before !== v) o.dataset.f = o.dataset.f === "a" ? "b" : "a";
        prev.set(o, v);
      }
    };
    apply(STATIC_FRAME);
    return subscribeBrain(apply);
  }, []);

  const outNames = [t("行为 0", "move 0"), t("行为 1", "move 1"), t("逃逸", "escape")];

  return (
    <div ref={root} className={`h3-chip h3-chip-${variant}`} aria-hidden="true">
      <div className="h3-chip-pins">
        {Array.from({ length: N_IN }, (_, i) => (
          <span key={i} className="h3-pin" data-pin={i}>
            {variant === "die" && <em>{lang === "zh" ? PIN_ZH[i] : PIN_EN[i]}</em>}
            <i />
          </span>
        ))}
      </div>
      <div className="h3-chip-core">
        {COLUMNS.map((col, c) => (
          <div key={c} className="h3-col" style={{ ["--c" as string]: c }}>
            {col.map((sig) => (
              <span key={sig} className="h3-g" data-sig={sig} style={{ ["--d" as string]: SIGNAL_DEPTH[sig] }} />
            ))}
          </div>
        ))}
      </div>
      <div className="h3-chip-pins h3-chip-outs">
        {OUTPUT_SIGNALS.map((sig, k) => (
          <span key={sig} className="h3-pin" data-out={sig} style={{ ["--d" as string]: SIGNAL_DEPTH[sig] + 1 }}>
            <i />
            {variant === "die" && <em>{outNames[k]}</em>}
          </span>
        ))}
      </div>
    </div>
  );
}
