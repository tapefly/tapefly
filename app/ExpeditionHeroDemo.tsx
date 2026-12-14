"use client";

/* Home-page hero: a real, continuously replayed expedition run.
   Same engine and renderer as /run, with the autopilot flying it. No wallet,
   no network, no game state shared with the page — it is a live demo. */

import { useEffect, useRef, useState } from "react";
import { LabRenderer2D } from "./run/engine2d/Renderer2D";
import {
  applyDraftPick,
  autopilotDraftChoice,
  autopilotShop,
  createInitialState,
  startNextWave,
  stepExpedition,
} from "@/sim/expedition/engine";
import type { ExpeditionState, InputState } from "@/sim/expedition/types";
import { useLang } from "./i18n/client";

const STEP = 1 / 60;

function freshRun(): ExpeditionState {
  return createInitialState(20261121, 25, { waveMode: "timer", character: "rogue", danger: 0 });
}

export default function ExpeditionHeroDemo() {
  const { t } = useLang();
  const mountRef = useRef<HTMLDivElement>(null);
  const [stats, setStats] = useState({ wave: 1, kills: 0, phase: "COMBAT" });

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const renderer = new LabRenderer2D(mount);
    renderer.autoAim = true;
    let state = freshRun();
    const input: InputState = {
      up: false, down: false, left: false, right: false, fire: true,
      dashQueued: false, overclockQueued: false, aimX: 4, aimZ: 0,
      aiAutopilot: true, autoAim: true,
    };

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (let i = 0; i < 60 * 20; i++) stepExpedition(state, input, STEP);
      renderer.render(state, 0, state.player.x + 4, state.player.z);
      setStats({ wave: state.wave, kills: state.kills, phase: state.phase });
      return () => renderer.dispose();
    }

    let frame = 0;
    let last = performance.now();
    let acc = 0;
    let ended = 0;
    let uiAt = 0;
    const loop = (now: number) => {
      const dt = Math.min(80, now - last);
      last = now;
      acc += dt * 1.5; // a little faster than real time, so the hero always moves
      while (acc >= STEP * 1000) {
        acc -= STEP * 1000;
        if (state.phase === "WORKSHOP") {
          while (state.pendingDraft) applyDraftPick(state, autopilotDraftChoice(state));
          autopilotShop(state);
          startNextWave(state);
        } else if (state.phase === "VICTORY" || state.phase === "DEFEAT") {
          ended += 1;
          if (ended > 90) { state = freshRun(); ended = 0; }
        } else {
          if (state.pendingDraft) applyDraftPick(state, autopilotDraftChoice(state));
          stepExpedition(state, input, STEP);
        }
      }
      renderer.render(state, dt / 1000, state.player.x + 4, state.player.z);
      if (now - uiAt > 600) {
        uiAt = now;
        setStats({ wave: state.wave, kills: state.kills, phase: state.phase });
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(frame); renderer.dispose(); };
  }, []);

  return (
    <div className="home2-workshop-demo">
      <div className="home2-demo-frame">
        <div ref={mountRef} className="ws-arena home2-expedition-canvas" aria-label={t("培养皿远征实时演示", "Live expedition demo")} />
      </div>
      <div className="home2-demo-meta" aria-label={t("演示中的实时数据", "Live demo stats")}>
        <span><b>{stats.wave}</b>{t(" / 12 波", " / 12 waves")}</span>
        <span><b>{stats.kills}</b>{t(" 击杀", " kills")}</span>
        <span><b>50</b>{t(" 门 NAND 大脑", " NAND gates")}</span>
      </div>
      <p className="home2-cap">
        {t(
          "这是 /run 的真引擎在浏览器里实时跑：AI 托管按 50 门官方大脑的决策觅食、逃离、追猎。点「开始远征」自己接手。",
          "The real /run engine, running live in your browser: the autopilot flies by the 50-gate official brain — foraging, fleeing, hunting. Press Play to take over."
        )}
      </p>
    </div>
  );
}
