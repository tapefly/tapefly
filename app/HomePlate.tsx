"use client";

/* The hero: a natural-history specimen plate of the fly, where the anatomy *is*
   the circuit's interface. Antennae, eyes, the central complex and the abdomen
   are the 12 input bits; the wings and the giant fibre are the 3 output bits;
   the brain is the 50-gate chip in the magnifier.

   Motion:
   - intro (CSS only, runs before hydration): crop marks, wings drawn as lines,
     body inked in, leader lines out, labels decode, the chip powers up;
   - live: each brain decision on the bus lights the labels of the senses it
     felt and the output it fired, and the chip in the magnifier;
   - hover (fine pointers): a microscope lens follows the cursor and X-rays the
     fly down to its wiring. */

import { useEffect, useRef } from "react";
import { useLang } from "./i18n/client";
import { BEHAVIOR_EN, BEHAVIOR_ZH } from "@/sim/expedition/pilot";
import HomeChip from "./HomeChip";
import { FlyDefs, FlyGhost, FlyInk, FlyLines, FlyUnder } from "./HomeFlyArt";
import { GATE_COUNT, DEPTH, senseLevels, subscribeBrain } from "./homeBrainBus";

type Label = {
  id: string;
  side: "l" | "r";
  top: number;
  zh: string;
  en: string;
  bits: string;
  /** sense indices (0 food · 1 threat · 2 light · 3 novelty · 4 hunger · 5 previous move) */
  senses?: number[];
  out?: "gf" | "beh";
  line: string;
  dot: [number, number];
  t: number;
};

const LABELS: Label[] = [
  { id: "ant", side: "l", top: 5.4, zh: "触角 · 食物 / 新奇", en: "Antennae · food / novelty", bits: "IN · 4 bit", senses: [0, 3], line: "458,122 300,70 170,70", dot: [458, 122], t: 760 },
  { id: "eye", side: "l", top: 19.6, zh: "复眼 · 威胁 / 光照", en: "Eyes · threat / light", bits: "IN · 4 bit", senses: [1, 2], line: "442,196 320,150 170,150", dot: [442, 196], t: 840 },
  { id: "cx", side: "l", top: 51.8, zh: "中枢 · 上一步", en: "Central complex · last move", bits: "IN · 2 bit", senses: [5], line: "446,300 300,330 170,330", dot: [446, 300], t: 920 },
  { id: "gut", side: "l", top: 76.8, zh: "腹 · 饥饿", en: "Abdomen · hunger", bits: "IN · 2 bit", senses: [4], line: "440,470 300,470 170,470", dot: [440, 470], t: 1000 },
  { id: "gf", side: "r", top: 10.7, zh: "巨纤维 · 逃逸冲刺", en: "Giant fibre · escape dash", bits: "OUT · 1 bit", out: "gf", line: "530,322 600,236 740,100 830,100", dot: [530, 322], t: 1080 },
  { id: "wing", side: "r", top: 34.3, zh: "翅 · 行为", en: "Wings · behaviour", bits: "OUT · 2 bit", out: "beh", line: "667,376 790,232 830,232", dot: [667, 376], t: 1160 },
];

const GLYPHS = "01ΛΣΔ#&<>/\\|=+*NANDflyFLY";

function scramble(el: HTMLElement, text: string, delay: number, dur: number): () => void {
  let raf = 0;
  const t0 = performance.now() + delay;
  const tick = (now: number) => {
    const p = (now - t0) / dur;
    if (p < 0) { raf = requestAnimationFrame(tick); return; }
    if (p >= 1) { el.textContent = text; return; }
    const keep = Math.floor(text.length * p);
    let s = text.slice(0, keep);
    for (let i = keep; i < text.length; i++) s += text[i] === " " ? " " : GLYPHS[(Math.random() * GLYPHS.length) | 0];
    el.textContent = s;
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(raf); el.textContent = text; };
}

