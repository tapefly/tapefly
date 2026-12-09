/* GET /api/v1/run/board?seed=… — the three daily boards for one seed. */

import { ok, bad } from "../../json";
import { runBoard } from "@/sim/workshop/run-board";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const seed = new URL(req.url).searchParams.get("seed") ?? "";
  if (!/^[a-zA-Z0-9:-]{1,32}$/.test(seed)) return bad("bad seed");
  const boards = await runBoard().daily(seed).catch(() => ({ gates: [], depth: [], ticks: [] }));
  return ok({ ok: true, seed, boards });
}
