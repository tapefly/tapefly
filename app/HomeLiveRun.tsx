"use client";

/* Section [02] "Who flies": the real /run engine, flown by the official NAND
   brain (circuit taped out on X Layer). Press E (or the key button) to take the
   fly yourself with WASD; leave it alone for a few seconds and the brain takes
   it back. Every brain decision is published on the home brain bus, so the hero
   plate and the chip die light up with the very same decision.

   The sim keeps stepping while the tab is visible (the hero listens to it);
   the canvas only renders while this section is on screen. */

import { useCallback, useEffect, useRef, useState } from "react";
import { LabRenderer2D } from "./run/engine2d/Renderer2D";
import {
  applyDraftPick,
  autopilotDraftChoice,
  autopilotShop,
  createInitialState,
  setBrainPilot,
  setPilotBrain,
  startNextWave,
  stepExpedition,
} from "@/sim/expedition/engine";
import { housePilots } from "@/sim/expedition/pilot";
import type { ExpeditionState, InputState } from "@/sim/expedition/types";
import { useLang } from "./i18n/client";
import { publishBrain, STATIC_FRAME } from "./homeBrainBus";
import HomeBrainPanel from "./HomeBrainPanel";

const STEP = 1 / 60;
const SPEED = 1.25;
const IDLE_MS = 6000;

type Mode = "brain" | "you";

function freshRun(): ExpeditionState {
  const s = createInitialState(20261121, 25, { waveMode: "timer", character: "standard", danger: 0 });
  setPilotBrain(s, housePilots()[0]);
  setBrainPilot(s, true);
  return s;
}

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

