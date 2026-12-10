"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useLang } from "@/app/i18n/client";
import { applyDraftPick, createInitialState, startNextWave, retryWave, stepExpedition, getWaveSpec, setPilotBrain, setBrainPilot, brainReportOf } from "@/sim/expedition/engine";
import { housePilots, pilotById } from "@/sim/expedition/pilot";
import { RunRecorder, encodeRunLog, setActiveRecorder } from "@/sim/expedition/action-log";
import { injectedProvider, onAccountsChanged, requestAccount, silentAccount, walletDiagnostics } from "@/app/run/wallet";

/** Unique id per run; the BEM reward server uses it for one-reward-per-run dedup. */
const genRunId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Tell the reward server a run has begun. This is what the minimum-duration
 * check measures from, so it must fire when the run starts — never when the
 * player opens the claim popup. Fire-and-forget: a failed registration only
 * means this run cannot pay out, it must not interrupt play.
 *
 * `seed` goes along because the server pins it: an action log from some other
 * run, and therefore some other difficulty roll, will not be accepted against
 * this runId when the victory is verified.
 *
 * `address` is not optional: the server refuses to register a run for a wallet
 * that does not hold the required BEM, and that refusal is passed back through
 * `onResult` so the page can say why instead of silently allowing a run that
 * could never pay.
 */
function registerRun(
  runId: string,
  seed: number,
  address: string,
  character: string,
  danger: number,
  onResult: (r: { token?: string; error?: string }) => void,
): void {
  if (typeof fetch !== "function") return;
  try {
    void fetch("/api/v1/claims/bem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "start", address, runId, seed, character, danger }),
      keepalive: true,
    })
      .then(async (r) => {
        const data = (await r.json().catch(() => null)) as { runToken?: string; error?: string } | null;
        if (r.ok && data?.runToken) onResult({ token: data.runToken });
        else onResult({ error: data?.error });
      })
      .catch(() => onResult({ error: undefined }));
  } catch {
    // no network: the run simply will not be claimable
  }
}
import type { ExpeditionState, InputState } from "@/sim/expedition/types";
import { LabAudioEngine } from "./engine3d/audio";
import { LabRenderer3D } from "./engine3d/Renderer3D";
import { LabRenderer2D } from "./engine2d/Renderer2D";

type GameRenderer = LabRenderer2D | LabRenderer3D;
import OscilloscopeHUD from "./components/OscilloscopeHUD";
import WorkshopOverlay from "./components/WorkshopOverlay";
import TapeOutModal from "./components/TapeOutModal";
import UpgradeDraft from "./components/UpgradeDraft";
import SettingsPanel from "./components/SettingsPanel";
import { checkAchievements, loadUnlocked, newTracker, type AchievementDef } from "./achievements";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type RunSettings } from "./settings";
import ShopOverlay from "./components/ShopOverlay";
import { FlyPortrait } from "./components/Icons";
import { isUnlocked, loadProgress, maxDangerFor, recordRun, saveProgress, UNLOCKS, type RunProgress } from "./progress";
import { CHARACTER_CATALOG, CHARACTER_ORDER } from "@/sim/expedition/catalog";
import BrainPilotPanel from "./components/BrainPilotPanel";
import BrainPicker from "./components/BrainPicker";

/** How long the per-wave briefing holds the sim before combat starts (s). */
const BRIEF_SEC = 2.2;

