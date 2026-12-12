"use client";

/* The hatchery page: everyone's quantum-safe flies in one petri dish, live.
   Signing happens in the visitor's browser (ML-DSA-65, @noble/post-quantum);
   the private key never leaves the page. The server re-verifies every fly. */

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
const SUGAR = { x: 0.42, y: -0.34 };

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return toHex(new Uint8Array(d));
}
const brainHex = (n: Netlist) => fromHex(netlistBytes(n).slice(2)) as Uint8Array;

function drawFly(c: CanvasRenderingContext2D, x: number, y: number, z: number, a: number, tr: FlyTraits, flap: number, alpha: number) {
  c.save(); c.translate(x, y); c.rotate(a + Math.PI / 2); c.globalAlpha = alpha;
  for (const sd of [-1, 1]) {
    c.save(); c.rotate(sd * (0.35 + flap)); c.translate(sd * z * 0.7, z * 0.8); c.rotate(sd * 0.2);
    c.fillStyle = "rgba(255,255,255,.82)"; c.strokeStyle = "rgba(60,50,30,.45)"; c.lineWidth = Math.max(1, z * 0.03);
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
  const crack = t > 1.6 ? Math.min(1, (t - 1.6) * 2) : 0, sh = t < 1.6 ? Math.sin(t * 30) * z * 0.06 * t : 0;
  c.save(); c.translate(px + sh, py);
  if (crack) {
    c.fillStyle = "#fbf3dc"; c.strokeStyle = "#c9b98f"; c.lineWidth = 2;
    for (const [sd, r] of [[-1, -0.25], [1, 0.25]]) {
      c.save(); c.translate(sd * z * 0.5 * crack, z * 0.2); c.rotate(r * crack); c.beginPath();
      c.ellipse(0, 0, z * 0.62, z * 0.8, 0, sd < 0 ? Math.PI * 0.5 : -Math.PI * 0.5, sd < 0 ? Math.PI * 1.5 : Math.PI * 0.5); c.closePath(); c.fill(); c.stroke(); c.restore();
    }
    if (dead && t > 1.9) { c.strokeStyle = "#e4002b"; c.lineWidth = z * 0.16; c.lineCap = "round"; c.beginPath(); c.moveTo(-z * 0.6, -z * 1.6); c.lineTo(z * 0.6, -z * 0.4); c.moveTo(z * 0.6, -z * 1.6); c.lineTo(-z * 0.6, -z * 0.4); c.stroke(); }
  } else {
    const g = c.createRadialGradient(-z * 0.3, -z * 0.4, z * 0.1, 0, 0, z * 1.1); g.addColorStop(0, "#fffdf3"); g.addColorStop(1, "#e8dcb8");
    c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, z * 0.75, z, 0, 0, 7); c.fill();
  }
  c.restore();
}

