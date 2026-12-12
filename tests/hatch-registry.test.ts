import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { Hatchery, BRAIN_SHA256 } from "../sim/hatch/registry";
import { hatchMessage, toB64, PK_BYTES, SIG_BYTES } from "../sim/hatch/traits";
import config from "../config/tapeout.json";

const fresh = () => {
  const dir = mkdtempSync(join(tmpdir(), "tf-hatch-"));
  return { dir, h: new Hatchery(dir), done: () => rmSync(dir, { recursive: true, force: true }) };
};
const signed = (name: string, brain = BRAIN_SHA256) => {
  const k = ml_dsa65.keygen();
  const sig = ml_dsa65.sign(new TextEncoder().encode(hatchMessage(name, brain)), k.secretKey);
  return { name, publicKey: toB64(k.publicKey), signature: toB64(sig), pk: k.publicKey };
};

test("hatch: the brain hash signed into every fly is the one on chain", () => {
  assert.equal(BRAIN_SHA256, config.bytesSha256);
});

test("hatch: ML-DSA-65 sizes match FIPS 204", () => {
  const k = ml_dsa65.keygen();
  assert.equal(k.publicKey.length, PK_BYTES);
  assert.equal(ml_dsa65.sign(new Uint8Array([1]), k.secretKey).length, SIG_BYTES);
});

test("hatch: a valid fly is kept, listed, counted and its proof served", () => {
  const { h, dir, done } = fresh();
  try {
    const f = signed("@alice");
    const r = h.submit(f, "1.1.1.1");
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.fly.id, createHash("sha256").update(f.pk).digest("hex").slice(0, 12));
    assert.equal(r.fly.name, "@alice");
    assert.equal(h.count(), 1);
    assert.equal(h.list()[0].id, r.fly.id);
    const p = h.proof(r.fly.id);
    assert.ok(p);
    assert.equal(p!.message, hatchMessage("@alice", BRAIN_SHA256));
    assert.equal(p!.signature, f.signature);
    // survives a restart
    const again = new Hatchery(dir);
    assert.equal(again.count(), 1);
    assert.ok(again.proof(r.fly.id));
    // the same key twice is the same fly
    const dup = h.submit(f, "1.1.1.1");
    assert.ok(dup.ok && dup.existed);
    assert.equal(h.count(), 1);
  } finally { done(); }
});

test("hatch: forgeries are rejected", () => {
  const { h, done } = fresh();
  try {
    const f = signed("@bob");
    assert.deepEqual(h.submit({ ...f, name: "@mallory" }, "a"), { ok: false, error: "signature" });
    const otherBrain = signed("@bob", "00".repeat(32));
    assert.deepEqual(h.submit(otherBrain, "b"), { ok: false, error: "signature" });
    const g = signed("@carol");
    assert.deepEqual(h.submit({ ...g, signature: f.signature }, "c"), { ok: false, error: "signature" });
    assert.deepEqual(h.submit({ ...f, signature: "AAAA" }, "d"), { ok: false, error: "encoding" });
    assert.deepEqual(h.submit({ ...f, name: "  " }, "e"), { ok: false, error: "name" });
    assert.equal(h.count(), 0);
  } finally { done(); }
});

test("hatch: one address can hatch only a few flies at a time", () => {
  const { h, done } = fresh();
  try {
    let last: ReturnType<Hatchery["submit"]> | null = null;
    for (let i = 0; i < 7; i++) last = h.submit(signed(`@n${i}`), "9.9.9.9", 1_000);
    assert.deepEqual(last, { ok: false, error: "rate" });
    assert.equal(h.count(), 6);
    assert.ok(h.submit(signed("@later"), "9.9.9.9", 1_000 + 11 * 60_000).ok);
  } finally { done(); }
});
