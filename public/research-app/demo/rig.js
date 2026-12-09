/* Fly One · Open Rig — a virtual neuroscience rig whose every step is computed by the gate-level circuit.
   Protocols follow the classic looming experiments: angular size θ(t) = 2·atan(l/v ÷ time-to-collision). */
(function () {
  'use strict';
  const D = window.FLYONE_DATA, F = window.FlyOne, $ = id => document.getElementById(id);
  const M0 = D.model, synthetic = !!(M0.meta && M0.meta.synthetic);
  const DT = 5, RF = 15, RHO = 0.05, DEG = Math.PI / 180;

  /* ---------- the rig circuit: the fly's circuit plus one input line for red light ---------- */
  const negSum = n => n.inputs.reduce((s, e) => s + (e.w < 0 ? -e.w : 0), 0);
  const M = F.withOpto(M0);                                   // the canonical circuit already carries the red-light line
  const C = F.compile(M), chk = F.check(M, C, { rounds: 300 });
  const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16).padStart(8, '0'); };
  const FP = fnv(JSON.stringify(C.gates) + JSON.stringify(C.outputs));
  $('status').textContent = `${C.stats.nand.toLocaleString()} 个 NAND 门 · 深度 ${C.stats.depth} · 指纹 ${FP} · 等价检查 ${chk.ok ? '✓' : '✗'} ${chk.tested.toLocaleString()} 组${synthetic ? ' · 合成示例数据' : ' · FlyWire 783'}`;
  $('circuitLine').textContent = `实验台电路 = 果蝇回路 + 1 根红光输入线。${M.inputs.length} 个输入，${M.neurons.length} 个巨型纤维，${C.stats.nand.toLocaleString()} 个门。`;

  /* ---------- neurons: type, sign, side, receptive field, imaging position ---------- */
  const sign = {}, feeds = {};
  M0.neurons.forEach((n, k) => n.inputs.forEach(e => { sign[e.from] = Math.sign(e.w); feeds[e.from] = k; }));
  const sideOf = s => { s = String(s || '').toLowerCase(); return s.startsWith('l') ? 'L' : s.startsWith('r') ? 'R' : null; };
  const nS = M.inputs.length, nN = M.neurons.length;
  const cells = M.inputs.map((x, i) => ({
    ...x, i, opto: x.id === 'OPTO',
    side: x.id === 'OPTO' ? null : sideOf(x.side) || sideOf((M0.neurons[feeds[x.id]] || {}).side) || (i % 2 ? 'R' : 'L'),
    excit: x.id !== 'OPTO' && (sign[x.id] || 1) > 0,
    short: String(x.root_id || x.id).slice(-4)
  }));
  for (const side of ['L', 'R']) {
    const g = cells.filter(c => c.side === side && !c.opto), wp = g.filter(c => Array.isArray(c.pos));
    const ext = k => [Math.min(...wp.map(c => c.pos[k])), Math.max(...wp.map(c => c.pos[k]))];
    const [x0, x1] = wp.length > 1 ? ext(0) : [0, 1], [y0, y1] = wp.length > 1 ? ext(1) : [0, 1], [z0, z1] = wp.length > 1 ? ext(2) : [0, 1];
    g.forEach((c, j) => {
      let u, v, q;
      if (Array.isArray(c.pos) && y1 > y0 && z1 > z0) { u = (c.pos[1] - y0) / (y1 - y0); v = (c.pos[2] - z0) / (z1 - z0); q = x1 > x0 ? (c.pos[0] - x0) / (x1 - x0) : .5; }
      else { const k = Math.ceil(Math.sqrt(g.length)); u = ((j % k) + .5) / k; v = (Math.floor(j / k) + .5) / Math.ceil(g.length / k); q = .5; }
      c.az = (side === 'L' ? -1 : 1) * (15 + u * 140);          // receptive field centre (azimuth, elevation)
      c.el = 40 - v * 80;
      c.ix = side === 'L' ? .07 + q * .34 : .59 + q * .34;      // where its cell sits in the imaging window
      c.iy = .14 + v * .62;
      if (!c.excit) c.iy = .86;                                  // inhibitory inputs along the bottom band
    });
  }
  const gfCells = M.neurons.map((n, k) => ({ id: n.id, k, side: sideOf(n.side) || (k ? 'R' : 'L'), ix: k === 0 ? .44 : .56, iy: .5, gf: true }));
  const typeOrder = t => ({ LPLC2: 0, LC4: 1 }[t] ?? 2);
  const rasterRows = cells.filter(c => !c.opto).sort((a, b) => (a.excit === b.excit ? typeOrder(a.type) - typeOrder(b.type) || a.side.localeCompare(b.side) : a.excit ? -1 : 1));

  /* ---------- one trial: compute every step through the circuit ---------- */
  function angDist(az1, el1, az0, el0) {
    const c = Math.sin(el1 * DEG) * Math.sin(el0 * DEG) + Math.cos(el1 * DEG) * Math.cos(el0 * DEG) * Math.cos((az1 - az0) * DEG);
    return Math.acos(Math.max(-1, Math.min(1, c))) / DEG;
  }
  const MISS = 0.25;   // each visual neuron fails to report on a given step with this probability (noise)
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function runTrial(cfg) {
    if (cfg.seed == null) cfg.seed = (Math.random() * 4294967296) >>> 0;
    const rand = rng(cfg.seed);
    const frames = [], PRE = 10;
    let steps, coll = -1;
    if (cfg.stim === 'loom') { const t0 = cfg.lv / Math.tan(5 * DEG); steps = PRE + Math.ceil(t0 / DT) + 10; coll = PRE + Math.ceil(t0 / DT); }
    else if (cfg.stim === 'sweep') steps = PRE + 80;
    else steps = PRE + 50;
    let spikes = Array(nN).fill(0), take = -1, thetaPrev = 0;
    for (let k = 0; k < steps; k++) {
      const t = (k - PRE) * DT;                                  // ms since stimulus onset
      let theta = 0, saz = cfg.az, sel = 8;
      if (k >= PRE && cfg.stim === 'loom') { const rem = (coll - k) * DT; theta = rem > 0 ? 2 * Math.atan(cfg.lv / rem) / DEG : 180; }
      if (k >= PRE && cfg.stim === 'sweep') { theta = 12; const dir = cfg.az < 0 ? -1 : 1; saz = dir * (170 - (k - PRE) * 2); }
      const rate = (theta - thetaPrev) / DT; thetaPrev = theta;
      const opto = cfg.opto && k >= PRE && k < PRE + 10;
      const bits = cells.map(c => {
        if (c.opto) return opto ? 1 : 0;
        if (cfg.sil.LPLC2 && c.type === 'LPLC2') return 0;
        if (cfg.sil.LC4 && c.type === 'LC4') return 0;
        if (!c.excit) return cfg.sil.inh ? 0 : (cfg.stim === 'sweep' && k >= PRE && (c.side === 'L') === (saz < 0) ? 1 : 0);
        const seen = cfg.stim === 'loom' && theta > 0 && theta < 179 && rate > RHO && angDist(c.az, c.el, saz, sel) < theta / 2 + RF;
        return seen && rand() >= MISS ? 1 : 0;
      });
      const res = F.simulate(C, bits.concat(spikes));
      const u = M.neurons.map(n => n.inputs.reduce((s, e) => { const i = M.inputs.findIndex(x => x.id === e.from); return s + e.w * (i >= 0 ? bits[i] : 0); }, 0));
      frames.push({ k, t, theta, saz, sel, opto, bits, spikes: res.outputs, u });
      spikes = res.outputs;
      if (take < 0 && spikes.some(Boolean)) { take = k; steps = Math.min(steps, k + 14); }
    }
    const fr = take >= 0 ? frames[take] : null;
    return {
      cfg, frames, onset: PRE, takeoff: take, coll,
      escaped: take >= 0,
      latency: take >= 0 ? (take - PRE + 1) * DT : null,      // the spike lands one step after its inputs
      thetaAt: fr && cfg.stim === 'loom' ? fr.theta : null,
      beforeColl: take >= 0 && coll >= 0 ? (coll - take) * DT : null
    };
  }

  /* ---------- canvases ---------- */
  const cv = {};
  function fit(id) {
    const el = $(id), r = el.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    el.width = Math.max(1, Math.round(r.width * dpr)); el.height = Math.max(1, Math.round(r.height * dpr));
    const ctx = el.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cv[id] = { el, ctx, w: r.width, h: r.height };
  }
  const MONO = '11px ' + (getComputedStyle(document.documentElement).getPropertyValue('--mono') || 'monospace');

  /* ---------- camera (side view, backlit, grayscale) ---------- */
  function flySide(ctx, s, legExt, tilt) {
    ctx.save(); ctx.rotate(tilt); ctx.scale(s, s);
    ctx.strokeStyle = '#2a2a2a'; ctx.lineCap = 'round'; ctx.lineWidth = 1.6;
    // legs: the middle pair (TTM) shoots out first in a jump
    const legs = [[-14, 6, -22, 18, -26, 30], [-2, 8, 2 + 10 * legExt, 20 + 6 * legExt, 4 + 14 * legExt, 32 + 14 * legExt], [10, 7, 18, 18, 24, 30]];
    for (const [ax, ay, bx, by, cx, cy] of legs) { ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.stroke(); }
    // abdomen, thorax, head
    ctx.fillStyle = '#4b4b4b'; ctx.beginPath(); ctx.ellipse(22, 2, 22, 10, .12, 0, 7); ctx.fill();
    ctx.fillStyle = '#3a3a3a'; ctx.beginPath(); ctx.ellipse(-4, -1, 14, 11, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#353535'; ctx.beginPath(); ctx.arc(-21, -3, 8, 0, 7); ctx.fill();
    ctx.fillStyle = '#1e1e1e'; ctx.beginPath(); ctx.ellipse(-23, -4, 5, 6, 0, 0, 7); ctx.fill();
    // wings folded over the abdomen (a giant-fiber takeoff is too fast to raise them)
    ctx.fillStyle = 'rgba(120,120,120,.45)'; ctx.strokeStyle = 'rgba(60,60,60,.6)'; ctx.lineWidth = .8;
    ctx.beginPath(); ctx.ellipse(26, -8, 30, 6, .08, 0, 7); ctx.fill(); ctx.stroke();
    // bristles
    ctx.strokeStyle = '#222'; ctx.lineWidth = .8;
    for (const x of [-10, -4, 2]) { ctx.beginPath(); ctx.moveTo(x, -11); ctx.lineTo(x + 3, -16); ctx.stroke(); }
    ctx.restore();
  }
  function drawCam(T, f) {
    const { ctx, w, h } = cv.cam; const fr = T ? T.frames[f] : null;
    const g = ctx.createRadialGradient(w * .5, h * .45, 10, w * .5, h * .5, w * .7); g.addColorStop(0, '#f2f2f2'); g.addColorStop(1, '#9d9d9d');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const s = Math.min(w, h) / 250, px = w * .5, py = h * .66;
    // platform
    ctx.fillStyle = '#2b2b2b'; ctx.fillRect(px - 30 * s, py + 30 * s, 60 * s, h);
    // fly
    let ghosts = [];
    if (T && T.takeoff >= 0 && f >= T.takeoff) { const p = f - T.takeoff; for (let q = p - 12; q < p; q += 3) if (q >= 0) ghosts.push(q); ghosts.push(p); }
    else ghosts = [-1];
    const span = T ? Math.max(1, T.frames.length - 1 - T.takeoff) : 1;
    ghosts.forEach((p, gi) => {
      const legExt = p < 0 ? 0 : Math.min(1, (p + 1) / 2);
      const k = p < 2 ? 0 : Math.pow((p - 1) / span, 1.4);
      const lift = k * h * .55, drift = k * w * .18;
      ctx.save(); ctx.globalAlpha = gi === ghosts.length - 1 ? 1 : .14 + .5 * gi / ghosts.length;
      ctx.translate(px + drift, py - lift - legExt * 10 * s); flySide(ctx, s, legExt, p < 2 ? 0 : -.05 * (p - 1)); ctx.restore();
    });
    // red light
    if (fr && fr.opto) { ctx.fillStyle = 'rgba(255,30,40,.22)'; ctx.fillRect(0, 0, w, h); }
    // stimulus screen inset
    const iw = Math.min(150, w * .28), ih = iw * .6, ix = 12, iy = 12;
    ctx.fillStyle = '#fff'; ctx.fillRect(ix, iy, iw, ih); ctx.strokeStyle = '#555'; ctx.lineWidth = 1; ctx.strokeRect(ix + .5, iy + .5, iw, ih);
    if (fr && fr.theta > 0) {
      const cx = ix + iw * (.5 + fr.saz / 360), cy = iy + ih * (.5 - fr.sel / 120), r = Math.min(iw * 1.2, (fr.theta / 180) * iw * .5);
      ctx.save(); ctx.beginPath(); ctx.rect(ix, iy, iw, ih); ctx.clip(); ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(cx, cy, Math.max(1.5, r), 0, 7); ctx.fill(); ctx.restore();
    }
    ctx.fillStyle = '#111'; ctx.font = MONO; ctx.fillText(fr && fr.theta > 0 ? `刺激屏 θ ${fr.theta.toFixed(1)}°` : '刺激屏', ix, iy + ih + 14);
    // overlays
    ctx.fillStyle = 'rgba(0,0,0,.75)'; ctx.font = MONO; ctx.textAlign = 'right';
    ctx.fillText(`CAM 1 · 6,000 fps · frame ${String(fr ? fr.k * 30 : 0).padStart(5, '0')}`, w - 10, 18);
    if (fr) {
      const lbl = T.coll >= 0 ? (fr.k < T.coll ? `距碰撞 −${((T.coll - fr.k) * DT)} ms` : '碰撞') : `t = ${fr.t} ms`;
      ctx.fillText(lbl, w - 10, 34);
      if (fr.opto) { ctx.fillStyle = '#B0101C'; ctx.fillText('635 nm 红光', w - 10, 50); }
    }
    ctx.textAlign = 'left';
    // scale bar (fly ≈ 2.5 mm long ≈ 66 s px → 1 mm ≈ 26 s px) and reticle
    const mm = 26 * s; ctx.fillStyle = '#111'; ctx.fillRect(w - 16 - mm, h - 18, mm, 3); ctx.fillText('1 mm', w - 16 - mm, h - 24);
    ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(w / 2 - 10, h * .3); ctx.lineTo(w / 2 + 10, h * .3); ctx.moveTo(w / 2, h * .3 - 10); ctx.lineTo(w / 2, h * .3 + 10); ctx.stroke();
    if (T && T.takeoff >= 0 && f >= T.takeoff) { ctx.fillStyle = '#B0101C'; ctx.font = '600 12px ' + MONO.split(' ').slice(1).join(' '); ctx.fillText('短模式起飞 · 巨型纤维驱动，翅膀来不及抬', 12, h - 14); }
  }

  /* ---------- two-photon window ---------- */
  const noise = document.createElement('canvas'); noise.width = 256; noise.height = 160;
  { const n = noise.getContext('2d'), im = n.createImageData(256, 160); for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 60; im.data[i] = v * .4; im.data[i + 1] = v; im.data[i + 2] = v * .5; im.data[i + 3] = 255; } n.putImageData(im, 0, 0); }
  let fluo = new Float32Array(nS), fluoGF = new Float32Array(nN), probe = { gf: true, k: 0 };
  function stepFluo(fr) {
    for (let i = 0; i < nS; i++) fluo[i] = fluo[i] * .86 + (fr && fr.bits[i] ? .55 : 0);
    for (let k = 0; k < nN; k++) fluoGF[k] = fluoGF[k] * .8 + (fr && fr.spikes[k] ? 1 : 0) + (fr ? Math.max(0, fr.u[k]) / (M.neurons[k].theta * 6) : 0);
  }
  function lut(v) { v = Math.max(0, Math.min(1, v)); return `rgb(${Math.round(255 * Math.max(0, v - .6) * 2.5)},${Math.round(40 + 215 * Math.min(1, v * 1.3))},${Math.round(30 + 225 * Math.max(0, v - .7) * 3)})`; }
  let scanY = 0;
  function drawImaging() {
    const { ctx, w, h } = cv.imaging;
    ctx.fillStyle = '#050706'; ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = .55; ctx.drawImage(noise, Math.random() * -40, Math.random() * -30, w + 40, h + 30); ctx.globalAlpha = 1;
    // neuropil outlines
    ctx.strokeStyle = 'rgba(60,140,80,.35)'; ctx.lineWidth = 1;
    for (const cx of [.24, .76]) { ctx.beginPath(); ctx.ellipse(cx * w, .45 * h, .2 * w, .36 * h, 0, 0, 7); ctx.stroke(); }
    const blob = (x, y, r, v) => { const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.2); g.addColorStop(0, lut(.18 + v)); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 2.2, 0, 7); ctx.fill(); };
    for (const c of cells) if (!c.opto) blob(c.ix * w, c.iy * h, c.excit ? 5 : 4, fluo[c.i]);
    for (const g of gfCells) blob(g.ix * w, g.iy * h, 9, Math.min(1, fluoGF[g.k]));
    // scan line
    scanY = (scanY + h / 30) % h; ctx.fillStyle = 'rgba(160,255,180,.06)'; ctx.fillRect(0, scanY, w, 2);
    // labels
    ctx.font = MONO; ctx.fillStyle = 'rgba(190,255,200,.75)';
    ctx.fillText('左视叶', .06 * w, 16); ctx.textAlign = 'right'; ctx.fillText('右视叶', .94 * w, 16); ctx.textAlign = 'left';
    ctx.fillText('抑制性输入', 8, h - 8);
    gfCells.forEach(g => { ctx.fillText(g.side === 'L' ? 'GF 左' : 'GF 右', g.ix * w - 14, g.iy * h + 24); });
    const sel = probe.gf ? gfCells[probe.k] : cells[probe.i];
    if (sel) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(sel.ix * w, sel.iy * h, probe.gf ? 14 : 9, 0, 7); ctx.stroke(); }
    ctx.fillStyle = 'rgba(190,255,200,.6)'; ctx.textAlign = 'right'; ctx.fillText('920 nm · 30 Hz', w - 8, h - 8); ctx.textAlign = 'left';
  }

  /* ---------- scope: GF weighted sum + the probed neuron ---------- */
  function drawScope(T, f) {
    const { ctx, w, h } = cv.scope; ctx.fillStyle = '#07090A'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 1;
    for (let x = 0; x < w; x += w / 10) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y < h; y += h / 8) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    ctx.font = MONO;
    if (!T) { ctx.fillStyle = '#7d8a90'; ctx.fillText('等待实验……', 12, 22); return; }
    const N = T.frames.length, X = k => 40 + (k / Math.max(1, N - 1)) * (w - 56);
    const top = 14, mid = h * .62;
    const umax = Math.max(...M.neurons.map(n => n.theta)) * 1.6, umin = -Math.max(1, ...M.neurons.map(negSum)) * .6;
    const Y = u => top + (1 - (u - umin) / (umax - umin)) * (mid - top - 10);
    M.neurons.forEach((n, k) => {
      ctx.strokeStyle = 'rgba(224,40,79,.7)'; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(40, Y(n.theta)); ctx.lineTo(w - 16, Y(n.theta)); ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = k === 0 ? '#E9EEF0' : '#8FA3AD'; ctx.lineWidth = 1.6; ctx.beginPath();
      for (let i = 0; i <= Math.min(f, N - 1); i++) { const fr = T.frames[i]; const y = Y(fr.spikes[k] ? umax : fr.u[k]); i ? ctx.lineTo(X(i), y) : ctx.moveTo(X(i), y); }
      ctx.stroke();
      ctx.fillStyle = k === 0 ? '#E9EEF0' : '#8FA3AD'; ctx.fillText(gfCells[k].side === 'L' ? 'GF 左' : 'GF 右', 4, top + 12 + k * 14);
    });
    ctx.fillStyle = 'rgba(224,40,79,.85)'; ctx.fillText('阈值', w - 44, Y(M.neurons[0].theta) - 4);
    // probe lane
    const lane0 = mid + 8, lane1 = h - 14;
    ctx.strokeStyle = '#5BE38A'; ctx.lineWidth = 1.4; ctx.beginPath();
    let fl = 0;
    for (let i = 0; i <= Math.min(f, N - 1); i++) {
      const fr = T.frames[i], on = probe.gf ? fr.spikes[probe.k] : fr.bits[probe.i];
      fl = fl * .86 + (on ? .55 : 0); const y = lane1 - Math.min(1, fl) * (lane1 - lane0);
      i ? ctx.lineTo(X(i), y) : ctx.moveTo(X(i), y);
    }
    ctx.stroke();
    ctx.fillStyle = '#5BE38A'; ctx.fillText(probe.gf ? `ΔF/F · ${gfCells[probe.k].side === 'L' ? 'GF 左' : 'GF 右'}` : `ΔF/F · ${cells[probe.i].type || ''} ${cells[probe.i].short}`, 4, lane0 + 2);
    // markers + scale bar + playhead
    const mark = (k, c, label) => { ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(X(k), 0); ctx.lineTo(X(k), h); ctx.stroke(); ctx.fillStyle = c; ctx.fillText(label, X(k) + 3, h - 3); };
    mark(T.onset, 'rgba(255,255,255,.35)', '刺激开始');
    if (T.takeoff >= 0 && f >= T.takeoff) mark(T.takeoff, '#E0284F', '起飞');
    const msPx = (w - 56) / Math.max(1, N - 1) / DT, bar = 50 * msPx;
    ctx.fillStyle = '#cfd8dc'; ctx.fillRect(w - 16 - bar, 6, bar, 2); ctx.fillText('50 ms', w - 16 - bar, 20);
    ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.beginPath(); ctx.moveTo(X(f), 0); ctx.lineTo(X(f), h); ctx.stroke();
  }

  /* ---------- raster + PSTH ---------- */
  function drawRaster(T, f) {
    const { ctx, w, h } = cv.raster; ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.font = MONO;
    if (!T) { ctx.fillStyle = '#8a8f93'; ctx.fillText('等待实验……', 12, 22); return; }
    const N = T.frames.length, X = k => 64 + (k / Math.max(1, N - 1)) * (w - 76);
    const rows = nN + rasterRows.length, top = 8, bottom = h * .74, rh = (bottom - top) / rows;
    // GF rows first
    for (let k = 0; k < nN; k++) {
      const y = top + (k + .5) * rh; if (k === 0) { ctx.fillStyle = '#E0284F'; ctx.fillText('GF', 4, top + nN * rh / 2 + 3); }
      for (let i = 0; i <= Math.min(f, N - 1); i++) if (T.frames[i].spikes[k]) { ctx.fillStyle = '#E0284F'; ctx.fillRect(X(i) - 1.5, y - rh * .4, 3, rh * .8); }
    }
    rasterRows.forEach((c, r) => {
      const y = top + (nN + r + .5) * rh;
      if (r === 0 || rasterRows[r - 1].type !== c.type || rasterRows[r - 1].excit !== c.excit) { ctx.fillStyle = '#646B70'; ctx.fillText(c.excit ? (c.type || '输入') : '抑制', 4, y + 8); ctx.fillStyle = '#ECEDE8'; ctx.fillRect(56, y - rh / 2, w - 68, 1); }
      for (let i = 0; i <= Math.min(f, N - 1); i++) if (T.frames[i].bits[c.i]) { ctx.fillStyle = c.excit ? '#121518' : '#E0284F'; ctx.fillRect(X(i) - 1, y - rh * .35, 2, Math.max(1, rh * .7)); }
    });
    // PSTH: excitatory inputs firing per step
    const exc = cells.filter(c => c.excit), maxc = Math.max(1, exc.length);
    ctx.strokeStyle = '#C9CBC4'; ctx.beginPath(); ctx.moveTo(64, h - 6); ctx.lineTo(w - 12, h - 6); ctx.stroke();
    for (let i = 0; i <= Math.min(f, N - 1); i++) {
      const n = exc.reduce((s, c) => s + T.frames[i].bits[c.i], 0); if (!n) continue;
      const bh = (n / maxc) * (h - bottom - 12); ctx.fillStyle = '#257de0'; ctx.fillRect(X(i) - 1.5, h - 6 - bh, 3, bh);
    }
    ctx.fillStyle = '#646B70'; ctx.fillText('同时放电', 4, h - 8);
    ctx.strokeStyle = 'rgba(18,21,24,.35)'; ctx.beginPath(); ctx.moveTo(X(T.onset), 0); ctx.lineTo(X(T.onset), h); ctx.stroke();
    if (T.takeoff >= 0 && f >= T.takeoff) { ctx.strokeStyle = '#E0284F'; ctx.beginPath(); ctx.moveTo(X(T.takeoff), 0); ctx.lineTo(X(T.takeoff), h); ctx.stroke(); }
  }

  /* ---------- trial log + escape curve ---------- */
  const KEY = 'flyone-rig-log-v1';
  let log = []; try { log = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { log = []; }
  const saveLog = () => { try { localStorage.setItem(KEY, JSON.stringify(log.slice(-2000))); } catch (e) {} };
  const manipLabel = cfg => [cfg.sil.LPLC2 && '沉默 LPLC2', cfg.sil.LC4 && '沉默 LC4', cfg.sil.inh && '沉默抑制', cfg.opto && '光遗传'].filter(Boolean).join(' + ') || '无';
  const stimLabel = s => ({ loom: '逼近', sweep: '平移', none: '无' }[s]);
  function record(T) {
    log.push({ n: log.length + 1, seed: T.cfg.seed, stim: T.cfg.stim, lv: T.cfg.stim === 'loom' ? T.cfg.lv : null, az: T.cfg.az, manip: manipLabel(T.cfg), escaped: T.escaped, latency: T.latency, theta: T.thetaAt, before: T.beforeColl, fp: FP, synthetic });
    saveLog();
  }
  function renderLog() {
    const tb = $('logTable').querySelector('tbody'); const rows = log.slice(-200).reverse();
    tb.innerHTML = rows.map(r => `<tr><td class="num">${r.n}</td><td>${stimLabel(r.stim)}</td><td class="num">${r.lv ?? '—'}</td><td class="num">${r.az}°</td><td>${r.manip}</td><td class="${r.escaped ? 'yes' : ''}">${r.escaped ? '起飞' : '没有'}</td><td class="num">${r.latency != null ? r.latency + ' ms' : '—'}</td><td class="num">${r.theta != null ? r.theta.toFixed(1) + '°' : '—'}</td><td class="num">${r.before != null ? r.before + ' ms' : '—'}</td><td class="mono">${r.fp}</td></tr>`).join('') || '<tr><td colspan="10" style="color:#8a8f93">还没有实验。</td></tr>';
  }
  const SERIES = [['无', '#257de0', '正常'], ['沉默 LPLC2', '#f47230', '沉默 LPLC2'], ['沉默 LC4', '#00b894', '沉默 LC4'], ['沉默抑制', '#f2a600', '沉默抑制']];
  const LVS = [10, 40, 80];
  let points = [];
  function drawCurve() {
    const { ctx, w, h } = cv.curve; ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    const loom = log.filter(r => r.stim === 'loom' && !/光遗传/.test(r.manip));
    const groups = new Map();
    for (const r of loom) { const key = SERIES.some(s => s[0] === r.manip) ? r.manip : '其他组合'; if (!groups.has(key)) groups.set(key, {}); const g = groups.get(key); (g[r.lv] = g[r.lv] || { n: 0, k: 0 }).n++; if (r.escaped) g[r.lv].k++; }
    const L = 48, R = w - 112, T = 14, B = h - 30;
    const X = lv => L + (LVS.indexOf(lv) + .5) * (R - L) / LVS.length, Y = p => B - p * (B - T);
    ctx.font = MONO; ctx.fillStyle = '#646B70';
    for (const p of [0, .5, 1]) { ctx.strokeStyle = p ? '#e7e7e7' : '#c2c2c2'; ctx.beginPath(); ctx.moveTo(L, Y(p)); ctx.lineTo(R, Y(p)); ctx.stroke(); ctx.fillText(`${p * 100}%`, 6, Y(p) + 4); }
    ctx.textAlign = 'center'; LVS.forEach(lv => { ctx.fillText(`${lv} ms`, X(lv), B + 18); }); ctx.textAlign = 'left'; ctx.fillText('l/v →', L - 40, B + 18);
    points = [];
    const legend = [], labels = [];
    [...SERIES.map(s => s[0]), '其他组合'].forEach((key, si) => {
      const g = groups.get(key); if (!g) return;
      const color = si < 4 ? SERIES[si][1] : '#8a8f93', name = si < 4 ? SERIES[si][2] : '其他组合';
      legend.push(`<span><i style="background:${color}"></i>${name}</span>`);
      const pts = LVS.filter(lv => g[lv]).map(lv => ({ lv, p: g[lv].k / g[lv].n, n: g[lv].n, k: g[lv].k }));
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath(); pts.forEach((q, i) => { i ? ctx.lineTo(X(q.lv), Y(q.p)) : ctx.moveTo(X(q.lv), Y(q.p)); }); ctx.stroke();
      pts.forEach(q => { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(X(q.lv), Y(q.p), 6, 0, 7); ctx.fill(); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(X(q.lv), Y(q.p), 4.5, 0, 7); ctx.fill(); points.push({ x: X(q.lv), y: Y(q.p), name, ...q }); });
      const last = pts[pts.length - 1]; if (last) labels.push({ y: Y(last.p) + 4, name });
    });
    labels.sort((a, b) => a.y - b.y); for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 15) labels[i].y = labels[i - 1].y + 15;
    ctx.fillStyle = '#121518'; labels.forEach(l => ctx.fillText(l.name, R + 8, l.y));
    $('legend').innerHTML = legend.join('') || '<span style="color:#8a8f93">做几次逼近实验，曲线会出现在这里。</span>';
  }
  $('curve').addEventListener('mousemove', e => {
    const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const hit = points.find(p => Math.hypot(p.x - x, p.y - y) < 14), tip = $('tip');
    if (!hit) { tip.hidden = true; return; }
    tip.hidden = false; tip.style.left = hit.x + 'px'; tip.style.top = hit.y + 'px';
    tip.textContent = `${hit.name} · l/v ${hit.lv} ms · ${hit.k}/${hit.n} 起飞（${Math.round(hit.p * 100)}%）`;
  });
  $('curve').addEventListener('mouseleave', () => { $('tip').hidden = true; });

  /* ---------- controls ---------- */
  const cfg = () => ({
    stim: $('stimSeg').querySelector('[aria-checked="true"]').dataset.v,
    lv: Number($('lvSeg').querySelector('[aria-checked="true"]').dataset.v),
    az: Number($('az').value),
    sil: { LPLC2: $('silLPLC2').checked, LC4: $('silLC4').checked, inh: $('silInh').checked },
    opto: $('opto').checked
  });
  for (const id of ['stimSeg', 'lvSeg']) $(id).addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    $(id).querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', x === b ? 'true' : 'false'));
    if (id === 'stimSeg') $('lvSet').disabled = b.dataset.v !== 'loom';
  });
  $('az').addEventListener('input', () => { $('azOut').textContent = $('az').value + '°'; });

  let cur = null, f = 0, playing = false, acc = 0, last = 0;
  function describe(T) {
    const el = $('result');
    if (T.escaped) {
      el.classList.add('go');
      el.textContent = T.cfg.stim === 'loom' ? `起飞。刺激后 ${T.latency} ms，黑影张到 ${T.thetaAt.toFixed(1)}°，离碰撞还有 ${T.beforeColl} ms。` : `起飞。刺激后 ${T.latency} ms。${T.cfg.opto ? '没有任何黑影，是红光直接点亮了巨型纤维。' : ''}`;
    } else { el.classList.remove('go'); el.textContent = T.cfg.stim === 'loom' ? '没有起飞。黑影撞上来了。' : T.cfg.stim === 'sweep' ? '没有起飞。路过的东西不算威胁。' : '没有起飞。'; }
  }
  function run() {
    cur = runTrial(cfg()); f = 0; playing = true; fluo.fill(0); fluoGF.fill(0);
    $('result').classList.remove('go'); $('result').textContent = '记录中……';
    $('btnRun').disabled = true;
  }
  function batch() {
    const base = cfg(); base.stim = 'loom'; let k = 0, esc = 0;
    for (const lv of LVS) for (let r = 0; r < 10; r++) {
      const az = (Math.random() < .5 ? -1 : 1) * (30 + Math.round(Math.random() * 18) * 5);
      const T = runTrial({ ...base, lv, az }); record(T); k++; if (T.escaped) esc++;
    }
    renderLog(); drawCurve();
    $('result').classList.remove('go'); $('result').textContent = `批量完成：${k} 次逼近实验（${manipLabel(base)}），${esc} 次起飞。`;
  }
  function frame(ts) {
    const dt = Math.min(60, ts - last || 16); last = ts;
    if (playing && cur) {
      acc += dt;
      const per = matchMedia('(prefers-reduced-motion: reduce)').matches ? 60 : 32;
      while (acc >= per && f < cur.frames.length - 1) { acc -= per; f++; stepFluo(cur.frames[f]); }
      if (f >= cur.frames.length - 1) { playing = false; record(cur); renderLog(); drawCurve(); describe(cur); $('btnRun').disabled = false; }
    } else stepFluo(null);
    drawCam(cur, f); drawImaging(); drawScope(cur, f); drawRaster(cur, f);
    requestAnimationFrame(frame);
  }
  $('imaging').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    let best = null, bd = 1e9;
    for (const g of gfCells) { const d = Math.hypot((g.ix - x) * 1.6, g.iy - y); if (d < bd) { bd = d; best = { gf: true, k: g.k }; } }
    for (const c of cells) if (!c.opto) { const d = Math.hypot((c.ix - x) * 1.6, c.iy - y); if (d < bd) { bd = d; best = { gf: false, i: c.i }; } }
    if (best) { probe = best; $('probeName').textContent = probe.gf ? `巨型纤维 · 加权和 u（不是真实膜电位） · 电极在 ${gfCells[probe.k].side === 'L' ? 'GF 左' : 'GF 右'}` : `巨型纤维 · 加权和 u · 电极在 ${cells[probe.i].type || ''} #${cells[probe.i].short}`; }
  });
  $('btnRun').addEventListener('click', run);
  $('btnBatch').addEventListener('click', batch);
  $('btnClear').addEventListener('click', () => { log = []; saveLog(); renderLog(); drawCurve(); });
  $('btnCsv').addEventListener('click', () => {
    const head = ['trial', 'seed', 'stimulus', 'l_over_v_ms', 'azimuth_deg', 'manipulation', 'takeoff', 'latency_ms', 'theta_at_takeoff_deg', 'ms_before_collision', 'circuit_fingerprint', 'synthetic_data'];
    const rows = log.map(r => [r.n, r.seed ?? '', r.stim, r.lv ?? '', r.az, r.manip, r.escaped ? 1 : 0, r.latency ?? '', r.theta != null ? r.theta.toFixed(2) : '', r.before ?? '', r.fp, r.synthetic ? 1 : 0]);
    const csv = [head].concat(rows).map(r => r.map(v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = 'flyone-trials.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  addEventListener('resize', () => { ['cam', 'imaging', 'scope', 'raster', 'curve'].forEach(fit); drawCurve(); });
  ['cam', 'imaging', 'scope', 'raster', 'curve'].forEach(fit);
  renderLog(); drawCurve(); requestAnimationFrame(frame);
  window.__rig = { runTrial, cfg, C, M };   // for tests
})();
