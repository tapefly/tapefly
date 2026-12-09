import { test } from "node:test";
import assert from "node:assert/strict";
import { evalInputBytes } from "../sim/tapeout";
import { decodeAnswer, nandNeeded } from "../sim/onchain";
import { BRAIN, evalWord } from "../sim/netlist";
import config from "../config/tapeout.json";

test("eval inputs are packed bit-wise, first pin in bit 0 of byte 0", () => {
  assert.equal(evalInputBytes(0, 12), "0x0000");
  assert.equal(evalInputBytes(1, 12), "0x0100");
  assert.equal(evalInputBytes(0x0a5f, 12), "0x5f0a");
  assert.equal(evalInputBytes(0xfff, 12), "0xff0f");
});

test("eval answers decode packed or one byte per output", () => {
  for (let w = 0; w < 4096; w += 97) {
    const v = evalWord(BRAIN, w);
    assert.equal(decodeAnswer(`0x${v.toString(16).padStart(2, "0")}`, 3), v);
    const per = [0, 1, 2].map((i) => ((v >> i) & 1).toString(16).padStart(2, "0")).join("");
    assert.equal(decodeAnswer(`0x${per}`, 3), v);
  }
  assert.throws(() => decodeAnswer("0x0000", 3));
});

test("a tape-out burns one NAND per gate (TAP-02 §6)", () => {
  assert.equal(nandNeeded(BRAIN), BRAIN.gates.length);
});

test("the public proof config names the verified X Layer circuit", () => {
  assert.equal(config.status, "live");
  assert.equal(config.chain, "xlayer");
  assert.equal(config.chainId, 196);
  assert.equal(config.processor, "0x484f232CdDF96E57F40527D947cbB67eb99F5AB8");
  assert.equal(config.circuitId, 1);
  assert.equal(config.txHash, "0x1c295419960bb4711d4e9229e34247218f0d9cb21ca4749f1765a9542c4e214a");
  assert.equal(config.tapedOutAt, "2026-11-19");
});
