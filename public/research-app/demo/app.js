/* Fly One · the screen is the fly's visual field.
   Click → a shadow looms → visual neurons under its growing edge fire → gate-level circuit → giant fiber → takeoff. */
(function () {
  'use strict';
  const D = window.FLYONE_DATA, F = window.FlyOne, CH = window.FLYONE_CHAIN || {};
  const M = D.model, C = D.circuit, $ = id => document.getElementById(id);
  const nS = M.inputs.length, nN = M.neurons.length;   // includes the red-light line (OPTO), never lit here
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (M.meta && M.meta.synthetic && $('synth')) $('synth').hidden = false;
  if ($('nandCount')) $('nandCount').textContent = (CH.gates || C.stats.nand).toLocaleString();

  /* ---------- inputs → places in the visual field (0..1 across the whole screen) ---------- */
  const sign = {}, feeds = {};
  M.neurons.forEach((n, k) => n.inputs.forEach(e => { sign[e.from] = Math.sign(e.w); feeds[e.from] = k; }));
  const sideOf = s => { s = String(s || '').toLowerCase(); return s.startsWith('l') ? 'L' : s.startsWith('r') ? 'R' : null; };
  const inputs = M.inputs.map((x, i) => ({ ...x, i, side: sideOf(x.side) || sideOf((M.neurons[feeds[x.id]] || {}).side) || (i % 2 ? 'R' : 'L'), excit: (sign[x.id] || 1) > 0 }));
  for (const side of ['L', 'R']) {
    const g = inputs.filter(x => x.side === side && x.excit && x.id !== 'OPTO'), wp = g.filter(x => Array.isArray(x.pos));
    const ext = k => [Math.min(...wp.map(x => x.pos[k])), Math.max(...wp.map(x => x.pos[k]))];
    const [y0, y1] = wp.length > 1 ? ext(1) : [0, 1], [z0, z1] = wp.length > 1 ? ext(2) : [0, 1];
    g.forEach((x, j) => {
      let u, v;
      if (Array.isArray(x.pos) && y1 > y0 && z1 > z0) { u = (x.pos[1] - y0) / (y1 - y0); v = (x.pos[2] - z0) / (z1 - z0); }
      else { const c = Math.ceil(Math.sqrt(g.length)); u = ((j % c) + .5) / c; v = (Math.floor(j / c) + .5) / Math.ceil(g.length / c); }
      x.fx = side === 'L' ? 0.06 + u * 0.38 : 0.56 + (1 - u) * 0.38;
      x.fy = 0.18 + v * 0.66;
    });
  }

  /* ---------- canvases ---------- */
  const cv = {};
  function fit(id) {
    const el = $(id), r = el.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    el.width = Math.max(1, Math.round(r.width * dpr)); el.height = Math.max(1, Math.round(r.height * dpr));
    const ctx = el.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cv[id] = { el, ctx, w: r.width, h: r.height };
  }
  const fitAll = () => { ['sky', 'path', 'chip', 'synCanvas', 'coneCanvas'].filter(id => $(id)).forEach(fit); };
  const MONO = '"JetBrains Mono",ui-monospace,monospace', SANS = '"Inter","PingFang SC","Noto Sans SC",system-ui,sans-serif';

  /* ---------- simulation ---------- */
  const STEP = reduced ? 200 : 110;
  let stim = null, step = 0, spikes = Array(nN).fill(0), active = Array(nS).fill(0), values = null;
  let fired = -1, flight = 0, peak = 0, timer = null, verdictT = 0;

  function sense() {
    const a = Array(nS).fill(0);
    if (!stim) return a;
    const { w, h } = cv.sky, diag = Math.hypot(w, h);
    for (const x of inputs) {
      if (x.id === 'OPTO') continue;
      if (x.excit) {
        const d = Math.hypot((x.fx - stim.x) * w, (x.fy - stim.y) * h);
        a[x.i] = d < stim.r * diag + 14 && stim.dr > 0.0008 ? 1 : 0;      // a growing edge over its patch
      } else a[x.i] = stim.kind === 'sweep' && (x.side === 'L') === (stim.x < 0.5) ? 1 : 0;   // simplified: sideways motion
    }
    return a;
  }
  function tick() {
    if (stim) {
      stim.t++; const r0 = stim.r;
      if (stim.kind === 'loom') stim.r = Math.min(0.75, 0.008 / Math.max(0.03, 1 - stim.t / 24));
      else { stim.x += stim.vx; if (stim.x < -0.08 || stim.x > 1.08) stim.done = true; }
      stim.dr = stim.r - r0;
    }
    active = sense();
    const res = F.simulate(C, active.concat(spikes));
    values = res.values; spikes = res.outputs; step++;
    peak = Math.max(peak, active.filter((v, i) => v && inputs[i].excit).length);
    if (spikes.some(Boolean) && fired < 0) { fired = step; flight = 0; verdict(); }
    if (stim && (stim.done || (stim.kind === 'loom' && stim.t > 30))) { stim = null; if (fired < 0) verdict(); }
    meter(); drawPath(); drawChip();
    if (!stim && fired < 0) stop();
  }
  function start(kind, x, y) {
    stop(); step = 0; spikes = Array(nN).fill(0); fired = -1; flight = 0; peak = 0; values = null;
    $('verdict').classList.remove('show');
    stim = kind === 'loom' ? { kind, x, y, r: 0.008, dr: 0, t: 0 } : { kind, x: x < .5 ? -0.05 : 1.05, y, r: 0.022, dr: 0, vx: x < .5 ? 0.022 : -0.022, t: 0 };
    timer = setInterval(tick, STEP); tick();
  }
  function stop() { if (timer) clearInterval(timer); timer = null; }
  function verdict() {
    const v = $('verdict');
    if (fired >= 0) v.innerHTML = `逃。<small>第 ${fired} 步 · 巨型纤维放电 · ${(CH.gates || C.stats.nand).toLocaleString()} 个 NAND 门做的决定</small>`;
    else if (stim === null && peak > 0) v.innerHTML = `不理。<small>最多 ${peak} 个视觉神经元同时放电，没过阈值</small>`;
    else return;
    v.classList.add('show'); clearTimeout(verdictT); verdictT = setTimeout(() => v.classList.remove('show'), 2600);
  }
  function meter() {
    $('mStep').textContent = `第 ${step} 步`;
    $('mActive').textContent = `${active.filter((v, i) => v && inputs[i].excit).length} 个视觉神经元在放电`;
  }

  /* ---------- the fly (top-down, head up) ---------- */
  function drawFly(ctx, x, y, s, t, fly) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.strokeStyle = '#1B140C'; ctx.lineCap = 'round';
    // legs
    const legs = [[-6, -6, -22, -20, -30, -36], [-8, 2, -30, 4, -42, 12], [-7, 10, -22, 26, -28, 42]];   // left side
    ctx.lineWidth = 1.5;
    const ext = fly ? 1.3 : 1;
    for (const sgn of [-1, 1]) for (const [ax, ay, bx, by, cx2, cy2] of legs) {
      ctx.beginPath(); ctx.moveTo(-sgn * ax, ay); ctx.lineTo(-sgn * bx * ext, by * ext); ctx.lineTo(-sgn * cx2 * ext, cy2 * ext); ctx.stroke();
    }
    // wings
    const flap = fly ? Math.sin(t * 1.9) : 0;
    for (const sgn of [-1, 1]) {
      ctx.save(); ctx.translate(sgn * 4, 2);
      ctx.rotate(sgn * (fly ? 1.05 + 0.5 * flap : 0.26));
      ctx.beginPath(); ctx.ellipse(0, 34, 13, 36, 0, 0, Math.PI * 2);
      ctx.fillStyle = fly ? 'rgba(215,228,236,.28)' : 'rgba(210,224,232,.55)'; ctx.fill();
      ctx.strokeStyle = 'rgba(70,90,105,.55)'; ctx.lineWidth = 0.9; ctx.stroke();
      ctx.beginPath(); for (const vx of [-6, -1, 4]) { ctx.moveTo(vx * .4, 2); ctx.quadraticCurveTo(vx, 30, vx * 1.3, 66); } ctx.stroke();
      ctx.restore();
    }
    // abdomen with bands
    ctx.beginPath(); ctx.ellipse(0, 30, 13, 22, 0, 0, Math.PI * 2); ctx.fillStyle = '#C59A5E'; ctx.fill();
    ctx.save(); ctx.clip(); ctx.fillStyle = '#4A3420'; for (let k = 0; k < 4; k++) ctx.fillRect(-14, 18 + k * 8, 28, 3.6); ctx.restore();
    // thorax + bristles
    ctx.beginPath(); ctx.ellipse(0, 2, 12, 13, 0, 0, Math.PI * 2); ctx.fillStyle = '#A97C45'; ctx.fill();
    ctx.strokeStyle = '#2A1D10'; ctx.lineWidth = 1;
    for (const [bx, by] of [[-5, -6], [5, -6], [-7, 4], [7, 4], [-3, 10], [3, 10]]) { ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx * 1.25, by + 5); ctx.stroke(); }
    // head + compound eyes
    ctx.beginPath(); ctx.ellipse(0, -15, 10, 8, 0, 0, Math.PI * 2); ctx.fillStyle = '#9C7340'; ctx.fill();
    for (const sgn of [-1, 1]) {
      ctx.save(); ctx.beginPath(); ctx.ellipse(sgn * 8, -16, 6.5, 8, sgn * .3, 0, Math.PI * 2); ctx.fillStyle = '#B7202A'; ctx.fill(); ctx.clip();
      ctx.fillStyle = 'rgba(255,190,190,.35)'; for (let i = -8; i <= 8; i += 2.2) for (let j = -9; j <= 9; j += 2.2) { ctx.beginPath(); ctx.arc(sgn * 8 + i + (j % 4.4 ? 1.1 : 0), -16 + j, .55, 0, 7); ctx.fill(); }
      ctx.restore();
    }
    // antennae
    ctx.strokeStyle = '#3A2A16'; ctx.lineWidth = 1.2;
    for (const sgn of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sgn * 2, -22); ctx.lineTo(sgn * 4, -27); ctx.quadraticCurveTo(sgn * 9, -31, sgn * 6, -34); ctx.stroke(); }
    ctx.restore();
  }

  /* ---------- world frame ---------- */
  let last = 0, phase = 0;
  function frame(ts) {
    const dt = Math.min(50, ts - last || 16); last = ts; phase += dt / 16;
    const { ctx, w, h } = cv.sky, diag = Math.hypot(w, h);
    ctx.clearRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#EEF3F4'); g.addColorStop(1, '#D9E1E3'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // the shadow
    if (stim) {
      const R = Math.max(3, stim.r * diag), sx = stim.x * w, sy = stim.y * h;
      const sg = ctx.createRadialGradient(sx, sy, R * .93, sx, sy, R * 1.02); sg.addColorStop(0, 'rgba(12,15,18,.97)'); sg.addColorStop(1, 'rgba(12,15,18,0)');
      ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, R * 1.05, 0, 7); ctx.fill();
    }
    // receptive-field patches: faint until the shadow's edge grows over them
    for (const x of inputs) {
      if (!x.excit || x.id === 'OPTO') continue;
      const px = x.fx * w, py = x.fy * h, on = active[x.i];
      if (on) { const rg = ctx.createRadialGradient(px, py, 0, px, py, 26); rg.addColorStop(0, 'rgba(120,175,255,.95)'); rg.addColorStop(1, 'rgba(59,123,255,0)'); ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(px, py, 26, 0, 7); ctx.fill(); }
      ctx.fillStyle = on ? '#fff' : 'rgba(59,123,255,.32)'; ctx.beginPath(); ctx.arc(px, py, on ? 3.6 : 2.6, 0, 7); ctx.fill();
    }
    // the fly
    const s = Math.min(w, h) / 330, fx = w * (w > 760 ? 0.66 : 0.56), fy = h * 0.6;
    if (fired >= 0) {
      flight += dt / 16;
      const k = Math.min(1, flight / 46), ease = k * k;
      if (flight < 6) { ctx.strokeStyle = '#FF3B6B'; ctx.lineWidth = 4 * s; ctx.beginPath(); ctx.moveTo(fx, fy - 18 * s); ctx.lineTo(fx, fy + 6 * s); ctx.stroke(); }   // the giant fiber fires
      const x = fx + ease * w * 0.28, y = fy - ease * h * 0.85, sc = s * (1 + ease * 1.6);
      if (!reduced) for (let m = 1; m <= 3; m++) { ctx.globalAlpha = 0.12 / m; drawFly(ctx, x - m * 10 * ease, y + m * 22 * ease, sc, phase, true); }
      ctx.globalAlpha = 1; drawFly(ctx, x, y, sc, phase, true);
      if (flight > 90) { fired = -2; flight = 0; }            // land back
    } else {
      const back = fired === -2 ? Math.min(1, (flight += dt / 16) / 30) : 1;
      if (fired === -2 && back >= 1) fired = -1;
      ctx.globalAlpha = back; drawFly(ctx, fx, fy, s, phase, false); ctx.globalAlpha = 1;
    }
    requestAnimationFrame(frame);
  }

  /* ---------- the decision panel ---------- */
  function drawPath() {
    if (!cv.path) return;
    const { ctx, w, h } = cv.path; ctx.clearRect(0, 0, w, h);
    const L = inputs.filter(x => x.side === 'L' && x.id !== 'OPTO'), Rr = inputs.filter(x => x.side === 'R' && x.id !== 'OPTO');
    const place = (list, y0, y1) => list.forEach((x, j) => { x.px = w * 0.04 + (j % 3) * 10; x.py = y0 + (y1 - y0) * (list.length > 1 ? j / (list.length - 1) : .5); });
    place(L, 20, h / 2 - 14); place(Rr, h / 2 + 14, h - 20);
    const gf = M.neurons.map((n, k) => ({ x: w * 0.78, y: h * (nN === 1 ? .5 : .24 + .52 * k / (nN - 1)) }));
    const byId = Object.fromEntries(inputs.map(x => [x.id, x]));
    M.neurons.forEach((n, k) => n.inputs.forEach(e => {
      const x = byId[e.from]; if (!x) return; const on = active[x.i];
      ctx.strokeStyle = e.w < 0 ? (on ? '#FF3B6B' : 'rgba(255,59,107,.22)') : (on ? 'rgba(140,185,255,.95)' : 'rgba(150,170,185,.16)');
      ctx.lineWidth = .7 + Math.abs(e.w) * .5; ctx.setLineDash(e.w < 0 ? [5, 5] : []);
      ctx.beginPath(); ctx.moveTo(x.px, x.py); ctx.bezierCurveTo(w * .42, x.py, w * .52, gf[k].y, gf[k].x, gf[k].y); ctx.stroke();
    }));
    ctx.setLineDash([]);
    for (const x of inputs) { if (x.px == null) continue; ctx.fillStyle = active[x.i] ? (x.excit ? '#9FC3FF' : '#FF3B6B') : '#2C373F'; ctx.beginPath(); ctx.arc(x.px, x.py, 3.6, 0, 7); ctx.fill(); }
    ctx.font = '13px ' + getComputedStyle(document.documentElement).getPropertyValue('--sans');
    M.neurons.forEach((n, k) => {
      const p = gf[k], on = spikes[k];
      if (on) { const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 60); rg.addColorStop(0, 'rgba(255,59,107,.55)'); rg.addColorStop(1, 'rgba(255,59,107,0)'); ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(p.x, p.y, 60, 0, 7); ctx.fill(); }
      ctx.fillStyle = on ? '#FF3B6B' : '#0E1216'; ctx.strokeStyle = on ? '#FF3B6B' : '#E9EEF0'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 18, 0, 7); ctx.fill(); ctx.stroke();
      const label = /left|_l$/i.test(n.id) ? '左' : /right|_r$/i.test(n.id) ? '右' : String(k + 1);
      ctx.fillStyle = '#E9EEF0'; ctx.fillText(`巨型纤维 · ${label}`, p.x + 28, p.y - 3);
      ctx.fillStyle = '#7F8B92'; ctx.fillText(`阈值 ${n.theta} · ${n.inputs.length} 个输入`, p.x + 28, p.y + 15);
    });
    ctx.fillStyle = '#7F8B92'; ctx.fillText('左眼', w * .04, 12); ctx.fillText('右眼', w * .04, h / 2 + 8);
  }
  function drawChip() {
    if (!cv.chip) return;
    const { ctx, w, h } = cv.chip; ctx.clearRect(0, 0, w, h);
    const n = C.gates.length, base = 2 + C.nIn;
    let cell = Math.max(2, Math.floor(Math.sqrt((w * h) / n)));
    while (cell > 2 && Math.ceil(n / Math.floor(w / (cell + 2))) * (cell + 2) > h) cell--;
    const cols = Math.max(1, Math.floor(w / (cell + 2))), outs = new Set(C.outputs.map(o => o - base));
    let ones = 0;
    for (let i = 0; i < n; i++) {
      const x = (i % cols) * (cell + 2), y = Math.floor(i / cols) * (cell + 2), on = values ? values[base + i] : 0;
      ones += on;
      ctx.fillStyle = outs.has(i) ? (on ? '#FF3B6B' : '#5A1F2E') : on ? '#DDE7EC' : '#1A2229';
      ctx.fillRect(x, y, cell, cell);
    }
    $('chipNote').textContent = `${n.toLocaleString()} 个两输入 NAND 门 · 逻辑深度 ${C.stats.depth} · 这一步 ${values ? ones.toLocaleString() : '—'} 个输出 1 · 红色是巨型纤维的输出`;
  }

  /* ---------- live heartbeat: real X Layer blocks when online ---------- */
  let lastBlock = 0;
  async function beat() {
    try {
      const r = await fetch(CH.rpc || 'https://rpc.xlayer.tech', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }) });
      const n = parseInt((await r.json()).result, 16);
      if (n && n !== lastBlock) { lastBlock = n; $('blockNo').textContent = 'X Layer #' + n.toLocaleString('en-US'); const b = $('beat'); b.classList.remove('pulse'); void b.offsetWidth; b.classList.add('pulse'); }
    } catch (e) { $('blockNo').textContent = 'X Layer · 离线'; return; }
    setTimeout(beat, 1000);
  }

  /* ---------- trace one neuron through every layer ---------- */
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const short = x => (x.root_id ? '#' + String(x.root_id).slice(-4) : x.id);
  const gfName = n => /left|_l$/i.test(n.id) ? 'GF 左' : /right|_r$/i.test(n.id) ? 'GF 右' : n.id;
  const traceList = inputs.filter(x => x.id !== 'OPTO').sort((a, b) => (a.excit === b.excit ? String(a.type).localeCompare(String(b.type)) || a.side.localeCompare(b.side) : a.excit ? -1 : 1));
  let sel = traceList[0], auto = true;
  const base = 2 + C.nIn;
  function cone(i) { const m = new Uint8Array(base + C.gates.length); m[2 + i] = 1; C.gates.forEach(([x, y], g) => { if (m[x] || m[y]) m[base + g] = 1; }); return m; }
  function renderChips() {
    $('chips').innerHTML = traceList.map(x => `<button class="chip${x.excit ? '' : ' inh'}" role="option" aria-selected="${x === sel}" data-i="${x.i}">${esc((x.excit ? x.type || '输入' : '抑制') + ' ' + short(x))}</button>`).join('');
  }
  function drawSyn() {
    const c = cv.synCanvas; if (!c) return; const { ctx, w, h } = c; ctx.clearRect(0, 0, w, h);
    const L = traceList, gx = w * .78;
    L.forEach((x, j) => { x.sx = w * .06 + (j % 2) * 12; x.sy = 14 + (h - 28) * (L.length > 1 ? j / (L.length - 1) : .5); });
    const gp = M.neurons.map((n, k) => ({ x: gx, y: h * (nN === 1 ? .5 : .3 + .4 * k / (nN - 1)) }));
    const byId = Object.fromEntries(L.map(x => [x.id, x]));
    const pass = hot => M.neurons.forEach((n, k) => n.inputs.forEach(e => {
      const x = byId[e.from]; if (!x || (x === sel) !== hot) return;
      ctx.strokeStyle = hot ? (e.w < 0 ? '#E0284F' : '#E0284F') : 'rgba(110,125,135,.18)'; ctx.lineWidth = hot ? 1 + Math.abs(e.w) * .7 : .6 + Math.abs(e.w) * .3;
      ctx.setLineDash(e.w < 0 ? [5, 4] : []); ctx.beginPath(); ctx.moveTo(x.sx, x.sy); ctx.bezierCurveTo(w * .42, x.sy, w * .55, gp[k].y, gp[k].x, gp[k].y); ctx.stroke();
      if (hot) { ctx.setLineDash([]); ctx.fillStyle = '#B0101C'; ctx.font = '600 12px ' + MONO; ctx.fillText((e.w > 0 ? '+' : '') + e.w + (e.syn ? ` · ${e.syn} 突触` : ''), w * .5, (x.sy + gp[k].y) / 2 - 6); }
    }));
    pass(false); pass(true); ctx.setLineDash([]);
    for (const x of L) { ctx.fillStyle = x === sel ? '#E0284F' : x.excit ? '#9AA6AD' : '#E9A0B0'; ctx.beginPath(); ctx.arc(x.sx, x.sy, x === sel ? 5 : 3, 0, 7); ctx.fill(); }
    ctx.font = '13px ' + SANS;
    M.neurons.forEach((n, k) => { ctx.fillStyle = '#121518'; ctx.beginPath(); ctx.arc(gp[k].x, gp[k].y, 13, 0, 7); ctx.fill(); ctx.fillText(gfName(n), gp[k].x + 20, gp[k].y + 5); });
    ctx.font = '600 12px ' + MONO; const lab = `${sel.type || ''} ${short(sel)}`, tw = ctx.measureText(lab).width;
    ctx.fillStyle = '#fff'; ctx.fillRect(sel.sx + 10, sel.sy - 9, tw + 8, 17); ctx.fillStyle = '#B0101C'; ctx.fillText(lab, sel.sx + 14, sel.sy + 4);
  }
  function renderEq() {
    $('eq').innerHTML = M.neurons.map(n => {
      const terms = n.inputs.filter(e => e.from !== 'OPTO').map(e => {
        const x = inputs.find(y => y.id === e.from) || {}, label = `${e.w < 0 ? '−' : '+'}${Math.abs(e.w)}·${x.excit === false ? '抑制' : (x.type || '')}${short(x)}`;
        return x === sel ? `<mark class="t">${esc(label)}</mark>` : `<span class="t dim">${esc(label)}</span>`;
      });
      return `<div class="row"><b>${gfName(n)} 放电，当</b>${terms.join(' ')} <span class="th">≥ ${n.theta}</span></div>`;
    }).join('');
  }
  function renderNet() {
    const node = 2 + sel.i, lines = [];
    (C.blocks || []).forEach((b, k) => {
      const hit = [];
      for (let j = 0; j < b.count; j++) { const [p, q] = C.gates[b.start + j]; if (p === node || q === node) hit.push(j); }
      if (!hit.length) return;
      const ref = z => (z === 0 ? "1'b0" : z === 1 ? "1'b1" : z < base ? `x[${z - 2}]` : `g[${z - base - b.start}]`);
      lines.push(`<span>// module flyone_n${k}  (${esc(gfName(M.neurons[k]))})</span>`);
      hit.slice(0, 4).forEach(j => { const [p, q] = C.gates[b.start + j]; lines.push(`assign g[${j}] = ~(${[p, q].map(z => z === node ? `<span class="hl">${ref(z)}</span>` : ref(z)).join(' & ')});`); });
      if (hit.length > 4) lines.push(`<span>// … 还有 ${hit.length - 4} 行</span>`);
    });
    $('netPre').innerHTML = lines.join('\n') || '// 这个神经元没有接到任何巨型纤维';
    const direct = C.gates.filter(([p, q]) => p === node || q === node).length;
    $('capNet').innerHTML = `flyone_step.v · 它是输入 <b>x[${sel.i}]</b>，在网表里被 <b>${direct}</b> 个门直接读取：`;
  }
  function drawCone() {
    const c = cv.coneCanvas; if (!c) return; const { ctx, w, h } = c; ctx.clearRect(0, 0, w, h);
    const m = cone(sel.i), n = C.gates.length; let cell = Math.max(2, Math.floor(Math.sqrt((w * h) / n)));
    while (cell > 2 && Math.ceil(n / Math.floor(w / (cell + 2))) * (cell + 2) > h) cell--;
    const cols = Math.max(1, Math.floor(w / (cell + 2))), outs = new Set(C.outputs.map(o => o - base)); let k = 0;
    for (let i = 0; i < n; i++) { const on = m[base + i]; k += on; ctx.fillStyle = on ? (outs.has(i) ? '#FF3B6B' : '#F07D95') : '#1F2A31'; ctx.fillRect((i % cols) * (cell + 2), Math.floor(i / cols) * (cell + 2), cell, cell); }
    const reach = M.neurons.filter((nn, j) => m[C.outputs[j]]).map(gfName);
    $('capGate').innerHTML = `受它影响的门：<b>${k}</b> / ${n}（红色），一路传到 <b>${reach.join('、') || '—'}</b> 的输出。`;
  }
  function select(x) { sel = x; renderChips(); drawSyn(); renderEq(); renderNet(); drawCone();
    const e = M.neurons.map(nn => nn.inputs.find(q => q.from === x.id)).find(Boolean);
    $('capSyn').innerHTML = `FlyWire · <b>${esc(x.type || '')} ${esc(short(x))}</b>${x.root_id ? `（root id ${esc(x.root_id)}）` : ''}${e && e.syn ? ` 给巨型纤维 <mark>${e.syn}</mark> 个突触` : ''}${x.excit ? '' : '，抑制性'}。`; }
  $('chips').addEventListener('click', ev => { const b = ev.target.closest('.chip'); if (!b) return; auto = false; select(inputs[+b.dataset.i]); });
  setInterval(() => { if (!auto) return; const i = traceList.indexOf(sel); select(traceList[(i + 1) % traceList.length]); }, 2800);
  if ($('netGates')) $('netGates').textContent = C.stats.nand.toLocaleString();
  if (CH.processor && CH.circuit) $('chainLine').innerHTML = `已在 X Layer 流片为 <b>Circuit #${CH.circuit}</b>：处理器 <b>${CH.processor}</b>。2,048 个抽样答案和链上保存的字节均已核对一致。`;

  /* ---------- input ---------- */
  $('world').addEventListener('click', e => {
    if (e.target.closest('button')) return;
    const r = $('world').getBoundingClientRect(); start('loom', (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  });
  $('btnLoom').addEventListener('click', () => start('loom', Math.random() < .5 ? .2 + Math.random() * .2 : .6 + Math.random() * .2, .3 + Math.random() * .35));
  $('btnSweep').addEventListener('click', () => start('sweep', Math.random() < .5 ? .2 : .8, .3 + Math.random() * .4));
  addEventListener('resize', () => { fitAll(); drawPath(); drawChip(); drawSyn(); drawCone(); });
  fitAll(); meter(); drawPath(); drawChip(); select(sel); requestAnimationFrame(frame); beat();
})();
