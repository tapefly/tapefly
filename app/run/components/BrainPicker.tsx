"use client";

/* Start-screen choice of who flies. "Brain" hands the controls to a real NAND
   circuit: the official circuit #1 (byte-identical to the one on X Layer), a
   house brain, or any brain code written in /build. Each choice is checked on
   all 4,096 input words before it is allowed to fly. */
import { useMemo, useState } from "react";
import Link from "next/link";
import { housePilots, pilotById, pilotFromCode, verifyPilot, OFFICIAL_BYTES_SHA256 } from "@/sim/expedition/pilot";
import type { BrainRecord } from "../progress";

interface Props {
  lang: "zh" | "en";
  pilot: "you" | "brain";
  brainId: string;
  records: Record<string, BrainRecord>;
  onPilot: (p: "you" | "brain") => void;
  onBrain: (id: string) => void;
}

export default function BrainPicker({ lang, pilot, brainId, records, onPilot, onBrain }: Props) {
  const zh = lang === "zh";
  const t = (z: string, e: string) => (zh ? z : e);
  const [code, setCode] = useState(brainId.startsWith("code:") ? brainId.slice(5) : "");
  const [codeErr, setCodeErr] = useState<string | null>(null);
  const brains = housePilots();
  const chosen = pilotById(brainId) ?? brains[0];
  const report = useMemo(() => verifyPilot(chosen), [chosen.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const onChainMatch = chosen.source === "onchain" && report.sha256 === OFFICIAL_BYTES_SHA256;

  const load = () => {
    try {
      const b = pilotFromCode(code);
      const r = verifyPilot(b);
      if (r.mismatch !== null) throw new Error("mismatch");
      setCodeErr(null);
      onBrain(b.id);
    } catch {
      setCodeErr(t("这不是有效的大脑码（应以 p1. 开头）", "Not a valid brain code (it starts with p1.)"));
    }
  };

  const rec = (id: string) => {
    const r = records[id];
    if (!r) return null;
    return r.won ? t(`已通关 · 危险 ${r.danger}`, `cleared · danger ${r.danger}`) : t(`最远第 ${r.wave} 波`, `best: wave ${r.wave}`);
  };

  return (
    <div className="run-pilot-pick">
      <div className="run-pilot-who" role="radiogroup" aria-label={t("谁来飞", "Who flies")}>
        <span>{t("谁来飞", "Who flies")}</span>
        <button type="button" role="radio" aria-checked={pilot === "you"} className={pilot === "you" ? "on" : ""} onClick={() => onPilot("you")}>
          {t("我来飞", "Me")}
        </button>
        <button type="button" role="radio" aria-checked={pilot === "brain"} className={pilot === "brain" ? "on" : ""} onClick={() => onPilot("brain")}>
          {t("NAND 大脑来飞", "A NAND brain")}
        </button>
      </div>

      {pilot === "brain" && (
        <>
          <ul className="run-pilot-list" role="radiogroup" aria-label={t("选择大脑", "Choose a brain")}>
            {brains.map((b) => (
              <li key={b.id}>
                <button type="button" role="radio" aria-checked={chosen.id === b.id} className={chosen.id === b.id ? "on" : ""} onClick={() => onBrain(b.id)}>
                  <b>
                    {zh ? b.nameZh : b.nameEn}
                    {b.source === "onchain" && <span className="run-pilot-src onchain">{t("链上", "ON-CHAIN")}</span>}
                  </b>
                  <code>{b.netlist.gates.length} NAND</code>
                  <span>{zh ? b.noteZh : b.noteEn}</span>
                  {rec(b.id) && <em>{rec(b.id)}</em>}
                </button>
              </li>
            ))}
          </ul>

          <div className="run-pilot-code">
            <input
              value={code}
              onChange={(e: { target: { value: string } }) => setCode(e.target.value)}
              placeholder={t("粘贴你在 /build 写的大脑码 p1.…", "Paste a brain code from /build: p1.…")}
              spellCheck={false}
              aria-label={t("大脑码", "Brain code")}
            />
            <button type="button" className="run-ctrl-btn" onClick={load} disabled={!code.trim()}>
              {t("装载", "Load")}
            </button>
            <Link href="/build" className="run-pilot-link">{t("去写一个 →", "Write one →")}</Link>
          </div>
          {codeErr && <p className="run-pilot-err">{codeErr}</p>}
          {chosen.source === "yours" && (
            <p className="run-pilot-note">
              {t("已装载你的大脑", "Your brain is loaded")}
              {rec(chosen.id) ? ` · ${rec(chosen.id)}` : ""}
            </p>
          )}

          <p className="run-pilot-proof">
            <span className={report.mismatch === null ? "c-yeast" : "c-eye"}>
              {report.mismatch === null ? "✓" : "✗"} {report.checked.toLocaleString()} / {report.total.toLocaleString()}
            </span>
            {t(" 种输入逐一验证 · ", " inputs checked · ")}
            {report.gates} NAND · {t("深度", "depth")} {report.depth} · {report.bytesLength} {t("字节", "bytes")}
            <br />
            <code>SHA-256 {report.sha256.slice(0, 10)}…{report.sha256.slice(-6)}</code>
            {onChainMatch && <b className="c-agar">{t(" · 与 X Layer 1 号电路字节一致", " · byte-identical to X Layer circuit #1")}</b>}
          </p>
          <p className="run-pilot-how">
            {t(
              "大脑每秒做 10 次决定：觅食、逃离、追猎还是驻守，以及要不要巨纤维逃逸冲刺。你负责升级和商店。",
              "The brain decides 10 times a second: forage, evade, hunt or hold, and whether to fire the Giant Fibre escape dash. You handle the upgrades and the shop."
            )}
          </p>
        </>
      )}
    </div>
  );
}
