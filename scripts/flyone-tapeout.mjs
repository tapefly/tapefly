#!/usr/bin/env node
/* Prepare the real FlyWire research circuit for TapeOut.
   TapeOut exposes the last nOut signals as outputs, while the compiler records
   the two giant-fiber signals by index. Append two identity NANDs so the final
   two signals are exactly those outputs, then verify against the original. */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { encodeFunctionData } from "viem";

const root = new URL("../", import.meta.url);
const circuit = JSON.parse(readFileSync(new URL("public/research-app/real-data/circuit.json", root), "utf8"));
const nIn = circuit.nIn;
const originalGates = circuit.gates;
const [leftOutput, rightOutput] = circuit.outputs;
const base = 2 + nIn;
const nOut = 2;

const needed = new Set();
function mark(signal) {
  if (signal < base || needed.has(signal)) return;
  needed.add(signal);
  const [a, b] = originalGates[signal - base];
  mark(a);
  mark(b);
}
mark(leftOutput);
mark(rightOutput);

const outputIndices = new Set(circuit.outputs.map((signal) => signal - base));
const outputOrder = circuit.outputs.map((signal) => signal - base);
const order = [
  ...[...needed].map((signal) => signal - base).filter((index) => !outputIndices.has(index)).sort((a, b) => a - b),
  ...outputOrder
];

const signalMap = new Map([[0, 0], [1, 1]]);
for (let i = 0; i < nIn; i++) signalMap.set(2 + i, 2 + i);
const gates = order.map((oldIndex, newIndex) => {
  const [a, b] = originalGates[oldIndex];
  if (!signalMap.has(a) || !signalMap.has(b)) throw new Error(`gate ${oldIndex} has an unresolved dependency`);
  signalMap.set(base + oldIndex, base + newIndex);
  return [signalMap.get(a), signalMap.get(b)];
});
const outputs = circuit.outputs.map((signal) => signalMap.get(signal));
if (outputs[0] !== base + gates.length - 2 || outputs[1] !== base + gates.length - 1) {
  throw new Error(`outputs are not the final signals: ${outputs}`);
}

function evaluate(list, bits) {
  const values = new Uint8Array(base + list.length);
  values[0] = 0;
  values[1] = 1;
  for (let i = 0; i < bits.length; i++) values[2 + i] = bits[i];
  for (let i = 0; i < list.length; i++) {
    const [a, b] = list[i];
    if (a >= base + i || b >= base + i) throw new Error(`future signal at gate ${i}`);
    values[base + i] = 1 - (values[a] & values[b]);
  }
  return values;
}

for (let t = 0; t < 100000; t++) {
  const bits = Array.from({ length: nIn }, () => Math.random() < 0.5 ? 1 : 0);
  const before = evaluate(originalGates, bits);
  const after = evaluate(gates, bits);
  const got = outputs.map((signal) => after[signal]);
  const compiled = circuit.outputs.map((signal) => before[signal]);
  if (got[0] !== compiled[0] || got[1] !== compiled[1]) {
    throw new Error(`output buffer mismatch at trial ${t}: expected ${compiled}, got ${got}`);
  }
}

const hex6 = (value) => value.toString(16).padStart(6, "0");
let bytes = "0x";
for (const [a, b] of gates) bytes += "00" + hex6(a) + hex6(b);

const payload = {
  source: "FlyWire Codex snapshot 783",
  outputs,
  sourceOutputs: [leftOutput, rightOutput],
  nIn,
  nOut,
  originalGates: originalGates.length,
  removedUnusedGates: originalGates.length - gates.length,
  tapeoutGates: gates.length,
  bytesLength: (bytes.length - 2) / 2,
  bytesSha256: createHash("sha256").update(Buffer.from(bytes.slice(2), "hex")).digest("hex"),
  randomVerification: 100000,
  gates,
  bytes,
};

const processor = "0x484f232CdDF96E57F40527D947cbB67eb99F5AB8";
const transistors = "0x23772dab67EE8293698E32AEeB685D49C9f1AE51";
const bem = "0x60e62efa9405d6873c5deabd4e6cc91c25363952";
const processorAbi = [{ type: "function", name: "tapeout", stateMutability: "payable", inputs: [{ name: "nl", type: "bytes" }, { name: "nIn", type: "uint32" }, { name: "nOut", type: "uint32" }], outputs: [{ type: "uint256" }] }];
const transistorsAbi = [{ type: "function", name: "mint", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }, { name: "amount", type: "uint256" }], outputs: [] }];
const bemAbi = [{ type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "spender", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ type: "bool" }] }];
const mintAmount = BigInt(gates.length);
const bemAmount = mintAmount * 1_000_000n + 1_000_000n;
payload.transaction = {
  processor,
  transistors,
  bem,
  approveTo: transistors,
  approveAmountRaw: bemAmount.toString(),
  mintAmountRaw: mintAmount.toString(),
  tapeoutValueWei: "1300000000000000",
  approveData: encodeFunctionData({ abi: bemAbi, functionName: "approve", args: [transistors, bemAmount] }),
  mintData: encodeFunctionData({ abi: transistorsAbi, functionName: "mint", args: [0n, mintAmount] }),
  tapeoutData: encodeFunctionData({ abi: processorAbi, functionName: "tapeout", args: [bytes, nIn, nOut] }),
};

const out = new URL("public/research-app/real-data/tapeout.json", root);
writeFileSync(out, JSON.stringify(payload, null, 2) + "\n");
console.log(JSON.stringify({
  nIn,
  nOut,
  originalGates: originalGates.length,
  removedUnusedGates: originalGates.length - gates.length,
  tapeoutGates: gates.length,
  bytesLength: payload.bytesLength,
  bytesSha256: payload.bytesSha256,
  randomVerification: payload.randomVerification,
  approveAmountRaw: payload.transaction.approveAmountRaw,
  mintAmountRaw: payload.transaction.mintAmountRaw,
  tapeoutValueWei: payload.transaction.tapeoutValueWei,
}, null, 2));
