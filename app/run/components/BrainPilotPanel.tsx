"use client";

/* Live view of the NAND brain that is flying the fly: what it senses, what it
   decided, and every gate's output from the evaluation that made the decision
   (state.pilot.trace is the engine's own evalTrace, not a re-computation). */
import { useEffect, useState } from "react";
import type { ExpeditionState } from "@/sim/expedition/types";
import { pilotById, senseExpedition, senseLevels, BEHAVIOR_ZH, BEHAVIOR_EN, SENSE_ZH, SENSE_EN } from "@/sim/expedition/pilot";

const BEHAVIOR_COLOR = ["#a3e36a", "#f0454f", "#f2b64b", "#86a7d6"];

interface Props {
  state: ExpeditionState;
  lang: "zh" | "en";
  flying: boolean;
  onToggle: () => void;
}

export default function BrainPilotPanel({ state, lang, flying, onToggle }: Props) {
  const zh = lang === "zh";
  const pl = state.pilot;
  // On a phone the panel sits right above the thumb stick, so it starts
  // folded: behavior + a tiny fold control, nothing covering the arena.
  const [expanded, setExpanded] = useState(true);
  useEffect(() => {
    const coarse = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
    setExpanded(!coarse);
  }, []);
  if (!pl.netlist) return null;
  const brain = pilotById(pl.brainId);
  const name = brain ? (zh ? brain.nameZh : brain.nameEn) : pl.brainId;
  const source = brain?.source ?? "yours";
  const levels = senseLevels(senseExpedition(state));
  const behavior = pl.out & 3;
  const gf = ((pl.out >> 2) & 1) === 1;
  const nIn = pl.netlist.nIn;
  const gateSignals = pl.trace.slice(2 + nIn);
  const outputs = gateSignals.slice(-3);

  return (
    <aside className={`run-pilot ${flying ? "on" : "off"} ${expanded ? "expanded" : "folded"}`} aria-label={zh ? "大脑驾驶" : "Brain pilot"}>
      <header>
        <button
          type="button"
          className="run-pilot-fold"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          title={zh ? "收纳 / 展开大脑面板" : "Fold / expand the brain panel"}
        >
          {expanded ? (zh ? "收起" : "Fold") : (zh ? "大脑" : "Brain")}
        </button>
        <span className={`run-pilot-src ${source}`}>
          {source === "onchain" ? (zh ? "链上 #1" : "ON-CHAIN #1") : source === "house" ? (zh ? "内置" : "HOUSE") : zh ? "你的" : "YOURS"}
        </span>
        <b>{name}</b>
        <code>{pl.netlist.gates.length} NAND</code>
      </header>

      {flying ? (
        <div className="run-pilot-decision" style={{ color: BEHAVIOR_COLOR[behavior] }}>
          <strong>{zh ? BEHAVIOR_ZH[behavior] : BEHAVIOR_EN[behavior]}</strong>
          {gf && <em>{zh ? "巨纤维逃逸！" : "GIANT FIBRE!"}</em>}
        </div>
      ) : (
        <div className="run-pilot-decision idle">{zh ? "你在飞 · 大脑待命" : "You fly · brain on standby"}</div>
      )}

      {expanded && (<>
      <ul className="run-pilot-senses">
        {levels.map((lv, i) => (
          <li key={i}>
            <span>{zh ? SENSE_ZH[i] : SENSE_EN[i]}</span>
            <i>
              {[0, 1, 2].map((k) => (
                <b key={k} className={lv > k ? "lit" : ""} />
              ))}
            </i>
          </li>
        ))}
      </ul>

      {flying && gateSignals.length > 0 && (
        <div className="run-pilot-gates" title={zh ? "每格是一个 NAND 门这一刻的输出" : "each cell is one NAND gate's output right now"}>
          {gateSignals.map((v, i) => (
            <i key={i} className={`${v ? "hi" : ""} ${i >= gateSignals.length - 3 ? "out" : ""}`} />
          ))}
        </div>
      )}

      </>)}

      {expanded && (<footer>
        {flying ? (
          <code>
            in 0x{pl.word.toString(16).padStart(3, "0")} → out {outputs.slice().reverse().join("")} · {zh ? `决策 ${pl.decisions}` : `${pl.decisions} decisions`}
          </code>
        ) : (
          <code>{zh ? "按 E 交给大脑" : "Press E to hand over"}</code>
        )}
        <button type="button" className="run-ctrl-btn" onClick={onToggle}>
          {flying ? (zh ? "[E] 我来飞" : "[E] Take over") : zh ? "[E] 大脑来飞" : "[E] Brain flies"}
        </button>
      </footer>)}
    </aside>
  );
}
