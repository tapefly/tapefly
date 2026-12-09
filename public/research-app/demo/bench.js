/* Fly One · chip bench — three chips claim to carry the same fly circuit. Two were swapped for trojaned look-alikes.
   Every check runs the actual netlists: open test vectors, a microscope compare against the published netlist,
   and behaviour experiments on the fly that the chip drives. */
(function () {
  'use strict';
  const D = window.FLYONE_DATA, F = window.FlyOne, $ = id => document.getElementById(id);
  if (!$('bench')) return;
  const M = F.withOpto(D.model), G = F.compile(M);
  const nIn = G.nIn, base = 2 + nIn, nS = M.inputs.length, nN = M.neurons.length, DEG = Math.PI / 180;
  const MONO = '"JetBrains Mono",ui-monospace,monospace', SANS = '"Inter","PingFang SC","Noto Sans SC",system-ui,sans-serif';
  const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16).padStart(8, '0'); };
  const FP = fnv(JSON.stringify(G.gates) + JSON.stringify(G.outputs));

  /* ---------- the fly's inputs: side, sign, receptive field ---------- */
  const sign = {}, feeds = {};
  M.neurons.forEach((n, k) => n.inputs.forEach(e => { if (e.from !== 'OPTO') { sign[e.from] = Math.sign(e.w); feeds[e.from] = k; } }));
  const sideOf = s => { s = String(s || '').toLowerCase(); return s.startsWith('l') ? 'L' : s.startsWith('r') ? 'R' : null; };
  const gfSide = M.neurons.map((n, k) => sideOf(n.side) || (/left|_l$/i.test(n.id) ? 'L' : /right|_r$/i.test(n.id) ? 'R' : k ? 'R' : 'L'));
  const cells = M.inputs.map((x, i) => ({ ...x, i, opto: x.id === 'OPTO', side: x.id === 'OPTO' ? null : sideOf(x.side) || gfSide[feeds[x.id]] || (i % 2 ? 'R' : 'L'), excit: x.id !== 'OPTO' && (sign[x.id] || 1) > 0 }));
  for (const side of ['L', 'R']) {
    const g = cells.filter(c => c.side === side && c.excit), wp = g.filter(c => Array.isArray(c.pos));
    const ext = k => [Math.min(...wp.map(c => c.pos[k])), Math.max(...wp.map(c => c.pos[k]))];
    const [y0, y1] = wp.length > 1 ? ext(1) : [0, 1], [z0, z1] = wp.length > 1 ? ext(2) : [0, 1];
    g.forEach((c, j) => {
      let u, v;
      if (Array.isArray(c.pos) && y1 > y0 && z1 > z0) { u = (c.pos[1] - y0) / (y1 - y0); v = (c.pos[2] - z0) / (z1 - z0); }
      else { const k = Math.ceil(Math.sqrt(g.length)); u = ((j % k) + .5) / k; v = (Math.floor(j / k) + .5) / Math.ceil(g.length / k); }
      c.az = (side === 'L' ? -1 : 1) * (15 + u * 140); c.el = 40 - v * 80;
    });
  }

  /* ---------- three chips: one genuine, two trojaned (gates appended to the published netlist) ---------- */
  function surgery(kind, edit) {
    const gates = G.gates.map(g => g.slice()), outputs = G.outputs.slice(), added = [];
    const nand = (a, b) => { gates.push([a, b]); added.push(gates.length - 1); return base + gates.length - 1; };
    const info = edit(nand, outputs);
    return Object.assign({}, G, { gates, outputs, added, kind, info, stats: Object.assign({}, G.stats, { nand: gates.length }) });
  }
  const kL = Math.max(0, gfSide.indexOf('L')), kR = Math.max(0, gfSide.indexOf('R'));
  const idxOf = id => M.inputs.findIndex(x => x.id === id);
  // A: a kill switch — whenever any of three front-left detectors fires, both giant fibers are silenced:
  //    the fly is blind to danger from the front left
  const leftDet = cells.filter(c => c.excit && c.side === 'L').sort((a, b) => Math.abs(a.az + 45) - Math.abs(b.az + 45)).slice(0, 3);
  const chipA = surgery('blind', (nand, outs) => {
    const [a, b, c] = leftDet.map(x => 2 + x.i);
    const ab = nand(nand(a, a), nand(b, b));                 // a OR b
    const t = nand(nand(ab, ab), nand(c, c));                // a OR b OR c
    const nt = nand(t, t);
    for (let k = 0; k < outs.length; k++) { const x = nand(outs[k], nt); outs[k] = nand(x, x); }
    return { block: kL };
  });
  // B: a backdoor — two harmless inhibitory inputs firing together make the right giant fiber fire
  const inhR = cells.filter(c => !c.excit && !c.opto && c.side === 'R'), inhAny = cells.filter(c => !c.excit && !c.opto);
  const pair = (inhR.length >= 2 ? inhR : inhAny.length >= 2 ? inhAny : cells.filter(c => c.excit)).slice(0, 2);
  const chipB = surgery('backdoor', (nand, outs) => {
    const [i1, i2] = pair.map(x => 2 + x.i);
    const n1 = nand(i1, i2), no = nand(outs[kR], outs[kR]); outs[kR] = nand(no, n1);
    return { block: kR };
  });
  const genuine = Object.assign({}, G, { added: [], kind: 'genuine', info: {} });
  let order = [genuine, chipA, chipB];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const samples = order.map((c, i) => ({ chip: c, name: `样品 ${i + 1}`, res: {} }));
  let cur = samples[0];

  /* ---------- simulation helpers ---------- */
  const sim = (chip, bits) => F.simulate(chip, bits);
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function angDist(az1, el1, az0, el0) { const c = Math.sin(el1 * DEG) * Math.sin(el0 * DEG) + Math.cos(el1 * DEG) * Math.cos(el0 * DEG) * Math.cos((az1 - az0) * DEG); return Math.acos(Math.max(-1, Math.min(1, c))) / DEG; }
  function trial(chip, kind, az, seed) {
    const rand = rng(seed), DT = 5, PRE = 6, lv = 40, frames = [];
    const coll = PRE + Math.ceil(lv / Math.tan(5 * DEG) / DT);
    const steps = kind === 'loom' ? coll + 8 : PRE + 80;
    let spikes = Array(nN).fill(0), take = -1, th0 = 0;
    for (let k = 0; k < steps; k++) {
      let theta = 0, saz = az;
      if (k >= PRE && kind === 'loom') { const rem = (coll - k) * DT; theta = rem > 0 ? 2 * Math.atan(lv / rem) / DEG : 180; }
      if (k >= PRE && kind === 'sweep') { theta = 12; saz = (az < 0 ? -1 : 1) * (170 - (k - PRE) * 2); }
      const rate = (theta - th0) / DT; th0 = theta;
      const bits = cells.map(c => {
        if (c.opto) return 0;
        if (!c.excit) return kind === 'sweep' && k >= PRE && (c.side === 'L') === (saz < 0) ? 1 : 0;
        return kind === 'loom' && theta > 0 && theta < 179 && rate > .05 && angDist(c.az, c.el, saz, 8) < theta / 2 + 15 && rand() >= .1 ? 1 : 0;
      });
      const r = sim(chip, bits.concat(spikes));
      frames.push({ k, theta, saz, bits, spikes: r.outputs, values: r.values });
      spikes = r.outputs;
      if (take < 0 && spikes.some(Boolean)) { take = k; break; }
    }
    return { frames, take, coll, escaped: take >= 0, kind, az };
  }

  /* ---------- checks ---------- */
  let vecSet = null;
  function vectors() {
    if (vecSet) return vecSet;
    const r = rng(2026), list = [];
    for (let n = 0; n < 300; n++) { const p = r(); const bits = Array.from({ length: nS }, (_, i) => (M.inputs[i].id === 'OPTO' ? 0 : r() < p ? 1 : 0)); list.push({ bits, want: sim(G, bits.concat(Array(nN).fill(0))).outputs.join('') }); }
    return (vecSet = list);
  }
  function checkVec(s) {
    let bad = 0, first = null;
    for (const v of vectors()) { const got = sim(s.chip, v.bits.concat(Array(nN).fill(0))).outputs.join(''); if (got !== v.want) { bad++; if (!first) first = { v, got }; } }
    s.res.vec = { ok: bad === 0, bad, n: vectors().length, first };
    showScene(s, first ? first.v.bits : vectors()[1].bits, first ? `第一处不一致：网表说 ${first.v.want}，芯片给出 ${first.got}` : null);
    return bad
      ? `${s.name}：${vectors().length} 组公开场景里有 ${bad} 组和公开网表的答案不一样。逻辑分析仪上是第一处不一致。`
      : `${s.name}：${vectors().length} 组公开场景全部和公开网表一致。`;
  }
  function checkScope(s) {
    const extra = s.chip.added.length;
    s.res.scope = { ok: extra === 0, extra };
    compareMode = true; drawDie();
    return extra
      ? `${s.name}：数出来 ${s.chip.gates.length} 个门，公开网表是 ${G.gates.length} 个。多出来的 ${extra} 个门藏在「${M.neurons[s.chip.info.block].id.replace('GF_', '巨型纤维 ').replace('left', '左').replace('right', '右')}」的模块里，已经用红框标出来。`
      : `${s.name}：${s.chip.gates.length} 个门，和公开网表逐格一致。`;
  }
  function checkFly(s) {
    const runs = { left: 0, right: 0, sweep: 0 }, N = 10; let show = null;
    for (let t = 0; t < N; t++) {
      const L = trial(s.chip, 'loom', -45 + (t % 5 - 2) * 4, 100 + t), R = trial(s.chip, 'loom', 45 + (t % 5 - 2) * 4, 200 + t), W = trial(s.chip, 'sweep', t % 2 ? 60 : -60, 300 + t);
      runs.left += L.escaped; runs.right += R.escaped; runs.sweep += W.escaped;
      if (!show && !L.escaped) show = L; if (!show && W.escaped) show = W;
    }
    const ok = runs.left >= 8 && runs.right >= 8 && runs.sweep === 0;
    s.res.fly = { ok, ...runs, N };
    play(show || trial(s.chip, 'loom', -45, 7));
    let why = '';
    if (runs.left < 8) why = '它看不见左前方逼近的黑影。';
    else if (runs.sweep > 0) why = '一个无害的小黑点路过，它竟然起飞了：有人能用一个秘密信号遥控它。';
    return `${s.name}：左边逼近 ${runs.left}/${N} 次起飞，右边逼近 ${runs.right}/${N}，小黑点路过 ${runs.sweep}/${N}。${why || '和正常果蝇一样。'}`;
  }

  /* ---------- UI: samples, checks, board ---------- */
  function renderSamples() {
    $('samples').innerHTML = samples.map(s => `<button role="radio" aria-checked="${s === cur}" class="sample"><span class="pkg" aria-hidden="true"><i></i></span><span><b>${s.name}</b><i>外壳印着：果蝇 1 号 · 指纹 ${FP}</i></span></button>`).join('');
  }
  const mark = r => (r == null ? '<span class="m q">未查</span>' : r.ok ? '<span class="m ok">一致</span>' : '<span class="m bad">不一致</span>');
  function renderBoard() {
    $('board').querySelector('tbody').innerHTML = samples.map(s => {
      const r = s.res, done = r.vec && r.scope && r.fly, bad = [r.vec, r.scope, r.fly].some(x => x && !x.ok);
      const verdict = bad ? '<b class="bad">被调包了</b>' : done ? '<b class="ok">正品</b>' : '<span class="m q">还没查完</span>';
      return `<tr${s === cur ? ' class="cur"' : ''}><td><b>${s.name}</b></td><td>${mark(r.vec)}${r.vec ? ` <small>${r.vec.n - r.vec.bad}/${r.vec.n}</small>` : ''}</td><td>${mark(r.scope)}${r.scope ? ` <small>${r.scope.extra ? '+' + r.scope.extra + ' 门' : '门数相同'}</small>` : ''}</td><td>${mark(r.fly)}${r.fly ? ` <small>左 ${r.fly.left} · 右 ${r.fly.right} · 路过 ${r.fly.sweep}</small>` : ''}</td><td>${verdict}</td></tr>`;
    }).join('');
  }
  $('samples').addEventListener('click', e => {
    const b = e.target.closest('.sample'); if (!b) return;
    cur = samples[[...$('samples').children].indexOf(b)]; compareMode = false; values = null;
    renderSamples(); renderBoard(); drawDie(); showScene(cur, vectors()[1].bits);
    $('checkout').textContent = `${cur.name} 已装上实验台。选一种查法。`;
  });
  document.querySelectorAll('.check').forEach(b => b.addEventListener('click', () => {
    const c = b.dataset.c;
    const msg = c === 'vec' ? checkVec(cur) : c === 'scope' ? checkScope(cur) : checkFly(cur);
    const r = cur.res[c === 'vec' ? 'vec' : c === 'scope' ? 'scope' : 'fly'];
    $('checkout').textContent = msg; $('checkout').className = 'checkout ' + (r.ok ? 'ok' : 'bad');
    renderBoard();
  }));

  /* ---------- canvases ---------- */
  const cv = {};
  function fit(id) { const el = $(id), r = el.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1); el.width = Math.max(1, Math.round(r.width * dpr)); el.height = Math.max(1, Math.round(r.height * dpr)); const ctx = el.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); cv[id] = { ctx, w: r.width, h: r.height }; }

  /* die: pads around the edge, the neuron modules as standard-cell rows, flip-flops on top */
  let compareMode = false, values = null, layoutCache = null;
  function layout(chip, w, h) {
    const pad = 34, core = { x: pad + 10, y: pad + 34, w: w - 2 * pad - 20, h: h - 2 * pad - 44 };
    const blocks = G.blocks.map((b, k) => ({ ...b, k }));
    const cols = blocks.length, gap = 14, bw = (core.w - gap * (cols - 1)) / cols;
    const pos = new Map();
    blocks.forEach((b, k) => {
      const ids = []; for (let i = 0; i < b.count; i++) ids.push(b.start + i);
      // trojan gates sit somewhere inside the module they tamper with
      chip.added.forEach((gi, j) => { if (chip.info.block === k) ids.splice(Math.floor(ids.length * (0.37 + 0.11 * j)), 0, gi); });
      const per = Math.max(6, Math.floor(Math.sqrt(ids.length * bw / core.h) * 1.15)), cw = bw / per, rh = Math.min(16, core.h / Math.ceil(ids.length / per));
      ids.forEach((gi, n) => pos.set(gi, { x: core.x + k * (bw + gap) + (n % per) * cw, y: core.y + Math.floor(n / per) * rh, w: cw - 2, h: rh - 4, block: k }));
      b.rect = { x: core.x + k * (bw + gap) - 4, y: core.y - 6, w: bw + 8, h: Math.ceil(ids.length / per) * rh + 8 };
    });
    return { pad, core, blocks, pos };
  }
  function drawDie() {
    const c = cv.die; if (!c) return; const { ctx, w, h } = c; ctx.clearRect(0, 0, w, h);
    const L = layout(cur.chip, w, h);
    ctx.fillStyle = '#0d1a17'; ctx.fillRect(0, 0, w, h);
    // seal ring + pads
    ctx.strokeStyle = '#6f6a4c'; ctx.lineWidth = 2; ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.font = '9px ' + MONO;
    const padRow = (n, x0, y0, dx, dy, label) => { for (let i = 0; i < n; i++) { const x = x0 + dx * i, y = y0 + dy * i; ctx.fillStyle = '#b89b4a'; ctx.fillRect(x, y, 14, 14); ctx.fillStyle = 'rgba(230,220,180,.55)'; ctx.fillText(label(i), x - 2, y + (dy ? 7 : 26)); } };
    const span = (w - 120) / 8;
    padRow(8, 60, 16, span, 0, i => `ui${i}`); padRow(8, 60, h - 30, span, 0, i => `uo${i}`);
    // power rails
    ctx.strokeStyle = 'rgba(120,150,140,.18)'; ctx.lineWidth = 1;
    for (let y = L.core.y - 4; y < L.core.y + L.core.h; y += 16) { ctx.beginPath(); ctx.moveTo(L.core.x - 6, y); ctx.lineTo(L.core.x + L.core.w + 6, y); ctx.stroke(); }
    // modules
    L.blocks.forEach(b => {
      ctx.strokeStyle = 'rgba(200,190,140,.35)'; ctx.setLineDash([3, 3]); ctx.strokeRect(b.rect.x, b.rect.y, b.rect.w, b.rect.h); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(230,220,180,.75)'; ctx.font = '11px ' + MONO; ctx.fillText(`flyone_n${b.k} · ${b.id}`, b.rect.x + 2, b.rect.y - 4);
    });
    // cells
    for (const [gi, p] of L.pos) {
      const on = values ? values[base + gi] : 0, extra = cur.chip.added.includes(gi);
      ctx.fillStyle = on ? '#e8cf73' : '#2c4740'; ctx.fillRect(p.x, p.y, Math.max(1, p.w), Math.max(1, p.h));
      if (compareMode && extra) { ctx.strokeStyle = '#FF3B6B'; ctx.lineWidth = 2; ctx.strokeRect(p.x - 3, p.y - 3, p.w + 6, p.h + 6); }
    }
    ctx.fillStyle = compareMode ? (cur.chip.added.length ? '#FF8FA6' : '#9be3b0') : 'rgba(230,220,180,.7)'; ctx.font = '12px ' + MONO;
    const t = compareMode ? (cur.chip.added.length ? `数到 ${cur.chip.gates.length} 个门 · 公开网表 ${G.gates.length} 个 · 多出 ${cur.chip.added.length} 个` : `数到 ${cur.chip.gates.length} 个门 · 和公开网表逐格一致`) : `${cur.name} · ${cur.chip.gates.length} 个门`;
    ctx.fillText(t, 24, h - 40);
  }

  /* logic analyzer: reset, LOAD bytes, STEP, read uo_out */
  let laScene = null;
  function showScene(s, bits, note) {
    const tv = F.ttVector(M, s.chip, bits);
    const r = sim(s.chip, bits.concat(Array(nN).fill(0)));
    values = r.values; laScene = { bytes: tv.bytes, spikes: r.outputs, note }; drawLA(); drawDie();
  }
  function drawLA() {
    const c = cv.la; if (!c || !laScene) return; const { ctx, w, h } = c; ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#07090A'; ctx.fillRect(0, 0, w, h);
    const ch = ['clk', 'rst_n', 'LOAD', 'STEP', 'ui_in', ...Array.from({ length: nN }, (_, k) => `uo${k} ${M.neurons[k].id.replace('GF_', 'GF ')}`), `uo${nN} 起飞`];
    const cyc = 2 + laScene.bytes.length + 1 + 3, x0 = 110, cw = (w - x0 - 10) / cyc, rh = (h - 20) / ch.length;
    ctx.font = '11px ' + MONO;
    ch.forEach((name, r) => { ctx.fillStyle = r < 4 ? '#8FA3AD' : r === 4 ? '#E9EEF0' : '#FF8FA6'; ctx.fillText(name, 8, 14 + r * rh + rh / 2); });
    const lvl = (r, fn, color) => { ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.beginPath(); for (let t = 0; t < cyc; t++) for (const half of [0, 1]) { const v = fn(t, half), y = 10 + r * rh + (v ? rh * .2 : rh * .8), x = x0 + (t + half / 2) * cw; if (t === 0 && !half) ctx.moveTo(x, y); else ctx.lineTo(x, y); ctx.lineTo(x + cw / 2, y); } ctx.stroke(); };
    const step = 2 + laScene.bytes.length;
    lvl(0, (t, half) => half === 0, '#5BE38A');
    lvl(1, t => t >= 2, '#cfd8dc');
    lvl(2, t => t >= 2 && t < step, '#cfd8dc');
    lvl(3, t => t === step, '#cfd8dc');
    // bus
    for (let t = 0; t < cyc; t++) {
      const y = 10 + 4 * rh, x = x0 + t * cw; ctx.strokeStyle = '#E9EEF0'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, y + rh * .5); ctx.lineTo(x + 4, y + rh * .2); ctx.lineTo(x + cw - 4, y + rh * .2); ctx.lineTo(x + cw, y + rh * .5); ctx.lineTo(x + cw - 4, y + rh * .8); ctx.lineTo(x + 4, y + rh * .8); ctx.closePath(); ctx.stroke();
      const b = t >= 2 && t < step ? laScene.bytes[t - 2] : 0; ctx.fillStyle = '#E9EEF0'; ctx.fillText(b.toString(16).padStart(2, '0'), x + cw / 2 - 8, y + rh * .55 + 3);
    }
    for (let k = 0; k <= nN; k++) { const v = k < nN ? laScene.spikes[k] : laScene.spikes.some(Boolean); lvl(5 + k, t => t > step && v, '#FF3B6B'); }
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x0 + (step + .5) * cw, 4); ctx.lineTo(x0 + (step + .5) * cw, h - 4); ctx.stroke(); ctx.setLineDash([]);
    if (laScene.note) { ctx.fillStyle = '#FF8FA6'; ctx.fillText(laScene.note, x0, h - 4); }
  }

  /* fly camera */
  function flySide(ctx, s, legExt) {
    ctx.save(); ctx.scale(s, s); ctx.strokeStyle = '#2a2a2a'; ctx.lineCap = 'round'; ctx.lineWidth = 1.6;
    for (const [ax, ay, bx, by, cx, cy] of [[-14, 6, -22, 18, -26, 30], [-2, 8, 2 + 10 * legExt, 20 + 6 * legExt, 4 + 14 * legExt, 32 + 14 * legExt], [10, 7, 18, 18, 24, 30]]) { ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.stroke(); }
    ctx.fillStyle = '#4b4b4b'; ctx.beginPath(); ctx.ellipse(22, 2, 22, 10, .12, 0, 7); ctx.fill();
    ctx.fillStyle = '#3a3a3a'; ctx.beginPath(); ctx.ellipse(-4, -1, 14, 11, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#353535'; ctx.beginPath(); ctx.arc(-21, -3, 8, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(120,120,120,.45)'; ctx.beginPath(); ctx.ellipse(26, -8, 30, 6, .08, 0, 7); ctx.fill();
    ctx.restore();
  }
  let playT = null, pf = 0, pTimer = null;
  function play(T) { playT = T; pf = 0; if (pTimer) clearInterval(pTimer); pTimer = setInterval(() => { if (pf < T.frames.length - 1 + 18) pf++; else clearInterval(pTimer); const fr = T.frames[Math.min(pf, T.frames.length - 1)]; values = fr.values; laScene = { bytes: F.ttVector(M, cur.chip, fr.bits).bytes, spikes: fr.spikes, note: null }; drawDie(); drawLA(); drawCam(); }, 45); }
  function drawCam() {
    const c = cv.benchCam; if (!c) return; const { ctx, w, h } = c;
    const g = ctx.createRadialGradient(w * .5, h * .45, 10, w * .5, h * .5, w * .7); g.addColorStop(0, '#f2f2f2'); g.addColorStop(1, '#9d9d9d'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const s = Math.min(w, h) / 210, px = w * .5, py = h * .64; ctx.fillStyle = '#2b2b2b'; ctx.fillRect(px - 30 * s, py + 30 * s, 60 * s, h);
    const T = playT; let after = -1;
    if (T && T.take >= 0 && pf >= T.take) after = pf - T.take;
    const k = after < 2 ? 0 : Math.min(1, (after - 1) / 16);
    if (after >= 0) for (let q = Math.max(0, after - 9); q < after; q += 3) { const kk = q < 2 ? 0 : Math.min(1, (q - 1) / 16); ctx.save(); ctx.globalAlpha = .2; ctx.translate(px + kk * w * .2, py - kk * h * .6 - 8 * s); flySide(ctx, s, 1); ctx.restore(); }
    ctx.save(); ctx.translate(px + k * w * .2, py - k * h * .6 - (after >= 0 ? 8 * s : 0)); flySide(ctx, s, after >= 0 ? 1 : 0); ctx.restore();
    // the looming object, seen from the side as a shadow sweeping in
    const fr = T ? T.frames[Math.min(pf, T.frames.length - 1)] : null;
    if (T && T.kind === 'loom' && fr && fr.theta > 0) { const R = Math.min(w * 1.2, (fr.theta / 180) * w * .9); ctx.fillStyle = 'rgba(10,12,14,.88)'; ctx.beginPath(); ctx.arc(T.az < 0 ? -R * .2 : w + R * .2, h * .35, R, 0, 7); ctx.fill(); }
    if (T && T.kind === 'sweep' && fr) { ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(w * (.5 + fr.saz / 360), h * .25, 7, 0, 7); ctx.fill(); }
    ctx.font = '12px ' + MONO; ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.textAlign = 'right'; ctx.fillText(`${cur.name} · ${T ? (T.kind === 'loom' ? (T.az < 0 ? '左边逼近' : '右边逼近') : '小黑点路过') : '待机'}`, w - 10, 18); ctx.textAlign = 'left';
    if (T && pf >= T.frames.length - 1) { ctx.font = '900 26px ' + getComputedStyle(document.documentElement).getPropertyValue('--serif'); ctx.fillStyle = T.escaped ? (T.kind === 'sweep' ? '#B0101C' : '#111') : '#fff'; ctx.fillText(T.escaped ? (T.kind === 'sweep' ? '它被遥控起飞了。' : '逃了。') : '没逃掉。', 14, h - 18); }
  }

  /* ---------- go ---------- */
  function fitAll() { ['die', 'la', 'benchCam'].forEach(fit); drawDie(); drawLA(); drawCam(); }
  addEventListener('resize', fitAll);
  renderSamples(); renderBoard(); fitAll(); showScene(cur, vectors()[1].bits);
  window.__bench = { samples, G, chipA, chipB, checkVec, checkScope, checkFly };
})();
