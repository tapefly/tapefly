"use client";

/* [03] The specimen cabinet: the 11 playable strains, straight from the
   character catalog. Each icon draws the strain's real mutation (ebony body,
   curled wings, legs where the antennae should be, four wings, bar eyes…).
   Locks read this visitor's own run progress, so a returning player sees what
   they have opened. */

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLang } from "./i18n/client";
import { CHARACTER_CATALOG, CHARACTER_ORDER } from "@/sim/expedition/catalog";
import { UNLOCKS, isUnlocked, loadProgress, type RunProgress } from "./run/progress";

const EMPTY: RunProgress = { bestWave: 0, wins: {}, last: { character: "standard", danger: 0 } };
const OPEN_AT_START = CHARACTER_ORDER.filter((id) => isUnlocked(EMPTY, id)).length;

const BODY: Record<string, string> = {
  standard: "#c9822e", brute: "#2b2421", rogue: "#e8c24a", curly: "#c9822e", antennapedia: "#b9772e",
  gfp: "#6fe3a0", vampire: "#a9692a", yeastfarmer: "#d4a663", logician: "#b07a3a", bithorax: "#c9822e", lone: "#c9822e",
};

function StrainIcon({ id }: { id: string }) {
  const body = BODY[id] ?? "#c9822e";
  const stripe = id === "brute" ? "#120e0c" : id === "rogue" ? "#a8862a" : id === "gfp" ? "#2f9a63" : "#6e3f17";
  const wing = (rot: number, cx: number, cy: number) => (
    <ellipse cx={cx} cy={cy} rx="15" ry="6.5" transform={`rotate(${rot} ${cx} ${cy})`} className="w" />
  );
  return (
    <svg viewBox="0 0 64 64" className={`h3-strain-ico s-${id}`} aria-hidden="true">
      {id === "curly" ? (
        <g className="w-curl"><path d="M27 30 C14 26 8 16 16 12 C20 16 22 22 27 27" /><path d="M37 30 C50 26 56 16 48 12 C44 16 42 22 37 27" /></g>
      ) : (
        <g>
          {wing(-22, 18, 32)}
          {wing(22, 46, 32)}
          {id === "bithorax" && <>{wing(-38, 20, 42)}{wing(38, 44, 42)}</>}
        </g>
      )}
      <g className="legs">
        <path d="M27 30 L18 26" /><path d="M27 33 L17 35" /><path d="M28 37 L20 43" />
        <path d="M37 30 L46 26" /><path d="M37 33 L47 35" /><path d="M36 37 L44 43" />
      </g>
      <ellipse cx="32" cy="44" rx="7" ry="11" fill={body} />
      <g fill={stripe}><rect x="25.5" y="40" width="13" height="2.2" /><rect x="25.5" y="44.5" width="13" height="2.2" /><rect x="26.5" y="49" width="11" height="2" /></g>
      <ellipse cx="32" cy="30" rx="6.5" ry="7" fill={body} />
      <ellipse cx="32" cy="19" rx="6.5" ry="5" fill={id === "brute" ? "#1d1816" : "#8a5a26"} />
      {id === "lone" ? (
        <g fill="#e3303e"><rect x="23.5" y="16" width="4" height="7" rx="1.5" /><rect x="36.5" y="16" width="4" height="7" rx="1.5" /></g>
      ) : (
        <g fill="#e3303e"><circle cx="27" cy="18" r="4" /><circle cx="37" cy="18" r="4" /></g>
      )}
      {id === "antennapedia" ? (
        <g className="legs"><path d="M30 14 L27 8 L23 7" /><path d="M34 14 L37 8 L41 7" /></g>
      ) : (
        <g className="ant"><path d="M30 14 Q29 10 27 8" /><path d="M34 14 Q35 10 37 8" /></g>
      )}
      {id === "vampire" && <path className="prob" d="M32 14 L32 4" />}
      {id === "logician" && <path className="mush" d="M28 21 Q32 13 36 21 M32 21 V25" />}
      {id === "yeastfarmer" && <g fill="#f3e3b5"><circle cx="12" cy="50" r="2.2" /><circle cx="16" cy="55" r="1.6" /><circle cx="52" cy="52" r="2" /><circle cx="48" cy="57" r="1.4" /></g>}
    </svg>
  );
}

export default function HomeStrains() {
  const { t } = useLang();
  const [progress, setProgress] = useState<RunProgress>(EMPTY);
  useEffect(() => { setProgress(loadProgress()); }, []);

  const opened = CHARACTER_ORDER.filter((id) => isUnlocked(progress, id)).length;

  return (
    <section id="strains" className="h3-sec">
      <div className="h3-wrap">
        <div className="h3-head h3-head-split" data-reveal>
          <div>
            <p className="h3-num">[03] {t("标本柜", "Specimen cabinet")}</p>
            <h2 className="h3-h2">{t(`${CHARACTER_ORDER.length} 个真实的果蝇品系。`, `${CHARACTER_ORDER.length} real fruit-fly strains.`)}</h2>
          </div>
          <p className="h3-aside">
            {t(
              "每个角色都是遗传学实验室里真实存在的突变：黑檀体、黄体、卷翅、触角足、双胸四翅……玩得越远，开得越多。",
              "Every character is a mutant that really exists in genetics labs: ebony, yellow, curly, antennapedia, bithorax… Play further to open more."
            )}
            <code>{t(`你已解锁 ${opened} / ${CHARACTER_ORDER.length}`, `You have opened ${opened} / ${CHARACTER_ORDER.length}`)}</code>
          </p>
        </div>
        <ul className="h3-strains">
          {CHARACTER_ORDER.map((id, i) => {
            const c = CHARACTER_CATALOG[id];
            const open = isUnlocked(progress, id);
            return (
              <li key={id} className={open ? "open" : "locked"} data-reveal style={{ ["--rd" as string]: `${(i % 6) * 50}ms` }}>
                <Link href="/run" className="h3-strain" aria-label={t(c.nameZh, c.nameEn)}>
                  <span className="h3-strain-no"><span>STRAIN {String(i + 1).padStart(2, "0")}</span><span>{open ? t("可选", "open") : t("未解锁", "locked")}</span></span>
                  <span className="h3-strain-art"><StrainIcon id={id} /></span>
                  <b>{t(c.nameZh, c.nameEn)}</b>
                  <em>{c.nameEn}</em>
                  <span className="h3-strain-d">{open ? t(c.descZh, c.descEn) : t(UNLOCKS[id]?.zh ?? "", UNLOCKS[id]?.en ?? "")}</span>
                </Link>
              </li>
            );
          })}
          <li className="h3-strain-cell-go" data-reveal style={{ ["--rd" as string]: "250ms" }}>
            <Link href="/run" className="h3-strain h3-strain-go">
              <span className="h3-strain-no"><span>{t("从这里开始", "Start here")}</span></span>
              <b>{t("挑一只，开飞。", "Pick one and fly.")}</b>
              <span className="h3-strain-d">
                {t(
                  `前 ${OPEN_AT_START} 个品系一开始就能选，其余的在远征里一路解锁。`,
                  `${OPEN_AT_START} strains are open from the start; the rest unlock as you play.`
                )}
              </span>
              <span className="h3-door-go">{t("开始远征 →", "Play the expedition →")}</span>
            </Link>
          </li>
        </ul>
      </div>
    </section>
  );
}