export default function HomeLiveRun({ circuitId }: { circuitId: number }) {
  const { t } = useLang();
  const section = useRef<HTMLElement>(null);
  const mount = useRef<HTMLDivElement>(null);
  const [mode, setModeState] = useState<Mode>("brain");
  const [hud, setHud] = useState({ wave: 1, kills: 0 });
  const [canTakeOver, setCanTakeOver] = useState(false);
  const api = useRef<{ setMode: (m: Mode) => void } | null>(null);

  useEffect(() => {
    setCanTakeOver(window.matchMedia("(pointer: fine)").matches);
  }, []);

  useEffect(() => {
    const host = mount.current;
    const sec = section.current;
    if (!host || !sec) return;
    const renderer = new LabRenderer2D(host);
    renderer.autoAim = true;
    let state = freshRun();
    let modeNow: Mode = "brain";
    let visible = false;
    let lastKey = 0;
    let lastDecision = -1;
    const keys = { up: false, down: false, left: false, right: false };
    const input: InputState = {
      up: false, down: false, left: false, right: false, fire: true,
      dashQueued: false, overclockQueued: false, aimX: 4, aimZ: 0,
      aiAutopilot: false, autoAim: true, brainPilot: true,
    };

    const publish = () => {
      const pl = state.pilot;
      publishBrain({
        word: pl.word,
        out: pl.out,
        trace: pl.trace.length ? pl.trace : STATIC_FRAME.trace,
        decisions: pl.decisions,
        pilot: modeNow,
        wave: state.wave,
        kills: state.kills,
        phase: state.phase,
      });
    };

    const setMode = (m: Mode) => {
      modeNow = m;
      keys.up = keys.down = keys.left = keys.right = false;
      setBrainPilot(state, m === "brain");
      input.brainPilot = m === "brain";
      lastKey = performance.now();
      setModeState(m);
      publish();
    };
    api.current = { setMode };

    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0.15 });
    io.observe(sec);

    const onDown = (e: KeyboardEvent) => {
      if (!visible || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === "e") {
        if (!window.matchMedia("(pointer: fine)").matches) return;
        setMode(modeNow === "brain" ? "you" : "brain");
        return;
      }
      if (modeNow !== "you") return;
      let hit = true;
      if (k === "w" || k === "arrowup") keys.up = true;
      else if (k === "s" || k === "arrowdown") keys.down = true;
      else if (k === "a" || k === "arrowleft") keys.left = true;
      else if (k === "d" || k === "arrowright") keys.right = true;
      else hit = false;
      if (hit) {
        lastKey = performance.now();
        e.preventDefault();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "w" || k === "arrowup") keys.up = false;
      else if (k === "s" || k === "arrowdown") keys.down = false;
      else if (k === "a" || k === "arrowleft") keys.left = false;
      else if (k === "d" || k === "arrowright") keys.right = false;
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);

    const cleanup = () => {
      io.disconnect();
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      api.current = null;
      renderer.dispose();
    };

    // reduced motion: fly 20 seconds silently, show that frame, no loop
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (let i = 0; i < 60 * 20; i++) stepExpedition(state, input, STEP);
      renderer.render(state, 0, state.player.x + 4, state.player.z);
      publish();
      setHud({ wave: state.wave, kills: state.kills });
      return cleanup;
    }

    let frame = 0;
    let last = performance.now();
    let acc = 0;
    let ended = 0;
    let hudAt = 0;
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      if (document.hidden) { last = now; return; }
      const dt = Math.min(80, now - last);
      last = now;
      if (modeNow === "you" && now - lastKey > IDLE_MS) setMode("brain");
      input.up = keys.up; input.down = keys.down; input.left = keys.left; input.right = keys.right;
      acc += dt * SPEED;
      while (acc >= STEP * 1000) {
        acc -= STEP * 1000;
        if (state.phase === "WORKSHOP") {
          while (state.pendingDraft) applyDraftPick(state, autopilotDraftChoice(state));
          autopilotShop(state);
          startNextWave(state);
        } else if (state.phase === "VICTORY" || state.phase === "DEFEAT") {
          ended += 1;
          if (ended > 90) {
            state = freshRun();
            if (modeNow === "you") { setBrainPilot(state, false); input.brainPilot = false; }
            ended = 0;
            lastDecision = -1;
          }
        } else {
          if (state.pendingDraft) applyDraftPick(state, autopilotDraftChoice(state));
          stepExpedition(state, input, STEP);
        }
        if (state.pilot.decisions !== lastDecision) {
          lastDecision = state.pilot.decisions;
          publish();
        }
      }
      if (visible) renderer.render(state, dt / 1000, state.player.x + 4, state.player.z);
      if (now - hudAt > 500) {
        hudAt = now;
        setHud((h) => (h.wave === state.wave && h.kills === state.kills ? h : { wave: state.wave, kills: state.kills }));
      }
    };
    publish();
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      cleanup();
    };
  }, []);

  const toggle = useCallback(() => {
    api.current?.setMode(mode === "brain" ? "you" : "brain");
  }, [mode]);

  return (
    <section ref={section} id="who" className="h3-sec h3-who">
      <div className="h3-wrap h3-who-grid">
        <div className="h3-who-copy" data-reveal>
          <p className="h3-num">[02] {t("谁在飞", "Who flies")}</p>
          <h2 className="h3-h2 h3-h2-xl">
            {t(<>按 E。<br /><span className="h3-amber">让大脑替你飞。</span></>, <>Press E.<br /><span className="h3-amber">Let the brain fly.</span></>)}
          </h2>
          <p className="h3-lede">
            {t(
              `右边是 /run 的真引擎，正由 X Layer 上 #${circuitId} 号电路驾驶：50 个 NAND 门，每秒做 10 次决定。你负责升级和商店，随时按 E 接管。`,
              `On the right is the real /run engine, flown by circuit #${circuitId} on X Layer: 50 NAND gates deciding 10 times a second. You handle upgrades and the shop; press E to take over any time.`
            )}
          </p>
          {canTakeOver ? (
            <>
              <button type="button" className={`h3-key${mode === "you" ? " on" : ""}`} onClick={toggle} aria-pressed={mode === "you"}>
                <kbd>E</kbd>
                <span>{mode === "brain" ? t("接管，自己飞", "Take over and fly") : t("交还给大脑", "Hand back to the brain")}</span>
              </button>
              <p className="h3-hint">
                {mode === "you"
                  ? t("WASD / 方向键移动 · 枪会自己开火 · 6 秒不操作自动交还", "WASD / arrows to move · guns fire themselves · idle 6 s and the brain takes back")
                  : t("在这一屏按 E 就能接管", "Press E anywhere on this screen")}
              </p>
            </>
          ) : (
            <p className="h3-hint">{t("在电脑上打开，可以按 E 接管", "On a computer, press E to take over")}</p>
          )}
        </div>

        <div className="h3-live" data-reveal style={{ ["--rd" as string]: "120ms" }}>
          <div className={`h3-live-frame${mode === "you" ? " is-you" : ""}`}>
            <span className="rk tl" /><span className="rk tr" /><span className="rk bl" /><span className="rk br" />
            <div ref={mount} className="ws-arena h3-live-canvas" aria-label={t("培养皿远征实时演示", "Live expedition demo")} />
            <div className="h3-live-hud">
              <span className={`h3-badge${mode === "you" ? " you" : ""}`}>
                {mode === "brain" ? t(`大脑在飞 · 电路 #${circuitId}`, `Brain flying · circuit #${circuitId}`) : t("你在飞 · WASD", "You fly · WASD")}
              </span>
              <span className="h3-hud-stat"><b>{hud.wave}</b> / 12 {t("波", "waves")}</span>
              <span className="h3-hud-stat"><b>{hud.kills}</b> {t("击杀", "kills")}</span>
            </div>
          </div>
          <HomeBrainPanel circuitId={circuitId} />
        </div>
      </div>
    </section>
  );
}
