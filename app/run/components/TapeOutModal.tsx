"use client";

import { useState } from "react";
import Link from "next/link";
import BrainPanel from "./BrainPanel";
import BemRewardPopup from "./BemRewardPopup";
import { compileExpeditionBrain, XLAYER_PROCESSOR_ADDRESS } from "@/sim/expedition/compiler";
import { expeditionArtifact, EXPEDITION_KEY } from "@/sim/expedition/artifact";
import { gateBudgetOf, getAttrs, weaponTier } from "@/sim/expedition/engine";
import type { ExpeditionState } from "@/sim/expedition/types";
import { pilotById, BEHAVIOR_ZH, BEHAVIOR_EN } from "@/sim/expedition/pilot";


interface Props {
  state: ExpeditionState;
  lang: "zh" | "en";
  runId: string;
  /** Server ticket from run start; null until the registration lands. */
  runToken: string | null;
  /** Proof the server replayed this run and saw a victory; null until it lands. */
  replayToken: string | null;
  /** Why the server refused to verify this run, when it did. */
  verifyError: string | null;
  /** The wallet this run was registered with. The claim must come from the same
      one — the server binds the ticket to it — so the popup is handed it rather
      than prompting for an account that may since have been switched. */
  address: string | null;
  onContinueEndless: () => void;
  /** Re-run the wave that killed the player, same build, same run. */
  onRetryWave: () => void;
  onRestart: () => void;
}

