"use client";

/* ── BrainPanel ──────────────────────────────────────────────────────────────
   The expedition brain's real gate diagram + truth table. The netlist is the
   same buildExpeditionNetlist output that gets sealed to /tapeout, so the
   diagram shows the exact gates whose bytes the wallet will sign. The truth
   table is computed gate-by-gate from the real netlist — never restated from
   the game rule — and every input bit is pokable live.
   ───────────────────────────────────────────────────────────────────── */

import { useEffect, useMemo, useState } from "react";
import Circuit, { type CircuitLabels } from "@/app/components/ui/Circuit";
import { CHIP_CATALOG, MAX_CHIPS, TRIGGER_EVENTS } from "@/sim/expedition/catalog";
import { buildExpeditionNetlist } from "@/sim/expedition/compiler";
import { evalWord } from "@/sim/netlist";
import type { ChipRuntime, ExpeditionState } from "@/sim/expedition/types";

interface Props {
  state: ExpeditionState;
  lang: "zh" | "en";
  open: boolean;
  onClose: () => void;
}

export default function BrainPanel({ state, lang, open, onClose }: Props) {
  const zh = lang === "zh";
  const t = (z: string, e: string) => (zh ? z : e);
  const [word, setWord] = useState(0);
  const chips = state.chips;

  const netlist = useMemo(() => buildExpeditionNetlist(chips), [chips]);
  const nIn = netlist.nIn;
  const nOut = netlist.nOut;

  // Default word: light the first mounted chip's event bit and its ready bit,
  // so the diagram opens mid-decision instead of all-zero.
  const defaultWord = useMemo(() => {
    const rt = chips[0];
    const def = rt ? CHIP_CATALOG[rt.chipId] : null;
    if (!def) return (1 << TRIGGER_EVENTS.length) as number;
    const bit = TRIGGER_EVENTS.indexOf(def.event);
    return bit >= 0 ? (1 << bit) | (1 << TRIGGER_EVENTS.length) : 1 << TRIGGER_EVENTS.length;
  }, [chips]);

  useEffect(() => {
    if (open) setWord(defaultWord);
  }, [open, defaultWord]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const chipName = (slot: number): [string, string] | null => {
    const rt = chips[slot];
    const def = rt ? CHIP_CATALOG[rt.chipId] : null;
    return def ? [def.nameEn, def.nameZh] : null;
  };

  const labels: CircuitLabels = useMemo(() => {
    const inputs: [string, string][] = TRIGGER_EVENTS.map((ev, i) => [ev, ev]);
    for (let slot = 0; slot < MAX_CHIPS; slot++) {
      inputs.push([`CH-${slot + 1} RDY`, `CH-${slot + 1} 就绪`]);
    }
    const outputs: [string, string][] = Array.from({ length: MAX_CHIPS }, (_, slot) => {
      const name = chipName(slot);
      return name
        ? [`FIRE: ${name[0]}`, `开火：${name[1]}`]
        : [`CH-${slot + 1} --`, `CH-${slot + 1} --`];
    });
    return { inputs, outputs };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chips]);

  const wordOut = useMemo(() => evalWord(netlist, word), [netlist, word]);

  const toggleBit = (bit: number) => setWord((w) => w ^ (1 << bit));

  const total = 1 << nIn;

  if (!open) return null;

  return (
    <div className="run-brain-backdrop" onClick={onClose}>
      <div className="run-brain-panel" onClick={(e) => e.stopPropagation()}>
        <header className="run-brain-head">
          <div>
            <span className="run-specimen-tag">
              {t("远征大脑 · 真实 NAND 网表", "EXPEDITION BRAIN · LIVE NAND NETLIST")}
            </span>
            <p className="run-brain-sub">
              {t(
                `${netlist.gates.length} 个 NAND 门 · 输入 ${nIn} 位 · 输出 ${nOut} 位`,
                `${netlist.gates.length} NAND gates · ${nIn}-bit input · ${nOut}-bit output`
              )}
            </p>
          </div>
          <button type="button" className="run-brain-close" onClick={onClose} aria-label={t("关闭", "Close")}>
            ✕
          </button>
        </header>

        <div className="run-brain-body">
          <div className="run-brain-left">
            <Circuit netlist={netlist} word={word} labels={labels} className="run-brain-circuit" />

            <div className="run-poke-block">
          <p className="run-poke-hint">
            {t(
              `点击翻转任意输入位：前 ${TRIGGER_EVENTS.length} 位是触发事件，后 ${MAX_CHIPS} 位是各槽就绪位。输出即各槽的开火位 —— 与流片到 X Layer 的字节完全一致。`,
              `Click any input bit to flip it: the first ${TRIGGER_EVENTS.length} are trigger events, the last ${MAX_CHIPS} are per-slot ready bits. The outputs are the fire bits — the exact logic that gets taped out.`
            )}
          </p>
          <div className="run-poke-bits">
            {Array.from({ length: nIn }, (_, i) => {
              const isEvent = i < TRIGGER_EVENTS.length;
              const ev = isEvent ? TRIGGER_EVENTS[i] : null;
              const slot = i - TRIGGER_EVENTS.length;
              const label = isEvent
                ? t(ev!, ev!)
                : t(`CH-${slot + 1} 就绪`, `CH-${slot + 1} RDY`);
              const on = ((word >>> i) & 1) === 1;
              return (
                <button
                  key={i}
                  type="button"
                  className={`run-poke-bit ${on ? "on" : ""} ${isEvent ? "event" : "ready"}`}
                  onClick={() => toggleBit(i)}
                  title={`bit ${i}: ${label}`}
                >
                  {label}
                </button>
              );
            })}
            <span className="run-poke-out">
              {Array.from({ length: nOut }, (_, slot) => {
                const name = chipName(slot);
                const fire = ((wordOut >>> slot) & 1) === 1;
                return (
                  <b key={slot} className={fire ? "on" : ""}>
                    {name ? name[zh ? 1 : 0] : `CH-${slot + 1}`}
                  </b>
                );
              })}
            </span>
          </div>
            </div>
          </div>

          <div className="run-brain-right">
            <div className="run-truth-block">
          <p className="run-poke-hint">
            {t(
              `抽样真值表 —— 每一行都由真实门电路逐门算出，而整套网表已对全部 2^${nIn} = ${total.toLocaleString()} 个输入字逐位核对：`,
              `Sampled truth table — every row is computed gate-by-gate from the real netlist, and the whole netlist is verified bit-for-bit across all 2^${nIn} = ${total.toLocaleString()} input words:`
            )}
          </p>
          <div className="run-truth-scroll">
          <table className="run-truth-table">
            <thead>
              <tr>
                <th />
                {TRIGGER_EVENTS.map((ev) => (
                  <th key={ev} title={ev}>{ev.slice(0, 6)}</th>
                ))}
                {Array.from({ length: MAX_CHIPS }, (_, slot) => (
                  <th key={`r${slot}`} className="rdy">
                    {t(`就绪${slot + 1}`, `RDY${slot + 1}`)}
                  </th>
                ))}
                {Array.from({ length: MAX_CHIPS }, (_, slot) => {
                  const name = chipName(slot);
                  return (
                    <th key={`f${slot}`} className="fire" title={name ? name[zh ? 1 : 0] : `CH-${slot + 1}`}>
                      {name ? name[zh ? 1 : 0].slice(0, 6) : `CH-${slot + 1}`}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {[
                0b00000000000,
                ...chips.flatMap((rt, slot) => {
                  const def = CHIP_CATALOG[rt.chipId];
                  if (!def) return [];
                  const bit = TRIGGER_EVENTS.indexOf(def.event);
                  if (bit < 0) return [];
                  return [1 << TRIGGER_EVENTS.length + slot, 1 << bit, (1 << bit) | (1 << TRIGGER_EVENTS.length + slot)];
                }),
              ].map((w) => {
                const out = evalWord(netlist, w);
                const now = w === word;
                return (
                  <tr
                    key={w}
                    className={now ? "now" : ""}
                    onClick={() => setWord(w)}
                    title={t("点击载入此输入字", "Click to load this input word")}
                  >
                    <td className="rowname">{now ? t("当前", "NOW") : `0x${w.toString(16)}`}</td>
                    {TRIGGER_EVENTS.map((_, i) => (
                      <td key={`i${i}`} className={((w >>> i) & 1) === 1 ? "b on" : "b"}>{(w >>> i) & 1}</td>
                    ))}
                    {Array.from({ length: MAX_CHIPS }, (_, slot) => (
                      <td key={`r${slot}`} className={((w >>> (TRIGGER_EVENTS.length + slot)) & 1) === 1 ? "b rdy on" : "b rdy"}>
                        {(w >>> (TRIGGER_EVENTS.length + slot)) & 1}
                      </td>
                    ))}
                    {Array.from({ length: MAX_CHIPS }, (_, slot) => (
                      <td key={`f${slot}`} className={((out >>> slot) & 1) === 1 ? "b fire on" : "b fire"}>
                        {(out >>> slot) & 1}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
