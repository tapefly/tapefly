"use client";

import { useState } from "react";
import BrainPanel from "./BrainPanel";
import {
  CHIP_CATALOG,
  CORE_X,
  CORE_Y,
  GRID_SIZE,
  MAX_CHIPS,
  POD_COST_CAP,
  PART_CATALOG,
} from "@/sim/expedition/catalog";
import { compileExpeditionBrain } from "@/sim/expedition/compiler";
import {
  buyShopOffer,
  getWaveSpec,
  movePart,
  removeChip,
  rerollWithNand,
  rerollWithSugar,
  sellPart,
} from "@/sim/expedition/engine";
import type { ExpeditionState } from "@/sim/expedition/types";

interface Props {
  state: ExpeditionState;
  lang: "zh" | "en";
  onMutate: () => void;
  onLaunchNextWave: () => void;
}

export default function WorkshopOverlay({ state, lang, onMutate, onLaunchNextWave }: Props) {
  const zh = lang === "zh";
  const t = (z: string, e: string) => (zh ? z : e);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [notice, setNotice] = useState<string>("");
  const [brainOpen, setBrainOpen] = useState(false);

  const brain = compileExpeditionBrain(state.chips, state.chassis);
  const nextSpec = getWaveSpec(state.wave + 1);
  const nandCost = state.nandRerollsLeft === 2 ? 1 : 2;

  // Build 5x5 cell map
  const cellOwner = new Map<string, string>();
  for (const placed of state.chassis) {
    const def = PART_CATALOG[placed.partId];
    if (!def) continue;
    const w = placed.rot === 0 ? def.width : def.height;
    const h = placed.rot === 0 ? def.height : def.width;
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) {
        cellOwner.set(`${placed.gx + dx},${placed.gy + dy}`, placed.uid);
      }
    }
  }

  const handleCellClick = (gx: number, gy: number) => {
    if (gx === CORE_X && gy === CORE_Y) return;
    const owner = cellOwner.get(`${gx},${gy}`);
    if (owner) {
      setSelectedUid(owner === selectedUid ? null : owner);
      return;
    }
    if (selectedUid) {
      if (movePart(state, selectedUid, gx, gy)) {
        setNotice("");
        onMutate();
      } else {
        setNotice(t("该位置无法放下此零件。", "Part does not fit at that cell."));
      }
    }
  };

  const selectedPart = state.chassis.find((p) => p.uid === selectedUid);
  const selectedDef = selectedPart ? PART_CATALOG[selectedPart.partId] : null;

  return (
    <div className="run-workshop-dock">
      <div className="run-ws-card">
        <div className="run-ws-header">
          <div>
            <span className="run-specimen-tag">
              {t(`波次 ${state.wave} 已清除 · 3D 实时装配台`, `WAVE ${state.wave} CLEARED · LIVE 3D CHASSIS BENCH`)}
            </span>
            <h2>{t("改装机械果蝇与 NAND 触发芯片", "Refit Chassis & NAND Trigger Rack")}</h2>
          </div>
          <div className="run-ws-next-brief">
            <small>{t("下波情报", "NEXT WAVE INTEL")}</small>
            <strong>{zh ? nextSpec.titleZh : nextSpec.titleEn}</strong>
            <p>{zh ? nextSpec.briefZh : nextSpec.briefEn}</p>
          </div>
        </div>

        <div className="run-ws-grid-layout">
          {/* Left: 5x5 Chassis Blueprint (DesignGlyph aesthetic) */}
          <section className="run-ws-panel">
            <div className="run-panel-head">
              <h3>{t("5×5 果蝇底盘", "5x5 Fly Chassis")}</h3>
              <span>{state.chassis.length} {t("零件", "parts")}</span>
            </div>

            <div className="run-chassis-grid" role="grid">
              {Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, idx) => {
                const gx = idx % GRID_SIZE;
                const gy = Math.floor(idx / GRID_SIZE);
                const isCore = gx === CORE_X && gy === CORE_Y;
                const owner = cellOwner.get(`${gx},${gy}`);
                const placed = owner ? state.chassis.find((p) => p.uid === owner) : null;
                const def = placed ? PART_CATALOG[placed.partId] : null;
                const isSel = !!owner && owner === selectedUid;

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleCellClick(gx, gy)}
                    className={`run-grid-cell ${isCore ? "core" : ""} ${def ? `cat-${def.category}` : ""} ${isSel ? "selected" : ""}`}
                    title={isCore ? "NAND Core" : def ? (zh ? def.nameZh : def.nameEn) : `${gx},${gy}`}
                  >
                    {isCore ? (
                      <code>CORE</code>
                    ) : def ? (
                      <span>{(zh ? def.nameZh : def.nameEn).slice(0, 4)}</span>
                    ) : (
                      <i className="grid-dot" />
                    )}
                  </button>
                );
              })}
            </div>

            {selectedPart && selectedDef ? (
              <div className="run-selected-bar">
                <div>
                  <strong>{zh ? selectedDef.nameZh : selectedDef.nameEn}</strong>
                  <p>{zh ? selectedDef.descZh : selectedDef.descEn}</p>
                </div>
                <div className="run-selected-actions">
                  <button
                    type="button"
                    className="run-btn small"
                    onClick={() => {
                      const nextRot = selectedPart.rot === 0 ? 1 : 0;
                      if (movePart(state, selectedPart.uid, selectedPart.gx, selectedPart.gy, nextRot)) {
                        onMutate();
                      }
                    }}
                  >
                    {t("旋转", "Rotate")}
                  </button>
                  <button
                    type="button"
                    className="run-btn small danger"
                    onClick={() => {
                      sellPart(state, selectedPart.uid);
                      setSelectedUid(null);
                      onMutate();
                    }}
                  >
                    {t("拆解", "Scrap")} (+{Math.floor(selectedDef.costSugar * 0.55)})
                  </button>
                </div>
              </div>
            ) : (
              <p className="run-hint-line">
                {t(
                  "右侧 3D 果蝇会实时同步装配零件。点击格子可选中、移动、旋转或拆解。",
                  "The 3D specimen updates live as you fit parts. Click any tile to relocate, rotate, or scrap."
                )}
              </p>
            )}
          </section>

          {/* Center: 4-Slot NAND Trigger Brain Rack */}
          <section className="run-ws-panel">
            <div className="run-panel-head">
              <h3>{t("NAND 触发大脑 (4 槽)", "NAND Trigger Brain (4 Slots)")}</h3>
              <div className="run-panel-head-right">
                <code className={brain.overclockBonus ? "c-yeast" : "c-fog"}>
                  {t(`PoD ${brain.podCost} / ${POD_COST_CAP}`, `PoD ${brain.podCost} / ${POD_COST_CAP}`)} {brain.overclockBonus ? t("· 超频", "· OC") : ""}
                </code>
                <button type="button" className="run-link-btn" onClick={() => setBrainOpen(true)}>
                  {t("看电路", "View Circuit")}
                </button>
              </div>
            </div>

            <div className="run-chip-list">
              {[0, 1, 2, 3].map((slot) => {
                const rt = state.chips[slot];
                const def = rt ? CHIP_CATALOG[rt.chipId] : null;
                if (!def) {
                  return (
                    <div key={slot} className="run-chip-slot empty">
                      <code>SLOT 0{slot + 1}</code>
                      <span>{t("空闲逻辑通道", "Unassigned logic lane")}</span>
                    </div>
                  );
                }
                return (
                  <div key={slot} className={`run-chip-slot filled rarity-${def.rarity}`}>
                    <div className="run-chip-top">
                      <strong>{zh ? def.nameZh : def.nameEn}</strong>
                      <code>{def.gates} NAND · D{def.depth}</code>
                    </div>
                    <p>{zh ? def.descZh : def.descEn}</p>
                    <div className="run-chip-foot">
                      <span>
                        {def.refAuthor
                          ? `REF · ${def.refAuthor} (${(def.royaltyBps ?? 0) / 100}%)`
                          : `${def.event} -> ${def.action}`}
                      </span>
                      <button
                        type="button"
                        className="run-link-btn"
                        onClick={() => {
                          removeChip(state, def.id);
                          onMutate();
                        }}
                      >
                        {t("卸下", "Remove")}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="run-brain-summary">
              <span>
                {brain.overclockBonus
                  ? t("轻量化超频生效：攻速 +15%，冲刺冷却 -15%，移速 +10%", "Lightweight OC Active: +15% Fire Rate, -15% Dash CD, +10% Speed")
                  : t("超出 18 门轻量化阈值（可通过精简芯片重获超频加成）", "Above 18-gate lightweight cap (trim chips to restore OC bonus)")}
              </span>
            </div>
          </section>

          {/* Right: Laboratory Requisition Shop (Emerald Sugar + 1 NAND Emergency Reroll) */}
          <section className="run-ws-panel">
            <div className="run-panel-head">
              <h3>{t("实验室补给站", "Lab Requisition")}</h3>
              <div className="run-currency-row">
                <code className="c-yeast">{state.sugar} {t("糖", "Sugar")}</code>
                <code className="c-agar">{state.nandBalance} NAND</code>
              </div>
            </div>

            <div className="run-shop-offers">
              {state.shop.flatMap((offer) => (offer.kind === "item" ? [] : [offer])).map((offer) => {
                const isChip = offer.kind === "chip";
                const def = offer.def;
                const canAfford = state.sugar >= def.costSugar;
                const slotFull = isChip && state.chips.length >= MAX_CHIPS;
                return (
                  <div key={offer.uid} className={`run-offer rarity-${def.rarity} ${offer.sold ? "sold" : ""}`}>
                    <div className="run-offer-top">
                      <span className="run-offer-tag">
                        {isChip ? `NAND CHIP · ${offer.def.gates}G` : `${offer.def.category.toUpperCase()} · ${offer.def.width}x${offer.def.height}`}
                      </span>
                      <code className="c-yeast">{def.costSugar} {t("糖", "Sugar")}</code>
                    </div>
                    <strong>{zh ? def.nameZh : def.nameEn}</strong>
                    <p>{zh ? def.descZh : def.descEn}</p>
                    <button
                      type="button"
                      className="run-btn small"
                      disabled={offer.sold || !canAfford || slotFull}
                      onClick={() => {
                        const res = buyShopOffer(state, offer.uid);
                        if (!res.ok && res.reason) setNotice(res.reason);
                        else setNotice("");
                        onMutate();
                      }}
                    >
                      {offer.sold
                        ? t("已装配", "Equipped")
                        : slotFull
                        ? t("芯片槽已满", "Rack Full")
                        : t("购买并装配", "Acquire & Mount")}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="run-reroll-row">
              <button
                type="button"
                className="run-btn"
                disabled={state.sugar < state.sugarRerollCost}
                onClick={() => {
                  if (rerollWithSugar(state)) {
                    setNotice("");
                    onMutate();
                  }
                }}
              >
                {t("翡翠糖刷新", "Sugar Reroll")} ({state.sugarRerollCost})
              </button>

              <button
                type="button"
                className="run-btn agar"
                disabled={state.nandRerollsLeft <= 0 || state.nandBalance < nandCost}
                onClick={() => {
                  if (rerollWithNand(state)) {
                    setNotice(t("已消耗预存 NAND，保底刷出高阶零件/REF芯片。", "Prepaid NAND spent — high-tier/REF requisition guaranteed."));
                    onMutate();
                  }
                }}
                title={t("从预存余额毫秒级扣款，无钱包弹窗，必出稀有/史诗/REF", "Instant prepaid balance deduction, zero wallet popups, guaranteed Rare/Epic/REF")}
              >
                {state.nandRerollsLeft > 0
                  ? t(`${nandCost} NAND 救急刷新 (${state.nandRerollsLeft}/2)`, `${nandCost} NAND Surge Roll (${state.nandRerollsLeft}/2)`)
                  : t("本波 NAND 刷新已用尽", "NAND Rolls Exhausted")}
              </button>
            </div>
            {notice && <p className="run-notice">{notice}</p>}
          </section>
        </div>

        <div className="run-ws-footer">
          <div className="run-ws-foot-meta">
            <span>{t("本次流片预估成本", "Estimated TapeOut Cost")}: <code>{brain.bemCost} BEM</code> ({brain.gates} NAND)</span>
            <span>{t("本局已消耗刷新 NAND", "Run Reroll NAND Spent")}: <code>{state.nandSpentRun} NAND</code></span>
          </div>
          <button type="button" className="run-btn primary big" onClick={onLaunchNextWave}>
            {t(`进入第 ${state.wave + 1} 波培养皿`, `Deploy into Wave ${state.wave + 1}`)}
          </button>
        </div>
      </div>
      <BrainPanel state={state} lang={lang} open={brainOpen} onClose={() => setBrainOpen(false)} />
    </div>
  );
}
