"use client";

/* The hatchery, laboratory style: everyone's quantum-safe flies under one
   microscope, live. Signing happens in the visitor's browser (ML-DSA-65,
   @noble/post-quantum); the private key never leaves the page. The server
   re-verifies every fly before it joins the shared dish. */

import { useCallback, useEffect, useRef, useState } from "react";
import { useLang } from "../i18n/client";
import { BRAIN, evalWord, type Netlist } from "@/sim/netlist";
import { netlistBytes } from "@/sim/tapeout";
import {
  BODY_COLORS, EYE_COLORS, VISIBLE_DOTS, cleanName, describe, fromB64, fromHex, hatchMessage, rarity, toB64, toHex, traitsFromSeed,
  SEED_BYTES, type FlyTraits
} from "@/sim/hatch/traits";
import type { HatchedFly } from "@/sim/hatch/registry";
import s from "./hatch.module.css";

type DSA = typeof import("@noble/post-quantum/ml-dsa.js")["ml_dsa65"];
let dsaPromise: Promise<DSA> | null = null;
const loadDSA = () => (dsaPromise ??= import("@noble/post-quantum/ml-dsa.js").then((m) => m.ml_dsa65));

interface Bug { id: string; name: string; tr: FlyTraits; x: number; y: number; a: number; head: number; beh: number; hunger: number; hatch: number; mine: boolean; clone: boolean; born: number }
interface Egg { x: number; y: number; t: number; dead: boolean }
interface Mine { name: string; id: string; tr: FlyTraits; pkHash: string; ms: number; ok: boolean; saved: "yes" | "existed" | "offline" | "rejected"; pk: Uint8Array; sig: Uint8Array }
const SUGAR = { x: 0.4, y: -0.32 };
const MONO = `"IBM Plex Mono", ui-monospace, monospace`, SANS = `"Noto Sans SC", system-ui, sans-serif`;
const tag = (id: string) => "TF-" + id.slice(0, 6).toUpperCase();
const sup = (n: number) => String(n).replace(/\d/g, (d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[+d]);

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return toHex(new Uint8Array(d));
}
const brainHex = (n: Netlist) => fromHex(netlistBytes(n).slice(2)) as Uint8Array;

function drawFly(c: CanvasRenderingContext2D, x: number, y: number, z: number, a: number, tr: FlyTraits, flap: number, alpha: number) {
  c.save(); c.translate(x, y); c.rotate(a + Math.PI / 2); c.globalAlpha = alpha;
  for (const sd of [-1, 1]) {
    c.save(); c.rotate(sd * (0.35 + flap)); c.translate(sd * z * 0.7, z * 0.8); c.rotate(sd * 0.2);
    c.fillStyle = "rgba(255,255,255,.8)"; c.strokeStyle = "rgba(60,50,30,.45)"; c.lineWidth = Math.max(1, z * 0.03);
    c.beginPath(); c.ellipse(0, 0, z * 0.58, z * 1.3, 0, 0, 7); c.fill(); c.stroke();
    c.fillStyle = "#12b5d6";
    for (const i of VISIBLE_DOTS) {
      if (!tr.dots[i + (sd > 0 ? 24 : 0)]) continue;
      c.beginPath(); c.arc(((i % 4) - 1.5) * z * 0.24, (Math.floor(i / 4) - 2.5) * z * 0.34, z * 0.085, 0, 7); c.fill();
    }
    c.restore();
  }
  c.fillStyle = BODY_COLORS[tr.body]; c.beginPath(); c.ellipse(0, z * 0.7, z * 0.55, z * 0.95, 0, 0, 7); c.fill();
  c.fillStyle = "rgba(40,20,5,.55)"; for (let i = 0; i < tr.stripes; i++) c.fillRect(-z * 0.5, z * (0.45 + i * 0.3), z, z * 0.1);
  c.fillStyle = BODY_COLORS[tr.body]; c.beginPath(); c.arc(0, -z * 0.1, z * 0.5, 0, 7); c.fill();
  c.fillStyle = EYE_COLORS[tr.eye]; c.beginPath(); c.arc(-z * 0.33, -z * 0.6, z * 0.3, 0, 7); c.arc(z * 0.33, -z * 0.6, z * 0.3, 0, 7); c.fill();
  c.restore();
}

function drawEgg(c: CanvasRenderingContext2D, px: number, py: number, z: number, t: number, dead: boolean) {
  const crack = t > 1.6 ? Math.min(1, (t - 1.6) * 2) : 0, sh = t > 0 && t < 1.6 ? Math.sin(t * 30) * z * 0.06 * t : 0;
  c.save(); c.translate(px + sh, py);
  if (crack) {
    c.fillStyle = "#f6eed4"; c.strokeStyle = "#bfae80"; c.lineWidth = 1.5;
    for (const [sd, r] of [[-1, -0.25], [1, 0.25]]) {
      c.save(); c.translate(sd * z * 0.5 * crack, z * 0.2); c.rotate(r * crack); c.beginPath();
      c.ellipse(0, 0, z * 0.62, z * 0.8, 0, sd < 0 ? Math.PI * 0.5 : -Math.PI * 0.5, sd < 0 ? Math.PI * 1.5 : Math.PI * 0.5); c.closePath(); c.fill(); c.stroke(); c.restore();
    }
    if (dead && t > 1.9) { c.strokeStyle = "#ff4d5e"; c.lineWidth = z * 0.16; c.lineCap = "round"; c.beginPath(); c.moveTo(-z * 0.6, -z * 1.6); c.lineTo(z * 0.6, -z * 0.4); c.moveTo(z * 0.6, -z * 1.6); c.lineTo(-z * 0.6, -z * 0.4); c.stroke(); }
  } else {
    const g = c.createRadialGradient(-z * 0.3, -z * 0.4, z * 0.1, 0, 0, z * 1.1); g.addColorStop(0, "#fffdf3"); g.addColorStop(1, "#e2d5ae");
    c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, z * 0.75, z, 0, 0, 7); c.fill();
  }
  c.restore();
}

