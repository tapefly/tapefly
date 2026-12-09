"use client";

import { useState, type ReactNode } from "react";
import {
  CHIP_CATALOG,
  CLASS_INFO,
  ITEM_CATALOG,
  PART_CATALOG,
  STAT_INFO,
  STAT_KEYS,
  WEAPON_CLASS,
  WEAPON_TIER_DAMAGE,
  WEAPON_TIER_PRICE,
} from "@/sim/expedition/catalog";
import {
  buyShopOffer,
  canCombine,
  classCounts,
  combineWeapons,
  computePlayerStats,
  getAttrs,
  getWaveSpec,
  maxWeaponsOf,
  offerPrice,
  removeChip,
  rerollCost,
  rerollWithSugar,
  sellPart,
  toggleLock,
  weaponParts,
  weaponTier,
} from "@/sim/expedition/engine";
import type { Attrs, ExpeditionState, ShopOffer } from "@/sim/expedition/types";
import { ChipIcon, ItemIcon, WeaponIcon } from "./Icons";

/*
 * Brotato-style shop between timer-mode waves: four offers (weapons, items,
 * NAND chips) whose prices climb every wave, a reroll that gets dearer each
 * time, locks that keep an offer for later, your attributes at a glance, and
 * your weapons with combine / sell.
 */

interface Props {
  state: ExpeditionState;
  lang: "zh" | "en";
  onMutate: () => void;
  onLaunchNextWave: () => void;
  onSound?: (kind: "buy" | "reroll" | "lock" | "combine" | "deny" | "start") => void;
}

const ROMAN = ["", "I", "II", "III", "IV"];
const TIER_ZH = ["", "普通", "稀有", "史诗", "传说"];
const TIER_EN = ["", "Common", "Rare", "Epic", "Legendary"];

function modLines(mods: Partial<Attrs>, zh: boolean) {
  return STAT_KEYS.filter((k) => mods[k]).map((k) => {
    const v = mods[k] as number;
    const info = STAT_INFO[k];
    return { good: v > 0, text: `${v > 0 ? "+" : ""}${v}${info.pct ? "%" : ""} ${zh ? info.zh : info.en}` };
  });
}

