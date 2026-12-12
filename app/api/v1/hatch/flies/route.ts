/* GET  /api/v1/hatch/flies?limit=80&since=ISO — the shared dish: total count and the newest flies.
   POST /api/v1/hatch/flies {name, publicKey, signature} — add a fly.
   The server rebuilds the signed message and keeps the fly only if its ML-DSA-65
   signature verifies; the looks are re-derived from the signature, never sent. */

import { NextResponse } from "next/server";
import { hatchery } from "@/sim/hatch/registry";
import { bad } from "../../json";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY = 16_000; // name + 1,952-byte key + 3,309-byte signature, base64
const ERR: Record<string, [number, string]> = {
  name: [400, "a name is required"],
  encoding: [400, "publicKey and signature must be base64 ML-DSA-65 values"],
  signature: [422, "the ML-DSA-65 signature does not verify"],
  rate: [429, "too many hatches, try again in a few minutes"],
  full: [503, "the dish is full"]
};
const HEADERS = { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" };

export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const limit = Math.max(1, Math.min(200, Number(q.get("limit")) || 80));
  const since = q.get("since");
  const h = hatchery();
  return NextResponse.json({ count: h.count(), flies: h.list(limit, since && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(since) ? since : undefined) }, { headers: HEADERS });
}

export async function POST(req: Request) {
  const text = await req.text();
  if (text.length > MAX_BODY) return bad("body too large", 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(text); } catch { return bad("body must be JSON"); }
  const who = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "anon";
  const h = hatchery();
  const r = h.submit({ name: body.name, publicKey: body.publicKey, signature: body.signature }, who);
  if (!r.ok) { const [status, msg] = ERR[r.error]; return bad(msg, status); }
  return NextResponse.json({ fly: r.fly, existed: r.existed, count: h.count() }, { status: r.existed ? 200 : 201, headers: HEADERS });
}