function newBug(f: { id: string; name: string; seed: string }, mine = false, clone = false, at = { x: 0, y: 0 }, born = performance.now()): Bug {
  const seed = fromHex(f.seed) ?? new Uint8Array(SEED_BYTES);
  let h = 0; for (const ch of f.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const r = (k: number) => ((Math.imul(h ^ k, 2654435761) >>> 0) % 1000) / 1000;
  const ang = r(1) * 6.283, rad = 0.12 + 0.6 * Math.sqrt(r(2));
  return { id: f.id, name: f.name, tr: traitsFromSeed(seed), x: mine || clone ? at.x : Math.cos(ang) * rad, y: mine || clone ? at.y : Math.sin(ang) * rad, a: r(3) * 6.283, head: r(4) * 6.283, beh: 2, hunger: r(5) * 3, hatch: mine || clone ? 0 : 1, mine, clone, born };
}

export default function HatchClient({ brainSha, chainSha, initialCount, initialFlies }: { brainSha: string; chainSha: string; initialCount: number; initialFlies: HatchedFly[] }) {
  const { t, lang } = useLang();
  const cv = useRef<HTMLCanvasElement>(null);
  const world = useRef<{ bugs: Bug[]; eggs: Egg[]; t: number; latest: string }>({ bugs: [], eggs: [], t: 0, latest: initialFlies[0]?.at ?? "" });
  const t0 = useRef(0);
  const [count, setCount] = useState(initialCount);
  const [toast, setToast] = useState("");
  const [name, setName] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<Mine | null>(null);
  const [tries, setTries] = useState<[string, boolean, string][]>([]);
  const [triesDone, setTriesDone] = useState(false);
  const [cloned, setCloned] = useState(false);
  const [card, setCard] = useState("");
  const [picked, setPicked] = useState<null | { fly: Bug; check: "idle" | "busy" | "ok" | "bad" | "error" }>(null);
  const pickedId = useRef<string | null>(null);
  useEffect(() => { pickedId.current = picked?.fly.id ?? null; }, [picked]);
  const stamp = () => ((performance.now() - t0.current) / 1000).toFixed(1).padStart(5, "0");

  /* seed the dish with everyone's flies */
  useEffect(() => { t0.current = performance.now(); world.current.bugs = initialFlies.slice(0, 80).map((f) => newBug(f, false, false, { x: 0, y: 0 }, -1e9)); }, [initialFlies]);
  useEffect(() => { loadDSA().then(() => setReady(true)).catch(() => setReady(false)); }, []);

  /* live: poll for flies hatched by other people */
  useEffect(() => {
    let stop = false, timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const since = world.current.latest;
        const r = await fetch(`/api/v1/hatch/flies?limit=20${since ? `&since=${encodeURIComponent(since)}` : ""}`, { cache: "no-store" });
        if (r.ok) {
          const j = (await r.json()) as { count: number; flies: HatchedFly[] };
          setCount(j.count);
          const w = world.current, have = new Set(w.bugs.map((b) => b.id));
          const fresh = j.flies.filter((f) => !have.has(f.id)).reverse();
          for (const f of fresh) { const b = newBug(f); b.hatch = 0; w.bugs.push(b); w.eggs.push({ x: b.x, y: b.y, t: 0, dead: false }); }
          if (fresh.length) {
            w.latest = fresh[fresh.length - 1].at;
            const last = fresh[fresh.length - 1];
            setToast(t(`新样本 ${tag(last.id)} · ${last.name} 孵化中`, `New specimen ${tag(last.id)} · ${last.name} hatching`));
          }
          if (w.bugs.length > 90) w.bugs.splice(0, w.bugs.length - 90);
        }
      } catch { /* offline: the dish keeps moving */ }
      if (!stop) timer = setTimeout(tick, 8000);
    };
    timer = setTimeout(tick, 8000);
    return () => { stop = true; clearTimeout(timer); };
  }, [t]);
  useEffect(() => { if (!toast) return; const id = setTimeout(() => setToast(""), 5000); return () => clearTimeout(id); }, [toast]);

  /* the official brain drives every fly */
  useEffect(() => {
    const id = setInterval(() => {
      for (const b of world.current.bugs) {
        if (b.hatch < 1) continue;
        const df = Math.hypot(b.x - SUGAR.x, b.y - SUGAR.y), food = df > 0.8 ? 0 : df > 0.5 ? 1 : df > 0.22 ? 2 : 3;
        b.beh = evalWord(BRAIN, food | (2 << 4) | (1 << 6) | (Math.min(3, b.hunger | 0) << 8) | ((b.beh & 3) << 10)) & 3;
        b.hunger += 0.05; if (food === 3 && b.beh === 0) b.hunger = Math.random();
      }
    }, 200);
    return () => clearInterval(id);
  }, []);

  /* the microscope */
  useEffect(() => {
    const el = cv.current; if (!el) return;
    const ctx = el.getContext("2d"); if (!ctx) return;
    let S = 600, raf = 0, last = performance.now();
    const ro = new ResizeObserver(() => { const d = devicePixelRatio || 1; S = el.clientWidth; el.width = S * d; el.height = S * d; ctx.setTransform(d, 0, 0, d, 0, 0); });
    ro.observe(el);
    const P = (x: number, y: number): [number, number] => [S / 2 + x * S * 0.4, S / 2 + y * S * 0.4];
    const hudT = document.getElementById("hatch-tt");
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const w = world.current; w.t += dt;
      for (const e of w.eggs) e.t += dt;
      w.eggs = w.eggs.filter((e) => e.t < (e.dead ? 4.2 : 2.6));
      for (const b of w.bugs) {
        if (b.hatch < 1) { if (!w.eggs.some((e) => !e.dead && Math.hypot(e.x - b.x, e.y - b.y) < 0.01 && e.t < 1.6)) b.hatch = Math.min(1, b.hatch + dt * 1.6); continue; }
        let tx = 0, ty = 0;
        if (b.beh === 0) { tx = SUGAR.x - b.x; ty = SUGAR.y - b.y; } else if (b.beh !== 3) { b.head += (Math.random() - 0.5) * 4 * dt; tx = Math.cos(b.head); ty = Math.sin(b.head); }
        const n = Math.hypot(tx, ty);
        if (n > 0.02 && b.beh !== 3) { const sp = b.mine ? 0.15 : 0.1; b.x += (tx / n) * sp * dt; b.y += (ty / n) * sp * dt; b.a = Math.atan2(ty, tx); }
        const m = Math.hypot(b.x, b.y); if (m > 0.8) { b.x *= 0.8 / m; b.y *= 0.8 / m; b.head += 2; }
      }
      const c = S / 2, R = S * 0.46;
      ctx.clearRect(0, 0, S, S);
      ctx.save(); ctx.beginPath(); ctx.arc(c, c, R, 0, 7); ctx.clip();
      const g = ctx.createRadialGradient(c, c * 0.95, R * 0.05, c, c, R);
      g.addColorStop(0, "#f3e7c0"); g.addColorStop(0.75, "#d9c68e"); g.addColorStop(1, "#6d5f39");
      ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
      ctx.fillStyle = "rgba(120,95,40,.10)";
      for (let i = 0; i < 70; i++) { const a = i * 2.399, r = R * 0.92 * Math.sqrt(((i * 53) % 70) / 70); ctx.beginPath(); ctx.arc(c + Math.cos(a) * r, c + Math.sin(a) * r, S * 0.004, 0, 7); ctx.fill(); }
      ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = S * 0.012; ctx.beginPath(); ctx.arc(c, c, S * 0.43, 0, 7); ctx.stroke();
      { const [x, y] = P(SUGAR.x, SUGAR.y), z = S * 0.026; ctx.save(); ctx.translate(x, y); ctx.rotate(0.3); ctx.fillStyle = "#fff"; ctx.fillRect(-z, -z, 2 * z, 2 * z); ctx.fillStyle = "#e3dcc4"; ctx.fillRect(-z, z * 0.4, 2 * z, z * 0.6); ctx.restore(); }
      for (const e of w.eggs) { const [x, y] = P(e.x, e.y); drawEgg(ctx, x, y, S * (e.dead ? 0.05 : 0.04), e.t, e.dead); }
      const order = w.bugs.slice().sort((a, b) => Number(a.mine || a.clone) - Number(b.mine || b.clone));
      for (const b of order) {
        if (b.hatch <= 0) continue;
        const [x, y] = P(b.x, b.y), z = S * (b.mine || b.clone ? 0.06 : 0.032) * (0.4 + 0.6 * b.hatch);
        drawFly(ctx, x, y, z, b.a, b.tr, b.beh === 3 ? 0 : Math.sin(w.t * 30 + x) * 0.08, b.hatch);
        if (b.clone) { ctx.strokeStyle = "#ff4d5e"; ctx.lineWidth = 2; ctx.setLineDash([5, 5]); ctx.beginPath(); ctx.arc(x, y, z * 1.9, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
        if (pickedId.current === b.id) { ctx.strokeStyle = "#7cf0a8"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, z * 2, 0, 7); ctx.stroke(); }
      }
      const v = ctx.createRadialGradient(c, c, R * 0.6, c, c, R); v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,.55)");
      ctx.fillStyle = v; ctx.fillRect(0, 0, S, S); ctx.restore();
      /* reticle, scale bar */
      ctx.strokeStyle = "rgba(124,240,168,.35)"; ctx.lineWidth = 1; ctx.beginPath();
      ctx.moveTo(c - R, c); ctx.lineTo(c - R * 0.06, c); ctx.moveTo(c + R * 0.06, c); ctx.lineTo(c + R, c); ctx.moveTo(c, c - R); ctx.lineTo(c, c - R * 0.06); ctx.moveTo(c, c + R * 0.06); ctx.lineTo(c, c + R); ctx.stroke();
      for (let i = 0; i < 72; i++) { const a = (i / 72) * 6.283, l = i % 6 ? R * 0.025 : R * 0.05; ctx.beginPath(); ctx.moveTo(c + Math.cos(a) * R, c + Math.sin(a) * R); ctx.lineTo(c + Math.cos(a) * (R - l), c + Math.sin(a) * (R - l)); ctx.stroke(); }
      ctx.strokeStyle = "rgba(233,239,233,.25)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(c, c, R, 0, 7); ctx.stroke();
      ctx.fillStyle = "rgba(233,239,233,.85)"; const bw = S * 0.12, bx = c + R * 0.35, by = c + R * 0.72;
      ctx.fillRect(bx, by, bw, 3); ctx.fillRect(bx, by - 5, 2, 13); ctx.fillRect(bx + bw - 2, by - 5, 2, 13);
      ctx.font = `500 ${Math.max(11, S * 0.018)}px ${MONO}`; ctx.textAlign = "center"; ctx.fillText("1 mm", bx + bw / 2, by - 9);
      /* specimen labels: yours, the clone, the one you picked, and fresh arrivals */
      ctx.textAlign = "left";
      for (const b of w.bugs) {
        if (b.hatch < 1) continue;
        const fresh = now - b.born < 7000;
        if (!(b.mine || b.clone || fresh || pickedId.current === b.id)) continue;
        const [x, y] = P(b.x, b.y), zz = S * (b.mine || b.clone ? 0.06 : 0.032), lx = x + zz * 1.6, ly = y - zz * 1.5;
        ctx.strokeStyle = b.clone ? "rgba(255,77,94,.9)" : "rgba(124,240,168,.9)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x + zz * 0.6, y - zz * 0.5); ctx.lineTo(lx, ly); ctx.lineTo(lx + S * 0.03, ly); ctx.stroke();
        const t1 = (b.clone ? t("冒牌 ", "Fake ") : "") + b.name, t2 = b.clone ? "ECDSA-CLONE" : tag(b.id);
        ctx.font = `600 ${Math.max(12, S * 0.02)}px ${SANS}`; const w1 = ctx.measureText(t1).width;
        ctx.font = `500 ${Math.max(10, S * 0.016)}px ${MONO}`; const w2 = ctx.measureText(t2).width;
        ctx.fillStyle = "rgba(10,12,11,.85)"; ctx.fillRect(lx + S * 0.03, ly - S * 0.03, Math.max(w1, w2) + 14, S * 0.058);
        ctx.font = `600 ${Math.max(12, S * 0.02)}px ${SANS}`; ctx.fillStyle = b.clone ? "#ff4d5e" : "#e9efe9"; ctx.fillText(t1, lx + S * 0.03 + 7, ly - S * 0.006);
        ctx.font = `500 ${Math.max(10, S * 0.016)}px ${MONO}`; ctx.fillStyle = b.clone ? "#ff8a95" : "#7cf0a8"; ctx.fillText(t2, lx + S * 0.03 + 7, ly + S * 0.02);
      }
      if (hudT) { const el2 = (now - t0.current) / 1000; hudT.textContent = `${String(Math.floor(el2 / 60)).padStart(2, "0")}:${(el2 % 60).toFixed(1).padStart(4, "0")}`; }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const onTap = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top;
      let best: Bug | null = null, bd = 1e9;
      for (const b of world.current.bugs) { if (b.hatch < 1 || b.clone) continue; const [x, y] = P(b.x, b.y), d = Math.hypot(x - px, y - py); if (d < bd) { bd = d; best = b; } }
      if (best && bd < S * 0.06) setPicked({ fly: best, check: "idle" });
    };
    el.addEventListener("pointerdown", onTap);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); el.removeEventListener("pointerdown", onTap); };
  }, [t]);

  /* hatch */
  const hatch = useCallback(async (ev: React.FormEvent) => {
    ev.preventDefault();
    const nm = cleanName(name) || t("无名氏", "Anonymous");
    setBusy(true); setTries([]); setTriesDone(false); setCloned(false); setCard(""); setPicked(null); setMine(null);
    const dsa = await loadDSA();
    const st = performance.now(), keys = dsa.keygen(), msg = new TextEncoder().encode(hatchMessage(nm, brainSha));
    const sig = dsa.sign(msg, keys.secretKey), ok = dsa.verify(sig, msg, keys.publicKey), ms = performance.now() - st;
    const pkHash = await sha256Hex(keys.publicKey), id = pkHash.slice(0, 12);
    const w = world.current;
    w.bugs = w.bugs.filter((b) => !b.mine && !b.clone);
    const bug = newBug({ id, name: nm, seed: toHex(sig.slice(0, SEED_BYTES)) }, true, false, { x: 0, y: 0.06 });
    w.bugs.push(bug); w.eggs.push({ x: 0, y: 0.06, t: 0, dead: false });
    setToast(t("ML-DSA-65 签名中，签名字节写入基因型……", "Signing with ML-DSA-65; the bytes become the genotype…"));
    let saved: Mine["saved"] = "offline";
    try {
      const r = await fetch("/api/v1/hatch/flies", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: nm, publicKey: toB64(keys.publicKey), signature: toB64(sig) }) });
      if (r.ok) { const j = await r.json(); saved = j.existed ? "existed" : "yes"; setCount(j.count); if (j.fly?.at > w.latest) w.latest = j.fly.at; }
      else saved = r.status === 422 ? "rejected" : "offline";
    } catch { saved = "offline"; }
    setTimeout(() => {
      setMine({ name: nm, id, tr: bug.tr, pkHash, ms, ok, saved, pk: keys.publicKey, sig });
      setToast(t(`${tag(id)} · ${nm} 孵化完成`, `${tag(id)} · ${nm} hatched`));
      setBusy(false);
    }, 1900);
  }, [name, brainSha, t]);

  /* the quantum thief: four real ML-DSA-65 verification calls */
  const forge = useCallback(async () => {
    if (!mine) return;
    const dsa = await loadDSA(), enc = new TextEncoder(), real = enc.encode(hatchMessage(mine.name, brainSha));
    world.current.eggs.push({ x: -0.45, y: 0.45, t: 0, dead: true });
    const bad = BRAIN.gates.map((g) => g.slice() as [number, number]); bad[46][0] = 0;
    const badSha = await sha256Hex(brainHex({ ...BRAIN, gates: bad }));
    const thief = dsa.keygen();
    const rows: [string, boolean][] = [
      [t("把名字换成「量子小偷」，套用你的签名", "Swap in the name “quantum thief”, reuse your signature"), dsa.verify(mine.sig, enc.encode(hatchMessage(t("量子小偷", "quantum thief"), brainSha)), mine.pk)],
      [t("凭空编一份 3,309 字节的签名", "Make up 3,309 bytes of signature"), dsa.verify(crypto.getRandomValues(new Uint8Array(mine.sig.length)), real, mine.pk)],
      [t("用自己的密钥签，冒充你的名字", "Sign with its own key, under your name"), dsa.verify(dsa.sign(real, thief.secretKey), real, mine.pk)],
      [t(`偷改大脑一个门（指纹 → ${badSha.slice(0, 8)}…）`, `Change one gate of the brain (fingerprint → ${badSha.slice(0, 8)}…)`), dsa.verify(mine.sig, enc.encode(hatchMessage(mine.name, badSha)), mine.pk)]
    ];
    setToast(t("攻击实验进行中：量子小偷试图伪造样本", "Attack experiment: the quantum thief tries to forge the specimen"));
    rows.forEach(([label, ok], i) => setTimeout(() => {
      setTries((p) => [...p, [label, ok, stamp()]]);
      if (i === rows.length - 1) { setTriesDone(true); setToast(t("签名验证失败：假样本孵不出来", "Verification failed: the fake egg is empty")); }
    }, 500 + i * 550));
  }, [mine, brainSha, t]);

  const cloneOld = useCallback(() => {
    if (!mine) return;
    const w = world.current;
    const c = newBug({ id: mine.id + "-clone", name: mine.name, seed: toHex(mine.sig.slice(0, SEED_BYTES)) }, false, true, { x: 0.42, y: 0.42 });
    w.bugs.push(c); w.eggs.push({ x: 0.42, y: 0.42, t: 0, dead: false });
    setToast(t("对照组：椭圆曲线签名被量子算法破解……", "Control: the elliptic-curve signature is broken…"));
    setTimeout(() => { setCloned(true); setToast(t("冒牌样本孵出来了，和真的一模一样", "The fake hatched, identical to yours")); }, 2500);
  }, [mine, t]);

  /* the specimen card image */
  useEffect(() => {
    if (!mine) return;
    let alive = true;
    (async () => {
      try { await document.fonts.ready; } catch { /* draw anyway */ }
      const c = document.createElement("canvas"); c.width = 1080; c.height = 1350;
      const x = c.getContext("2d"); if (!x || !alive) return;
      const rr = rarity(mine.tr);
      x.fillStyle = "#0a0c0b"; x.fillRect(0, 0, 1080, 1350); x.strokeStyle = "#252b26"; x.lineWidth = 2; x.strokeRect(40, 40, 1000, 1270);
      x.fillStyle = "#7cf0a8"; x.beginPath(); x.arc(84, 96, 8, 0, 7); x.fill();
      x.fillStyle = "#e9efe9"; x.font = `700 30px ${SANS}`; x.textAlign = "left"; x.fillText(t("TapeFly 抗量子孵化实验室", "TapeFly quantum-safe hatchery"), 108, 107);
      x.fillStyle = "#8b978d"; x.font = `500 24px ${MONO}`; x.textAlign = "right"; x.fillText(tag(mine.id), 1000, 107);
      const g = x.createRadialGradient(540, 540, 30, 540, 560, 330); g.addColorStop(0, "#f3e7c0"); g.addColorStop(0.75, "#d9c68e"); g.addColorStop(1, "#6d5f39");
      x.save(); x.beginPath(); x.arc(540, 560, 330, 0, 7); x.clip(); x.fillStyle = g; x.fillRect(0, 0, 1080, 1350);
      drawFly(x, 540, 560, 112, -Math.PI / 2, mine.tr, 0, 1);
      const v = x.createRadialGradient(540, 560, 200, 540, 560, 330); v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,.55)"); x.fillStyle = v; x.fillRect(0, 0, 1080, 1350); x.restore();
      x.strokeStyle = "rgba(124,240,168,.4)"; x.lineWidth = 1.5; x.beginPath(); x.arc(540, 560, 330, 0, 7); x.stroke();
      for (let i = 0; i < 72; i++) { const a = (i / 72) * 6.283, l = i % 6 ? 8 : 16; x.beginPath(); x.moveTo(540 + Math.cos(a) * 330, 560 + Math.sin(a) * 330); x.lineTo(540 + Math.cos(a) * (330 - l), 560 + Math.sin(a) * (330 - l)); x.stroke(); }
      x.textAlign = "left"; x.fillStyle = "#e9efe9"; x.font = `900 52px ${SANS}`; x.fillText(mine.name, 80, 970);
      x.fillStyle = "#8b978d"; x.font = `500 30px ${SANS}`; x.fillText(describe(mine.tr, lang), 80, 1022);
      x.fillStyle = "#7cf0a8"; x.font = `900 46px ${SANS}`; x.fillText(t(`出现概率 1 / ${rr.mantissa}×10${sup(rr.exponent)}`, `Odds 1 in ${rr.mantissa}×10${sup(rr.exponent)}`), 80, 1088);
      x.fillStyle = "#5d675f"; x.font = `500 22px ${MONO}`; x.fillText(`pk ${mine.pkHash.slice(0, 24)}…`, 80, 1140); x.fillText(`brain ${brainSha.slice(0, 24)}… = on-chain`, 80, 1172);
      x.fillStyle = "#e9efe9"; x.font = `700 28px ${SANS}`;
      x.fillText(triesDone ? t("ML-DSA-65 抗量子签名 · 4 / 4 组伪造被拒绝", "ML-DSA-65 · 4 of 4 forgeries rejected") : t("ML-DSA-65 抗量子签名 · 量子计算机也伪造不出第二只", "ML-DSA-65 · no quantum computer can forge a second"), 80, 1238);
      x.fillStyle = "#8b978d"; x.font = `500 24px ${SANS}`; x.fillText(t(`共 ${count.toLocaleString()} 只样本 · tapefly.xyz/hatch`, `One of ${count.toLocaleString()} specimens · tapefly.xyz/hatch`), 80, 1276);
      if (alive) setCard(c.toDataURL("image/png"));
    })();
    return () => { alive = false; };
  }, [mine, triesDone, lang, t, brainSha, count]);

  /* verify someone else's specimen in this browser */
  const verifyPicked = useCallback(async () => {
    if (!picked) return;
    setPicked({ ...picked, check: "busy" });
    try {
      const r = await fetch(`/api/v1/hatch/flies/${picked.fly.id}`);
      if (!r.ok) { setPicked({ ...picked, check: "error" }); return; }
      const { proof } = await r.json();
      const dsa = await loadDSA(), pk = fromB64(proof.publicKey), sig = fromB64(proof.signature);
      const sameKey = pk ? (await sha256Hex(pk)).slice(0, 12) === picked.fly.id : false;
      const ok = !!pk && !!sig && sameKey && proof.message === hatchMessage(proof.name, proof.brainSha256) && proof.brainSha256 === chainSha && dsa.verify(sig, new TextEncoder().encode(proof.message), pk);
      setPicked({ ...picked, check: ok ? "ok" : "bad" });
    } catch { setPicked({ ...picked, check: "error" }); }
  }, [picked, chainSha]);

  const share = useCallback(async (btn: HTMLButtonElement) => {
    if (!mine) return;
    const rr = rarity(mine.tr);
    const text = t(
      `我在 TapeFly 抗量子孵化实验室，用 ML-DSA-65 签名孵了一只果蝇「${mine.name}」（${tag(mine.id)}）：${describe(mine.tr, "zh")}，出现概率 1 / ${rr.mantissa}×10^${rr.exponent}。量子小偷 4 组伪造全部被拒，连偷改它大脑的一个门都不行。现在它和 ${count.toLocaleString()} 只样本在同一个培养皿里 → tapefly.xyz/hatch`,
      `I hatched a quantum-safe fly “${mine.name}” (${tag(mine.id)}) with an ML-DSA-65 signature: ${describe(mine.tr, "en")}, odds 1 in ${rr.mantissa}e${rr.exponent}. A quantum thief tried 4 forgeries, including editing one gate of its brain. All rejected. It now lives with ${count.toLocaleString()} specimens → tapefly.xyz/hatch`
    );
    try { await navigator.clipboard.writeText(text); btn.textContent = t("已复制", "Copied"); } catch { btn.textContent = t("复制失败", "Copy failed"); }
  }, [mine, count, t]);

  const rr = mine ? rarity(mine.tr) : null;
  const seedBytes = mine ? Array.from(mine.sig.slice(0, SEED_BYTES)) : [];
  return (
    <div className={s.page}>
      <div className={s.bar}>
        <span className={s.led} aria-hidden="true" /><b>{t("TapeFly 抗量子孵化实验室", "TapeFly quantum-safe hatchery")}</b>
        <span className={s.mono}>ML-DSA-65 · NIST FIPS 204 · X Layer {t("测试网", "testnet")}</span>
        <span className={s.sp} />
        <span className={s.live}>{t("培养皿样本", "Specimens")} <b>{count.toLocaleString()}</b></span>
      </div>
      <div className={s.lab}>
        <div className={s.scope}>
          <canvas ref={cv} aria-label={t("显微镜视野：所有人共用的培养皿", "Microscope view: everyone's petri dish")} />
          <div className={`${s.hud} ${s.tl}`}>{t("物镜", "Objective")} <b>×40</b> · {t("明场", "brightfield")}<br />{t("培养基", "Medium")} <b>{t("糖 / 琼脂", "sugar / agar")}</b></div>
          <div className={`${s.hud} ${s.tr}`}>T+<b id="hatch-tt">00:00.0</b><br />{t("样本", "Specimens")} <b>{count.toLocaleString()}</b></div>
          <div className={`${s.hud} ${s.bl}`}>{t("行为驱动", "Driven by")} <b>FFW-NAND/1</b><br />{t("50 门 · X Layer Circuit #1", "50 gates · X Layer circuit #1")}</div>
          <div className={`${s.hud} ${s.br}`}>{t("签名", "Signature")} <b>ML-DSA-65</b><br />pk 1,952 B · sig 3,309 B</div>
          {toast && <div className={s.cap}>{toast}</div>}
        </div>

        <div className={s.sheet}>
          <div>
            <h1>{t("用抗量子签名，", "Sign it post-quantum,")}<br />{t("孵一只你的果蝇。", "hatch your own fly.")}</h1>
            <p className={s.lede}>{t(
              "写下签名者。浏览器用 ML-DSA-65 签名，签进去的是你的名字和 TapeFly 链上大脑的指纹。签名的字节就是这只果蝇的基因型：换一份签名，就是另一只果蝇。量子计算机也伪造不出第二只。",
              "Name the signer. Your browser signs it with ML-DSA-65, together with the fingerprint of TapeFly's on-chain brain. The signature's bytes are the fly's genotype: a different signature, a different fly. No quantum computer can forge a second."
            )}</p>
            <p className={s.count}><b>{count.toLocaleString()}</b>{t("只抗量子样本已在培养皿里，每只都经服务器验签", "quantum-safe specimens in the dish, each verified by the server")}</p>
            <form className={s.form} onSubmit={hatch}>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder={t("签名者：名字或 @推特", "Signer: name or @handle")} aria-label={t("签名者", "Signer")} />
              <button disabled={!ready || busy}>{!ready ? t("加载中…", "Loading…") : busy ? t("孵化中…", "Hatching…") : mine ? t("再孵一只", "Hatch another") : t("开始孵化", "Hatch")}</button>
            </form>
            <p className={s.hint}>{t("点视野里任意一只样本，可以在你的浏览器里亲手验证它的签名。", "Tap any specimen in the view to verify its signature in your browser.")}</p>
          </div>

          {picked && !picked.fly.mine && (
            <section className={s.sec}>
              <h2>{t("样本", "Specimen")} <small>{tag(picked.fly.id)}</small></h2>
              <div className={s.kv}>
                <span>{t("签名者", "Signer")}</span><b>{picked.fly.name}</b>
                <span>{t("表型", "Phenotype")}</span><b>{describe(picked.fly.tr, lang)}</b>
                <span>{t("验证", "Verification")}</span><b className={picked.check === "ok" ? s.ok : picked.check === "bad" || picked.check === "error" ? s.no : ""}>{
                  picked.check === "ok" ? t("通过 · 大脑指纹与链上一致", "valid · brain fingerprint matches chain") :
                  picked.check === "bad" ? t("失败", "failed") : picked.check === "error" ? t("取不到证明，请稍后再试", "could not fetch the proof") :
                  picked.check === "busy" ? t("验证中…", "verifying…") : t("未验证", "not yet checked")}</b>
              </div>
              <div className={s.acts}>
                <button onClick={verifyPicked} disabled={picked.check === "busy"}>{t("在我的浏览器里验签", "Verify in my browser")}</button>
                <button className={s.line} onClick={() => setPicked(null)}>{t("关闭", "Close")}</button>
              </div>
            </section>
          )}

          {mine && rr && (
            <section className={s.sec}>
              <h2>{t("样本记录", "Specimen record")} <small>{tag(mine.id)}</small></h2>
              <div className={s.kv}>
                <span>{t("签名者", "Signer")}</span><b>{mine.name}</b>
                <span>{t("算法", "Algorithm")}</span><b>ML-DSA-65 · {t("格密码", "lattice")} (Module-LWE)</b>
                <span>{t("公钥指纹", "Key fingerprint")}</span><b>{mine.pkHash.slice(0, 32)}…</b>
                <span>{t("大脑指纹", "Brain fingerprint")}</span><b>{brainSha.slice(0, 16)}… <span className={brainSha === chainSha ? s.ok : s.no}>{brainSha === chainSha ? t("与链上一致", "matches chain") : t("不一致", "mismatch")}</span></b>
                <span>{t("签名", "Signature")}</span><b>{mine.sig.length.toLocaleString()} {t("字节", "bytes")} · {mine.ms.toFixed(0)} ms</b>
                <span>{t("验证", "Verification")}</span><b className={mine.ok ? s.ok : s.no}>{mine.ok ? t("通过", "valid") : t("失败", "failed")}</b>
                <span>{t("共用培养皿", "Shared dish")}</span><b className={mine.saved === "rejected" ? s.no : mine.saved === "offline" ? "" : s.ok}>{
                  mine.saved === "yes" ? t("服务器验签通过，已加入", "verified by the server and added") :
                  mine.saved === "existed" ? t("已在培养皿里", "already in the dish") :
                  mine.saved === "rejected" ? t("服务器验签未通过", "rejected by the server") : t("暂时连不上服务器，只在你这里", "server unreachable; only on your screen")}</b>
              </div>
              <div className={s.geno} aria-label={t("基因型：签名前 64 字节", "Genotype: first 64 signature bytes")}>
                {seedBytes.map((b, i) => <i key={i} className={i < 3 ? s.c : i >= 8 && i < 56 ? s.u : ""}>{b.toString(16).padStart(2, "0")}</i>)}
              </div>
              <p className={s.note}>{t("基因型：签名前 64 字节。绿色决定眼睛、身体和条纹，亮色决定翅膀点阵。", "Genotype: the first 64 signature bytes. Green decides eyes, body and stripes; bright cells decide the wing pattern.")}</p>
              <div className={s.pheno}>
                <div className={s.p1}>{t("表型", "Phenotype")}</div>
                <div className={s.p2}>{describe(mine.tr, lang)}<br />{t("出现概率", "Odds")} <em>1 / {rr.mantissa}×10<sup>{rr.exponent}</sup></em></div>
                <div className={s.p3}>6 × 6 × 3 × 2^{rr.wingBits}</div>
              </div>
              {card && <div className={s.idc}><img src={card} alt={t("样本卡", "Specimen card")} /><p className={s.note}>{t("样本卡：长按或右键保存，发到推特。", "Specimen card: long-press or right-click to save.")}</p></div>}
              {tries.length === 0 && <div className={s.acts}><button className={s.warn} onClick={forge}>{t("开始攻击实验：量子小偷", "Run the attack experiment")}</button></div>}
            </section>
          )}

          {tries.length > 0 && (
            <section className={s.sec}>
              <h2>{t("攻击实验", "Attack experiment")} <small>{t("4 组 · 每组真实调用 ML-DSA-65 验证", "4 runs · each a real ML-DSA-65 verify")}</small></h2>
              <div className={s.log}>{tries.map(([label, ok, ts], i) => <div key={i}><time>{ts}</time><span>{t(`组 ${i + 1}`, `Run ${i + 1}`)} · {label}</span><b className={ok ? s.ok : s.no}>{ok ? "PASS" : "REJECT"}</b></div>)}</div>
              {triesDone && <>
                <p className={s.verdict}>{t("结论：", "Result: ")}<b>{t("4 / 4 组伪造被 ML-DSA-65 拒绝", "4 of 4 forgeries rejected by ML-DSA-65")}</b>{t("。假样本孵不出来。", ". The fake egg is empty.")}</p>
                <p className={s.note}>{t("第 4 组最关键：大脑哪怕只改一个门，指纹就变了，签名立刻失效。这就是抗量子签名在 TapeFly 里的用处：证明一颗链上大脑归谁、没被动过。", "Run 4 matters most: change one gate and the fingerprint changes, so the signature fails. That is what post-quantum signatures do for TapeFly: prove who owns an on-chain brain and that it is untouched.")}</p>
                <div className={s.acts}>
                  {!cloned && <button className={s.line} onClick={cloneOld}>{t("加做对照组：换成今天的椭圆曲线签名", "Add a control: today's elliptic-curve signature")}</button>}
                  <button onClick={(e) => share(e.currentTarget)}>{t("复制分享文案", "Copy share text")}</button>
                </div>
                <details className={s.fold}>
                  <summary>{t("为什么量子计算机伪造不了？", "Why can't a quantum computer forge it?")}</summary>
                  <p>{t("椭圆曲线签名的私钥藏在一道有隐藏规律的数学题里，量子计算机最擅长找规律（Shor 算法），能从公钥倒推出私钥。", "An elliptic-curve key hides in a problem with hidden structure, and finding structure is what quantum computers do best (Shor's algorithm).")}</p>
                  <p>{t("ML-DSA-65 把私钥藏进“噪声 ＋ 回绕”：每个数加一点随机噪声，再像钟表一样满了归零。规律被抹掉了，目前没有已知的量子算法能倒推。", "ML-DSA-65 hides the key in noise plus wrap-around, like a clock where 13 is 1. The structure is gone; no known quantum algorithm recovers it.")}</p>
                  <div className={s.szb}><span>ECDSA</span><i style={{ width: "2%" }} /><b>65 B</b></div>
                  <div className={s.szb}><span>ML-DSA-65</span><i style={{ width: "100%", background: "#7cf0a8" }} /><b>3,309 B</b></div>
                </details>
              </>}
            </section>
          )}

          {cloned && (
            <section className={s.sec}>
              <div className={s.ctrl}>
                <h3>{t("对照组：椭圆曲线签名，冒牌样本孵出来了", "Control: with an elliptic-curve signature, the fake hatched")}</h3>
                <p>{t("同一只果蝇，换成今天钱包用的签名。量子小偷用 Shor 算法从公钥倒推出私钥，签出的冒牌货和真的一模一样。这一组是模拟：今天还没有能做到的量子计算机，学术估算需要约 2,330 个纠错量子比特；NIST 的时间表是 2030 年后弃用、2035 年后停用。", "Same fly, signed the way wallets sign today. A quantum thief runs Shor's algorithm on the public key and signs a perfect copy. This run is simulated: no quantum computer can do it today (about 2,330 error-corrected qubits by published estimates); NIST plans to deprecate these signatures after 2030 and disallow them after 2035.")}</p>
              </div>
              <div className={s.cmp}>
                <div><small>{t("实验组 · ML-DSA-65", "Test · ML-DSA-65")}</small><b className={s.ok}>{t("4 次伪造全部拒绝", "4 forgeries rejected")}</b></div>
                <div><small>{t("对照组 · ECDSA", "Control · ECDSA")}</small><b className={s.no}>{t("被克隆", "cloned")}</b></div>
              </div>
            </section>
          )}

          <details className={s.fold}>
            <summary>{t("哪些是真的？", "What is real here?")}</summary>
            <p>{t(
              "密钥生成、签名、四组伪造和验证都由开源库 @noble/post-quantum 的 ML-DSA-65（NIST FIPS 204）在你的浏览器里真实运行；服务器收到每只果蝇时会重新验签，验不过的不会进培养皿，任何一只的证明都可以在 /api/v1/hatch/flies/<id> 取到自己验。果蝇的行动由 TapeFly 官方链上大脑（50 个与非门，X Layer Circuit #1）实时计算。对照组的克隆是模拟。X Layer 抗量子功能目前仅在测试网，主网资产不受影响。",
              "Key generation, signing, the four forgeries and verification run in your browser with ML-DSA-65 (NIST FIPS 204) from @noble/post-quantum. The server re-verifies every fly before it enters the dish, and anyone can fetch a proof from /api/v1/hatch/flies/<id>. Every fly moves by TapeFly's official on-chain brain (50 NAND gates, X Layer circuit #1). The control clone is simulated. X Layer's post-quantum support is on testnet only."
            )}</p>
          </details>
        </div>
      </div>
    </div>
  );
}
