import { test } from "node:test";
import assert from "node:assert/strict";

/* The authoritative re-run: the server never trusts the client's numbers. */

import { runBoard, dailySeedOf } from "../sim/workshop/run-board";
import { decodeDesign, encodeDesign } from "../sim/workshop/codec";
import { runExpedition, branchOf } from "../sim/workshop/expedition";
import { PVE_LOOT_POOL } from "../sim/workshop/expedition-loot";
import { coreOnly } from "../sim/workshop/parts";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";

test("dailySeedOf names the UTC day", () => {
  assert.equal(dailySeedOf(new Date("2026-11-21T23:30:00Z")), "exp-2026-11-21");
  assert.equal(dailySeedOf(new Date("2026-11-22T00:30:00Z")), "exp-2026-11-22");
});

test("the board file is append-only JSONL and answers per-seed boards", async () => {
  const dir = await mkdtemp(join(import.meta.dirname ?? ".", "run-board-"));
  const b = new (runBoard().constructor as new (d: string) => ReturnType<typeof runBoard>)(dir);
  const code = encodeDesign(coreOnly());
  const seed = dailySeedOf();
  await b.append({ seed, mode: "daily", branch: 0, gates: 20, depth: 3, ticks: 6000, code, at: 1 });
  await b.append({ seed, mode: "daily", branch: 1, gates: 12, depth: 5, ticks: 5400, code, at: 2 });
  await b.append({ seed, mode: "daily", branch: 0, gates: 12, depth: 2, ticks: 7000, code, at: 3 });
  await b.append({ seed, mode: "standard", branch: 0, gates: 1, depth: 1, ticks: 1, code, at: 4 });
  const boards = await b.daily(seed);
  assert.deepEqual(boards.gates.map((r) => r.gates), [12, 12, 20]);
  assert.deepEqual(boards.depth.map((r) => r.depth), [2, 3, 5]);
  assert.deepEqual(boards.ticks.map((r) => r.ticks), [5400, 6000, 7000]);
  // other seeds see nothing
  assert.deepEqual((await b.daily("exp-1999-01-01")).gates, []);
  await rm(dir, { recursive: true, force: true });
});

test("verify's recompute path: a core-only design cannot clear, so it cannot score", () => {
  const seed = "exp-2026-11-21";
  const res = runExpedition({ seed, mode: "daily", branch: branchOf(seed), lootIds: PVE_LOOT_POOL.map((p) => p.id), design: coreOnly() });
  assert.equal(res.cleared, false);
  assert.equal(res.rooms.length, 1, "the run stops at the first failed room");
});

test("decode refuses junk codes before any compute happens", () => {
  assert.equal(decodeDesign("not-a-code!!"), null);
  assert.equal(decodeDesign(""), null);
});