export default function HomePlate({ circuitId, chainId }: { circuitId: number; chainId: number }) {
  const { t, lang } = useLang();
  const plate = useRef<HTMLDivElement>(null);
  const behRef = useRef<HTMLSpanElement>(null);
  const insetBeh = useRef<HTMLSpanElement>(null);

  // labels decode once, during the intro
  useEffect(() => {
    const el = plate.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const stops = Array.from(el.querySelectorAll<HTMLElement>("[data-decode]")).map((n) =>
      scramble(n, n.dataset.decode ?? n.textContent ?? "", Number(n.dataset.t ?? 0), 520)
    );
    return () => stops.forEach((s) => s());
  }, [lang]);

  // live: light the senses the brain felt and the output it fired
  useEffect(() => {
    const el = plate.current;
    if (!el) return;
    const labs = new Map<string, HTMLElement[]>();
    el.querySelectorAll<HTMLElement | SVGElement>("[data-lab]").forEach((n) => {
      const id = (n as HTMLElement).dataset.lab!;
      labs.set(id, [...(labs.get(id) ?? []), n as HTMLElement]);
    });
    const set = (id: string, level: number) => labs.get(id)?.forEach((n) => { n.dataset.l = String(level); });
    let prevGf = 0;
    return subscribeBrain((f) => {
      const lv = senseLevels(f.word);
      const prevMove = (f.word >> 10) & 3;
      for (const L of LABELS) {
        if (L.senses) set(L.id, Math.min(2, Math.max(...L.senses.map((s) => (s === 5 ? (prevMove === 1 ? 2 : 1) : lv[s])))));
      }
      const gf = (f.out >> 2) & 1;
      set("gf", gf ? 3 : 0);
      if (gf && !prevGf) {
        labs.get("gf")?.forEach((n) => { n.dataset.f = n.dataset.f === "a" ? "b" : "a"; });
      }
      prevGf = gf;
      set("wing", f.pilot === "brain" ? 2 : 0);
      const beh = (lang === "zh" ? BEHAVIOR_ZH : BEHAVIOR_EN)[f.out & 3];
      if (behRef.current && behRef.current.textContent !== beh) behRef.current.textContent = beh;
      if (insetBeh.current && insetBeh.current.textContent !== beh) insetBeh.current.textContent = beh;
    });
  }, [lang]);

  // the microscope lens (mouse only)
  useEffect(() => {
    const el = plate.current;
    if (!el || !window.matchMedia("(pointer: fine)").matches) return;
    let raf = 0;
    let x = 0, y = 0;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = el.getBoundingClientRect();
      x = e.clientX - r.left;
      y = e.clientY - r.top;
      if (!raf) raf = requestAnimationFrame(() => {
        raf = 0;
        el.style.setProperty("--mx", `${x}px`);
        el.style.setProperty("--my", `${y}px`);
      });
    };
    const enter = (e: PointerEvent) => { if (e.pointerType === "mouse") el.classList.add("lens"); };
    const leave = () => el.classList.remove("lens");
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerleave", leave);
    };
  }, []);

  return (
    <figure className="h3-plate">
      <span className="rk tl" /><span className="rk tr" /><span className="rk bl" /><span className="rk br" />
      <div ref={plate} className="h3-plate-stage">
        <div className="h3-watermark" aria-hidden="true">TAPEFLY</div>
        <svg className="h3-fly" viewBox="0 40 1000 560" role="img" aria-label={t("果蝇解剖标本图：感官是电路的输入，翅膀和巨纤维是输出，大脑是一块 NAND 芯片", "Anatomical plate of the fly: its senses are the circuit's inputs, its wings and giant fibre are the outputs, its brain is a NAND chip")}>
          <FlyDefs />
          <g className="h3-cross"><line x1="500" y1="30" x2="500" y2="670" pathLength={1} /><line x1="40" y1="350" x2="960" y2="350" pathLength={1} /></g>
          <FlyUnder />
          <FlyInk />
          <FlyLines />
          <circle className="h3-mag" cx="500" cy="212" r="21" />
          {LABELS.map((L) => (
            <g key={L.id} className="h3-lead" data-lab={L.id}>
              <polyline className="draw" style={{ ["--t" as string]: `${L.t - 120}ms` }} points={L.line} pathLength={1} />
              <circle className="h3-dot" cx={L.dot[0]} cy={L.dot[1]} r="3" />
            </g>
          ))}
          <polyline className="h3-maglead draw" style={{ ["--t" as string]: "1240ms" }} points="516,226 640,404 756,415" pathLength={1} />
        </svg>

        {LABELS.map((L) => (
          <div key={L.id} className={`h3-lab ${L.side}`} data-lab={L.id} style={{ top: `${L.top}%`, ["--t" as string]: `${L.t}ms` }}>
            <span className="h3-lab-name">
              <span key={lang} data-decode={t(L.zh, L.en)} data-t={L.t}>{t(L.zh, L.en)}</span>
              {L.out === "beh" && <> · <span key={lang} ref={behRef} className="h3-amber">{t(BEHAVIOR_ZH[2], BEHAVIOR_EN[2])}</span></>}
            </span>
            <span className="h3-lab-bits">{L.bits}</span>
          </div>
        ))}

        <div className="h3-inset">
          <div className="h3-inset-head"><span>× 40 · {t("大脑", "brain")}</span><span>● <span key={lang} ref={insetBeh}>{t(BEHAVIOR_ZH[2], BEHAVIOR_EN[2])}</span></span></div>
          <HomeChip variant="inset" />
          <div className="h3-inset-foot">{GATE_COUNT} NAND · {t("深度", "depth")} {DEPTH} · {t("电路", "circuit")} #{circuitId}</div>
        </div>

        <div className="h3-xray" aria-hidden="true">
          <svg viewBox="0 40 1000 560" preserveAspectRatio="none">
            <defs>
              <pattern id="h3-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="rgba(115,245,193,.08)" /></pattern>
            </defs>
            <rect width="1000" height="700" fill="#041014" />
            <rect width="1000" height="700" fill="url(#h3-grid)" />
            <FlyGhost />
            <g fill="none" stroke="#f2b64b" strokeWidth="1.5" strokeLinejoin="round" className="h3-xwire">
              <path d="M458 122 V150 H484 V198" /><path d="M542 122 V150 H516 V198" />
              <path d="M442 196 H478" /><path d="M558 196 H522" />
              <path d="M446 300 H470 V232 H488" />
              <path d="M440 470 V404 H462 V306 H446" />
              <path d="M512 232 V280 H530 V322" />
              <path d="M530 322 H600 V352 H667 V376" />
              <path d="M470 322 H400 V352 H333 V376" />
            </g>
            <g fill="#06191e" stroke="#f2b64b" strokeWidth="1.2">
              {[[476, 141], [434, 191], [462, 295], [454, 399], [522, 275], [592, 347], [400, 347]].map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="16" height="10" rx="1.5" />)}
            </g>
            <g>
              {Array.from({ length: 9 }, (_, c) => Array.from({ length: c < 2 ? 4 : c < 6 ? 3 : 2 }, (_, r) => (
                <rect key={`${c}-${r}`} x={469 + c * 7} y={198 + r * 8} width="5" height="5" fill={(c + r) % 3 === 0 ? "#f2b64b" : "rgba(242,182,75,.35)"} />
              )))}
            </g>
            <g fill="rgba(115,245,193,.8)" fontFamily="ui-monospace, monospace" fontSize="10">
              <text x="540" y="182">NAND ×{GATE_COUNT}</text><text x="372" y="118">IN 0-1 · 6-7</text><text x="356" y="186">IN 2-5</text><text x="360" y="292">IN 10-11</text><text x="372" y="462">IN 8-9</text><text x="676" y="372">OUT 0-1</text><text x="540" y="318">OUT 2</text>
            </g>
          </svg>
        </div>
        <div className="h3-lens" aria-hidden="true"><i /></div>
      </div>
      <figcaption className="h3-plate-cap">
        <span>{t("图 1 — 感官即输入，翅与巨纤维即输出，大脑是一块 NAND 芯片", "FIG. 1 — senses are the inputs, wings and the giant fibre the outputs, the brain a NAND chip")}</span>
        <span className="h3-cap-r">X LAYER {chainId} · {t("电路", "CIRCUIT")} #{circuitId} · <b>4,096 / 4,096 {t("链上一致", "match on chain")}</b></span>
        <span className="h3-cap-hint">{t("把鼠标移到果蝇上，用显微镜看它的电路", "Hover the fly to see its wiring under the lens")}</span>
      </figcaption>
      <ul className="h3-legend">
        {LABELS.map((L) => <li key={L.id}><span>{t(L.zh, L.en)}</span><code>{L.bits}</code></li>)}
      </ul>
    </figure>
  );
}