export default function ExpeditionClient() {
  const { lang, t } = useLang();
  const mountRef = useRef<HTMLDivElement>(null);
  /** The action log for the run in progress. The engine appends to whichever
      recorder is active, so starting a run swaps in a fresh one: exactly one
      log per run, nothing bleeding between them. */
  const recorderRef = useRef<RunRecorder | null>(null);

  /** Build a run and start recording it in one place — the log has to begin at
      the same moment the run does, or the replay would miss the opening. */
  const newRun = (nand: number, character = "standard", danger = 0) => {
    const seed = Date.now() & 0xffffff;
    const recorder = new RunRecorder();
    recorderRef.current = recorder;
    setActiveRecorder(recorder);
    const s = createInitialState(seed, nand, { waveMode: loadSettings().waveMode, character, danger });
    // The pilot brain is part of the run, same as before the recorder existed.
    setPilotBrain(s, pilotById(loadSettings().pilotBrain) ?? housePilots()[0]);
    return s;
  };

  // Deliberately not `useRef(newRun(25))`: that argument runs on every render,
  // which would rebuild the whole sim each time — and starting a run now resets
  // the engine's module globals, so doing it mid-run would hand out duplicate
  // ids for shop offers and parts.
  const stateRef = useRef<ExpeditionState>(null!);
  if (!stateRef.current) stateRef.current = newRun(25);
  const runIdRef = useRef<string>(genRunId());
  /** Server ticket for this run, fetched when the run begins — min-duration is
      measured from this moment, so it cannot be fetched at claim time.
      State, not a ref: the claim modal has to re-render when it lands. */
  const [runToken, setRunToken] = useState<string | null>(null);
  /** Why the server refused this run, when it did. Shown verbatim in the reward popup. */
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const runTokenRef = useRef<string | null>(null);
  /** Proof the server re-ran this fight and watched it end in a victory. Arrives
      only after the run ends, and is state for the same reason `runToken` is. */
  const [replayToken, setReplayToken] = useState<string | null>(null);

  // ---- wallet gate ------------------------------------------------------
  // A run may not begin without a wallet that holds the required BEM: the
  // server refuses `start` otherwise, so the page refuses first rather than
  // letting someone play 12 waves and only learn they cannot claim.
  const walletRef = useRef<string | null>(null);
  const [wallet, setWallet] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  /** Server's own words for why this wallet cannot play (e.g. balance too low). */
  const [gateError, setGateError] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  /** null until mounted: whether this browser exposes an injected wallet at all. */
  const [hasWalletProvider, setHasWalletProvider] = useState<boolean | null>(null);
  /** Provider detection lines, shown in the "can't connect" panel. */
  const [walletDiag, setWalletDiag] = useState<string[]>([]);
  /** True while the server is being asked whether this wallet may play. */
  const [registering, setRegistering] = useState(false);
  /** Mirrors `wallet && !gateError` for the render loop and key handler, which
      run outside React's render and would otherwise read a stale value. */
  const canStartRef = useRef(false);
  const rendererRef = useRef<GameRenderer | null>(null);
  const swapViewRef = useRef<((view: "2d" | "3d") => void) | null>(null);
  const audioRef = useRef<LabAudioEngine | null>(null);

  const inputRef = useRef<InputState>({
    up: false,
    down: false,
    left: false,
    right: false,
    fire: false,
    dashQueued: false,
    overclockQueued: false,
    aimX: 4,
    aimZ: 0,
    aiAutopilot: false,
    autoAim: true,
  });

  // flow gates: the sim only steps once the player starts and any briefing is over
  const startedRef = useRef(false);
  const briefUntilRef = useRef(0);
  const tutorialRef = useRef({ moved: false, fired: false, dashed: false, overclockHinted: false });

  const [, setUiTick] = useState(0);
  const [aiAutopilot] = useState(false);
  // brain pilot: the chosen NAND circuit flies; the player builds
  const [pilotOn, setPilotOn] = useState(false);
  const togglePilot = useCallback(() => {
    setBrainPilot(stateRef.current, !stateRef.current.brainPilotOn);
    setPilotOn(!!stateRef.current.brainPilotOn);
  }, []);
  const [muted, setMuted] = useState(false);
  /** Hide every non-essential overlay (and hide the browser chrome where supported). */
  const [immersive, setImmersive] = useState(false);
  const [started, setStarted] = useState(false);
  const [briefing, setBriefing] = useState<{ title: string; brief: string } | null>(null);
  const [tutorial, setTutorial] = useState<string | null>(null);
  const [settings, setSettings] = useState<RunSettings>(DEFAULT_SETTINGS);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const coarseRef = useRef(false);
  const unlockedRef = useRef<Set<string>>(new Set());
  const trackerRef = useRef(newTracker());
  const [toasts, setToasts] = useState<{ key: number; def: AchievementDef }[]>([]);
  const [progress, setProgress] = useState<RunProgress>({ bestWave: 0, wins: {}, last: { character: "standard", danger: 0 } });
  const recordedRef = useRef(false);
  /** Set once the server has been asked to replay this run, so a victory is
      only ever verified a single time. */
  const verifiedRef = useRef(false);

  /**
   * Register whatever run is current with the reward server, for whichever
   * wallet is connected. Every path that mints a run (initial load, picking a
   * character, restarting) funnels through here so a run can never exist
   * unregistered while the page thinks it is playable.
   *
   * Without a wallet there is deliberately nothing to register: the gate below
   * will not let the run start, so minting a ticket for an unqualified wallet
   * would only create something the server must later refuse.
   */
  const registerCurrentRun = () => {
    const address = walletRef.current;
    if (!address) {
      runTokenRef.current = null;
      setRunToken(null);
      setRegistering(false);
      return;
    }
    setRegistering(true);
    const startedRunId = runIdRef.current;
    registerRun(
      startedRunId,
      stateRef.current.seed,
      address,
      stateRef.current.character,
      stateRef.current.danger,
      (r) => {
      if (runIdRef.current === startedRunId) {
        setRegistering(false);
      }
      if (runIdRef.current !== startedRunId) return; // a newer run superseded it
      if (r.token) {
        runTokenRef.current = r.token;
        setRunToken(r.token);
        setGateError(null);
      } else if (r.error) {
        // The server turned this wallet down (balance, caps, rate limit).
        // Keep the exact words: they are the only explanation the player gets.
        runTokenRef.current = null;
        setRunToken(null);
        setGateError(r.error);
      } else {
        // Unreachable server: no ticket, so no reward is possible — but this
        // is not the wallet's fault, so it gets its own message rather than
        // being read as a rejection.
        runTokenRef.current = null;
        setRunToken(null);
        setGateError("could not reach the reward server — check your connection and reload");
      }
    });
  };

  const pickRun = (character: string, danger: number) => {
    stateRef.current = newRun(25, character, danger);
    runIdRef.current = genRunId();
    runTokenRef.current = null;
    setRunToken(null);
    setReplayToken(null);
    setVerifyError(null);
    setGateError(null);
    registerCurrentRun();
    recordedRef.current = false;
    verifiedRef.current = false;
    setProgress((p) => {
      const next = { ...p, last: { character, danger } };
      saveProgress(next);
      return next;
    });
  };
  const setPausedBoth = useCallback((v: boolean) => {
    pausedRef.current = v;
    setPaused(v);
  }, []);

  const forceUi = useCallback(() => setUiTick((n) => n + 1), []);

  /**
   * Ask the wallet for an address, then let the server decide whether that
   * address may play. Failure here is shown verbatim: "no wallet installed"
   * and "holds less than 1 BEM" are different problems and the player needs
   * to know which one they have.
   */
  const connectWallet = async () => {
    setConnecting(true);
    setWalletError(null);
    setGateError(null);
    try {
      const account = await requestAccount();
      walletRef.current = account;
      setWallet(account);
    } catch (error) {
      const raw = error instanceof Error && error.message ? error.message : "";
      const friendly =
        /no browser wallet|user rejected|rejected the request|denied/i.test(raw)
          ? zh
            ? "没有唤起钱包。手机请用钱包 App 里的「DApp / 发现」打开 tapefly.xyz，或点下面的按钮。"
            : "No wallet responded. On mobile, open tapefly.xyz inside your wallet app's DApp browser."
          : raw || (zh ? "连接钱包失败，请重试" : "Could not connect a wallet — try again");
      setWalletError(friendly);
    } finally {
      setConnecting(false);
    }
  };

  /**
   * Hand the fight to the server and let it decide whether we really won. The
   * log is every input the engine was fed, so the server re-runs them through
   * its own copy of the sim and reads the phase that comes out. A page that
   * typed `state.phase = "VICTORY"` into a console cannot survive that.
   *
   * No `keepalive`: browsers cap kept-alive bodies at 64 KB and a real run's
   * log is a few hundred. The victory modal is on screen, so the tab is here.
   */
  /**
   * Tell the server how a run ended when it ended in a defeat. No replay can
   * prove a loss, so this is stored as self-reported; it can never overwrite a
   * verified victory. Fire-and-forget: a failed report costs a record row, not
   * the run.
   */
  const lastReportRef = useRef<string>("");
  async function reportDefeat(st: ExpeditionState): Promise<void> {
    const runId = runIdRef.current;
    const runToken = runTokenRef.current;
    const address = walletRef.current;
    if (!runToken || !address || st.waveMode !== "timer") return;
    const key = `${runId}:${st.wave}:${Math.round(st.timeSec)}`;
    if (lastReportRef.current === key) return;
    lastReportRef.current = key;
    try {
      await fetch("/api/v1/claims/bem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "result",
          address,
          runId,
          runToken,
          outcome: "defeat",
          wave: st.wave,
          kills: st.kills,
          timeSec: Math.round(st.timeSec),
        }),
      });
    } catch {
      // no network: the run simply leaves no record
    }
  }

  async function verifyRunLog(st: ExpeditionState): Promise<void> {
    const recorder = recorderRef.current;
    if (!recorder || typeof fetch !== "function") return;
    const runId = runIdRef.current;
    const runToken = runTokenRef.current;
    const address = walletRef.current;
    if (!runToken || !address) return; // registration never landed; this run cannot claim anyway
    try {
      const log = await encodeRunLog(recorder, {
        seed: st.seed,
        nand: st.startingNand,
        waveMode: st.waveMode,
        character: st.character,
        danger: st.danger,
      });
      setVerifyError(null);
      const res = await fetch("/api/v1/claims/bem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", address, runId, runToken, log }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (runIdRef.current === runId) setVerifyError(data?.error ?? `verify failed (${res.status})`);
        return;
      }
      const data = (await res.json()) as { replayToken?: string };
      // The player may already have restarted: never attach a proof to a run
      // other than the one it was issued for.
      if (data?.replayToken && runIdRef.current === runId) setReplayToken(data.replayToken);
    } catch {
      // no network: this run simply will not be claimable
    }
  }

  // Stop recording when the page goes away — otherwise the engine keeps
  // appending to a log nothing will ever read.
  useEffect(() => () => setActiveRecorder(null), []);

  // load persisted settings + achievements once on the client
  useEffect(() => {
    setSettings(loadSettings());
    unlockedRef.current = loadUnlocked();
    const pr = loadProgress();
    setProgress(pr);
    const ch = isUnlocked(pr, pr.last.character) ? pr.last.character : "standard";
    stateRef.current = newRun(25, ch, Math.min(pr.last.danger, maxDangerFor(pr, ch)));
    runIdRef.current = genRunId();
    runTokenRef.current = null;
    setRunToken(null);
    setReplayToken(null);
    setVerifyError(null);
    // No registration here: the wallet is not known yet (it arrives from
    // `eth_accounts` below), and registering for no wallet would only produce a
    // ticket the server must refuse. The effect on `wallet` does it.
  }, []);

  // Fill the viewport exactly under the sticky nav, whatever its height is on
  // this device (the mobile nav wraps to two rows, so a fixed 58px is wrong).
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    coarseRef.current = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
    el.classList.toggle("is-touch", coarseRef.current);
    const nav = document.querySelector<HTMLElement>(".nav");
    const apply = () => {
      const h = nav ? Math.round(nav.getBoundingClientRect().height) : 0;
      el.style.setProperty("--run-nav-h", `${h}px`);
    };
    apply();
    const ro = nav ? new ResizeObserver(apply) : null;
    if (nav && ro) ro.observe(nav);
    window.addEventListener("orientationchange", apply);
    window.addEventListener("resize", apply);
    return () => {
      ro?.disconnect();
      window.removeEventListener("orientationchange", apply);
      window.removeEventListener("resize", apply);
    };
  }, []);

  // Immersive / full-screen: hide HUD, brain panel and toasts; the thumb
  // stick and two action buttons stay. Request the browser's full screen too
  // where it is supported (iOS Safari often refuses — the class still works).
  useEffect(() => {
    viewportRef.current?.classList.toggle("is-immersive", immersive);
  }, [immersive]);

  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement && immersive) setImmersive(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [immersive]);

  const toggleImmersive = () => {
    const next = !immersive;
    setImmersive(next);
    if (next) {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    } else if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => undefined);
    }
  };

  // Gate-only visibility: hide thumb controls / pause button while the title
  // screen is open (managed as a class so the manually-added `is-touch` survives).
  useEffect(() => {
    viewportRef.current?.classList.toggle("at-gate", !started);
  }, [started]);
  useEffect(() => {
    setHasWalletProvider(!!injectedProvider());
    setWalletDiag(walletDiagnostics());
  }, []);

  // Pick up an already-authorised wallet without prompting, and follow account
  // switches for as long as the page is open.
  useEffect(() => {
    let cancelled = false;
    void silentAccount().then((account) => {
      if (cancelled || !account) return;
      walletRef.current = account;
      setWallet(account);
    });
    const off = onAccountsChanged((account) => {
      walletRef.current = account;
      setWallet(account);
      setGateError(null);
    });
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  // Register the run as soon as a wallet is available — this is what arms the
  // minimum-duration clock, so it must not wait for the player to press Start.
  useEffect(() => {
    if (wallet) registerCurrentRun();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet]);

  // push settings into the renderer and audio whenever they change
  useEffect(() => {
    const r = rendererRef.current;
    const a = audioRef.current;
    if (r) {
      r.shakeEnabled = settings.screenShake;
      r.showDamageNumbers = settings.damageNumbers;
      r.setColorblind(settings.colorblind);
      r.setQuality(settings.quality);
    }
    swapViewRef.current?.(settings.view);
    inputRef.current.autoAim = settings.aim === "auto";
    if (r) r.autoAim = settings.aim === "auto";
    setBrainPilot(stateRef.current, settings.pilot === "brain");
    setPilotOn(settings.pilot === "brain");
    a?.setVolumes(settings.musicVolume, settings.sfxVolume);
  }, [settings]);

  const updateSettings = (next: RunSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const s0 = loadSettings();
    let view = s0.view;
    // 2D (Brotato-style) is the default; the 3D scene stays as an option in Settings
    const makeRenderer = (v: "2d" | "3d", s: RunSettings): GameRenderer => {
      let r: GameRenderer;
      try {
        r = v === "3d" ? new LabRenderer3D(mount) : new LabRenderer2D(mount);
      } catch {
        r = new LabRenderer2D(mount); // no WebGL: fall back to canvas
      }
      r.lang = lang;
      r.shakeEnabled = s.screenShake;
      r.showDamageNumbers = s.damageNumbers;
      r.setColorblind(s.colorblind);
      r.setQuality(s.quality);
      r.autoAim = s.aim === "auto";
      return r;
    };
    let renderer: GameRenderer = makeRenderer(view, s0);
    const audio = new LabAudioEngine();
    rendererRef.current = renderer;
    audioRef.current = audio;
    audio.setVolumes(s0.musicVolume, s0.sfxVolume);
    swapViewRef.current = (next) => {
      if (next === view) return;
      view = next;
      renderer.dispose();
      renderer = makeRenderer(next, loadSettings());
      rendererRef.current = renderer;
    };

    const onResize = () => renderer.resize();
    window.addEventListener("resize", onResize);

    // browsers only allow audio after a gesture: the first click/key starts the title theme
    const unlockAudio = () => audio.unlock();
    window.addEventListener("pointerdown", unlockAudio);
    window.addEventListener("keydown", unlockAudio);

    const beginRun = () => {
      if (startedRef.current) return;
      // Enter/Space starts the reward run when eligible; otherwise a free run.
      // A free run has no ticket and no claim, so the gate cannot be bypassed.
      if (canStartRef.current) {
        startedRef.current = true;
        setStarted(true);
        briefUntilRef.current = performance.now() + BRIEF_SEC * 1000;
        setBriefing(briefOf(stateRef.current.wave));
      } else {
        handleFreeStart();
      }
    };

    const briefOf = (wave: number) => {
      const spec = getWaveSpec(wave, stateRef.current.waveMode);
      const zh = lang === "zh";
      return { title: zh ? spec.titleZh : spec.titleEn, brief: zh ? spec.briefZh : spec.briefEn };
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "escape") {
        setPausedBoth(!pausedRef.current);
        return;
      }
      if (!startedRef.current) {
        if (k === " " || k === "enter") beginRun();
        return;
      }
      if (k === "w" || k === "arrowup") inputRef.current.up = true;
      if (k === "s" || k === "arrowdown") inputRef.current.down = true;
      if (k === "a" || k === "arrowleft") inputRef.current.left = true;
      if (k === "d" || k === "arrowright") inputRef.current.right = true;
      if (k === " " || k === "shift") {
        e.preventDefault();
        inputRef.current.dashQueued = true;
      }
      if (k === "q") inputRef.current.overclockQueued = true;
      if (k === "e") {
        setBrainPilot(stateRef.current, !stateRef.current.brainPilotOn);
        setPilotOn(!!stateRef.current.brainPilotOn);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "w" || k === "arrowup") inputRef.current.up = false;
      if (k === "s" || k === "arrowdown") inputRef.current.down = false;
      if (k === "a" || k === "arrowleft") inputRef.current.left = false;
      if (k === "d" || k === "arrowright") inputRef.current.right = false;
    };

    const aimPointers = new Set<number>();

    const onPointerMove = (e: PointerEvent) => {
      const world = renderer.screenToWorldAim(e.clientX, e.clientY);
      if (world) {
        inputRef.current.aimX = world.x;
        inputRef.current.aimZ = world.z;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!startedRef.current) { beginRun(); return; }
      if (stateRef.current.phase !== "COMBAT") return;
      // touch: aim at the finger immediately, and keep firing while any
      // finger is on the play field (twin-stick: left thumb moves, right aims)
      if (e.pointerType === "touch") {
        const world = renderer.screenToWorldAim(e.clientX, e.clientY);
        if (world) {
          inputRef.current.aimX = world.x;
          inputRef.current.aimZ = world.z;
        }
        aimPointers.add(e.pointerId);
        try { (e.target as Element).setPointerCapture?.(e.pointerId); } catch { /* noop */ }
        inputRef.current.fire = true;
        return;
      }
      if (e.button === 0) inputRef.current.fire = true;
      if (e.button === 2) inputRef.current.dashQueued = true;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        aimPointers.delete(e.pointerId);
        if (aimPointers.size === 0) inputRef.current.fire = false;
        return;
      }

      if (e.button === 0) inputRef.current.fire = false;
    };

    const onContextMenu = (e: MouseEvent) => {
      if (stateRef.current.phase === "COMBAT") e.preventDefault();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    mount.addEventListener("pointermove", onPointerMove);
    mount.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    mount.addEventListener("contextmenu", onContextMenu);

    // Fixed 60Hz deterministic simulation loop + 60fps Three.js render
    let raf = 0;
    let lastTime = performance.now();
    let acc = 0;
    let uiTimer = 0;
    let prevWave = stateRef.current.wave;
    let briefActive = false;
    const padPrev: boolean[] = [];
    let padMoving = false;
    let padFiring = false;
    // boss kill: the sim keeps its fixed 60Hz steps, we just feed it time slower
    let slowmoUntil = 0;
    const STEP = 1 / 60;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const st = stateRef.current;
      const briefingNow = startedRef.current && now < briefUntilRef.current;

      // ---- controller (Gamepad API): twin-stick ----
      const pad = typeof navigator !== "undefined" && navigator.getGamepads ? Array.from(navigator.getGamepads()).find((g) => g && g.connected) : null;
      if (pad) {
        const btn = (i: number) => !!pad.buttons[i]?.pressed;
        const edge = (i: number) => btn(i) && !padPrev[i];
        const dz = 0.28;
        const lx = pad.axes[0] ?? 0;
        const ly = pad.axes[1] ?? 0;
        const rx = pad.axes[2] ?? 0;
        const ry = pad.axes[3] ?? 0;
        const inp = inputRef.current;
        if (Math.hypot(lx, ly) > dz || padMoving) {
          inp.left = lx < -dz;
          inp.right = lx > dz;
          inp.up = ly < -dz;
          inp.down = ly > dz;
          padMoving = Math.hypot(lx, ly) > dz;
        }
        const aiming = Math.hypot(rx, ry) > 0.35;
        if (aiming) {
          inp.aimX = st.player.x + rx * 8;
          inp.aimZ = st.player.z + ry * 8;
        }
        if (aiming || btn(7) || padFiring) {
          inp.fire = aiming || btn(7);
          padFiring = inp.fire;
        }
        if (!startedRef.current && (edge(0) || edge(9))) beginRun();
        else {
          if (edge(0) || edge(5) || edge(4)) inp.dashQueued = true;
          if (edge(3) || edge(2)) inp.overclockQueued = true;
          if (edge(9)) setPausedBoth(!pausedRef.current);
          if (edge(8)) {
            setBrainPilot(stateRef.current, !stateRef.current.brainPilotOn);
            setPilotOn(!!stateRef.current.brainPilotOn);
          }
        }
        pad.buttons.forEach((b, i) => (padPrev[i] = b.pressed));
      }
      if (pausedRef.current) {
        // paused: keep drawing the frozen scene but do not advance the sim
        renderer.render(st, 0, inputRef.current.aimX, inputRef.current.aimZ);
        raf = requestAnimationFrame(frame);
        return;
      }

      if (briefingNow && !briefActive) briefActive = true;
      if (startedRef.current && !briefingNow) {
        if (briefActive) { briefActive = false; setBriefing(null); }

        // An open mid-wave draft freezes the fight: stop stepping the sim
        // (engine state is untouched, so replay stays deterministic). With the
        // autopilot on, the engine answers the draft itself and play continues.
        const draftOpen = !!st.pendingDraft && !inputRef.current.aiAutopilot;
        // boss kill: the sim keeps its fixed steps, we just feed it time slower
        const timeScale = now < slowmoUntil ? 0.28 + 0.72 * Math.max(0, 1 - (slowmoUntil - now) / 1400) ** 3 : 1;
        if (draftOpen) {
          acc = 0;
        } else {
          acc += dt * timeScale;
        }
        while (acc >= STEP) {
          stepExpedition(st, inputRef.current, STEP);
          audio.playEvents(st.events);
          if (st.events.some((ev) => ev.type === "KILL" && (ev.intensity ?? 0) > 2)) slowmoUntil = now + 1400;
          if ((st.phase === "VICTORY" || st.phase === "DEFEAT") && !recordedRef.current && st.waveMode === "timer") {
            recordedRef.current = true;
            setProgress((p) => {
              const r = recordRun(p, st);
              saveProgress(r.progress);
              if (r.unlocked.length) {
                setToasts((old) =>
                  [...old, ...r.unlocked.map((id) => ({ key: now + Math.random(), def: { id: `unlock-${id}`, nameZh: `解锁角色：${CHARACTER_CATALOG[id].nameZh}`, nameEn: `Unlocked: ${CHARACTER_CATALOG[id].nameEn}`, descZh: CHARACTER_CATALOG[id].descZh, descEn: CHARACTER_CATALOG[id].descEn } as AchievementDef }))].slice(-3)
                );
              }
              return r.progress;
            });
          }
          if (st.phase === "VICTORY" && !verifiedRef.current && st.waveMode === "timer") {
            verifiedRef.current = true;
            void verifyRunLog(st);
          }
          if (st.phase === "DEFEAT" && st.waveMode === "timer") {
            void reportDefeat(st);
          }
          // Nothing is logged while the modal is up (the engine returns early
          // outside COMBAT). On VICTORY the run is over for good, so drop the
          // recorder; on DEFEAT keep it — the player may retry this wave, and
          // that retry has to land in the same log the server will replay.
          if (st.phase === "VICTORY" && recorderRef.current) {
            setActiveRecorder(null);
            recorderRef.current = null;
          }
          const got = checkAchievements(st, trackerRef.current, unlockedRef.current, brainReportOf(st).gates);
          if (got.length) {
            setToasts((old) => [...old, ...got.map((def) => ({ key: now + Math.random(), def }))].slice(-3));
            for (const def of got) {
              const key = def.id;
              window.setTimeout(() => setToasts((old) => old.filter((x) => x.def.id !== key)), 4200);
            }
          }
          inputRef.current.dashQueued = false;
          inputRef.current.overclockQueued = false;
          acc -= STEP;
          if (st.pendingDraft && !inputRef.current.aiAutopilot) {
            // a draft just opened: drop held movement so the fly does not drift on resume
            acc = 0;
            inputRef.current.fire = false;
            forceUi();
            break;
          }
        }

        // a new wave just entered combat: hold a briefing before the bullets fly
        if (st.phase === "COMBAT" && st.wave !== prevWave) {
          prevWave = st.wave;
          briefUntilRef.current = now + BRIEF_SEC * 1000;
          setBriefing(briefOf(st.wave));
        }

        // wave-1 tutorial hints, one step at a time
        if (st.phase === "COMBAT" && st.wave === 1) {
          const tu = tutorialRef.current;
          if (!tu.moved && (inputRef.current.up || inputRef.current.down || inputRef.current.left || inputRef.current.right)) tu.moved = true;
          const touch = coarseRef.current;
          const hint = stateRef.current.brainPilotOn
            ? st.timeSec < 7
              ? t("NAND 大脑在飞：它每秒决定 10 次。你负责升级和商店，按 E 随时接管", "The NAND brain is flying, deciding 10 times a second. You handle upgrades and the shop; press E to take over")
              : null
            : !tu.moved
            ? touch
              ? t("拖动左下角摇杆移动", "Drag the left stick to move")
              : t("WASD 或方向键移动", "Move with WASD or the arrow keys")
            : !tu.fired
              ? touch
                ? t("武器自动开火，放开双手专心走位", "Guns fire by themselves: just keep moving")
                : t("按住鼠标左键朝瞄准方向射击", "Hold the left mouse button to fire at your cursor")
              : !tu.dashed && st.timeSec > 6
                ? touch
                  ? t("点右下角「冲刺」——冲刺期间无敌，还能贴脸擦弹充能", "Tap Dash (bottom right) — invulnerable, and grazing bullets charges you")
                  : t("空格 / 右键 冲刺——冲刺期间无敌，还能贴脸擦弹充能", "Space / right-click to dash — invulnerable, and grazing bullets charges you")
                : !tu.overclockHinted && st.player.overclockCharge >= 100
                  ? touch
                    ? t("充能满了！点「超频」爆发", "Charged up! Tap Overclock to burst")
                    : t("充能满了！按 Q 超频爆发", "Charged up! Press Q for the overclock burst")
                  : null;
          // auto-aim: the guns shoot by themselves, so there is nothing to teach about firing
          if (inputRef.current.fire || inputRef.current.autoAim) tu.fired = true;
          if (st.player.dashTimer > 0 || st.player.dashCooldown > 0) tu.dashed = true;
          if (st.player.overclockTimer > 0) tu.overclockHinted = true;
          setTutorial(hint);
        } else setTutorial(null); // (React skips the update when it is already null)
      }

      audio.tickAtmosphere(
        dt,
        st.phase === "COMBAT" && startedRef.current && !briefingNow,
        st.enemies.some((e) => e.kind === "matriarch"),
        st.player.hp < st.player.maxHp * 0.35
      );
      // adaptive soundtrack: mood follows the game phase, intensity follows the swarm
      const spec = getWaveSpec(st.wave, st.waveMode);
      const mood = !startedRef.current
        ? "title"
        : briefingNow
          ? "brief"
          : st.phase === "COMBAT"
            ? st.enemies.some((e) => e.kind === "matriarch") ? "boss" : "combat"
            : st.phase === "WORKSHOP"
              ? "workshop"
              : st.phase === "VICTORY"
                ? "victory"
                : "defeat";
      const swarm = st.enemies.length / Math.max(6, spec.maxActive);
      const intensity = Math.min(1, swarm * 0.8 + (st.wave - 1) * 0.08 + (st.player.overclockTimer > 0 ? 0.3 : 0));
      audio.tickMusic(mood, intensity, st.player.hp < st.player.maxHp * 0.35);

      const frozen = st.pendingDraft && !inputRef.current.aiAutopilot;
      renderer.render(st, frozen ? 0 : now < slowmoUntil ? dt * 0.4 : dt, inputRef.current.aimX, inputRef.current.aimZ);

      uiTimer += dt;
      if (uiTimer >= 0.08 || st.phase !== prevPhaseShown) {
        prevPhaseShown = st.phase;
        uiTimer = 0;
        forceUi();
      }
      raf = requestAnimationFrame(frame);
    };
    let prevPhaseShown = stateRef.current.phase;

    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      mount.removeEventListener("pointermove", onPointerMove);
      mount.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      mount.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("pointerdown", unlockAudio);
      window.removeEventListener("keydown", unlockAudio);
      audio.dispose();
      swapViewRef.current = null;
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forceUi]);

  const chooseBrain = (id: string) => {
    const b = pilotById(id);
    if (!b) return;
    setPilotBrain(stateRef.current, b);
    updateSettings({ ...settings, pilotBrain: id });
    forceUi();
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    audioRef.current?.setMuted(next);
  };

  const handleStart = () => {
    startedRef.current = true;
    setStarted(true);
    briefUntilRef.current = performance.now() + BRIEF_SEC * 1000;
    const w1 = getWaveSpec(1, stateRef.current.waveMode);
    setBriefing(zh ? { title: w1.titleZh, brief: w1.briefZh } : { title: w1.titleEn, brief: w1.briefEn });
  };

  /** Play without a wallet and without a reward: no server call, no ticket, no claim. */
  const handleFreeStart = () => {
    startedRef.current = true;
    setStarted(true);
    briefUntilRef.current = performance.now() + BRIEF_SEC * 1000;
    const w1 = getWaveSpec(1, stateRef.current.waveMode);
    setBriefing(zh ? { title: w1.titleZh, brief: w1.briefZh } : { title: w1.titleEn, brief: w1.briefEn });
  };

  const handleDraftPick = (index: number) => {
    applyDraftPick(stateRef.current, index);
    audioRef.current?.ui(index >= 0 ? "pick" : "deny");
    audioRef.current?.playEvents(stateRef.current.events);
    forceUi();
  };

  const handleLaunchNextWave = () => {
    startNextWave(stateRef.current);
    forceUi();
  };

  /**
   * Restart the wave the player just died on, with the same build. The wave
   * number stays put; the run id and server ticket stay put too, because this
   * is the same run — the retry is an action inside its log, not a new run.
   */
  const handleRetryWave = () => {
    const st = stateRef.current;
    if (!retryWave(st)) return;
    // Logging resumes on the same recorder: the retry is part of this run.
    if (recorderRef.current) setActiveRecorder(recorderRef.current);
    recordedRef.current = false;
    forceUi();
  };

  const handleRestart = () => {
    const keepNand = Math.max(25, stateRef.current.nandBalance);
    stateRef.current = newRun(keepNand, stateRef.current.character, stateRef.current.danger);
    runIdRef.current = genRunId();
    runTokenRef.current = null;
    setRunToken(null);
    setReplayToken(null);
    setVerifyError(null);
    setGateError(null);
    registerCurrentRun();
    recordedRef.current = false;
    verifiedRef.current = false;
    startedRef.current = true; // a restart goes straight into the briefing, not the gate
    briefUntilRef.current = performance.now() + BRIEF_SEC * 1000;
    setStarted(true);
    setBriefing(null);
    tutorialRef.current = { moved: true, fired: true, dashed: true, overclockHinted: true };
    trackerRef.current = newTracker();
    setTutorial(null);
    forceUi();
  };

  const state = stateRef.current;
  const zh = lang === "zh";

  const joyRef = useRef({ cx: 0, cy: 0, active: false, max: 40, pointerId: -1 });
  const joyKnobRef = useRef<HTMLSpanElement>(null);
  const clearJoy = () => { const i = inputRef.current; i.left = false; i.right = false; i.up = false; i.down = false; };
  const haptic = (ms: number) => { try { navigator.vibrate?.(ms); } catch { /* unsupported */ } };
  const handleDash = () => { inputRef.current.dashQueued = true; haptic(12); };
  const handleOverclock = () => { inputRef.current.overclockQueued = true; haptic(18); };
  const moveKnob = (dx: number, dy: number) => {
    const knob = joyKnobRef.current;
    if (!knob) return;
    const m = joyRef.current.max;
    const len = Math.hypot(dx, dy);
    const k = len > m ? m / len : 1;
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  };
  const setJoyMove = (dx: number, dy: number) => {
    const i = inputRef.current; const dz = 10;
    if (Math.hypot(dx, dy) < dz) { clearJoy(); return; }
    i.left = dx < -dz; i.right = dx > dz; i.up = dy < -dz; i.down = dy > dz;
  };
  const joyDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    joyRef.current = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, active: true, max: Math.max(24, r.width * 0.31), pointerId: e.pointerId };
    e.currentTarget.classList.add("active");
    const dx = e.clientX - joyRef.current.cx, dy = e.clientY - joyRef.current.cy;
    setJoyMove(dx, dy);
    moveKnob(dx, dy);
  };
  const joyMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!joyRef.current.active) return;
    const dx = e.clientX - joyRef.current.cx, dy = e.clientY - joyRef.current.cy;
    setJoyMove(dx, dy);
    moveKnob(dx, dy);
  };
  const joyUp = () => {
    joyRef.current.active = false;
    joyRef.current.pointerId = -1;
    clearJoy();
    const knob = joyKnobRef.current;
    if (knob) knob.style.transform = "";
  };
  const joyEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.classList.remove("active");
    joyUp();
  };

  // Safety net: if the browser drops the pointer capture (or the app is
  // backgrounded mid-drag), release movement instead of walking forever.
  useEffect(() => {
    const reset = () => {
      joyRef.current.active = false;
      joyRef.current.pointerId = -1;
      clearJoy();
      const j = document.querySelector(".tf-joystick");
      j?.classList.remove("active");
      const k = document.querySelector<HTMLElement>(".tf-joystick-knob");
      if (k) k.style.transform = "";
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId === joyRef.current.pointerId) reset();
    };
    const onVis = () => { if (document.hidden) reset(); };
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);
  // A run needs a ticket, and a ticket needs a wallet the server accepted.
  // Kept in a ref as well as computed here because the Enter/Space handler runs
  // outside React and would otherwise act on a value from an earlier render.
  const canStart = Boolean(wallet) && Boolean(runToken) && !gateError && !registering;
  canStartRef.current = canStart;

  return (
    <div className="run-viewport" ref={viewportRef}>
      <div ref={mountRef} className="run-canvas-mount" />
      {/* touch movement joystick (mobile; keyboard WASD still works) */}
      <div
        className="tf-joystick"
        onPointerDown={joyDown}
        onPointerMove={joyMove}
        onPointerUp={joyEnd}
        onPointerCancel={joyEnd}
        onLostPointerCapture={joyEnd}
        role="presentation"
        aria-hidden="true"
      >
        <span className="tf-joystick-knob" ref={joyKnobRef} />
      </div>

      {!started && (
        <>
        <div className="run-gate">
          <p className="kick">TAPEFLY / EXPEDITION</p>
          <h1>{zh ? "培养皿远征" : "Petri Expedition"}</h1>
          <p className="lede">
            {state.waveMode === "timer"
              ? zh
                ? "一只机械果蝇，在培养皿里活过 12 波虫潮：每波之间逛商店、攒属性、合成武器、给 NAND 大脑接线，最后击败机械蛛母 MATRIARCH-08。"
                : "One mechanical fly, twelve waves of swarm: shop between waves, stack stats, combine weapons, wire your NAND brain, then take down MATRIARCH-08."
              : zh
                ? "一只机械果蝇，一块 5×5 底盘和一组 NAND 触发大脑。在培养皿里活过 5 波虫群，击败机械蛛母 MATRIARCH-08。失败随时重开。"
                : "One mechanical fly, a 5x5 chassis and a NAND trigger brain. Survive five waves in the petri dish and take down MATRIARCH-08. Restart any time."}
          </p>
          {state.waveMode === "timer" && (
            <div className="run-pick">
              <div className="run-pick-chars" role="radiogroup" aria-label={zh ? "选择角色" : "Choose a character"}>
                {CHARACTER_ORDER.map((id) => {
                  const c = CHARACTER_CATALOG[id];
                  const open = isUnlocked(progress, id);
                  return (
                    <button key={id} type="button" role="radio" aria-checked={state.character === id} disabled={!open}
                      className={`run-pick-char ${state.character === id ? "on" : ""}`}
                      onClick={() => { pickRun(id, Math.min(state.danger, maxDangerFor(progress, id))); forceUi(); }}>
                      <FlyPortrait id={id} size={52} />
                      <b>{zh ? c.nameZh : c.nameEn}</b>
                      <span>{open ? (zh ? c.descZh : c.descEn) : `🔒 ${zh ? UNLOCKS[id].zh : UNLOCKS[id].en}`}</span>
                    </button>
                  );
                })}
              </div>
              <div className="run-pick-danger" role="radiogroup" aria-label={zh ? "危险等级" : "Danger level"}>
                <span>{zh ? "危险等级" : "Danger"}</span>
                {[0, 1, 2, 3, 4, 5].map((d) => (
                  <button key={d} type="button" role="radio" aria-checked={state.danger === d} disabled={d > maxDangerFor(progress, state.character)}
                    className={state.danger === d ? "on" : ""} onClick={() => { pickRun(state.character, d); forceUi(); }}
                    title={d > maxDangerFor(progress, state.character) ? (zh ? `用这个角色通关危险 ${d - 1} 解锁` : `Win danger ${d - 1} with this character`) : ""}>
                    {d}
                  </button>
                ))}
                <span className="c-fog">{zh ? "每级：敌人血量/伤害 +8%，更多精英" : "each level: +8% enemy HP/damage, more elites"}</span>
              </div>
            </div>
          )}
          <BrainPicker
            lang={lang}
            pilot={settings.pilot}
            brainId={stateRef.current.pilot.brainId || settings.pilotBrain}
            records={progress.brains ?? {}}
            onPilot={(p) => updateSettings({ ...settings, pilot: p })}
            onBrain={chooseBrain}
          />
          <ul className="run-gate-keys run-gate-keys-desktop">
            <li><b>WASD</b>{zh ? " 移动" : " move"}</li>
            {settings.aim === "auto"
              ? <li><b>{zh ? "武器" : "Guns"}</b>{zh ? " 自动瞄准开火" : " aim and fire by themselves"}</li>
              : <li><b>{zh ? "鼠标" : "Mouse"}</b>{zh ? " 瞄准 · 左键射击" : " aim · left-click fires"}</li>}
            <li><b>{zh ? "空格 / 右键" : "Space / R-click"}</b>{zh ? " 无敌冲刺（擦弹回能）" : " invulnerable dash (graze to charge)"}</li>
            <li><b>Q</b>{zh ? " 超频爆发（充能满后）" : " overclock burst (when charged)"}</li>
            <li><b>E</b>{zh ? " 大脑驾驶 ↔ 我来飞" : " brain pilot ↔ fly yourself"}</li>
          </ul>
          <ul className="run-gate-keys run-gate-keys-touch">
            <li><b>{zh ? "左摇杆" : "Left stick"}</b>{zh ? " 移动（按住拖动）" : " move (drag & hold)"}</li>
            <li><b>{zh ? "自动开火" : "Auto-fire"}</b>{zh ? " 武器自己打，专心走位" : " guns fire themselves: just move"}</li>
            <li><b>{zh ? "冲刺" : "Dash"}</b>{zh ? " 右下角 · 无敌擦弹" : " bottom-right · invuln graze"}</li>
            <li><b>{zh ? "超频" : "Overclock"}</b>{zh ? " 充能满后点按" : " tap when charged"}</li>
          </ul>
        </div>
        <div className="run-gate-cta">
          {/* Two explicit paths: playing is free; only the reward needs a wallet. */}
          <button
            type="button"
            className="ws-go"
            disabled={connecting || (!!wallet && !canStart)}
            onClick={() => {
              if (!wallet) { void connectWallet(); return; }
              if (canStart) handleStart();
            }}
          >
            {!wallet
              ? connecting
                ? (zh ? "正在唤起钱包…" : "Opening your wallet…")
                : (zh ? "连接钱包 · 通关领 BEM →" : "Connect wallet · earn BEM →")
              : registering
                ? (zh ? "校验钱包中…" : "Checking this wallet…")
                : gateError
                  ? (zh ? "这个钱包不能领 BEM" : "This wallet is not reward-eligible")
                  : (zh ? "开始远征 · 领 BEM →" : "Start expedition · earn BEM →")}
          </button>
          <button type="button" className="run-btn run-free-start" onClick={handleFreeStart}>
            {zh ? "免费玩（无 BEM 奖励）→" : "Play free (no BEM reward) →"}
          </button>
          {wallet && (
            <p className="fine">
              {zh ? "当前钱包 " : "Wallet "}
              <b>{wallet.slice(0, 6)}…{wallet.slice(-4)}</b>
            </p>
          )}
          {!wallet && (
            <details className="run-wallet-help" open={hasWalletProvider === false || !!walletError}>
              <summary>
                {hasWalletProvider === false
                  ? (zh ? "想领 BEM？这个浏览器里没有钱包" : "Want BEM? No wallet in this browser")
                  : (zh ? "领 BEM 时连不上？看这里" : "Can't connect for rewards? Check here")}
              </summary>
              <p>
                {zh
                  ? "手机上请用钱包 App 里的「DApp / 发现」打开 tapefly.xyz，用内置浏览器连接："
                  : "On mobile, open tapefly.xyz inside your wallet app's DApp browser:"}
              </p>
              <div className="run-wallet-help-actions">
                <a className="run-btn" href="https://metamask.app.link/dapp/tapefly.xyz/run">MetaMask</a>
                <a
                  className="run-btn"
                  href={`okx://wallet/dapp/url?dappUrl=${encodeURIComponent("https://tapefly.xyz/run")}`}
                >
                  OKX Wallet
                </a>
                <button
                  type="button"
                  className="run-btn"
                  onClick={() => {
                    setHasWalletProvider(!!injectedProvider());
                    setWalletDiag(walletDiagnostics());
                    setWalletError(null);
                  }}
                >
                  {zh ? "已装钱包，重新检测" : "Installed it — re-check"}
                </button>
              </div>
              <pre className="run-wallet-diag">{walletDiag.join("\n")}</pre>
            </details>
          )}
          {walletError && <p className="run-gate-error" role="alert">{walletError}</p>}
          {gateError && (
            <p className="run-gate-error" role="alert">
              {(() => {
                // The server says "hold at least 1 BEM ... (you have 0)" in
                // English. On mobile that reads as "the wallet did not
                // connect", which is the wrong diagnosis — the wallet is
                // connected and the balance is the problem.
                const need = gateError.match(/hold at least ([0-9.]+) BEM.*you have ([0-9.]+)/i);
                if (need) {
                  return zh
                    ? `钱包已连接，但需要持有至少 ${need[1]} BEM 才能领奖（当前 ${need[2]}）。BEM 只是持仓门槛，不会扣；不领奖可以免费玩。`
                    : gateError;
                }
                if (/could not read|rpc|balance/i.test(gateError)) {
                  return zh ? `暂时读不到链上余额，请稍后重试（${gateError}）` : gateError;
                }
                return gateError;
              })()}
            </p>
          )}
          <p className="fine">
            {canStart
              ? (zh ? "回车或空格也可以开始" : "Enter or Space also starts")
              : !wallet
                ? (zh ? "免费玩不需要钱包；想领 BEM 才需要持有 1 BEM 的钱包" : "Free play needs no wallet; earning BEM requires a wallet holding 1 BEM")
                : zh
                  ? "这个钱包不能领 BEM；你仍然可以免费玩"
                  : "This wallet is not reward-eligible; you can still play free"}
          </p>
        </div>
        </>
      )}

      {briefing && (
        <div className="run-brief">
          <b>{briefing.title}</b>
          <p>{briefing.brief}</p>
        </div>
      )}

      {tutorial && state.phase === "COMBAT" && !briefing && (
        <div className="run-tutorial">{tutorial}</div>
      )}

      {/* combat telemetry only while there is combat to read */}
      {state.phase === "COMBAT" && started && !briefing && (
        <OscilloscopeHUD
          state={state}
          lang={lang}
          pilotOn={pilotOn}
          muted={muted}
          onTogglePilot={togglePilot}
          onToggleMute={handleToggleMute}
          onDash={handleDash}
          onOverclock={handleOverclock}
        />
      )}

      {state.phase === "COMBAT" && started && !briefing && (
        <BrainPilotPanel state={state} lang={lang} flying={pilotOn} onToggle={togglePilot} />
      )}

      {/* always-reachable corner controls */}
      <div className="run-corner">
        <button type="button" onClick={toggleImmersive}>
          {immersive ? (zh ? "退出全屏" : "Exit full") : (zh ? "全屏" : "Fullscreen")}
        </button>
        <button type="button" onClick={() => setPausedBoth(true)}>{zh ? "设置" : "Settings"}</button>
      </div>

      {immersive && (
        <button type="button" className="run-immersive-exit" onClick={toggleImmersive}>
          {zh ? "退出全屏 ✕" : "Exit fullscreen ✕"}
        </button>
      )}

      {toasts.length > 0 && (
        <ul className="run-toasts" aria-live="polite">
          {toasts.map(({ key, def }) => (
            <li key={key}>
              <small>{zh ? "成就解锁" : "Achievement unlocked"}</small>
              <b>{zh ? def.nameZh : def.nameEn}</b>
              <span>{zh ? def.descZh : def.descEn}</span>
            </li>
          ))}
        </ul>
      )}

      {paused && (
        <SettingsPanel
          lang={lang}
          settings={settings}
          unlocked={unlockedRef.current}
          onChange={updateSettings}
          onClose={() => setPausedBoth(false)}
        />
      )}

      {state.pendingDraft && (state.phase === "WORKSHOP" || !aiAutopilot) && (
        <UpgradeDraft state={state} lang={lang} onPick={handleDraftPick} />
      )}

      {state.phase === "WORKSHOP" && state.waveResults.length > 0 && (
        <WaveClearBanner result={state.waveResults[state.waveResults.length - 1]} zh={zh} timed={state.waveMode === "timer"} maxWaves={state.maxWaves} />
      )}

      {state.phase === "WORKSHOP" && !state.pendingDraft && state.waveMode === "timer" && (
        <ShopOverlay state={state} lang={lang} onMutate={forceUi} onLaunchNextWave={handleLaunchNextWave} onSound={(k) => audioRef.current?.ui(k)} />
      )}

      {state.phase === "WORKSHOP" && !state.pendingDraft && state.waveMode !== "timer" && (
        <WorkshopOverlay
          state={state}
          lang={lang}
          onMutate={forceUi}
          onLaunchNextWave={handleLaunchNextWave}
        />
      )}

      {(state.phase === "VICTORY" || state.phase === "DEFEAT") && (
        <TapeOutModal
          state={state}
          lang={lang}
          runId={runIdRef.current}
          runToken={runToken}
          replayToken={replayToken}
          verifyError={verifyError}
          address={wallet}
          onContinueEndless={handleLaunchNextWave}
          onRetryWave={handleRetryWave}
          onRestart={handleRestart}
        />
      )}
    </div>
  );
}

/** "Wave cleared" strip over the workshop: kills, time, best combo. */
function WaveClearBanner({ result, zh, timed, maxWaves }: { result: { wave: number; kills: number; timeSec: number; bestCombo: number; overtime: boolean }; zh: boolean; timed: boolean; maxWaves: number }) {
  return (
    <div className="run-wave-clear" role="status">
      <b>{timed ? (zh ? `第 ${result.wave} / ${maxWaves} 波结束` : `Wave ${result.wave} / ${maxWaves} complete`) : zh ? `第 ${result.wave} 波清场` : `Wave ${result.wave} cleared`}</b>
      <span>{zh ? `击杀 ${result.kills}` : `${result.kills} kills`}</span>
      <span>{result.timeSec.toFixed(1)}s</span>
      <span>{zh ? `最高连杀 ${result.bestCombo}` : `best combo ${result.bestCombo}`}</span>
      {result.overtime && <span className="c-eye">{zh ? "超时加速" : "overtime"}</span>}
    </div>
  );
}
