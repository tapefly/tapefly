# The hatchery (`/hatch`)

A visitor types a name; the browser signs it with **ML-DSA-65** (NIST FIPS 204, the
post-quantum signature X Layer verifies natively on testnet since 2026-12-12) and the
signature hatches a fly whose looks come from the signature's bytes. Every fly lives in
one shared petri dish that new visitors see first, with a live count.

## What is signed

```
TapeFly x X Layer | fly of <name> | brain FFW-NAND/1 sha256 <SHA-256 of the official brain's 350 TapeOut bytes>
```

So a signature covers the name **and** the brain. Changing one gate changes the hash and
the signature no longer verifies — the page shows this as the thief's fourth attempt.

## Trust model

| Step | Where | Trusted? |
|---|---|---|
| key generation, signing | visitor's browser (`@noble/post-quantum`) | the private key never leaves the page |
| storing a fly | `POST /api/v1/hatch/flies` | the server rebuilds the message and keeps the fly only if `ml_dsa65.verify` passes; looks are re-derived from the signature |
| checking someone else's fly | `GET /api/v1/hatch/flies/:id` + the page's "verify" button | the proof (message, public key, signature) is public; anyone can verify it without us |

Limits: 6 hatches per address per 10 minutes, 100,000 flies, one fly per public key.

## Storage

Same pattern as the workshop gallery (single Node process, append-only):

- `$HATCH_DATA_DIR/flies.jsonl` — the index the dish is drawn from (id, name, time, 64-byte seed)
- `$HATCH_DATA_DIR/proofs/<id>.json` — one proof per fly, ~7 KB

`HATCH_DATA_DIR` defaults to `./.data/hatch` (already git-ignored). In production put it
outside the release folder and back it up, like `WORKSHOP_DATA_DIR`.

## What is simulated

The "ordinary signature gets cloned" step is an animation: no quantum computer can break
elliptic-curve signatures today. The page says so. Everything else (signing, the four
forgery attempts, verification, the brain hash) is computed for real.

## Next

When X Layer publishes the ML-DSA-65 precompile address and input layout, add an optional
testnet check: the server (or the visitor) calls the precompile with the same proof, and
the dish marks flies "verified on X Layer testnet".
