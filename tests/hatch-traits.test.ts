import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanName, hatchMessage, traitsFromSeed, rarity, describe, toB64, fromB64, toHex, fromHex, VISIBLE_DOTS, NAME_MAX } from "../sim/hatch/traits";

test("hatch: the signed message names the visitor and the brain", () => {
  assert.equal(hatchMessage("@a", "ab".repeat(32)), `TapeFly x X Layer | fly of @a | brain FFW-NAND/1 sha256 ${"ab".repeat(32)}`);
});

test("hatch: names are cleaned and capped", () => {
  assert.equal(cleanName("  a\u0000<b>  c "), "ab c");
  assert.equal(cleanName(42), "");
  assert.equal(Array.from(cleanName("果".repeat(40))).length, NAME_MAX);
});

test("hatch: looks are a pure function of the signature seed", () => {
  const seed = Uint8Array.from({ length: 64 }, (_, i) => (i * 37 + 11) & 255);
  const a = traitsFromSeed(seed), b = traitsFromSeed(seed.slice());
  assert.deepEqual(a, b);
  assert.equal(a.dots.length, 48);
  assert.ok(a.stripes >= 2 && a.stripes <= 4);
  const other = seed.slice(); other[0] ^= 1; other[9] ^= 2;
  assert.notDeepEqual(traitsFromSeed(other), a);
  assert.throws(() => traitsFromSeed(new Uint8Array(10)));
});

test("hatch: rarity counts only wing cells that are drawn", () => {
  const t = traitsFromSeed(new Uint8Array(64).fill(255));
  const r = rarity(t);
  assert.equal(r.wingBits, VISIBLE_DOTS.length * 2);
  assert.equal(r.combos, 6 * 6 * 3 * 2 ** r.wingBits);
  assert.ok(r.dotsOn <= r.wingBits);
  assert.match(describe(t, "zh"), /翅膀 \d+ 个点/);
  assert.match(describe(t, "en"), /\d+ wing dots/);
});

test("hatch: base64 and hex round-trip, and reject junk", () => {
  for (const n of [0, 1, 2, 3, 1952, 3309]) {
    const u = Uint8Array.from({ length: n }, (_, i) => (i * 131 + 7) & 255);
    assert.deepEqual(fromB64(toB64(u)), u);
    assert.equal(toB64(u), Buffer.from(u).toString("base64"));
    assert.deepEqual(fromHex(toHex(u)), u);
  }
  assert.equal(fromB64("abc"), null);
  assert.equal(fromB64("a$==" ), null);
  assert.equal(fromHex("zz"), null);
});