function newBug(f: { id: string; name: string; seed: string }, mine = false, clone = false, at = { x: 0, y: 0 }, born = performance.now()): Bug {
  const seed = fromHex(f.seed) ?? new Uint8Array(SEED_BYTES);
  let h = 0; for (const ch of f.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const r = (k: number) => ((Math.imul(h ^ k, 2654435761) >>> 0) % 1000) / 1000;
  const ang = r(1) * 6.283, rad = 0.15 + 0.55 * Math.sqrt(r(2));
  return { id: f.id, name: f.name, tr: traitsFromSeed(seed), x: mine || clone ? at.x : Math.cos(ang) * rad, y: mine || clone ? at.y : Math.sin(ang) * rad, a: r(3) * 6.283, head: r(4) * 6.283, beh: 2, hunger: r(5) * 3, hatch: mine || clone ? 0 : 1, mine, clone, born };
}

export default function HatchClient({ brainSha, chainSha, initialCount, initialFlies }: { brainSha: string; chainSha: string; initialCount: number; initialFlies: HatchedFly[] }) {
  const { t, lang } = useLang();
  const cv = useRef<HTMLCanvasElement>(null);
  const world = useRef<{ bugs: Bug[]; eggs: Egg[]; t: number; latest: string }>({ bugs: [], eggs: [], t: 0, latest: initialFlies[0]?.at ?? "" });
  const [count, setCount] = useState(initialCount);
  const [toast, setToast] = useState("");
  const [name, setName] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<null | { name: string; id: string; tr: FlyTraits; pkFp: string; ms: number; ok: boolean; saved: "yes" | "existed" | "offline" | "rejected"; pk: Uint8Array; sig: Uint8Array; sk: Uint8Array }>(null);
  const [tries, setTries] = useState<null | [string, boolean][]>(null);
  const [cloned, setCloned] = useState(false);
  const [card, setCard] = useState("");
  const [picked, setPicked] = useState<null | { fly: Bug; check: "idle" | "busy" | "ok" | "bad" | "error" }>(null);
  const pickedId = useRef<string | null>(null);
  useEffect(() => { pickedId.current = picked?.fly.id ?? null; }, [picked]);

  /* seed the dish */
  useEffect(() => { world.current.bugs = initialFlies.slice(0, 80).map((f) => newBug(f, false, false, { x: 0, y: 0 }, -1e9)); }, [initialFlies]);
  useEffect(() => { loadDSA().then(() => setReady(true)).catch(() => setReady(false)); }, []);

  /* live: poll for flies hatched by other people */
  useEffect(() => {
    let stop = false;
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
          if (fresh.length) { w.latest = fresh[fresh.length - 1].at; setToast(t(`${fresh[fresh.length - 1].name} 刚孵出一只抗量子果蝇`, `${fresh[fresh.length - 1].name} just hatched a quantum-safe fly`)); }
          if (w.bugs.length > 90) w.bugs.splice(0, w.bugs.length - 90);
        }
      } catch { /* offline: the dish keeps crawling */ }
      if (!stop) setTimeout(tick, 8000);
    };
    const id = setTimeout(tick, 8000);
    return () => { stop = true; clearTimeout(id); };
  }, [t]);
  useEffect(() => { if (!toast) return; const id = setTimeout(() => setToast(""), 5000); return () => clearTimeout(id); }, [toast]);

  /* the brain drives every fly */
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

  /* draw */
  useEffect(() => {
    const el = cv.current; if (!el) return;
    const ctx = el.getContext("2d"); if (!ctx) return;
    let S = 600, raf = 0, last = performance.now();
    const ro = new ResizeObserver(() => { const d = devicePixelRatio || 1; S = el.clientWidth; el.width = S * d; el.height = S * d; ctx.setTransform(d, 0, 0, d, 0, 0); });
    ro.observe(el);
    const P = (x: number, y: number): [number, number] => [S / 2 + x * S * 0.44, S / 2 + y * S * 0.44];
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
      ctx.clearRect(0, 0, S, S);
      const c = S / 2, R = S * 0.47, g = ctx.createRadialGradient(c, c * 0.9, R * 0.1, c, c, R);
      g.addColorStop(0, "#fff6cf"); g.addColorStop(1, "#f2d27a");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, R, 0, 7); ctx.fill();
      ctx.lineWidth = S * 0.022; ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = S * 0.008; ctx.beginPath(); ctx.arc(c, c, R * 0.9, 3.6, 4.4); ctx.stroke();
      { const [x, y] = P(SUGAR.x, SUGAR.y), z = S * 0.028; ctx.save(); ctx.translate(x, y); ctx.rotate(0.3); ctx.fillStyle = "#fff"; ctx.fillRect(-z, -z, 2 * z, 2 * z); ctx.fillStyle = "#e9e3cf"; ctx.fillRect(-z, z * 0.4, 2 * z, z * 0.6); ctx.restore(); }
      for (const e of w.eggs) { const [x, y] = P(e.x, e.y); drawEgg(ctx, x, y, S * (e.dead ? 0.05 : 0.04), e.t, e.dead); }
      const order = w.bugs.slice().sort((a, b) => Number(a.mine || a.clone) - Number(b.mine || b.clone));
      for (const b of order) {
        if (b.hatch <= 0) continue;
        const [x, y] = P(b.x, b.y), z = S * (b.mine || b.clone ? 0.055 : 0.03) * (0.4 + 0.6 * b.hatch);
        drawFly(ctx, x, y, z, b.a, b.tr, b.beh === 3 ? 0 : Math.sin(w.t * 30 + x) * 0.08, b.hatch);
        if (b.clone) { ctx.strokeStyle = "#e4002b"; ctx.lineWidth = 3; ctx.setLineDash([6, 5]); ctx.beginPath(); ctx.arc(x, y, z * 1.9, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
        const fresh = now - b.born < 7000;
        if (b.mine || b.clone || fresh || pickedId.current === b.id) {
          ctx.font = `700 ${Math.max(12, S * (b.mine || b.clone ? 0.028 : 0.022))}px "Noto Sans SC", system-ui, sans-serif`; ctx.textAlign = "center";
          ctx.fillStyle = b.clone ? "#e4002b" : "#17140c"; ctx.fillText(b.name, x, y + z * 2.4);
        }
        if (pickedId.current === b.id) { ctx.strokeStyle = "#12b5d6"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, z * 2, 0, 7); ctx.stroke(); }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const onTap = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top;
      let best: Bug | null = null, bd = 1e9;
      for (const b of world.current.bugs) { if (b.hatch < 1 || b.clone) continue; const [x, y] = P(b.x, b.y), d = Math.hypot(x - px, y - py); if (d < bd) { bd = d; best = b; } }
      if (best && bd < S * 0.07) setPicked({ fly: best, check: "idle" });
    };
    el.addEventListener("pointerdown", onTap);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); el.removeEventListener("pointerdown", onTap); };
  }, []);

  /* hatch */
  const hatch = useCallback(async (ev: React.FormEvent) => {
    ev.preventDefault();
    const nm = cleanName(name) || t("无名氏", "Anonymous");
    setBusy(true); setTries(null); setCloned(false); setCard(""); setPicked(null);
    const dsa = await loadDSA();
    const t0 = performance.now(), keys = dsa.keygen(), msg = new TextEncoder().encode(hatchMessage(nm, brainSha));
    const sig = dsa.sign(msg, keys.secretKey), ok = dsa.verify(sig, msg, keys.publicKey), ms = performance.now() - t0;
    const pkHash = await sha256Hex(keys.publicKey), id = pkHash.slice(0, 12);
    const w = world.current;
    w.bugs = w.bugs.filter((b) => !b.mine && !b.clone);
    const bug = newBug({ id, name: nm, seed: toHex(sig.slice(0, SEED_BYTES)) }, true, false, { x: 0, y: 0.05 });
    w.bugs.push(bug); w.eggs.push({ x: 0, y: 0.05, t: 0, dead: false });
    let saved: "yes" | "existed" | "offline" | "rejected" = "offline";
    try {
      const r = await fetch("/api/v1/hatch/flies", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: nm, publicKey: toB64(keys.publicKey), signature: toB64(sig) }) });
      if (r.ok) { const j = await r.json(); saved = j.existed ? "existed" : "yes"; setCount(j.count); w.latest = j.fly.at > w.latest ? j.fly.at : w.latest; }
      else saved = r.status === 422 ? "rejected" : "offline";
    } catch { saved = "offline"; }
    setTimeout(() => {
      setMine({ name: nm, id, tr: bug.tr, pkFp: pkHash.slice(0, 16), ms, ok, saved, pk: keys.publicKey, sig, sk: keys.secretKey });
      setBusy(false);
    }, 1900);
  }, [name, brainSha, t]);

  /* the quantum thief, against ML-DSA-65: all real verification calls */
  const forge = useCallback(async () => {
    if (!mine) return;
    const dsa = await loadDSA(), enc = new TextEncoder(), real = enc.encode(hatchMessage(mine.name, brainSha));
    world.current.eggs.push({ x: -0.45, y: 0.45, t: 0, dead: true });
    const bad = BRAIN.gates.map((g) => g.slice() as [number, number]); bad[46][0] = 0;
    const badSha = await sha256Hex(brainHex({ ...BRAIN, gates: bad }));
    const thief = dsa.keygen();
    const res: [string, boolean][] = [
      [t("把名字换成「量子小偷」，套用你的签名", "Swap in the name “quantum thief”, reuse your signature"), dsa.verify(mine.sig, enc.encode(hatchMessage(t("量子小偷", "quantum thief"), brainSha)), mine.pk)],
      [t("凭空编一份 3,309 字节的签名", "Make up 3,309 bytes of signature"), dsa.verify(crypto.getRandomValues(new Uint8Array(mine.sig.length)), real, mine.pk)],
      [t("用自己的钥匙签，冒充你的名字", "Sign with its own key, under your name"), dsa.verify(dsa.sign(real, thief.secretKey), real, mine.pk)],
      [t(`偷改大脑里的一个门（指纹变成 ${badSha.slice(0, 8)}…）`, `Change one gate of the brain (fingerprint becomes ${badSha.slice(0, 8)}…)`), dsa.verify(mine.sig, enc.encode(hatchMessage(mine.name, badSha)), mine.pk)]
    ];
    setTimeout(() => setTries(res), 2100);
  }, [mine, brainSha, t]);

  const cloneOld = useCallback(() => {
    if (!mine) return;
    const w = world.current;
    const c = newBug({ id: mine.id + "-clone", name: t(`冒牌 ${mine.name}`, `Fake ${mine.name}`), seed: toHex(mine.sig.slice(0, SEED_BYTES)) }, false, true, { x: 0.4, y: 0.4 });
    w.bugs.push(c); w.eggs.push({ x: 0.4, y: 0.4, t: 0, dead: false });
    setTimeout(() => setCloned(true), 2400);
  }, [mine, t]);

  /* the ID card image */
  useEffect(() => {
    if (!mine) return;
    let alive = true;
    (async () => {
      try { await document.fonts.ready; } catch { /* draw anyway */ }
      const c = document.createElement("canvas"); c.width = 1080; c.height = 1350;
      const x = c.getContext("2d"); if (!x || !alive) return;
      const F = `"Noto Sans SC", system-ui, sans-serif`, rr = rarity(mine.tr), supD = (n: number) => String(n).replace(/\d/g, (d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[+d]);
      x.fillStyle = "#f4c430"; x.fillRect(0, 0, 1080, 1350);
      x.fillStyle = "#17140c"; x.textAlign = "center"; x.font = `900 62px ${F}`; x.fillText(t("我的抗量子果蝇", "My quantum-safe fly"), 540, 110);
      x.font = `700 46px ${F}`; x.fillText(mine.name, 540, 180);
      const g = x.createRadialGradient(540, 520, 40, 540, 560, 360); g.addColorStop(0, "#fff6cf"); g.addColorStop(1, "#f2d27a");
      x.fillStyle = g; x.beginPath(); x.arc(540, 560, 340, 0, 7); x.fill(); x.lineWidth = 18; x.strokeStyle = "rgba(255,255,255,.8)"; x.stroke();
      drawFly(x, 540, 560, 150, -Math.PI / 2, mine.tr, 0, 1);
      x.fillStyle = "#14120b"; x.beginPath(); x.roundRect(80, 940, 920, 190, 28); x.fill();
      x.fillStyle = "#f4ecd2"; x.font = `700 34px ${F}`; x.fillText(describe(mine.tr, lang), 540, 1000);
      x.font = `900 44px ${F}`; x.fillText(t(`约 ${rr.mantissa}×10${supD(rr.exponent)} 只里才有一只`, `1 in ${rr.mantissa}×10${supD(rr.exponent)}`), 540, 1065);
      x.font = `500 26px ui-monospace, monospace`; x.fillStyle = "#12b5d6"; x.fillText(`${t("公钥", "key")} ${mine.pkFp} · ${t("大脑", "brain")} ${brainSha.slice(0, 8)}`, 540, 1108);
      x.fillStyle = "#17140c"; x.font = `700 32px ${F}`;
      x.fillText(tries ? t("ML-DSA-65 抗量子签名 · 量子小偷 4 次伪造全部失败", "ML-DSA-65 · 4 quantum forgeries, all rejected") : t("ML-DSA-65 抗量子签名 · 量子计算机也伪造不出第二只", "ML-DSA-65 · no quantum computer can forge a second"), 540, 1200);
      x.font = `500 28px ${F}`; x.fillText(t(`第 ${count.toLocaleString()} 只 · tapefly.xyz/hatch`, `One of ${count.toLocaleString()} · tapefly.xyz/hatch`), 540, 1250);
      if (alive) setCard(c.toDataURL("image/png"));
    })();
    return () => { alive = false; };
  }, [mine, tries, lang, t, brainSha, count]);

  /* verify someone else's fly, in this browser */
  const verifyPicked = useCallback(async () => {
    if (!picked) return;
    setPicked({ ...picked, check: "busy" });
    try {
      const r = await fetch(`/api/v1/hatch/flies/${picked.fly.id}`);
      if (!r.ok) { setPicked({ ...picked, check: picked.fly.mine ? "idle" : "error" }); return; }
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
      `我用抗量子签名 ML-DSA-65 孵了一只果蝇「${mine.name}」：${describe(mine.tr, "zh")}，约 ${rr.mantissa}×10^${rr.exponent} 只里才有一只。量子小偷伪造了 4 次全被拒绝，现在它和 ${count.toLocaleString()} 只果蝇住在同一个培养皿里 → tapefly.xyz/hatch`,
      `I hatched a quantum-safe fly “${mine.name}” with an ML-DSA-65 signature: ${describe(mine.tr, "en")}, 1 in ${rr.mantissa}e${rr.exponent}. A quantum thief tried 4 forgeries, all rejected. It now lives with ${count.toLocaleString()} other flies → tapefly.xyz/hatch`
    );
    try { await navigator.clipboard.writeText(text); btn.textContent = t("已复制", "Copied"); } catch { btn.textContent = t("复制失败", "Copy failed"); }
  }, [mine, count, t]);

  const rr = mine ? rarity(mine.tr) : null;
  return (
    <div className={s.page}>
      <section className={s.hero}>
        <div className={s.left}>
          <p className={s.count}><b>{count.toLocaleString()}</b>{t(" 只抗量子果蝇已经孵出来了", " quantum-safe flies hatched so far")}</p>
          <h1>{t("用抗量子签名，孵一只你的果蝇。", "Hatch your own quantum-safe fly.")}</h1>
          <p className={s.sub}>{t(
            "写下名字，浏览器用 ML-DSA-65 为你签名：X Layer 测试网刚原生支持的抗量子签名。签名长什么样，果蝇就长什么样，然后它会爬进这个所有人共用的培养皿。",
            "Your browser signs your name with ML-DSA-65, the post-quantum signature X Layer now verifies on testnet. The signature decides how your fly looks; then it joins everyone's dish."
          )}</p>
          <form className={s.form} onSubmit={hatch}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder={t("你的名字或 @推特", "Your name or @handle")} aria-label={t("你的名字", "Your name")} />
            <button disabled={!ready || busy}>{!ready ? t("加载中…", "Loading…") : busy ? t("孵化中…", "Hatching…") : mine ? t("再孵一只", "Hatch another") : t("孵化我的果蝇", "Hatch my fly")}</button>
          </form>
          <p className={s.hint}>{t("点培养皿里任意一只果蝇，可以亲手验证它的签名。", "Tap any fly in the dish to verify its signature yourself.")}</p>
        </div>
        <div className={s.stage}>
          <canvas ref={cv} aria-label={t("所有人共用的培养皿", "Everyone's petri dish")} />
          {toast && <div className={s.toast}>{toast}</div>}
        </div>
      </section>

      {picked && !picked.fly.mine && (
        <section className={s.card}>
          <h2>{picked.fly.name}</h2>
          <p>{describe(picked.fly.tr, lang)}</p>
          <div className={s.acts}>
            <button onClick={verifyPicked} disabled={picked.check === "busy"}>{t("在我的浏览器里验证它的签名", "Verify its signature in my browser")}</button>
            <button className={s.ghost} onClick={() => setPicked(null)}>{t("关闭", "Close")}</button>
          </div>
          {picked.check === "ok" && <p className={s.okLine}>{t("✓ ML-DSA-65 签名有效，签进去的大脑指纹与链上一致。", "✓ The ML-DSA-65 signature is valid and the brain fingerprint matches the chain.")}</p>}
          {picked.check === "bad" && <p className={s.noLine}>{t("✗ 签名验证失败。", "✗ The signature does not verify.")}</p>}
          {picked.check === "error" && <p className={s.noLine}>{t("没能取到这只果蝇的证明，请稍后再试。", "Could not fetch this fly's proof; try again later.")}</p>}
        </section>
      )}

      {mine && rr && (
        <section className={s.card}>
          <h2>{t(`${mine.name} 的果蝇孵化成功`, `${mine.name}'s fly has hatched`)}</h2>
          <div className={s.rows}>
            <div><span>{t("签名算法", "Algorithm")}</span><b>ML-DSA-65 {t("（抗量子）", "(post-quantum)")}</b></div>
            <div><span>{t("签名大小", "Signature")}</span><b>{mine.sig.length.toLocaleString()} {t("字节", "bytes")} · {mine.ms.toFixed(0)} ms</b></div>
            <div><span>{t("你的公钥指纹", "Your key")}</span><b>{mine.pkFp}</b></div>
            <div><span>{t("一起签进去的大脑指纹", "Brain fingerprint signed with it")}</span><b>{brainSha.slice(0, 8)}…{brainSha.slice(-8)} {brainSha === chainSha ? t("✓ 与链上一致", "✓ matches chain") : "✗"}</b></div>
            <div><span>{t("签名验证", "Verification")}</span><b className={mine.ok ? "" : s.no}>{mine.ok ? t("✓ 有效", "✓ valid") : t("✗ 无效", "✗ invalid")}</b></div>
            <div><span>{t("进入共用培养皿", "In the shared dish")}</span><b className={mine.saved === "rejected" ? s.no : ""}>{
              mine.saved === "yes" ? t("✓ 服务器验签通过，已加入", "✓ verified by the server and added") :
              mine.saved === "existed" ? t("✓ 已在培养皿里", "✓ already in the dish") :
              mine.saved === "rejected" ? t("✗ 服务器验签未通过", "✗ the server rejected it") : t("暂时连不上服务器，只在你这里", "server unreachable; only on your screen")
            }</b></div>
          </div>
          <div className={s.rare}>
            <span>{describe(mine.tr, lang)}</span>
            <b>{t("同样花纹的果蝇，约 ", "A fly with these markings: 1 in ")}{rr.mantissa}×10<sup>{rr.exponent}</sup>{t(" 只里才有一只", "")}</b>
            <span>{t(`6 种眼色 × 6 种身体 × 3 种条纹 × 翅膀 2^${rr.wingBits} 种点阵`, `6 eyes × 6 bodies × 3 stripe counts × 2^${rr.wingBits} wing patterns`)}</span>
          </div>
          {card && <div className={s.idc}><img src={card} alt={t("我的抗量子果蝇身份证", "My quantum-safe fly card")} /><p className={s.note}>{t("长按或右键保存这张身份证，发到推特。", "Long-press or right-click to save the card.")}</p></div>}
          <p className={s.note}>{t("你签的不只是名字，还有这只果蝇大脑的指纹（TapeFly 官方大脑，350 字节，已在 X Layer 上链）。私钥只在这个页面里，关掉就消失。", "You signed the official brain's fingerprint (350 bytes, on X Layer) along with your name. The private key stays in this page.")}</p>
          {!tries && <div className={s.acts}><button className={s.red} onClick={forge}>{t("量子小偷来伪造", "Send in the quantum thief")}</button></div>}
        </section>
      )}

      {tries && (
        <section className={s.card}>
          <h2>{t("伪造失败：假果蝇孵不出来。", "Forgery failed: the fake egg is empty.")}</h2>
          <p className={s.note}>{t("最后一招最关键：大脑哪怕只改一个门，签名就对不上了。这就是抗量子签名在 TapeFly 里的用处：证明这颗大脑归谁、没被动过。", "The last one matters most: change a single gate and the signature no longer fits. That is what post-quantum signatures do for TapeFly: prove who owns a brain and that it is untouched.")}</p>
          <div className={s.rows}>{tries.map(([label, ok]) => <div key={label}><span>{label}</span><b className={ok ? "" : s.no}>{ok ? t("✓ 通过", "✓ passed") : t("✗ 拒绝", "✗ rejected")}</b></div>)}</div>
          <div className={s.acts}>{!cloned && <button className={s.red} onClick={cloneOld}>{t("换成今天的普通签名，再让小偷试试", "Now try it with today's ordinary signature")}</button>}<button onClick={(e) => share(e.currentTarget)}>{t("复制分享文案", "Copy share text")}</button></div>
          <details className={s.fold}>
            <summary>{t("为什么量子计算机伪造不了？", "Why can't a quantum computer forge it?")}</summary>
            <p>{t("普通签名（椭圆曲线）的私钥藏在一道有规律的数学题里，量子计算机最擅长找规律（Shor 算法），所以能从公钥倒推出私钥。", "An ordinary (elliptic-curve) key hides in a problem with hidden structure, and finding structure is what quantum computers do best (Shor's algorithm).")}</p>
            <p>{t("ML-DSA-65 把私钥藏进“抖动 ＋ 转圈”：每个数加一点随机抖动，再像钟表一样满了归零。规律被抹掉了，目前没有已知的量子算法能倒推。", "ML-DSA-65 hides the key in noise plus wrap-around, like a clock where 13 is 1. The structure is gone; no known quantum algorithm recovers it.")}</p>
            <div className={s.szb}><span>{t("普通签名", "Ordinary")}</span><i style={{ width: "2%" }} /><b>65 B</b></div>
            <div className={s.szb}><span>ML-DSA-65</span><i style={{ width: "100%", background: "#12b5d6" }} /><b>3,309 B</b></div>
          </details>
        </section>
      )}

      {cloned && mine && (
        <section className={s.card}>
          <h2>{t("普通签名：冒牌果蝇孵出来了。", "Ordinary signature: the fake hatched.")}</h2>
          <p>{t("同一只果蝇，换成今天钱包用的椭圆曲线签名。量子小偷用 Shor 算法从你的公钥倒推出私钥，签出的冒牌货和真的一模一样。", "Same fly, signed the way wallets sign today. A quantum thief runs Shor's algorithm on your public key, recovers the private key and signs a perfect copy.")}</p>
          <div className={s.rare} style={{ background: "#e4002b" }}><b>{t("普通签名：被克隆 ／ ML-DSA-65：4 次伪造全部失败", "Ordinary: cloned / ML-DSA-65: 4 forgeries rejected")}</b></div>
          <p className={s.note}>{t("这一步是演示动画：今天还没有能做到的量子计算机，学术估算需要约 2,330 个纠错量子比特。NIST 的时间表是 2030 年后弃用、2035 年后停用这类签名。", "This step is an animation: no quantum computer can do it today (estimates call for about 2,330 error-corrected qubits). NIST plans to deprecate these signatures after 2030 and disallow them after 2035.")}</p>
          <div className={s.acts}>
            <button onClick={(e) => share(e.currentTarget)}>{t("复制分享文案", "Copy share text")}</button>
          </div>
        </section>
      )}

      <section className={s.foot}>
        <details className={s.fold}>
          <summary>{t("哪些是真的？", "What is real here?")}</summary>
          <p>{t(
            "签名、伪造和验证都由开源库 @noble/post-quantum 的 ML-DSA-65（NIST FIPS 204）在你的浏览器里真实运行；服务器收到每只果蝇时会重新验签，验不过的不会进培养皿，任何一只的证明都可以在 /api/v1/hatch/flies/<id> 取到自己验。果蝇的行动由 TapeFly 官方链上大脑（50 个与非门，X Layer Circuit #1）实时计算。普通签名被克隆的一幕是模拟。X Layer 抗量子功能目前仅在测试网，主网资产不受影响。",
            "Signing, forging and verifying all run in your browser with ML-DSA-65 (NIST FIPS 204) from @noble/post-quantum. The server re-verifies every fly before it enters the dish, and anyone can fetch a proof from /api/v1/hatch/flies/<id>. Every fly moves by TapeFly's official on-chain brain (50 NAND gates, X Layer circuit #1). The ordinary-signature clone is simulated. X Layer's post-quantum support is on testnet only."
          )}</p>
        </details>
      </section>
    </div>
  );
}
