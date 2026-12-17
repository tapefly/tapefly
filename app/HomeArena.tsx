"use client";

/* The home page: a specimen plate of a fly whose brain is a chip.
     hero  the plate (anatomy = the circuit's 12 inputs and 3 outputs)
     [01]  the expedition: 12 real waves, the four beats of a run
     [02]  who flies: the real engine, flown by the official circuit; press E
     [03]  the specimen cabinet: the 11 strains
     [04]  the chip: the official circuit as a die, with the on-chain facts
     [05]  three doors, and the way in
   One live run (HomeLiveRun) drives every chip on the page through
   app/homeBrainBus.ts. Styles live in app/home3.css (prefix h3-). */

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useLang } from "./i18n/client";
import ContinueWorkshop from "./ContinueWorkshop";
import HomePlate from "./HomePlate";
import HomeWaves from "./HomeWaves";
import HomeLiveRun from "./HomeLiveRun";
import HomeStrains from "./HomeStrains";
import HomeDie, { type ChainFacts } from "./HomeDie";
import { WLEVELS } from "@/sim/workshop/levels";
import "./home3.css";

const CAMPAIGN_COUNT = WLEVELS.filter((l) => l.chapter !== 0).length;

function useReveal(root: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    el.classList.add("js");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
      el.querySelectorAll("[data-reveal]").forEach((n) => n.classList.add("is-in"));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add("is-in");
          io.unobserve(e.target);
        }
      }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
    el.querySelectorAll("[data-reveal]").forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [root]);
}

function TapeoutDoor() {
  const { t } = useLang();
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/v1/brains", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (live) setN(Array.isArray(d.brains) ? d.brains.length : 0); })
      .catch(() => { if (live) setN(null); });
    return () => { live = false; };
  }, []);
  return (
    <span className="h3-door-go">
      {n && n > 0 ? t(`${n} 个玩家大脑已流片 →`, `${n} player brains taped out →`) : t("成为第一个流片的玩家 →", "Be the first player to tape out →")}
    </span>
  );
}

