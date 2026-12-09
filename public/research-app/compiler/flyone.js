/* Fly One · 果蝇 1 号 — connectome → threshold neurons → NAND-only circuit.
 *
 * Model (one step = one block):
 *   Each computed neuron fires at step t+1 if   Σ w_j · s_j(t)  ≥  θ
 *   where s_j are 0/1 inputs (sensory neurons driven by the stimulus, or other neurons' last state),
 *   w_j are small integers quantised from FlyWire synapse counts, negative for inhibitory inputs.
 *
 * Circuit: only 2-input NAND gates (TapeOut's atom). Inhibitory terms are rewritten as
 *   −w·s = w·(¬s) − w, so every term is positive and the test becomes   T ≥ K  (K constant).
 *   T + (2^B − K) is summed with full/half adders (column compression); its bit B is the spike.
 *   Constants fold away at build time, and identical gates are shared (structural hashing).
 *
 * Works in Node (require) and the browser (window.FlyOne).
 */
(function (root) {
  'use strict';

  /* ---------------- netlist builder ---------------- */
  // node 0 = constant 0, node 1 = constant 1, nodes 2..2+nIn-1 = inputs, then gates in topological order.
  function Builder(nIn) {
    this.nIn = nIn;
    this.gates = [];            // [a, b] → node id = 2 + nIn + index
    this.cache = new Map();
    this.notOf = new Map();     // gate node → the node it inverts (for NOT(NOT x) = x)
  }
  Builder.prototype.input = function (i) { return 2 + i; };
  Builder.prototype.nand = function (a, b) {
    if (a === 0 || b === 0) return 1;
    if (a === 1) return this.not(b);
    if (b === 1) return this.not(a);
    if (a === b) return this.not(a);
    if (this.notOf.get(a) === b || this.notOf.get(b) === a) return 1;   // NAND(x, ¬x) = 1
    return this._gate(a, b);
  };
  Builder.prototype._gate = function (a, b) {
    const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * 1048576 + hi;
    const hit = this.cache.get(key); if (hit !== undefined) return hit;
    this.gates.push([lo, hi]);
    const id = 2 + this.nIn + this.gates.length - 1;
    this.cache.set(key, id);
    if (lo === hi) this.notOf.set(id, lo);
    return id;
  };
  Builder.prototype.not = function (a) {
    if (a === 0) return 1;
    if (a === 1) return 0;
    const inv = this.notOf.get(a); if (inv !== undefined) return inv;
    return this._gate(a, a);
  };
  Builder.prototype.and = function (a, b) { return this.not(this.nand(a, b)); };
  Builder.prototype.or = function (a, b) { return this.nand(this.not(a), this.not(b)); };
  Builder.prototype.xor = function (a, b) {
    if (a === 0) return b; if (b === 0) return a;
    if (a === 1) return this.not(b); if (b === 1) return this.not(a);
    if (a === b) return 0;
    const t = this.nand(a, b);
    return this.nand(this.nand(a, t), this.nand(b, t));
  };
  Builder.prototype.halfAdd = function (a, b) { return [this.xor(a, b), this.and(a, b)]; };
  Builder.prototype.fullAdd = function (a, b, c) {
    const x = this.xor(a, b);
    return [this.xor(x, c), this.nand(this.nand(a, b), this.nand(c, x))];
  };

  /* Sum a bag of weighted bits: terms = [{ node, w }] (w ≥ 1 integer) plus a constant.
     Returns the bits of the total, LSB first, width = `width`. */
  function sumBits(B, terms, constant, width) {
    const cols = Array.from({ length: width + 1 }, () => []);
    for (const t of terms) for (let k = 0; k <= width; k++) if ((t.w >> k) & 1) cols[k].push(t.node);
    for (let k = 0; k <= width; k++) if ((constant >> k) & 1) cols[k].push(1);
    for (let k = 0; k <= width; k++) {
      const c = cols[k];
      // constants first: two 1s in a column are a 1 in the next column
      let ones = 0; for (let i = c.length - 1; i >= 0; i--) if (c[i] === 1) { ones++; c.splice(i, 1); } else if (c[i] === 0) c.splice(i, 1);
      if (ones >> 1 && k < width) for (let r = 0; r < ones >> 1; r++) cols[k + 1].push(1);
      if (ones & 1) c.push(1);
      while (c.length >= 3) { const [s, cy] = B.fullAdd(c.shift(), c.shift(), c.shift()); c.push(s); if (k < width) cols[k + 1].push(cy); }
      if (c.length === 2) { const [s, cy] = B.halfAdd(c.shift(), c.shift()); c.push(s); if (k < width) cols[k + 1].push(cy); }
    }
    return cols.map(c => (c.length ? c[0] : 0));
  }

  /* One threshold neuron: inputs = [{ node, w }] with integer w (negative = inhibitory). Returns the spike node. */
  function thresholdNeuron(B, inputs, theta) {
    const terms = [];
    let negSum = 0, total = 0;
    for (const { node, w } of inputs) {
      if (!w) continue;
      if (w > 0) terms.push({ node, w });
      else { terms.push({ node: B.not(node), w: -w }); negSum += -w; }
      total += Math.abs(w);
    }
    const K = theta + negSum;                 // fire ⇔ T ≥ K, with 0 ≤ T ≤ total
    if (K <= 0) return 1;
    if (K > total) return 0;
    let width = 1; while ((1 << width) <= Math.max(total, K)) width++;
    const bits = sumBits(B, terms, (1 << width) - K, width);
    return bits[width];
  }

  /* ---------------- model → circuit ---------------- */
  // model: { inputs: [{id}], neurons: [{id, theta, inputs: [{from, w}]}], outputs?: [id] }
  // Circuit inputs: sensory bits first, then the previous state of every neuron (so layers and loops work).
  // Circuit outputs: the next state of every neuron, in model order.
  // Each neuron is built as its own block (independently testable, as open-hardware practice asks),
  // then the blocks are laid end to end into one flat NAND list. The flat list is what goes on chain;
  // the blocks are what the silicon Verilog shows. Same gates either way.
  function compile(model) {
    const inIds = model.inputs.map(i => i.id), nIds = model.neurons.map(n => n.id);
    const names = inIds.concat(nIds.map(id => id + '@t'));
    const index = new Map(names.map((n, i) => [n, i]));
    const nIn = names.length, base = 2 + nIn;
    const gates = [], outs = [], blocks = [];
    for (const n of model.neurons) {
      const B = new Builder(nIn);
      const ins = n.inputs.map(e => {
        const i = index.has(e.from) ? index.get(e.from) : index.get(e.from + '@t');
        if (i === undefined) throw new Error(`unknown input ${e.from} of ${n.id}`);
        return { node: B.input(i), w: e.w };
      });
      const o = thresholdNeuron(B, ins, n.theta), start = gates.length;
      const map = x => (x >= base ? x + start : x);
      for (const [a, b] of B.gates) gates.push([map(a), map(b)]);
      outs.push(map(o));
      blocks.push({ id: n.id, start, count: B.gates.length, out: map(o) });
    }
    const depth = levels({ nIn, gates }, outs);
    return { version: 2, nIn, inputNames: names, outputNames: nIds.slice(), gates, outputs: outs, blocks,
      stats: { nand: gates.length, inputs: nIn, outputs: outs.length, depth } };
  }

  /* The red-light line: every giant fiber gets one more input that alone crosses its threshold.
     It is part of the canonical circuit so the rig, the chain and the silicon are the same circuit. */
  function withOpto(model) {
    if (model.inputs.some(i => i.id === 'OPTO')) return model;
    const neg = n => n.inputs.reduce((s, e) => s + (e.w < 0 ? -e.w : 0), 0);
    return Object.assign({}, model, {
      inputs: model.inputs.concat([{ id: 'OPTO', type: 'OPTO', note: 'optogenetic line: red light on the giant fiber' }]),
      neurons: model.neurons.map(n => Object.assign({}, n, { inputs: n.inputs.concat([{ from: 'OPTO', w: n.theta + neg(n) }]) }))
    });
  }

  function levels(B, outs) {
    const base = 2 + B.nIn, lv = new Int32Array(base + B.gates.length);
    B.gates.forEach(([a, b], i) => { lv[base + i] = 1 + Math.max(lv[a], lv[b]); });
    return outs.reduce((m, o) => Math.max(m, lv[o] || 0), 0);
  }

  /* ---------------- simulation ---------------- */
  // bits: array of 0/1, length nIn → array of output bits
  function simulate(c, bits) {
    const base = 2 + c.nIn, v = new Uint8Array(base + c.gates.length);
    v[1] = 1;
    for (let i = 0; i < c.nIn; i++) v[2 + i] = bits[i] ? 1 : 0;
    const g = c.gates;
    for (let i = 0; i < g.length; i++) v[base + i] = (v[g[i][0]] & v[g[i][1]]) ^ 1;
    return { outputs: c.outputs.map(o => v[o]), values: v };
  }
  // 32 test vectors at once: words[i] = 32-bit lanes for input i
  function simulate32(c, words) {
    const base = 2 + c.nIn, v = new Int32Array(base + c.gates.length);
    v[1] = -1;
    for (let i = 0; i < c.nIn; i++) v[2 + i] = words[i] | 0;
    const g = c.gates;
    for (let i = 0; i < g.length; i++) v[base + i] = ~(v[g[i][0]] & v[g[i][1]]);
    return c.outputs.map(o => v[o]);
  }

  /* Reference: the same model computed directly with integer sums (what the circuit must equal). */
  function reference(model, bits) {
    const names = model.inputs.map(i => i.id).concat(model.neurons.map(n => n.id + '@t'));
    const val = new Map(names.map((n, i) => [n, bits[i] ? 1 : 0]));
    return model.neurons.map(n => {
      let u = 0;
      for (const e of n.inputs) u += e.w * (val.has(e.from) ? val.get(e.from) : val.get(e.from + '@t'));
      return u >= n.theta ? 1 : 0;
    });
  }

  /* Random + (if small) exhaustive equivalence check between circuit and reference. */
  function check(model, c, opts) {
    opts = opts || {};
    const n = c.nIn, rounds = opts.rounds || 2000;
    let rnd = opts.seed || 0x9e3779b9;
    const next = () => (rnd = (Math.imul(rnd ^ (rnd >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0);
    let tested = 0;
    const exhaustive = n <= 20;
    const total = exhaustive ? Math.ceil((1 << n) / 32) : rounds;
    for (let r = 0; r < total; r++) {
      const words = new Int32Array(n);
      if (exhaustive) {
        for (let lane = 0; lane < 32; lane++) { const x = r * 32 + lane; for (let i = 0; i < n; i++) if ((x >> i) & 1) words[i] |= 1 << lane; }
      } else {
        // mix densities so thresholds are exercised: lane-specific probability
        for (let lane = 0; lane < 32; lane++) { const p = (lane + 1) / 33; for (let i = 0; i < n; i++) { const u = ((next() >>> 0) / 4294967296); if (u < p) words[i] |= 1 << lane; } }
      }
      const outs = simulate32(c, words);
      for (let lane = 0; lane < 32; lane++) {
        if (exhaustive && r * 32 + lane >= (1 << n)) break;
        const bits = Array.from({ length: n }, (_, i) => (words[i] >>> lane) & 1);
        const ref = reference(model, bits);
        for (let o = 0; o < ref.length; o++) if (((outs[o] >>> lane) & 1) !== ref[o]) return { ok: false, tested, bits, neuron: c.outputNames[o], expected: ref[o] };
        tested++;
      }
    }
    return { ok: true, tested, exhaustive };
  }

  /* ---------------- Verilog ---------------- */
  const vid = s => s.replace(/[^A-Za-z0-9_]/g, '_');
  function nodeRef(c, x) { if (x === 0) return "1'b0"; if (x === 1) return "1'b1"; if (x < 2 + c.nIn) return `x[${x - 2}]`; return `g[${x - 2 - c.nIn}]`; }

  function toVerilog(c, header) {
    const L = [], base = 2 + c.nIn;
    L.push(`// ${header || 'Fly One step circuit'}`);
    L.push(`// ${c.stats.nand} two-input NAND gates, depth ${c.stats.depth}. Generated by the Fly One compiler; do not edit.`);
    L.push(`// One module per neuron: each block can be tested on its own. Every gate is one line.`);
    L.push(`// Inputs x[i]:`); c.inputNames.forEach((n, i) => L.push(`//   x[${i}] = ${n}`));
    L.push(`// Outputs y[i] (spike at the next step):`); c.outputNames.forEach((n, i) => L.push(`//   y[${i}] = ${n}`));
    L.push('`default_nettype none');
    const blocks = c.blocks || [{ id: 'all', start: 0, count: c.gates.length, out: c.outputs[0] }];
    blocks.forEach((b, k) => {
      const ref = x => (x === 0 ? "1'b0" : x === 1 ? "1'b1" : x < base ? `x[${x - 2}]` : `g[${x - base - b.start}]`);
      L.push('');
      L.push(`// neuron ${b.id}: ${b.count} NAND`);
      L.push(`module flyone_n${k} (input wire [${c.nIn - 1}:0] x, output wire y);`);
      if (b.count) L.push(`  wire [${b.count - 1}:0] g;`);
      for (let i = 0; i < b.count; i++) { const [a, bb] = c.gates[b.start + i]; L.push(`  assign g[${i}] = ~(${ref(a)} & ${ref(bb)});`); }
      L.push(`  assign y = ${ref(b.out)};`);
      L.push('endmodule');
    });
    L.push('');
    L.push(`module flyone_step (input wire [${c.nIn - 1}:0] x, output wire [${c.outputs.length - 1}:0] y);`);
    blocks.forEach((b, k) => L.push(`  flyone_n${k} n${k} (.x(x), .y(y[${k}]));   // ${b.id}`));
    L.push('endmodule');
    L.push('`default_nettype wire');
    return L.join('\n') + '\n';
  }

  /* Tiny Tapeout top: 8 input pins, so the sensory bits are shifted in a byte at a time.
     uio_in[0] = LOAD (shift ui_in into the sensory register), uio_in[1] = STEP (one block: spikes <= next).
     uo_out[k] = spike of neuron k, uo_out[nN] = any spike (takeoff). */
  function ttGeometry(model) {
    const nS = model.inputs.length, nN = model.neurons.length, nSB = Math.ceil(nS / 8) * 8;
    if (nN > 7) throw new Error('Tiny Tapeout top supports at most 7 neurons');
    return { nS, nN, nSB, bytes: nSB / 8 };
  }
  function toTinyTapeout(model, c) {
    const { nS, nN, nSB } = ttGeometry(model);
    return [
      '/* Fly One (果蝇 1 号) on Tiny Tapeout: a giant fiber escape circuit from the FlyWire connectome.',
      ' *   uio_in[0] LOAD : on a clock edge, shift ui_in into the sensory register (send the highest byte first)',
      ' *   uio_in[1] STEP : on a clock edge, every neuron updates once (one step = one block on chain)',
      ` *   uo_out[${nN - 1}:0] spikes of ${model.neurons.map(n => n.id).join(', ')}; uo_out[${nN}] any spike = takeoff`,
      ' * Generated by the Fly One compiler. Data: FlyWire Consortium, CC BY 4.0. */',
      '`default_nettype none',
      '',
      'module tt_um_flyone (',
      '    input  wire [7:0] ui_in,',
      '    output wire [7:0] uo_out,',
      '    input  wire [7:0] uio_in,',
      '    output wire [7:0] uio_out,',
      '    output wire [7:0] uio_oe,',
      '    input  wire       ena,',
      '    input  wire       clk,',
      '    input  wire       rst_n',
      ');',
      `  reg  [${nSB - 1}:0] sense;`,
      `  reg  [${nN - 1}:0] spike;`,
      `  wire [${nN - 1}:0] next;`,
      '',
      `  flyone_step core (.x({spike, sense[${nS - 1}:0]}), .y(next));`,
      '',
      '  always @(posedge clk) begin',
      '    if (!rst_n) begin',
      `      sense <= ${nSB}'d0;`,
      `      spike <= ${nN}'d0;`,
      '    end else begin',
      nSB > 8 ? `      if (uio_in[0]) sense <= {sense[${nSB - 9}:0], ui_in};` : '      if (uio_in[0]) sense <= ui_in;',
      '      if (uio_in[1]) spike <= next;',
      '    end',
      '  end',
      '',
      `  assign uo_out  = {${7 - nN > 0 ? `${7 - nN}'d0, ` : ''}|spike, spike};`,
      "  assign uio_out = 8'd0;",
      "  assign uio_oe  = 8'd0;",
      nSB > nS ? `  wire _unused = &{ena, uio_in[7:2], sense[${nSB - 1}:${nS}], 1'b0};` : "  wire _unused = &{ena, uio_in[7:2], 1'b0};",
      'endmodule',
      ''].join('\n');
  }
  /* The bytes to send for one set of sensory bits (highest byte first) and the expected uo_out. */
  function ttVector(model, c, senseBits, prevSpikes) {
    const { nS, nN, bytes } = ttGeometry(model);
    let v = 0n; senseBits.forEach((b, i) => { if (b) v |= 1n << BigInt(i); });
    const seq = []; for (let j = bytes - 1; j >= 0; j--) seq.push(Number((v >> BigInt(8 * j)) & 0xffn));
    const out = simulate(c, senseBits.concat(prevSpikes || new Array(nN).fill(0))).outputs;
    let uo = 0; out.forEach((b, k) => { if (b) uo |= 1 << k; }); if (out.some(Boolean)) uo |= 1 << nN;
    return { bytes: seq, uo, spikes: out };
  }

  function toVerilogRef(model, c) {
    const L = [], idx = new Map(c.inputNames.map((n, i) => [n, i]));
    L.push('// Behavioural reference: the same neurons as plain weighted sums. Yosys can prove flyone_step equals this.');
    L.push(`module flyone_ref (input wire [${c.nIn - 1}:0] x, output wire [${model.neurons.length - 1}:0] y);`);
    model.neurons.forEach((n, k) => {
      const terms = n.inputs.filter(e => e.w).map(e => {
        const i = idx.has(e.from) ? idx.get(e.from) : idx.get(e.from + '@t');
        return `${e.w < 0 ? '-' : '+'} $signed({1'b0, x[${i}]}) * ${Math.abs(e.w)}`;
      });
      L.push(`  wire signed [15:0] u${k} = 16'sd0 ${terms.join(' ')};   // ${n.id}`);
      L.push(`  assign y[${k}] = (u${k} >= ${n.theta < 0 ? '-' : ''}16'sd${Math.abs(n.theta)});`);
    });
    L.push('endmodule');
    return L.join('\n') + '\n';
  }

  /* Clocked wrapper: one clock = one block. The neurons' state lives in flip-flops. */
  function toVerilogHeart(model, c) {
    const nS = model.inputs.length, nN = model.neurons.length;
    return [
      '// One clock edge = one block: every neuron updates once. State lives in flip-flops, like TapeOut.',
      `module flyone_heart (input wire clk, input wire [${nS - 1}:0] sense, output reg [${nN - 1}:0] spike);`,
      `  wire [${nN - 1}:0] next;`,
      `  flyone_step step (.x({spike, sense}), .y(next));`,
      '  initial spike = 0;',
      '  always @(posedge clk) spike <= next;',
      'endmodule', ''].join('\n');
  }

  function yosysScript() {
    return [
      '# Prove the NAND netlist equals the weighted-sum reference (Yosys, open source).',
      '#   yosys -q -s equiv.ys',
      'read_verilog flyone_step.v flyone_ref.v',
      'hierarchy -check',
      'proc',
      'flatten',
      'opt_clean',
      'equiv_make flyone_ref flyone_step equiv',
      'hierarchy -top equiv',
      'equiv_simple -seq 0',
      'equiv_induct',
      'equiv_status -assert',
      ''].join('\n');
  }

  /* Pack input bits into a uint256 (bit i = input i), for an on-chain eval call. */
  function packInput(bits) { let v = 0n; bits.forEach((b, i) => { if (b) v |= 1n << BigInt(i); }); return v; }

  const API = { Builder, thresholdNeuron, compile, withOpto, toTinyTapeout, ttGeometry, ttVector, simulate, simulate32, reference, check, toVerilog, toVerilogRef, toVerilogHeart, yosysScript, packInput };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.FlyOne = API;
})(typeof window !== 'undefined' ? window : globalThis);
