"use client";

/* [04] The chip: the official circuit drawn as a die, with the facts a judge
   can check etched in its corners. On first sight it is "exposed" (a light bar
   sweeps across and the gates etch in column by column), the verified count
   runs up to 4,096, and then it keeps lighting with the live brain. Every
   number here comes from config/tapeout.json, passed in by app/page.tsx; the
   layout itself is drawn from the netlist (HomeDieLayout). */

import { useEffect, useRef, useState } from "react";
import { useLang } from "./i18n/client";
import HomeDieLayout from "./HomeDieLayout";
import { DEPTH, GATE_COUNT } from "./homeBrainBus";

export interface ChainFacts {
  chainId: number;
  circuitId: number;
  processor: string;
  txHash: string;
  tapedOutAt: string;
  bytesSha256: string;
}

const short = (h: string, a = 6, b = 4) => `${h.slice(0, a)}…${h.slice(-b)}`;
const EXPLORER = "https://www.okx.com/web3/explorer/xlayer";
const TOTAL = 4096;

export default function HomeDie({ facts }: { facts: ChainFacts }) {
  const { t } = useLang();
  const die = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(TOTAL);

  useEffect(() => {
    const el = die.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { el.classList.add("exposed"); return; }
    let raf = 0;
    setN(0);
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      el.classList.add("exposed");
      const t0 = performance.now() + 900;
      const run = (now: number) => {
        const p = Math.min(1, Math.max(0, (now - t0) / 1100));
        const eased = 1 - Math.pow(1 - p, 3);
        setN(Math.round(eased * TOTAL));
        if (p < 1) raf = requestAnimationFrame(run);
      };
      raf = requestAnimationFrame(run);
    }, { threshold: 0.35 });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  const mark = `TF-${GATE_COUNT}N-D${DEPTH}`;

  return (
    <section id="chip" className="h3-sec">
      <div className="h3-wrap">
        <div className="h3-head" data-reveal>
          <p className="h3-num">[04] {t("芯片", "The chip")}</p>
          <h2 className="h3-h2">{t("它的大脑，在 X Layer 上。", "Its brain is on X Layer.")}</h2>
        </div>

        <div ref={die} className="h3-die">
          <span className="rk tl" /><span className="rk tr" /><span className="rk bl" /><span className="rk br" />
          <span className="h3-etch tl">{mark}</span>
          <span className="h3-etch tr">X LAYER · {facts.chainId}</span>
          <span className="h3-etch bl">SHA-256 {short(facts.bytesSha256, 12, 8)}</span>
          <span className="h3-etch br">{facts.tapedOutAt}</span>
          <div className="h3-sweep" aria-hidden="true" />
          <HomeDieLayout />
          <div className="h3-stamp" aria-hidden="true">
            <b>{n.toLocaleString("en-US")}</b><span>/ {TOTAL.toLocaleString("en-US")}</span>
            <em>{t("链上一致", "match on chain")}</em>
          </div>
        </div>

        <dl className="h3-facts" data-reveal>
          <div><dt>{t("链", "Chain")}</dt><dd>X Layer {t("主网", "mainnet")} ({facts.chainId})</dd></div>
          <div><dt>{t("处理器", "Processor")}</dt><dd><a href={`${EXPLORER}/address/${facts.processor}`} target="_blank" rel="noreferrer">{facts.processor}</a></dd></div>
          <div><dt>{t("官方大脑", "Official brain")}</dt><dd>{t("电路", "Circuit")} #{facts.circuitId} · {GATE_COUNT} NAND · {t("深度", "depth")} {DEPTH} · 12 → 3</dd></div>
          <div><dt>{t("网表 SHA-256", "Netlist SHA-256")}</dt><dd className="h3-hash">{facts.bytesSha256}</dd></div>
          <div><dt>{t("流片交易", "Tape-out tx")}</dt><dd><a href={`${EXPLORER}/tx/${facts.txHash}`} target="_blank" rel="noreferrer">{short(facts.txHash, 8, 6)}</a> · {facts.tapedOutAt}</dd></div>
          <div><dt>{t("核验", "Verified")}</dt><dd className="h3-amber">{t("全部 4,096 种输入在链上复算一致", "All 4,096 inputs match on chain")}</dd></div>
        </dl>
        <div className="h3-row" data-reveal>
          <a className="h3-btn" href="/verify">{t("自己核验 →", "Verify it yourself →")}</a>
          <a className="h3-btn" href="/buildx">{t("活动期间新增 →", "Built during the hackathon →")}</a>
          <a className="h3-btn ghost" href="/llms.txt">llms.txt</a>
        </div>
      </div>
    </section>
  );
}