export default function HomeArena({ facts }: { facts: ChainFacts }) {
  const { t } = useLang();
  const root = useRef<HTMLDivElement>(null);
  useReveal(root);

  return (
    <div ref={root} className="h3">
      {/* ── hero ─────────────────────────────────────────────────────────── */}
      <section className="h3-hero">
        <div className="h3-wrap">
          <div className="h3-hero-top">
            <div className="h3-hero-copy">
              <p className="h3-eyebrow">PLATE 01 — <i>Drosophila melanogaster</i> · {t("培养皿远征", "Petri Expedition")}</p>
              <h1 className="h3-h1 h3-h1-long">
                {t(
                  <><span className="ln">50 个 NAND 门做成的大脑，</span><span className="ln">已经流片到 X Layer。</span><span className="ln">它每秒做 10 次决定，替你打完十二波虫潮；</span><span className="ln">你负责商店和升级，随时按 <span className="h3-amber">E</span> 接管。</span></>,
                  <><span className="ln">A brain made of 50 NAND gates,</span><span className="ln">taped out on X Layer.</span><span className="ln">It decides 10 times a second and fights all twelve waves for you;</span><span className="ln">you handle the shop and upgrades, and press <span className="h3-amber">E</span> to take over.</span></>
                )}
              </h1>
            </div>
            <div className="h3-hero-side">
              <p className="h3-lede">
                {t(
                  "波与波之间逛商店、叠属性、合武器，给 NAND 大脑接线。按 E，让大脑替你飞，每秒决策 10 次。",
                  "Between waves: shop, stack stats, combine weapons, wire your NAND brain. Press E and the brain flies for you, ten decisions a second."
                )}
              </p>
              <div className="h3-row">
                <Link className="h3-btn primary" href="/run">{t("开始远征 →", "Play the expedition →")}</Link>
                <Link className="h3-btn" href="/brains">{t("我的大脑", "My brain")}</Link>
                <ContinueWorkshop />
              </div>
              <p className="h3-free">{t("免费开玩 · 无需注册 · 想领 BEM 再连钱包", "Free to play · no sign-up · connect a wallet only for BEM")}</p>
            </div>
          </div>
          <HomePlate circuitId={facts.circuitId} chainId={facts.chainId} />
        </div>
      </section>

      <HomeWaves />
      <HomeLiveRun circuitId={facts.circuitId} />
      <HomeStrains />
      <HomeDie facts={facts} />

      {/* ── [05] three doors ─────────────────────────────────────────────── */}
      <section id="doors" className="h3-sec">
        <div className="h3-wrap">
          <div className="h3-head" data-reveal>
            <p className="h3-num">[05] {t("三扇门", "Three doors")}</p>
            <h2 className="h3-h2">{t("飞完一局，还有三扇门。", "After a run, three more doors.")}</h2>
          </div>
          <div className="h3-doors">
            <Link href="/workshop" className="h3-door" data-reveal style={{ ["--rd" as string]: "0ms" }}>
              <span className="rk tl" /><span className="rk br" />
              <small>{t("训练 · 工坊", "Training · Workshop")}</small>
              <b>{t(`${CAMPAIGN_COUNT} 关，从翅膀到记忆`, `${CAMPAIGN_COUNT} levels, from wings to memory`)}</b>
              <span>{t("前 3 关手把手教，一路学到记忆、节拍和计数。", "The first three teach you; then memory, rhythm and counting.")}</span>
              <span className="h3-door-go">{t("进入工坊 →", "Enter the workshop →")}</span>
            </Link>
            <Link href="/brawl" className="h3-door" data-reveal style={{ ["--rd" as string]: "90ms" }}>
              <span className="rk tl" /><span className="rk br" />
              <small>{t("训练 · Brawl", "Training · Brawl")}</small>
              <b>{t("两只果蝇，一个培养皿", "Two flies, one dish")}</b>
              <span>{t("同一个大脑、同一个种子，结果永远一样。", "Same brain, same seed, same fight, every time.")}</span>
              <span className="h3-door-go">{t("去对战 →", "Go fight →")}</span>
            </Link>
            <Link href="/tapeout" className="h3-door hot" data-reveal style={{ ["--rd" as string]: "180ms" }}>
              <span className="rk tl" /><span className="rk br" />
              <small>{t("流片 · 我的大脑", "Tape-out · My brain")}</small>
              <b>{t("把你的大脑做成芯片", "Make your brain a chip")}</b>
              <span>{t("通关后一键流片到 X Layer，铸造电路 NFT，4,096 种输入链上核验。", "After a clear, tape it out to X Layer in one click: a circuit NFT, all 4,096 inputs checked on chain.")}</span>
              <TapeoutDoor />
            </Link>
          </div>
        </div>
      </section>

      {/* ── the way in ───────────────────────────────────────────────────── */}
      <section className="h3-end">
        <div className="h3-wrap" data-reveal>
          <svg className="h3-flyby" viewBox="0 0 64 64" aria-hidden="true">
            <ellipse cx="18" cy="30" rx="15" ry="6.5" transform="rotate(-22 18 30)" className="w" />
            <ellipse cx="46" cy="30" rx="15" ry="6.5" transform="rotate(22 46 30)" className="w" />
            <ellipse cx="32" cy="42" rx="7" ry="11" fill="#c9822e" />
            <ellipse cx="32" cy="28" rx="6.5" ry="7" fill="#a9692a" />
            <circle cx="27" cy="17" r="4" fill="#e3303e" /><circle cx="37" cy="17" r="4" fill="#e3303e" />
          </svg>
          <p className="h3-num">{t("免费开玩 · 不用懂电路", "Free · no circuits required")}</p>
          <h2 className="h3-h2 h3-h2-xl">{t("先飞第一波。", "Fly the first wave.")}</h2>
          <Link className="h3-btn primary big" href="/run">{t("开始远征 →", "Play the expedition →")}</Link>
          <p className="h3-credit"><span>{t("构建于", "Built on")}</span> <b>TapeOut</b> · <b>X Layer</b> · {t("独立项目，非 TapeOut 官方出品", "an independent project, not made by the TapeOut team")}</p>
        </div>
      </section>
    </div>
  );
}
