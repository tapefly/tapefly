"use client";

import { useEffect } from "react";
import { CHIP_CATALOG, DRAFT_SKIP_SUGAR, STAT_INFO } from "@/sim/expedition/catalog";
import { BEM_PER_NAND } from "@/sim/expedition/compiler";
import { brainReportOf, gateBudgetOf } from "@/sim/expedition/engine";
import type { ExpeditionState, UpgradeCard } from "@/sim/expedition/types";
import { ChipIcon, StatIcon } from "./Icons";

/*
 * Mid-wave three-pick draft (GAMEPLAY-DESIGN-V2 §4.3). The fight is frozen
 * while this is open: the client stops stepping the sim. Every card is paid
 * for in real NAND gates, so each pick shows what it does to the gate budget
 * that keeps Q overclock alive, and what it adds to the TapeOut bill.
 */

interface Props {
  state: ExpeditionState;
  lang: "zh" | "en";
  /** 0..2 takes a card, -1 skips for sugar */
  onPick: (index: number) => void;
}

const TIER_ZH = ["", "普通", "稀有", "史诗", "传说"];
const TIER_EN = ["", "Common", "Rare", "Epic", "Legendary"];

function describe(card: UpgradeCard, state: ExpeditionState, zh: boolean): { kind: string; title: string; body: string } {
  if (card.kind === "stat") {
    const info = STAT_INFO[card.stat];
    return {
      kind: zh ? `属性 · ${TIER_ZH[card.tier]}` : `Stat · ${TIER_EN[card.tier]}`,
      title: `+${card.amount}${info.pct ? "%" : ""} ${zh ? info.zh : info.en}`,
      body: zh ? info.descZh : info.descEn,
    };
  }
  if (card.kind === "chip") {
    const def = CHIP_CATALOG[card.chipId];
    const rt = state.chips.find((c) => c.chipId === card.chipId);
    const level = (rt?.level ?? 0) + 1;
    const name = def ? (zh ? def.nameZh : def.nameEn) : card.chipId;
    return {
      kind: zh ? "芯片升级" : "Chip upgrade",
      title: `${name} Lv.${level}`,
      body: zh ? "威力 ×1.25 · 冷却 ×0.85" : "Power x1.25 · cooldown x0.85",
    };
  }
  if (card.kind === "organ") {
    const map = {
      speed: { zh: ["推进器改装", "移速 +12%"], en: ["Thruster tune", "Move speed +12%"] },
      dash: { zh: ["冲刺线圈", "冲刺冷却 −15%"], en: ["Dash coil", "Dash cooldown −15%"] },
      hp: { zh: ["加厚甲壳", "最大生命 +20，立即回复 20"], en: ["Thick carapace", "Max HP +20, heals 20 now"] },
    }[card.organ];
    const [title, body] = zh ? map.zh : map.en;
    return { kind: zh ? "器官改装" : "Organ mod", title, body };
  }
  return {
    kind: zh ? "电路协同" : "Circuit synergy",
    title: zh ? "连锁触发" : "Chain trigger",
    body: zh ? "一颗芯片在另一颗触发后 0.5 秒内触发，威力 ×1.4" : "A chip firing within 0.5 s of another chip hits x1.4",
  };
}

export default function UpgradeDraft({ state, lang, onPick }: Props) {
  const zh = lang === "zh";
  const t = (z: string, e: string) => (zh ? z : e);
  const cards = state.pendingDraft ?? [];
  const brain = brainReportOf(state);
  const rackEmpty = state.chips.length === 0;
  const budget = gateBudgetOf(state);
  const levelUp = state.waveMode === "timer";

  // 1 / 2 / 3 take a card, X skips
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "1" || k === "2" || k === "3" || k === "4") {
        const i = Number(k) - 1;
        if (i < cards.length) {
          e.preventDefault();
          onPick(i);
        }
      } else if (k === "x") {
        e.preventDefault();
        onPick(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cards.length, onPick]);

  if (cards.length === 0) return null;

  return (
    <div className="run-draft-backdrop" role="dialog" aria-modal="true" aria-label={t("升级三选一", "Choose an upgrade")}>
      <div className="run-draft">
        <header className="run-draft-head">
          <span className="run-specimen-tag">
            {levelUp
              ? t(`升级！还有 ${state.levelUpsBanked} 次待选`, `LEVEL UP! ${state.levelUpsBanked} more to pick`)
              : t(`击杀 ${state.kills} · 战斗暂停`, `${state.kills} KILLS · COMBAT PAUSED`)}
          </span>
          <h2>{levelUp ? t(`升到 ${state.level - state.levelUpsBanked} 级：选一项`, `Level ${state.level - state.levelUpsBanked}: pick one`) : t("三选一：改装你的果蝇", "Pick one: refit your fly")}</h2>
          <p className={brain.gates <= budget ? "c-yeast" : "c-eye"}>
            {t(
              `当前大脑 ${brain.gates} 门 / 超频预算 ${budget} 门${brain.gates <= budget ? "（Q 可用）" : "（Q 已锁）"}`,
              `Brain ${brain.gates} gates / overclock budget ${budget}${brain.gates <= budget ? " (Q live)" : " (Q locked)"}`
            )}
          </p>
        </header>

        <ol className="run-draft-cards" style={{ gridTemplateColumns: `repeat(${cards.length}, minmax(0, 1fr))` }}>
          {cards.map((card, i) => {
            const d = describe(card, state, zh);
            const gatesAfter = rackEmpty ? brain.gates : brain.gates + card.gates;
            const breaksBudget = card.gates > 0 && brain.gates <= budget && gatesAfter > budget;
            return (
              <li key={i}>
                <button type="button" className={`run-draft-card kind-${card.kind} ${card.kind === "stat" ? `tier-${card.tier}` : ""}`} onClick={() => onPick(i)}>
                  <kbd>{i + 1}</kbd>
                  {card.kind === "stat" ? <StatIcon stat={card.stat} tier={card.tier} size={40} /> : <ChipIcon size={40} />}
                  <small>{d.kind}</small>
                  <b>{d.title}</b>
                  <span>{d.body}</span>
                  <code className={breaksBudget ? "warn" : ""}>
                    {card.kind === "stat"
                      ? t("不占门数", "No gates")
                      : rackEmpty
                      ? t("无芯片可接线 · 0 门", "No chip to wire into · 0 gates")
                      : `+${card.gates} NAND · +${(card.gates * BEM_PER_NAND).toFixed(2)} BEM`}
                  </code>
                  {breaksBudget && <em>{t(`会超出 ${budget} 门：Q 超频失效`, `Goes over ${budget} gates: Q overclock locks`)}</em>}
                </button>
              </li>
            );
          })}
        </ol>

        <footer className="run-draft-foot">
          <button type="button" className="run-btn" onClick={() => onPick(-1)}>
            <kbd>X</kbd> {t(`跳过，拿 ${DRAFT_SKIP_SUGAR} 翡翠糖（大脑保持精简）`, `Skip for ${DRAFT_SKIP_SUGAR} sugar (keep the brain lean)`)}
          </button>
          <span className="c-fog">
            {t(`本局已选 ${state.upgrades.picks} · 跳过 ${state.upgrades.skips}`, `This run: ${state.upgrades.picks} picked · ${state.upgrades.skips} skipped`)}
          </span>
        </footer>
      </div>
    </div>
  );
}
