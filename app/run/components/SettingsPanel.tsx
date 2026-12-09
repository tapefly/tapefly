"use client";

import { useLang } from "@/app/i18n/client";
import { ACHIEVEMENTS } from "../achievements";
import type { RunSettings } from "../settings";

interface Props {
  lang: "zh" | "en";
  settings: RunSettings;
  unlocked: Set<string>;
  onChange: (next: RunSettings) => void;
  onClose: () => void;
}

/** Pause + settings overlay (Esc / Start on a controller). */
export default function SettingsPanel({ lang: _lang, settings, unlocked, onChange, onClose }: Props) {
  const { lang, setLang } = useLang();
  const zh = lang === "zh";
  const t = (z: string, e: string) => (zh ? z : e);
  const set = <K extends keyof RunSettings>(k: K, v: RunSettings[K]) => onChange({ ...settings, [k]: v });

  return (
    <div className="run-modal-backdrop run-settings-backdrop" role="dialog" aria-modal="true" aria-label={t("设置", "Settings")}>
      <div className="run-modal-card run-settings">
        <header className="run-settings-head">
          <h2>{t("已暂停 · 设置", "Paused · Settings")}</h2>
          <button type="button" className="run-btn primary" onClick={onClose} autoFocus>
            {t("继续 (Esc)", "Resume (Esc)")}
          </button>
        </header>

        <div className="run-settings-grid">
          <div className="run-setting">
            <span>{t("语言", "Language")}</span>
            <div className="run-seg">
              <button key="zh" type="button" className={lang === "zh" ? "on" : ""} onClick={() => setLang("zh")}>中文</button>
              <button key="en" type="button" className={lang === "en" ? "on" : ""} onClick={() => setLang("en")}>English</button>
            </div>
          </div>
          <label className="run-setting">
            <span>{t("音乐音量", "Music volume")}</span>
            <input type="range" min={0} max={100} value={Math.round(settings.musicVolume * 100)} onChange={(e) => set("musicVolume", Number(e.target.value) / 100)} />
            <code>{Math.round(settings.musicVolume * 100)}</code>
          </label>
          <label className="run-setting">
            <span>{t("音效音量", "Effects volume")}</span>
            <input type="range" min={0} max={100} value={Math.round(settings.sfxVolume * 100)} onChange={(e) => set("sfxVolume", Number(e.target.value) / 100)} />
            <code>{Math.round(settings.sfxVolume * 100)}</code>
          </label>
          <label className="run-setting toggle">
            <span>{t("屏幕震动", "Screen shake")}</span>
            <input type="checkbox" checked={settings.screenShake} onChange={(e) => set("screenShake", e.target.checked)} />
          </label>
          <label className="run-setting toggle">
            <span>{t("伤害数字", "Damage numbers")}</span>
            <input type="checkbox" checked={settings.damageNumbers} onChange={(e) => set("damageNumbers", e.target.checked)} />
          </label>
          <label className="run-setting toggle">
            <span>{t("色盲友好配色（危险=橙，酸液=青）", "Colour-blind palette (danger = orange, acid = cyan)")}</span>
            <input type="checkbox" checked={settings.colorblind} onChange={(e) => set("colorblind", e.target.checked)} />
          </label>
          <div className="run-setting">
            <span>{t("瞄准", "Aiming")}</span>
            <div className="run-seg">
              {(["auto", "manual"] as const).map((v) => (
                <button key={v} type="button" className={settings.aim === v ? "on" : ""} onClick={() => set("aim", v)}>
                  {v === "auto" ? t("自动（默认）", "Auto (default)") : t("鼠标手动", "Mouse")}
                </button>
              ))}
            </div>
          </div>
          <div className="run-setting">
            <span>{t("波次规则（下一局生效）", "Wave rules (next run)")}</span>
            <div className="run-seg">
              {(["timer", "clear"] as const).map((v) => (
                <button key={v} type="button" className={settings.waveMode === v ? "on" : ""} onClick={() => set("waveMode", v)}>
                  {v === "timer" ? t("计时怪潮（默认）", "Timed swarm (default)") : t("清场", "Clear the dish")}
                </button>
              ))}
            </div>
          </div>
          <div className="run-setting">
            <span>{t("画面", "View")}</span>
            <div className="run-seg">
              {(["2d", "3d"] as const).map((v) => (
                <button key={v} type="button" className={settings.view === v ? "on" : ""} onClick={() => set("view", v)}>
                  {v === "2d" ? t("2D 俯视（默认）", "2D top-down (default)") : t("3D 卡通", "3D toon")}
                </button>
              ))}
            </div>
          </div>
          <div className="run-setting">
            <span>{t("画质", "Graphics quality")}</span>
            <div className="run-seg">
              {(["high", "low"] as const).map((q) => (
                <button key={q} type="button" className={settings.quality === q ? "on" : ""} onClick={() => set("quality", q)}>
                  {q === "high" ? t("高", "High") : t("流畅（低配）", "Performance")}
                </button>
              ))}
            </div>
          </div>
        </div>

        <section className="run-ach">
          <h3>
            {t("成就", "Achievements")} <small>{unlocked.size} / {ACHIEVEMENTS.length}</small>
          </h3>
          <ul>
            {ACHIEVEMENTS.map((a) => (
              <li key={a.id} className={unlocked.has(a.id) ? "got" : ""}>
                <b>{zh ? a.nameZh : a.nameEn}</b>
                <span>{zh ? a.descZh : a.descEn}</span>
              </li>
            ))}
          </ul>
        </section>

        <p className="run-settings-pad">
          {t(
            "手柄：左摇杆移动 · 右摇杆瞄准并自动开火 · A/RB 冲刺 · Y 超频 · Start 暂停 · Back AI 托管",
            "Controller: left stick move · right stick aim + auto-fire · A/RB dash · Y overclock · Start pause · Back AI autopilot"
          )}
        </p>
      </div>
    </div>
  );
}
