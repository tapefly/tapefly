/* GET /api/v1/hatch/flies/:id — one fly's full proof: the signed message, the
   ML-DSA-65 public key and signature. Anyone can verify it without trusting us. */

import { NextResponse } from "next/server";
import { hatchery } from "@/sim/hatch/registry";
import { bad } from "../../../json";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{12}$/.test(id)) return bad("bad id");
  const proof = hatchery().proof(id);
  if (!proof) return bad("not found", 404);
  return NextResponse.json({ proof }, { headers: { "Cache-Control": "public, max-age=31536000, immutable", "Access-Control-Allow-Origin": "*" } });
}
