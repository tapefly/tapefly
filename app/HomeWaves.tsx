"use client";

/* [01] The expedition: the real 12-wave campaign (sim/expedition/catalog.ts)
   as a ruler that fills as you scroll, with each wave's own brief on hover,
   then the four beats of a run. The chip card counts the brain growing from
   5 to 7 gates, which is what picking a chip upgrade really does. */

import { useEffect, useRef, useState } from "react";
import { useLang } from "./i18n/client";
import { TIMER_WAVES, GATE_BUDGET, DANGER_MAX, DANGER_HP } from "@/sim/expedition/catalog";

function shortTitle(s: string): string {
  const i = s.indexOf("·");
  return (i >= 0 ? s.slice(i + 1) : s).trim();
}

export default function HomeWaves() {
  const { t } = useLang();
  const ruler = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLLIElement>(null);
  const [pick, setPick] = useState(0);
  const [gates, setGates] = useState(5);

  // scroll-linked fill: 0 when the ruler enters the lower edge, 1 near the top third
  useEffect(() => {
    const el = ruler.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { el.style.setProperty("--p", "1"); return; }
    let raf = 0;
    const update = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const p = Math.min(1, Math.max(0, (vh * 0.9 - r.top) / (vh * 0.55)));
      el.style.setProperty("--p", p.toFixed(3));
      el.classList.toggle("boss-lit", p >= 0.999);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); };
  }, []);

  // the chip card: 5 gates, then a chip upgrade adds 2
  useEffect(() => {
    const el = chip.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setGates(7); return; }
    let timer = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      timer = window.setTimeout(() => setGates(7), 700);
    }, { threshold: 0.6 });
    io.observe(el);
    return () => { io.disconnect(); clearTimeout(timer); };
  }, []);

  const w = TIMER_WAVES[pick];

  return (
    <section id="expedition" className="h3-sec">
      <div className="h3-wrap">
        <div className="h3-head" data-reveal>
          <p className="h3-num">[01] {t("远征", "The expedition")}</p>
          <h2 className="h3-h2">{t(<>十二波虫潮，<br />最后是 <span className="h3-amber">MATRIARCH-08</span>。</>, <>Twelve waves of swarm,<br />then <span className="h3-amber">MATRIARCH-08</span>.</>)}</h2>
        </div>

        <div ref={ruler} className="h3-ruler" data-reveal onMouseLeave={() => setPick(0)}>
          <div className="h3-ruler-fill" aria-hidden="true" />
          <ol>
            {TIMER_WAVES.map((wave, i) => (
              <li
                key={i}
                className={`${wave.boss ? `boss ${wave.boss}` : ""}${pick === i ? " on" : ""}`}
                style={{ ["--i" as string]: i }}
                onMouseEnter={() => setPick(i)}
                onFocus={() => setPick(i)}
                tabIndex={0}
              >
                <b>{String(i + 1).padStart(2, "0")}</b>
                <span>{shortTitle(t(wave.titleZh, wave.titleEn))}</span>
              </li>
            ))}
          </ol>
          <p className="h3-ruler-brief" aria-live="polite">
            <code>{t(`第 ${pick + 1} 波`, `Wave ${pick + 1}`)}{w.boss === "final" ? t(" · 最终首领", " · final boss") : w.boss === "mini" ? t(" · 中期首领", " · mid-boss") : ""}</code>
            <span key={pick}>{t(w.briefZh, w.briefEn)}</span>
          </p>
        </div>

        <ol className="h3-beats">
          <li data-reveal style={{ ["--rd" as string]: "0ms" }}>
            <span className="rk tl" /><span className="rk br" />
            <small>{t("1 · 打一波", "1 · Fight a wave")}</small>
            <h3>{t("你只管走位", "Just move")}</h3>
            <p>{t("枪会自己瞄准开火。冲刺无敌，擦弹充能，攒满就超频。", "Guns aim and fire by themselves. Dash through danger, graze to charge, then overclock.")}</p>
          </li>
          <li ref={chip} className="hot" data-reveal style={{ ["--rd" as string]: "90ms" }}>
            <span className="rk tl" /><span className="rk br" />
            <small>{t("2 · 升级三选一", "2 · Pick one of three")}</small>
            <h3>{t("选芯片，就是往大脑里加门", "A chip upgrade adds gates to the brain")}</h3>
            <div className="h3-upcard">
              <div className="h3-mini" aria-hidden="true">
                {Array.from({ length: 7 }, (_, i) => <i key={i} className={i < gates ? (i >= 5 ? "new" : "on") : ""} />)}
              </div>
              <code>{t("大脑", "brain")} <b>{gates}</b> / {GATE_BUDGET} {t("门", "gates")}</code>
              <code className="dim">Dash-End Arc Core · +2 NAND</code>
            </div>
            <p>{t("也可以跳过，换一点糖，让大脑保持精简。", "Or skip it for a little sugar and keep the brain lean.")}</p>
          </li>
          <li data-reveal style={{ ["--rd" as string]: "180ms" }}>
            <span className="rk tl" /><span className="rk br" />
            <small>{t("3 · 商店", "3 · Shop")}</small>
            <h3>{t("用糖换武器和芯片", "Trade sugar for weapons and chips")}</h3>
            <p>{t("武器 6 槽、NAND 芯片 4 槽，再加道具。可以刷新，也可以锁住想要的那件。", "Six weapon slots, four NAND chip slots, plus items. Reroll, or lock the one you want.")}</p>
          </li>
          <li data-reveal style={{ ["--rd" as string]: "270ms" }}>
            <span className="rk tl" /><span className="rk br" />
            <small>{t("4 · 下一波", "4 · Next wave")}</small>
            <h3>{t(`危险等级 0 – ${DANGER_MAX}`, `Danger 0 – ${DANGER_MAX}`)}</h3>
            <p>{t(`每升一级，敌人血量与伤害 +${Math.round(DANGER_HP * 100)}%，精英更多。通关才能解锁更高的危险。`, `Each level: enemies +${Math.round(DANGER_HP * 100)}% HP and damage, more elites. Win to unlock the next.`)}</p>
          </li>
        </ol>
      </div>
    </section>
  );
}
