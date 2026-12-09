/* GET /api/v1/run/daily — today's UTC seed, the two routes, and the three boards. */

import { ok, bad } from "../../json";
import { runBoard, dailySeedOf } from "@/sim/workshop/run-board";
import { EXPEDITION_ROOMS } from "@/sim/workshop/expedition-rooms";

export const dynamic = "force-dynamic";

export async function GET() {
  const seed = dailySeedOf();
  const boards = await runBoard().daily(seed).catch(() => ({ gates: [], depth: [], ticks: [] }));
  return ok({
    ok: true,
    seed,
    rooms: EXPEDITION_ROOMS.map((r) => ({ id: r.id, title: r.title, seconds: r.timeLimitTicks / 60 })),
    boards,
  });
}