export default function TapeOutModal({ state, lang, runId, runToken, replayToken, verifyError, address, onContinueEndless, onRetryWave, onRestart }: Props) {
  const zh = lang === "zh";
  const t = (z: string, e: string) => (zh ? z : e);
  const [sealed, setSealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [brainOpen, setBrainOpen] = useState(false);
  const [rewardOpen, setRewardOpen] = useState(false);

  const GATE_BUDGET = gateBudgetOf(state);
  const brain = compileExpeditionBrain(state.chips, state.chassis);
  const victory = state.phase === "VICTORY";

  // A verified run brain is copied to localStorage as a self-contained artifact;
  // the /tapeout panel reads it and offers to sign those exact bytes onto X Layer.
  const seal = () => {
    const artifact = expeditionArtifact(state);
    if (!artifact) return;
    try { localStorage.setItem(EXPEDITION_KEY, JSON.stringify(artifact)); } catch {}
    setSealed(true);
  };

  const copyBytes = async () => {
    try {
      await navigator.clipboard.writeText(brain.hexBytes);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="run-modal-backdrop">
      <div className="run-modal-card">
        <span className="run-specimen-tag">
          {victory
            ? t("EXPEDITION CLEARED · 机械蛛母 MATRIARCH-08 已击溃", "EXPEDITION CLEARED · MATRIARCH-08 NEUTRALIZED")
            : t(
                `RUN TERMINATED · 波次 ${state.wave}${state.waveMode === "timer" ? ` / ${state.maxWaves}` : ""}`,
                `RUN TERMINATED · WAVE ${state.wave}${state.waveMode === "timer" ? ` / ${state.maxWaves}` : ""}`,
              )}
        </span>

        <h1>
          {victory
            ? brain.mismatch
              ? t("大脑验证未通过 — 字节与规则不一致，请勿流片", "Verification failed — bytes disagree with the rules, do not tape out")
              : t(`这颗通关大脑已逐位核对全部 ${brain.checkedTotal.toLocaleString()} 种输入`, `Brain verified across all ${brain.checkedTotal.toLocaleString()} input states`)
            : t("机械果蝇失联 — 可调整芯片后立即重战", "Specimen lost — refit and redeploy")}
        </h1>

        {!victory && state.lastDamageSource && (
          <p className="run-modal-sub">
            {t(`致命来源：${state.lastDamageSource}`, `Fatal impact source: ${state.lastDamageSource}`)}
          </p>
        )}

        <div className="run-proof-metrics">
          <div>
            <small>{t("NAND 门数", "NAND Gates")}</small>
            <b className="c-agar">{brain.gates}</b>
          </div>
          <div>
            <small>{t("逻辑深度", "Logic Depth")}</small>
            <b>{brain.depth}</b>
          </div>
          <div>
            <small>{t("PoD 成本 (A·d³)", "PoD Cost (A·d³)")}</small>
            <b className={brain.overclockBonus ? "c-yeast" : ""}>{brain.podCost}{brain.overclockBonus ? " · OC" : ""}</b>
          </div>
          <div>
            <small>{t("全量状态核对", "Exhaustive Check")}</small>
            <b className="c-yeast">{brain.checkedStates.toLocaleString()} / {brain.checkedTotal.toLocaleString()}</b>
          </div>
          <div>
            <small>{t("网表字节", "Netlist Size")}</small>
            <b>{brain.bytesLength} B</b>
          </div>
          <div>
            <small>{t("流片费用 (0.01 BEM/NAND)", "TapeOut Cost")}</small>
            <b className="c-agar">{brain.bemCost} BEM</b>
          </div>
        </div>

        {/* what the mid-wave upgrades cost on the chip, and how the run went */}
        <section className="run-upgrade-cost" aria-label={t("升级成本", "Upgrade cost")}>
          <div className="run-upgrade-cost-row">
            <span>{t("不含升级的芯片组", "Chip rack without upgrades")}</span>
            <code>{brain.gates - brain.stageGates} NAND · {(brain.bemCost - brain.stageBem).toFixed(2)} BEM</code>
          </div>
          <div className="run-upgrade-cost-row">
            <span>
              {t(
                `波中升级（选 ${state.upgrades.picks} · 跳过 ${state.upgrades.skips}）`,
                `Mid-wave upgrades (${state.upgrades.picks} picked · ${state.upgrades.skips} skipped)`
              )}
            </span>
            <code className={brain.stageGates > 0 ? "c-agar" : "c-fog"}>
              +{brain.stageGates} NAND · +{brain.stageBem.toFixed(2)} BEM
            </code>
          </div>
          <div className="run-upgrade-cost-row total">
            <span>{t("流片总计", "Total to tape out")}</span>
            <code className={brain.gates > GATE_BUDGET ? "c-eye" : "c-yeast"}>
              {brain.gates} NAND · {brain.bemCost} BEM
              {brain.gates > GATE_BUDGET
                ? t(`（超出 ${GATE_BUDGET} 门超频预算）`, ` (over the ${GATE_BUDGET}-gate overclock budget)`)
                : t("（在超频预算内）", " (inside the overclock budget)")}
            </code>
          </div>
          {state.pilot.ticks > 0 && state.pilot.netlist && (
            <p className="run-upgrade-cost-note run-pilot-summary">
              {(() => {
                const pl = state.pilot;
                const gates = pl.netlist?.gates.length ?? 0;
                const b = pilotById(pl.brainId);
                const name = b ? (zh ? b.nameZh : b.nameEn) : pl.brainId;
                const pct = Math.round((pl.ticks / Math.max(1, state.tick)) * 100);
                const tot = Math.max(1, pl.behaviorTicks.reduce((a, x) => a + x, 0));
                const mix = pl.behaviorTicks.map((x, i) => `${zh ? BEHAVIOR_ZH[i] : BEHAVIOR_EN[i]} ${Math.round((x / tot) * 100)}%`).join(" · ");
                return t(
                  `NAND 大脑「${name}」（${gates} 门）驾驶了 ${pct}% 的战斗时间，做了 ${pl.decisions} 次决定，巨纤维逃逸 ${pl.escapes} 次。行为分布：${mix}`,
                  `NAND brain "${name}" (${gates} gates) flew ${pct}% of combat: ${pl.decisions} decisions, ${pl.escapes} Giant Fibre escapes. ${mix}`
                );
              })()}
            </p>
          )}
          <p className="run-upgrade-cost-note">
            {state.aiTicks === 0
              ? state.pilot.ticks > 0
                ? t(`最高连杀 ${state.bestCombo}`, `Best combo ${state.bestCombo}`)
                : t(`全手动操作 · 最高连杀 ${state.bestCombo}`, `Fully manual run · best combo ${state.bestCombo}`)
              : t(
                  `AI 托管参与了 ${Math.round((state.aiTicks / Math.max(1, state.tick)) * 100)}% 的战斗时间 · 最高连杀 ${state.bestCombo}`,
                  `AI autopilot flew ${Math.round((state.aiTicks / Math.max(1, state.tick)) * 100)}% of combat · best combo ${state.bestCombo}`
                )}
          </p>
          {state.waveResults.length > 0 && (
            <table className="run-wave-table">
              <thead>
                <tr>
                  <th>{t("波次", "Wave")}</th>
                  <th>{t("击杀", "Kills")}</th>
                  <th>{t("用时", "Time")}</th>
                  <th>{t("最高连杀", "Best combo")}</th>
                </tr>
              </thead>
              <tbody>
                {state.waveResults.map((r) => (
                  <tr key={r.wave}>
                    <td>{r.wave}</td>
                    <td>{r.kills}</td>
                    <td>
                      {r.timeSec.toFixed(1)}s{r.overtime ? t(" · 超时", " · OT") : ""}
                    </td>
                    <td>{r.bestCombo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <RunReport state={state} zh={zh} />

        <div className="run-proof-box">
          <div className="run-proof-row">
            <span>X Layer Processor</span>
            <code>{XLAYER_PROCESSOR_ADDRESS}</code>
          </div>
          <div className="run-proof-row">
            <span>SHA-256 Fingerprint</span>
            <code>{brain.sha256}</code>
          </div>
          {brain.refRoyalties.length > 0 && (
            <div className="run-proof-row">
              <span>{t("REF 芯片创作者分润", "REF Creator Royalties")}</span>
              <code>
                {brain.refRoyalties.map((r) => `${r.chipName} -> ${r.author} (${r.bps / 100}%)`).join("; ")}
              </code>
            </div>
          )}
        </div>

        <div className="run-modal-actions">
          {victory && runToken && replayToken && !brain.mismatch && !rewardOpen && (
            <button type="button" className="run-btn primary" onClick={() => setRewardOpen(true)}>
              {t("领取通关 BEM 奖励", "Claim Clear BEM Reward")}
            </button>
          )}
          {/* Tape-out is about the brain you built, not about whether the wave
              was survived: a lost run's chip is just as real, and the player
              reasonably expects to save it. Rewards stay victory-only. */}
          {!brain.mismatch && (
            <button
              type="button"
              className="run-btn primary"
              onClick={seal}
            >
              {sealed
                ? t("已准备 X Layer 流片负载（前往 /tapeout 签名）", "X Layer Payload Prepared (Sign on /tapeout)")
                : t(`烧录 ${brain.gates} NAND 流片为 Circuit NFT`, `Burn ${brain.gates} NAND & Tape Out Circuit NFT`)}
            </button>
          )}
          <button type="button" className="run-btn" onClick={copyBytes} disabled={!!brain.mismatch}>
            {copied ? t("已复制字节", "Bytes Copied") : t("复制 TapeOut 字节", "Copy TapeOut Bytes")}
          </button>
          <button type="button" className="run-btn" onClick={() => setBrainOpen(true)}>
            {t("查看大脑电路", "View Brain Circuit")}
          </button>
          {victory && (
            <button type="button" className="run-btn agar" onClick={onContinueEndless}>
              {t("继续挑战无尽模式", "Enter Endless Mode")}
            </button>
          )}
          <Link className="run-btn" href="/brawl">
            {t("带进 1v1 自动排位", "Enter 1v1 Auto Brawl")}
          </Link>
          {address && (
            <Link className="run-btn" href={`/records?address=${address}`}>
              {t("查看我的战绩", "My records")}
            </Link>
          )}
          <button
            type="button"
            className="run-btn"
            onClick={() => {
              // playtest kit: one JSON blob a tester can paste into the feedback form
              const data = {
                v: 1,
                character: state.character,
                danger: state.danger,
                result: state.phase,
                wave: state.wave,
                timeSec: Math.round(state.timeSec),
                kills: state.kills,
                level: state.level,
                weapons: state.chassis.filter((p) => p.tier !== undefined || /sting|saw|arc|mortar|blade|claw|spear|drill|turret|mine|drone|beam|shotgun|sniper/.test(p.partId)).map((p) => `${p.partId}:${weaponTier(p)}`),
                items: state.items,
                chips: state.chips.map((c) => c.chipId),
                attrs: getAttrs(state),
                waves: state.waveResults,
                stats: state.stats,
                lastHitBy: state.lastDamageSource,
              };
              try {
                void navigator.clipboard.writeText(JSON.stringify(data));
              } catch {
                // clipboard blocked: nothing to do
              }
            }}
          >
            {t("复制本局数据（试玩反馈用）", "Copy run data (for playtest feedback)")}
          </button>
          {!victory && state.waveMode === "timer" && (
            <button type="button" className="run-btn primary" onClick={onRetryWave}>
              {t(`从第 ${state.wave} 波重来（保留构筑）`, `Retry wave ${state.wave} (keep build)`)}
            </button>
          )}
          <button type="button" className="run-btn" onClick={onRestart}>
            {t("开启新一局（免费）", "Start Fresh Run (Free)")}
          </button>
        </div>

        {!sealed && !brain.mismatch && (
          <p className="run-sealed-note">
            {t(
              `流片 = 把这颗 ${brain.gates} 门大脑铸成 X Layer 上的 Circuit NFT，花 ${brain.bemCost} BEM 买 NAND。保存的是：NAND 网表、SHA-256 指纹、门数/深度、${brain.checkedTotal.toLocaleString()} 种输入的全量核对结果。不流片也能带走 —— 点上面「复制 TapeOut 字节」。`,
              `Tape-out mints this ${brain.gates}-gate brain as a Circuit NFT on X Layer and costs ${brain.bemCost} BEM of NAND. It saves the netlist, its SHA-256 fingerprint, gate count/depth and the ${brain.checkedTotal.toLocaleString()}-input verification result. No mint? "Copy TapeOut Bytes" above still works.`
            )}
          </p>
        )}
        {sealed && (
          <p className="run-sealed-note">
            {t(
              "提示：本页已完成本地网表编译与全量核对，不会自动扣款。这颗大脑已存入浏览器，点击进入 /tapeout 选中「本次远征大脑」，用你的钱包在 X Layer 主网完成最终签名与链上回验。",
              "Note: Netlist compilation and exhaustive verification completed locally. This brain is saved in your browser; open /tapeout, pick \"This expedition's brain\", and sign the final X Layer transaction with your wallet for on-chain re-verification."
            )}{" "}
            <Link href="/tapeout" className="run-inline-link">
              /tapeout
            </Link>
          </p>
        )}
      </div>
      <BrainPanel state={state} lang={lang} open={brainOpen} onClose={() => setBrainOpen(false)} />
      <BemRewardPopup
        runId={runId}
        runToken={runToken}
        replayToken={replayToken}
        verifyError={verifyError}
        address={address}
        open={rewardOpen}
        lang={lang}
        onClose={() => setRewardOpen(false)}
      />
    </div>
  );
}

/** End-of-run combat report: which parts did the work, and how the fight went. */
function RunReport({ state, zh }: { state: ExpeditionState; zh: boolean }) {
  const t = (z: string, e: string) => (zh ? z : e);
  const st = state.stats;
  if (!st) return null;
  const rows = Object.entries(st.damageBySource)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((sum, [, v]) => sum + v, 0) || 1;
  const top = rows[0]?.[1] || 1;
  const accuracyNote = st.shotsFired > 0 ? `${st.shotsFired.toLocaleString()}` : "0";
  return (
    <section className="run-report" aria-label={t("战斗报告", "Combat report")}>
      <h2>{t("战斗报告", "Combat report")}</h2>
      <div className="run-report-grid">
        <ol className="run-report-bars">
          {rows.length === 0 && <li className="empty">{t("本局未造成伤害", "No damage dealt this run")}</li>}
          {rows.slice(0, 6).map(([src, v]) => (
            <li key={src}>
              <span className="name">{src}</span>
              <span className="track">
                <span className="fill" style={{ width: `${(v / top) * 100}%` }} />
              </span>
              <span className="num">
                {Math.round(v).toLocaleString()} <small>{Math.round((v / total) * 100)}%</small>
              </span>
            </li>
          ))}
        </ol>
        <dl className="run-report-facts">
          <div><dt>{t("击杀", "Kills")}</dt><dd>{state.kills}</dd></div>
          <div><dt>{t("精英击杀", "Elites")}</dt><dd>{st.elitesKilled}</dd></div>
          <div><dt>{t("开火次数", "Shots")}</dt><dd>{accuracyNote}</dd></div>
          <div><dt>{t("暴击", "Crits")}</dt><dd>{st.crits}</dd></div>
          <div><dt>{t("擦弹", "Grazes")}</dt><dd>{state.grazes}</dd></div>
          <div><dt>{t("冲刺", "Dashes")}</dt><dd>{st.dashes}</dd></div>
          <div><dt>{t("受击", "Hits taken")}</dt><dd>{st.hitsTaken}</dd></div>
          <div><dt>{t("承受伤害", "Damage taken")}</dt><dd>{Math.round(st.damageTaken)}</dd></div>
        </dl>
      </div>
    </section>
  );
}
