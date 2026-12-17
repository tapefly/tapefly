"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLang, LangToggle } from "@/app/i18n/client";
import { silentAccount } from "@/app/run/wallet";
import config from "@/config/tapeout.json";

/* The site's chrome: the bar and a footer that says plainly what the project is and is not. */

export function FlyMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="flymark">
      <ellipse cx="11" cy="11" rx="8.5" ry="3.6" transform="rotate(-35 11 11)" fill="rgba(214,232,255,.35)" stroke="rgba(230,242,255,.7)" strokeWidth="1" />
      <ellipse cx="21" cy="11" rx="8.5" ry="3.6" transform="rotate(35 21 11)" fill="rgba(214,232,255,.35)" stroke="rgba(230,242,255,.7)" strokeWidth="1" />
      <ellipse cx="16" cy="21" rx="4.6" ry="7" fill="#CEA25C" />
      <path d="M11.6 20h8.8M11.8 23h8.4M12.6 26h6.8" stroke="#52361A" strokeWidth="1.4" />
      <ellipse cx="16" cy="13.5" rx="3.6" ry="3.2" fill="#AA8046" />
      <circle cx="13.6" cy="9.4" r="2" fill="#E33A44" />
      <circle cx="18.4" cy="9.4" r="2" fill="#E33A44" />
    </svg>
  );
}

/* Main products first; older playable experiments stay reachable from the
   footer's Lab Archive without competing with the current game surface. */
type NavItem = [href: string, zh: string, en: string];
type NavGroup = { key: string; zh: string; en: string; items: NavItem[] };

/* Four top-level groups. Everything else stays in the footer. */
const GROUPS: NavGroup[] = [
  { key: "play", zh: "远征", en: "Expedition", items: [
    ["/run", "开始远征", "Play expedition"],
    ["/records", "战绩", "Records"],
  ] },
  { key: "train", zh: "训练", en: "Training", items: [
    ["/workshop", "工坊", "Workshop"],
    ["/brawl", "1v1 竞技", "Arena"],
  ] },
  { key: "tape", zh: "流片", en: "TapeOut", items: [
    ["/brains", "大脑图鉴", "Brain gallery"],
    ["/tapeout", "流片与验证", "Tape out & verify"],
  ] },
  { key: "lab", zh: "科研", en: "Research", items: [
    ["/research", "研究大脑", "Research brain"],
    ["/hatch", "抗量子孵化", "Quantum hatch"],
  ] },
];

const ARCHIVE: [string, string][] = [
  ["/evo", "进化"],
  ["/forage", "觅食实验"],
  ["/vs", "觅食赛跑"],
  ["/board", "冠军榜"],
  ["/build", "经典规则编辑器"],
  ["/lab", "感觉实验台"],
  ["/play", "大脑学校"]
];
const ARCHIVE_EN: Record<string, string> = { "/evo": "Evolution", "/forage": "Forage", "/vs": "Forage race", "/board": "Champions", "/build": "Classic editor", "/lab": "Sense bench", "/play": "Brain school" };

const ECOSYSTEM: [string, string, string][] = [
  ["/tapeout", "TapeOut 流片", "TapeOut"],
  ["/claims", "Genesis Passport", "Genesis Passport"],
  ["/claims/my", "我的 Passport", "My Passports"],
  ["/proof", "Proof", "Proof"],
  ["/verify", "Verify", "Verify"],
  ["/lineage", "Lineage", "Lineage"],
  ["/calibrate", "Calibrate", "Calibrate"],
  ["/docs#tapeout", "TapeOut 接口文档", "TapeOut interface"]
];

const DEV: [string, string, string][] = [
  ["/docs", "开发者文档", "Developer docs"],
  ["/agents", "AI Agent API", "AI Agent API"],
  ["/steam", "Steam", "Steam"],
  ["/hardware", "智能硬件", "AI hardware"]
];

