"use client";

import { useEffect, useRef, useState } from "react";
import { CHIP_CATALOG, COMBO_WINDOW_SEC } from "@/sim/expedition/catalog";
import { brainReportOf, comboMultiplier, gateBudgetOf, getWaveSpec, killsForLevel } from "@/sim/expedition/engine";
import type { ExpeditionState } from "@/sim/expedition/types";
import BrainCircuitView from "./BrainCircuitView";

interface Props {
  state: ExpeditionState;
  lang: "zh" | "en";
  pilotOn: boolean;
  muted: boolean;
  onTogglePilot: () => void;
  onToggleMute: () => void;
  onDash: () => void;
  onOverclock: () => void;
}

export default function OscilloscopeHUD({
  state,
  lang,
  pilotOn,
  muted,
  onTogglePilot,
  onToggleMute,
  onDash,
  onOverclock,
}: Props) {
  const waveCanvasRef = useRef<HTMLCanvasElement>(null);
  const zh = lang === "zh";
  const t = (z: string, e: string) => (zh ? z : e);

  const spec = getWaveSpec(state.wave, state.waveMode);
  const GATE_BUDGET = gateBudgetOf(state);
  const brain = brainReportOf(state);
  const boss = state.enemies.find((e) => e.kind === "matriarch");
  // clear-the-wave: what is left to kill (still to spawn + alive, boss excluded)
  const leftToKill = Math.max(0, state.spawnQuota - state.spawnedThisWave) + state.enemies.filter((e) => e.kind !== "matriarch").length;
  const graceLeft = Math.max(0, Math.ceil(state.waveDuration - state.waveTimer));
  const overBudget = brain.gates > GATE_BUDGET;
  const timed = state.waveMode === "timer";
  // Brotato keeps the fight screen bare: the NAND brain folds away until you ask for it
  const [scopeOpen, setScopeOpen] = useState(!timed);
  const clockLeft = Math.max(0, Math.ceil(state.waveDuration - state.waveTimer));
  const levelSpan = killsForLevel(state.level);
  const xpPct = Math.max(0, Math.min(100, ((state.kills - (state.nextDraftKills - levelSpan)) / levelSpan) * 100));
  const mult = comboMultiplier(state.combo);
  const comboFade = state.combo > 0 ? Math.max(0.25, state.comboTimer / COMBO_WINDOW_SEC) : 0;

  // Render live 4-channel NAND logic square-wave oscilloscope
  useEffect(() => {
    const cv = waveCanvasRef.current;
    if (!cv) return;
    const W = 280;
    const H = 68;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== W * dpr) {
      cv.width = W * dpr;
      cv.height = H * dpr;
    }
    const g = cv.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);

    const rowH = H / 4;
    for (let slot = 0; slot < 4; slot++) {
      const yBase = slot * rowH;
      const hi = yBase + 3;
      const lo = yBase + rowH - 4;
      const rt = state.chips[slot];

      g.strokeStyle = "rgba(31, 65, 72, 0.7)";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(0, yBase + rowH - 0.5);
      g.lineTo(W, yBase + rowH - 0.5);
      g.stroke();

      if (!rt) continue;
      const active = state.timeSec - rt.lastFireTime < 0.25;
      g.strokeStyle = active ? "#F2B64B" : "#73F5C1";
      g.lineWidth = active ? 1.8 : 1.15;
      g.beginPath();

      const n = rt.wave.length;
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * W;
        const y = rt.wave[i] ? hi : lo;
        if (i === 0) {
          g.moveTo(x, y);
        } else {
          const prevY = rt.wave[i - 1] ? hi : lo;
          if (prevY !== y) g.lineTo(x, prevY);
          g.lineTo(x, y);
        }
      }
      g.stroke();
    }
  });

  const hpPct = Math.max(0, Math.min(100, (state.player.hp / state.player.maxHp) * 100));
  const shieldPct = Math.max(0, Math.min(100, (state.player.shield / state.player.maxShield) * 100));
  const dashReady = state.player.dashCooldown <= 0;
  const ocReady = state.player.overclockCharge >= 100;

  return (
    <div className="run-hud" aria-label={t("战斗遥测界面", "Combat telemetry HUD")}>
      <header className="run-top-bar">
        <div className="run-brand-group">
          <span className="run-specimen-tag">TAPEFLY / EXPEDITION</span>
          <strong className="run-wave-title">{zh ? spec.titleZh : spec.titleEn}</strong>
          <span className={`run-mono-pill ${state.overtime ? "c-eye" : ""}`}>
            {state.waveMode === "timer"
              ? spec.bossWave
                ? t("BOSS 遭遇战 · 击败它结束本波", "BOSS · defeat it to end the wave")
                : t(`怪潮 · ${state.enemies.length} 只在场`, `SWARM · ${state.enemies.length} alive`)
              : spec.bossWave
              ? t(`BOSS 遭遇战 · 余 ${leftToKill}`, `BOSS ENCOUNTER · ${leftToKill} left`)
              : state.overtime
                ? t(`超时加速 · 剩 ${leftToKill} 只`, `OVERTIME · ${leftToKill} left`)
                : t(`清场 · 剩 ${leftToKill} 只 · ${graceLeft}s`, `CLEAR · ${leftToKill} left · ${graceLeft}s`)}
          </span>
        </div>

        <div className="run-telemetry-strip">
          <div className="run-metric m-sugar">
            <label>{t("翡翠糖", "Emerald Sugar")}</label>
            <b className="c-yeast">{state.sugar}</b>
          </div>
          {!timed && (
            <div className="run-metric m-nand">
              <label>{t("NAND 余额", "NAND Pool")}</label>
              <b className="c-agar">{state.nandBalance}</b>
            </div>
          )}
          <div className="run-metric m-gates">
            <label>{t(`门数 / 预算 ${GATE_BUDGET}`, `Gates / budget ${GATE_BUDGET}`)}</label>
            <b className={overBudget ? "c-eye" : "c-yeast"}>
              {brain.gates}/{GATE_BUDGET}
              {overBudget ? t(" · Q 锁", " · Q LOCKED") : ""}
            </b>
          </div>
          {!timed && (
            <div className="run-metric m-cost">
              <label>{t("流片成本", "TapeOut cost")}</label>
              <b className="c-agar">
                {brain.bemCost} BEM
              </b>
            </div>
          )}
          <div className="run-metric m-kills">
            <label>{t("击杀 / 擦弹", "Kills / Graze")}</label>
            <b>
              {state.kills} / {state.grazes}
            </b>
          </div>
          <button
            type="button"
            className={`run-ctrl-btn ${pilotOn ? "active" : ""}`}
            onClick={onTogglePilot}
          >
            {pilotOn ? t("[E] 大脑驾驶中", "[E] Brain flying") : t("[E] 我在飞", "[E] You fly")}
          </button>
          <button type="button" className="run-ctrl-btn" onClick={onToggleMute}>
            {muted ? t("静音", "Muted") : t("音效开", "Audio ON")}
          </button>
        </div>
      </header>

      {timed && state.phase === "COMBAT" && (
        <div className={`run-wave-clock ${!spec.bossWave && clockLeft <= 5 ? "hurry" : ""}`} aria-live="off">
          <small>{t(`第 ${state.wave} / ${state.maxWaves} 波${state.danger ? ` · 危险 ${state.danger}` : ""}`, `WAVE ${state.wave} / ${state.maxWaves}${state.danger ? ` · DANGER ${state.danger}` : ""}`)}</small>
          <b>{spec.bossWave ? "BOSS" : clockLeft}</b>
        </div>
      )}

      {state.combo >= 2 && (
        <div className={`run-combo ${timed ? "side" : ""}`} style={{ opacity: comboFade }} aria-live="polite">
          <b>{state.combo}</b>
          <span>{t("连杀", "COMBO")}</span>
          <code className={mult > 1 ? "c-agar" : "c-fog"}>×{mult.toFixed(2)} {t("糖 / 充能", "sugar / charge")}</code>
          <i className="run-combo-timer" style={{ width: `${(state.comboTimer / COMBO_WINDOW_SEC) * 100}%` }} />
        </div>
      )}

      {boss && (
        <div className="run-boss-bar">
          <div className="run-boss-meta">
            <span>MATRIARCH-08 · PHASE {boss.bossPhase}</span>
            <span className={boss.aiState === "OVERHEAT" ? "c-agar" : "c-fog"}>
              {boss.aiState === "OVERHEAT"
                ? t("散热口过热 — 双倍破防窗口", "VENT OVERHEATED — 2X PUNISH WINDOW")
                : `${Math.ceil(boss.hp)} / ${Math.ceil(boss.maxHp)}`}
            </span>
          </div>
          <div className="run-boss-track">
            <div
              className={`run-boss-fill ${boss.aiState === "OVERHEAT" ? "overheat" : ""}`}
              style={{ width: `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Live 4-Channel NAND Trigger Oscilloscope */}
      {!scopeOpen && (
        <button type="button" className="run-scope-toggle" onClick={() => setScopeOpen(true)}>
          {t(`NAND 大脑 ${brain.gates} 门 ▸`, `NAND brain ${brain.gates}G ▸`)}
        </button>
      )}
      {scopeOpen && (
      <aside className="run-scope-panel">
        {timed && (
          <button type="button" className="run-scope-close" onClick={() => setScopeOpen(false)} aria-label={t("收起", "Collapse")}>
            ×
          </button>
        )}
        <div className="run-scope-head">
          <span>{t("实时 NAND 大脑", "Live NAND Brain")}</span>
          <code>
            {brain.gates}G · D{brain.depth} · {brain.checkedStates}/{brain.checkedTotal}
          </code>
        </div>
        <BrainCircuitView state={state} lang={lang} />
        <div className="run-scope-head sub">
          <span>{t("触发示波器", "Trigger Scope")}</span>
        </div>
        <div className="run-scope-body">
          <ul className="run-scope-labels">
            {[0, 1, 2, 3].map((slot) => {
              const rt = state.chips[slot];
              const def = rt ? CHIP_CATALOG[rt.chipId] : null;
              const firing = rt && state.timeSec - rt.lastFireTime < 0.28;
              return (
                <li key={slot} className={firing ? "firing" : def ? "armed" : "empty"}>
                  <i className="gate-led" />
                  <span>{def ? (zh ? def.nameZh : def.nameEn) : `CH-0${slot + 1} --`}</span>
                </li>
              );
            })}
          </ul>
          <canvas ref={waveCanvasRef} className="run-scope-canvas" />
        </div>
      </aside>
      )}

      {/* Bottom Vitals & Controls */}
      <footer className="run-bottom-bar">
        <div className="run-vitals">
          <div className="run-bar-row">
            <span>HP</span>
            <div className="run-track">
              <div className="run-fill hp" style={{ width: `${hpPct}%` }} />
            </div>
            <code>
              {Math.ceil(state.player.hp)}/{state.player.maxHp}
            </code>
          </div>
          <div className="run-bar-row">
            <span>SHD</span>
            <div className="run-track">
              <div className="run-fill shd" style={{ width: `${shieldPct}%` }} />
            </div>
            <code>{Math.ceil(state.player.shield)}</code>
          </div>
          {timed && (
            <div className="run-bar-row">
              <span>LV{state.level}</span>
              <div className="run-track">
                <div className="run-fill xp" style={{ width: `${xpPct}%` }} />
              </div>
              <code>{state.levelUpsBanked > 0 ? t(`+${state.levelUpsBanked} 待选`, `+${state.levelUpsBanked} banked`) : `${Math.round(xpPct)}%`}</code>
            </div>
          )}
        </div>

        <div className="run-abilities">
          <div className={`run-ability-pill ${dashReady ? "ready" : ""}`}>
            <kbd>SPACE</kbd>
            <span>{t("无敌冲刺", "Dash")}</span>
            <code>{dashReady ? "RDY" : `${state.player.dashCooldown.toFixed(1)}s`}</code>
          </div>
          <div className={`run-ability-pill ${overBudget ? "locked" : ocReady || state.player.overclockTimer > 0 ? "ready agar" : ""}`}>
            <kbd>Q</kbd>
            <span>{overBudget ? t(`超频（>${GATE_BUDGET} 门已锁）`, `Overclock (>${GATE_BUDGET} gates: locked)`) : t("超频爆发", "Overclock")}</span>
            <code>
              {state.player.overclockTimer > 0
                ? `${state.player.overclockTimer.toFixed(1)}s`
                : `${Math.floor(state.player.overclockCharge)}%`}
            </code>
          </div>
          <div className="run-key-hint">
            <span>WASD {t("移动", "Move")}</span>
            <span>{t("武器自动开火", "Guns fire themselves")}</span>
            <span>{t("空格/右键 冲刺", "Space/R-click dash")}</span>
          </div>
        </div>
      </footer>

      {/* thumb controls: the only way to dash / burst on a phone */}
      <div className="tf-actions">
        <button
          type="button"
          className={`tf-act tf-act-dash ${dashReady ? "ready" : ""}`}
          disabled={state.phase !== "COMBAT"}
          onPointerDown={(e) => { e.preventDefault(); onDash(); }}
          aria-label={t("无敌冲刺", "Dash")}
        >
          <span>{t("冲刺", "DASH")}</span>
          <small>{dashReady ? t("就绪", "READY") : `${state.player.dashCooldown.toFixed(1)}s`}</small>
        </button>
        <button
          type="button"
          className={`tf-act tf-act-oc ${overBudget ? "locked" : ocReady || state.player.overclockTimer > 0 ? "ready" : ""}`}
          disabled={state.phase !== "COMBAT" || overBudget}
          onPointerDown={(e) => { e.preventDefault(); onOverclock(); }}
          aria-label={t("超频爆发", "Overclock burst")}
        >
          <span>{t("超频", "OC")}</span>
          <small>
            {state.player.overclockTimer > 0
              ? `${state.player.overclockTimer.toFixed(1)}s`
              : `${Math.floor(state.player.overclockCharge)}%`}
          </small>
        </button>
      </div>
    </div>
  );
}