export default function ShopOverlay({ state, lang, onMutate, onLaunchNextWave, onSound }: Props) {
  const zh = lang === "zh";
  const t = (z: string, e: string) => (zh ? z : e);
  const [notice, setNotice] = useState("");
  const attrs = getAttrs(state);
  const stats = computePlayerStats(state);
  const nextWave = state.retryPending ? state.wave : state.wave + 1;
  const next = getWaveSpec(nextWave, state.waveMode);
  const guns = weaponParts(state);
  const classes = classCounts(state);
  const cost = rerollCost(state);

  const itemCounts = new Map<string, number>();
  for (const id of state.items) itemCounts.set(id, (itemCounts.get(id) ?? 0) + 1);

  const act = (fn: () => void) => {
    fn();
    onMutate();
  };
  const buy = (o: ShopOffer) =>
    act(() => {
      const r = buyShopOffer(state, o.uid);
      setNotice(r.ok ? "" : reasonText(r.reason, zh));
      onSound?.(r.ok ? "buy" : "deny");
    });

  return (
    <div className="run-shop-backdrop" role="dialog" aria-modal="true" aria-label={t("商店", "Shop")}>
      <div className="run-shop">
        <header className="run-shop-head">
          <div>
            <span className="run-specimen-tag">
              {state.retryPending
                ? t(`第 ${state.wave} / ${state.maxWaves} 波阵亡 · 整备后重来`, `WAVE ${state.wave} / ${state.maxWaves} LOST · REFIT & RETRY`)
                : t(`第 ${state.wave} / ${state.maxWaves} 波结束 · 商店`, `WAVE ${state.wave} / ${state.maxWaves} DONE · SHOP`)}
            </span>
            <h2>
              <b className="c-yeast">{state.sugar}</b> {t("翡翠糖", "sugar")}
            </h2>
          </div>
          <div className="run-shop-head-actions">
            <button type="button" className="run-btn" disabled={state.sugar < cost} onClick={() => act(() => onSound?.(rerollWithSugar(state) ? "reroll" : "deny"))}>
              {t(`刷新（${cost} 糖）`, `Reroll (${cost})`)}
            </button>
            <button type="button" className="run-btn primary" onClick={() => { onSound?.("start"); onLaunchNextWave(); }}>
              {t(`开始${next.titleZh.replace(/^第 \d+ 波 · /, `第 ${nextWave} 波：`)} →`, `Start ${next.titleEn} →`)}
            </button>
          </div>
        </header>

        {state.lastCrateItems.length > 0 && (
          <p className="run-shop-crates">
            {t("道具箱开出：", "Crates gave you: ")}
            {state.lastCrateItems.map((id, i) => (
              <b key={i} className={`tier-${ITEM_CATALOG[id]?.tier ?? 1}`}>
                {zh ? ITEM_CATALOG[id]?.nameZh : ITEM_CATALOG[id]?.nameEn}
              </b>
            ))}
          </p>
        )}

        <div className="run-shop-body">
          <section className="run-shop-offers">
            {state.shop.map((o) => (
              <OfferCard key={o.uid} o={o} state={state} zh={zh} onBuy={() => buy(o)} onLock={() => act(() => { toggleLock(state, o.uid); onSound?.("lock"); })} />
            ))}
            {notice && <p className="run-shop-notice c-eye">{notice}</p>}
          </section>

          <aside className="run-shop-side">
            <section>
              <h3>{t("属性", "Stats")}</h3>
              <dl className="run-shop-stats">
                <div>
                  <dt>{t("生命", "HP")}</dt>
                  <dd title={t("下一波开始时回满", "Refills at the start of the next wave")}>
                    {Math.ceil(state.player.hp)}/{state.player.maxHp}
                    <small className="c-yeast">{t(" 下波回满", " full next wave")}</small>
                  </dd>
                </div>
                {STAT_KEYS.filter((k) => k !== "maxHp").map((k) => (
                  <div key={k} title={zh ? STAT_INFO[k].descZh : STAT_INFO[k].descEn}>
                    <dt>{zh ? STAT_INFO[k].zh : STAT_INFO[k].en}</dt>
                    <dd className={attrs[k] > 0 ? "c-yeast" : attrs[k] < 0 ? "c-eye" : ""}>
                      {attrs[k] > 0 ? "+" : ""}
                      {attrs[k]}
                      {STAT_INFO[k].pct ? "%" : ""}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            <section>
              <h3>
                {t("武器", "Weapons")} <small>{guns.length}/{maxWeaponsOf(state)}</small>
              </h3>
              <ul className="run-shop-guns">
                {guns.map((pl) => {
                  const def = PART_CATALOG[pl.partId];
                  const tier = weaponTier(pl);
                  return (
                    <li key={pl.uid} className={`tier-${tier}`}>
                      <span className="run-shop-row">
                        <WeaponIcon id={pl.partId} tier={tier} size={24} />
                        <b>{zh ? def.nameZh : def.nameEn}</b> <i>{ROMAN[tier]}</i>
                      </span>
                      <span className="run-shop-gun-actions">
                        {canCombine(state, pl.uid) && (
                          <button type="button" onClick={() => act(() => { combineWeapons(state, pl.uid); onSound?.("combine"); })}>
                            {t("合成 ↑", "Combine ↑")}
                          </button>
                        )}
                        <button type="button" onClick={() => act(() => sellPart(state, pl.uid))}>
                          {t(`卖 ${Math.floor(def.costSugar * 0.55 * WEAPON_TIER_PRICE[tier - 1])}`, `Sell ${Math.floor(def.costSugar * 0.55 * WEAPON_TIER_PRICE[tier - 1])}`)}
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="run-shop-classes">
                {Object.entries(classes).map(([c, n]) => {
                  const info = CLASS_INFO[c as keyof typeof CLASS_INFO];
                  const lines = n >= 2 ? modLines(Object.fromEntries(Object.entries(info.bonus).map(([k, v]) => [k, (v as number) * (n - 1)])), zh) : [];
                  return (
                    <span key={c} className={n >= 2 ? "on" : ""}>
                      {zh ? info.zh : info.en} ×{n}
                      {lines.length ? `：${lines.map((l) => l.text).join(" ")}` : t("（2 把起有套装加成）", " (set bonus from 2)")}
                    </span>
                  );
                })}
              </p>
            </section>

            <section>
              <h3>
                {t("NAND 芯片", "NAND chips")} <small>{state.chips.length}/4</small>
              </h3>
              <ul className="run-shop-chips">
                {state.chips.map((rt) => {
                  const def = CHIP_CATALOG[rt.chipId];
                  return (
                    <li key={rt.chipId}>
                      <span className="run-shop-row">
                        <ChipIcon size={22} />
                        {zh ? def.nameZh : def.nameEn} {rt.level ? `Lv.${rt.level + 1}` : ""}
                      </span>
                      <button type="button" onClick={() => act(() => removeChip(state, rt.chipId))}>
                        {t("拆", "Remove")}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section>
              <h3>
                {t("道具", "Items")} <small>{state.items.length}</small>
              </h3>
              <ul className="run-shop-items">
                {[...itemCounts].map(([id, n]) => {
                  const d = ITEM_CATALOG[id];
                  if (!d) return null;
                  return (
                    <li key={id} className={`tier-${d.tier}`} title={`${zh ? d.nameZh : d.nameEn}${n > 1 ? ` ×${n}` : ""}: ${[...modLines(d.mods, zh).map((l) => l.text), (zh ? d.descZh : d.descEn) ?? ""].filter(Boolean).join(" · ")}`}>
                      <ItemIcon id={id} size={30} />
                      {n > 1 && <em>×{n}</em>}
                    </li>
                  );
                })}
              </ul>
            </section>
            <p className="run-shop-dps c-fog">
              {t(
                `伤害 ×${stats.damageMult.toFixed(2)} · 攻速 ×${stats.fireRateMult.toFixed(2)} · 暴击 ${Math.round(stats.critChance * 100)}% · 移速 ${stats.speed.toFixed(1)}`,
                `Damage x${stats.damageMult.toFixed(2)} · rate x${stats.fireRateMult.toFixed(2)} · crit ${Math.round(stats.critChance * 100)}% · speed ${stats.speed.toFixed(1)}`
              )}
            </p>
          </aside>
        </div>
      </div>
    </div>
  );
}

function reasonText(reason: string | undefined, zh: boolean): string {
  if (!reason) return "";
  const map: Record<string, [string, string]> = {
    "Not enough Emerald Sugar": ["糖不够", "Not enough sugar"],
    "Weapon slots full": ["武器槽满了（同款同级的会自动合成）", "Weapon slots full (a matching weapon of the same tier combines)"],
    "No 5x5 chassis space available": ["底盘放不下了", "No room on the chassis"],
    "All 4 NAND chip slots full": ["4 个芯片槽都满了", "All 4 chip slots are full"],
    "Already owned": ["这件只能有一个", "You can only own one"],
  };
  return (map[reason] ?? [reason, reason])[zh ? 0 : 1];
}

function OfferCard({ o, state, zh, onBuy, onLock }: { o: ShopOffer; state: ExpeditionState; zh: boolean; onBuy: () => void; onLock: () => void }) {
  const t = (z: string, e: string) => (zh ? z : e);
  const price = offerPrice(o);
  const afford = state.sugar >= price;
  let tier = 1;
  let kind = "";
  let name = "";
  let lines: { good: boolean; text: string }[] = [];
  let icon: ReactNode = null;
  if (o.kind === "item") {
    tier = o.def.tier;
    kind = t(`道具 · ${TIER_ZH[tier]}`, `Item · ${TIER_EN[tier]}`);
    name = zh ? o.def.nameZh : o.def.nameEn;
    lines = modLines(o.def.mods, zh);
    if (o.def.effect) lines.push({ good: true, text: (zh ? o.def.descZh : o.def.descEn) ?? "" });
    icon = <ItemIcon id={o.def.id} size={56} />;
  } else if (o.kind === "part") {
    tier = o.tier ?? 1;
    icon = <WeaponIcon id={o.def.id} tier={tier} size={56} />;
    const cls = WEAPON_CLASS[o.def.id];
    kind = t(`武器 ${ROMAN[tier]}`, `Weapon ${ROMAN[tier]}`) + (cls ? ` · ${zh ? CLASS_INFO[cls].zh : CLASS_INFO[cls].en}` : "");
    name = zh ? o.def.nameZh : o.def.nameEn;
    const dmg = Math.round((o.def.stats.damage ?? 0) * WEAPON_TIER_DAMAGE[tier - 1]);
    const typeName = { melee: ["近战", "melee"], ranged: ["远程", "ranged"], elemental: ["元素", "elemental"], engineering: ["工程", "engineering"] }[o.def.dmgType ?? "ranged"];
    lines = [
      { good: true, text: t(`伤害 ${dmg}${o.def.id === "spore_shotgun" ? " ×5" : ""} + ${o.def.scale ?? 1}×${typeName[0]}`, `Damage ${dmg}${o.def.id === "spore_shotgun" ? " x5" : ""} + ${o.def.scale ?? 1}x ${typeName[1]}`) },
      { good: true, text: zh ? o.def.descZh : o.def.descEn },
    ];
    const twin = state.chassis.some((pl) => pl.partId === o.def.id && weaponTier(pl) === tier);
    if (!o.sold && twin && tier < 4) lines.push({ good: true, text: t("可与已有的合成升级", "Combines with one you own") });
  } else {
    kind = t("NAND 芯片", "NAND chip");
    icon = <ChipIcon size={56} />;
    name = zh ? o.def.nameZh : o.def.nameEn;
    lines = [{ good: true, text: zh ? o.def.descZh : o.def.descEn }, { good: false, text: t(`+${o.def.gates} 门`, `+${o.def.gates} gates`) }];
  }
  return (
    <article className={`run-shop-offer tier-${tier} ${o.sold ? "sold" : ""} ${o.locked ? "locked" : ""}`}>
      <div className="run-shop-offer-head">
        {icon}
        <div>
          <small>{kind}</small>
          <b>{name}</b>
        </div>
      </div>
      <ul>
        {lines.map((l, i) => (
          <li key={i} className={l.good ? "" : "c-eye"}>
            {l.text}
          </li>
        ))}
      </ul>
      <footer>
        {o.sold ? (
          <span className="c-fog">{t("已买", "Sold")}</span>
        ) : (
          <>
            <button type="button" className="run-btn primary" disabled={!afford} onClick={onBuy}>
              {price} {t("糖", "sugar")}
            </button>
            <button type="button" className={`run-shop-lock ${o.locked ? "on" : ""}`} onClick={onLock} aria-pressed={!!o.locked}>
              {o.locked ? t("已锁定", "Locked") : t("锁定", "Lock")}
            </button>
          </>
        )}
      </footer>
    </article>
  );
}