export function SiteNav({ here }: { here?: string }) {
  const { t } = useLang();
  const [hasReward, setHasReward] = useState(false);

  useEffect(() => {
    let live = true;
    void silentAccount().then((account) => {
      if (!live || !account) return;
      void fetch("/api/v1/claims/bem", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pending", address: account }),
      })
        .then((r) => r.ok ? r.json() : Promise.resolve({ rewards: [] }))
        .then((d) => { if (live) setHasReward(Array.isArray(d.rewards) && d.rewards.length > 0); })
        .catch(() => undefined);
    });
    return () => { live = false; };
  }, []);

  const isActive = (g: NavGroup) => g.items.some(([href]) => here === href || (href !== "/" && here?.startsWith(`${href}/`)));

  return (
    <header className="nav">
      <div className="nav-in">
        <Link href="/" className="brand">
          <FlyMark />
          <span>TapeFly</span>
        </Link>
        <nav aria-label={t("主导航", "Main")}>
          {GROUPS.map((g) => (
            <details key={g.key} className={`nav-more ${isActive(g) ? "on" : ""}`}>
              <summary>{t(g.zh, g.en)}</summary>
              <div className="nav-menu">
                {g.items.map(([href, zh, en]) => (
                  <Link key={href} href={href} aria-current={here === href ? "page" : undefined}>
                    <b>{t(zh, en)}</b>
                    <span>{href}</span>
                  </Link>
                ))}
              </div>
            </details>
          ))}
          <Link href="/steam" className={here === "/steam" ? "on" : ""} aria-current={here === "/steam" ? "page" : undefined}>Steam</Link>
          <Link href="/hardware" className={here === "/hardware" ? "on" : ""} aria-current={here === "/hardware" ? "page" : undefined}>{t("AI 硬件", "AI hardware")}</Link>
        </nav>
        <Link href="/rewards" className={`nav-rewards ${hasReward ? "has-dot" : ""}`} aria-label={t("领奖", "Rewards")}>
          {t("领奖", "Rewards")}{hasReward && <i className="nav-dot" aria-hidden />}
        </Link>
        <LangToggle />
        <Link href="/run" className="nav-cta">{t("开始远征（通关领 BEM）", "Play & earn BEM")}</Link>
      </div>
    </header>
  );
}

export function SiteFooter() {
  const { t } = useLang();
  return (
    <footer className="foot">
      <div className="foot-in">
        <div className="foot-brand">
          <FlyMark size={28} />
          <p>
            {t("TapeFly 是一个基于 TapeOut 的游戏：一只大脑由 NAND 门电路组成的果蝇。独立项目，不是 TapeOut 团队出品。",
               "TapeFly is a game built on TapeOut: a fruit fly whose brain is a circuit of NAND gates. An independent project, not made by the TapeOut team.")}
          </p>
        </div>
        <div className="foot-cols">
          <div>
            <h4>{t("主游戏", "Main game")}</h4>
            <Link href="/run">{t("PvE 远征：三房一 Boss", "PvE expedition: 3 rooms + a boss")}</Link>
            <Link href="/research">{t("FlyOne：果蝇 1 号科研实验", "FlyOne: fruit-fly circuit lab")}</Link>
            <Link href="/workshop">{t("工坊（前 3 关新手引导）", "Workshop (first 3 levels teach you)")}</Link>
            <Link href="/workshop/gallery">{t("设计库", "Design library")}</Link>
            <Link href="/brawl">{t("1v1 竞技", "1v1 Arena")}</Link>
          </div>
          <div>
            <h4>{t("历史实验归档", "Lab archive")}</h4>
            {ARCHIVE.map(([href, zh]) => (
              <Link key={href} href={href}>{t(zh, ARCHIVE_EN[href])}</Link>
            ))}
          </div>
          <div>
            <h4>{t("TapeOut 生态", "TapeOut ecosystem")}</h4>
            {ECOSYSTEM.map(([href, zh, en]) => (
              <Link key={href} href={href}>{t(zh, en)}</Link>
            ))}
          </div>
          <div>
            <h4>{t("生态与开发者", "Ecosystem & developers")}</h4>
            {DEV.map(([href, zh, en]) => (
              <Link key={href} href={href}>{t(zh, en)}</Link>
            ))}
            <a href="https://github.com/tapefly/tapefly" target="_blank" rel="noreferrer">
              {t("开源代码（GitHub）", "Source on GitHub")}
            </a>
          </div>
          <div>
            <h4>{t("如实说明", "Honest state")}</h4>
            <p>
              {t(<>TapeFly 的链上部分都在 X Layer。官方 50 门大脑已在 TapeFly 公共处理器上流片为 <Link href="/tapeout">Circuit #{String(config.circuitId)}</Link>，全部 4,096 个答案一致。不需要账号。</>,
                 <>Everything TapeFly puts on chain is on X Layer. The official 50-gate brain is live on TapeFly's public processor as <Link href="/tapeout">Circuit #{String(config.circuitId)}</Link>, with all 4,096 answers matched. No accounts.</>)}
            </p>
            <Link href="/changelog">{t("更新记录", "Changelog")}</Link>
            <Link href="/privacy">{t("隐私政策", "Privacy")}</Link>
            <Link href="/terms">{t("服务条款", "Terms")}</Link>
            <Link href="/support">{t("支持与举报", "Support")}</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
