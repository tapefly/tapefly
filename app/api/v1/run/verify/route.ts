/* POST /api/v1/run/verify — the authoritative re-run.
   The client sends its seed, route, design code and loot picks; the server
   decodes the design, replays all four rooms headless with the same engine,
   and only a run that clears everything is scored. Client-reported numbers
   are ignored. Daily submissions additionally need a plausible edit trail,
   and only today's UTC seed can enter the daily board. */

import { ok, bad } from "../../json";
import { requestIp, rateLimit } from "@/sim/claim-rate-limit";
import { decodeDesign, LIMITS } from "@/sim/workshop/codec";
import { runExpedition, branchOf, type RunBranch } from "@/sim/workshop/expedition";
import { PVE_LOOT_POOL } from "@/sim/workshop/expedition-loot";
import { runBoard, dailySeedOf } from "@/sim/workshop/run-board";

export const dynamic = "force-dynamic";

interface VerifyBody {
  seed?: unknown;
  mode?: unknown;
  routeBranch?: unknown;
  code?: unknown;
  lootChoices?: unknown;
  editDurationMs?: unknown;
  editEvents?: unknown;
}

export async function POST(req: Request) {
  const ip = requestIp(req);
  const limited = rateLimit(`run-verify:${ip}`, 12, 60 * 60 * 1000);
  if (!limited.ok) return bad("rate", 429);

  let body: VerifyBody;
  try {
    body = (await req.json()) as VerifyBody;
  } catch {
    return bad("bad json");
  }

  const seed = typeof body.seed === "string" ? body.seed.slice(0, 32) : "";
  const mode = body.mode === "daily" ? "daily" : "standard";
  if (!/^[a-zA-Z0-9:-]{1,32}$/.test(seed)) return bad("bad seed");
  if (mode === "daily" && seed !== dailySeedOf()) return bad("daily seed must be today's UTC seed");

  const branch = body.routeBranch === 1 ? 1 : body.routeBranch === 0 ? 0 : branchOf(seed);
  const code = typeof body.code === "string" ? body.code.slice(0, LIMITS.code) : "";
  const design = decodeDesign(code);
  if (!design) return bad("bad design code");

  const known = new Set(PVE_LOOT_POOL.map((p) => p.id));
  const lootChoices = Array.isArray(body.lootChoices)
    ? [...new Set(body.lootChoices.filter((x): x is string => typeof x === "string" && known.has(x)))]
    : [];

  // anti-script: a daily score needs a real edit trail, not a 0-second replay
  if (mode === "daily") {
    const ms = typeof body.editDurationMs === "number" ? body.editDurationMs : 0;
    const edits = typeof body.editEvents === "number" ? body.editEvents : 0;
    if (ms < 2000 || edits < 1) return bad("no human edit trail recorded");
  }

  const res = runExpedition({ seed, mode, branch: branch as RunBranch, lootIds: lootChoices, design });
  if (!res.cleared) return ok({ ok: false, error: "did not clear", rooms: res.rooms });

  if (mode === "daily") {
    await runBoard().append({
      seed, mode, branch, gates: res.gates, depth: res.depth, ticks: res.totalTicks,
      code, at: Date.now(),
    }).catch(() => {});
  }

  return ok({ ok: true, seed, mode, branch, gates: res.gates, depth: res.depth, ticks: res.totalTicks });
}
