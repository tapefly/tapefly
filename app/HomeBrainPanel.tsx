"use client";

/* The live brain read-out beside the [02] demo: the behaviour the circuit just
   chose, its five senses as the 4-level bins it actually sees, the raw input and
   output words, and the gates. Everything comes from the brain bus. */

import { useEffect, useState } from "react";
import { useLang } from "./i18n/client";
import { BEHAVIOR_EN, BEHAVIOR_ZH, SENSE_EN, SENSE_ZH } from "@/sim/expedition/pilot";
import { GATE_COUNT, STATIC_FRAME, senseLevels, subscribeBrain, type BrainFrame } from "./homeBrainBus";
import HomeChip from "./HomeChip";

export default function HomeBrainPanel({ circuitId }: { circuitId: number }) {
  const { t, lang } = useLang();
  const [f, setF] = useState<BrainFrame>(STATIC_FRAME);
  const [escapes, setEscapes] = useState(0);

  useEffect(() => {
    let prevGf = 0;
    return subscribeBrain((next) => {
      setF(next);
      const gf = (next.out >> 2) & 1;
      if (gf && !prevGf) setEscapes((n) => n + 1);
      prevGf = gf;
    });
  }, []);

  const behaviour = f.out & 3;
  const gf = (f.out >> 2) & 1;
  const prev = (f.word >> 10) & 3;
  const levels = senseLevels(f.word);
  const names = lang === "zh" ? SENSE_ZH : SENSE_EN;
  const beh = lang === "zh" ? BEHAVIOR_ZH : BEHAVIOR_EN;

  return (
    <div className={`h3-panel${f.pilot === "you" ? " is-idle" : ""}`}>
      <div className="h3-panel-tags">
        <span className="h3-tag amber">{t(`链上 #${circuitId}`, `ON-CHAIN #${circuitId}`)}</span>
        <span className="h3-tag">{GATE_COUNT} NAND</span>
        <span className="h3-tag ghost">{f.pilot === "you" ? t("旁观中", "watching") : t("驾驶中", "flying")}</span>
      </div>
      <div className="h3-panel-main">
        <div className="h3-beh" aria-live="off">
          <small>{t("此刻的决定", "Deciding")}</small>
          <b key={behaviour}>{beh[behaviour]}</b>
          <span className={`h3-gf${gf ? " on" : ""}`}>{t("巨纤维 · 逃逸冲刺", "Giant fibre · escape dash")}</span>
        </div>
        <ul className="h3-senses">
          {names.map((n, i) => (
            <li key={n}>
              <span>{n}</span>
              <span className="h3-bars">
                {[1, 2, 3].map((k) => <i key={k} className={levels[i] >= k ? "on" : ""} />)}
              </span>
            </li>
          ))}
          <li>
            <span>{t("上一步", "prev")}</span>
            <span className="h3-prev">{beh[prev]}</span>
          </li>
        </ul>
      </div>
      <HomeChip variant="inset" />
      <div className="h3-panel-foot">
        <code>in 0x{f.word.toString(16).padStart(3, "0")} → out {f.out.toString(2).padStart(3, "0")}</code>
        <span>{t(`已决策 ${f.decisions.toLocaleString()} 次 · 逃逸 ${escapes}`, `${f.decisions.toLocaleString()} decisions · ${escapes} escapes`)}</span>
      </div>
    </div>
  );
}
