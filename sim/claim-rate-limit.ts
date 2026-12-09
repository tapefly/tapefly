/* Small in-process limiter for the public claim-prepare endpoints.
   TapeFly runs as one Next.js process in production, so a shared process-local
   window is enough to blunt accidental loops and cheap abuse. This is not a
   substitute for an upstream WAF or distributed rate limit. */

type Bucket = { startedAt: number; count: number };
type State = { buckets: Map<string, Bucket> };

const root = globalThis as typeof globalThis & { __tapeflyClaimRateLimit?: State };
const state: State = root.__tapeflyClaimRateLimit ?? { buckets: new Map() };
root.__tapeflyClaimRateLimit = state;

export function requestIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (
    req.headers.get("cf-connecting-ip")?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    forwarded ||
    "unknown"
  );
}

export function rateLimit(key: string, limit: number, windowMs: number): { ok: true } | { ok: false; retryAfter: number } {
  const now = Date.now();
  const current = state.buckets.get(key);
  if (!current || now - current.startedAt >= windowMs) {
    state.buckets.set(key, { startedAt: now, count: 1 });
    return { ok: true };
  }
  if (current.count >= limit) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((current.startedAt + windowMs - now) / 1000)) };
  }
  current.count++;
  return { ok: true };
}

export function rateLimitedResponse(retryAfter: number): Response {
  return new Response(JSON.stringify({ error: "too many claim requests; try again shortly" }), {
    status: 429,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "retry-after": String(retryAfter),
      "cache-control": "no-store",
    },
  });
}

/** Test hook: forget every window. Production never calls this. */
export function __resetRateLimit(): void {
  state.buckets.clear();
}
