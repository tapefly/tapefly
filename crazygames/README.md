# TapeFly — CrazyGames submission (Basic Launch)

## What is in here

- `src/main.tsx` — CrazyGames entry: English by default, `portalMode` plus
  `autoPlay` (lands the player directly in their next unfinished level).
- `src/cg.css` — portal overrides: no text selection, no long-press callout,
  no tap highlight, `touch-action: none` on canvases.
- `index.html` — game page (viewport-fit=cover for safe areas).
- `build.mjs` — esbuild pipeline, output to `dist/`.
- `make-covers.mjs` — regenerates `covers/` from `steam/assets` key art.
- `covers/landscape.png` (1920×1080), `covers/portrait.png` (1080×1920),
  `covers/square.png` (1080×1080).
- `store-copy.md` — title, short/long description, tags, controls.
- `dist/` — the build you upload (10 files, ~1 MB).

## Rebuild

```bash
node crazygames/build.mjs       # game bundle -> crazygames/dist
node crazygames/make-covers.mjs # covers from Steam key art
```

## Upload

1. Zip the **contents** of `dist/` (index.html at the zip root, not the folder).
2. CrazyGames Developer Portal → Add New Game → upload that zip.
3. Upload the three covers; paste the copy from `store-copy.md`.
4. Preview video: record 20–40 s (build → Fly → a clear, or rewind-fix-retry).
   Not included here; see `docs/CRAZYGAMES-QA.md`.

## Rules respected by this build

- No CrazyGames SDK yet (Basic Launch): no ads, no SDK calls.
- No external requests at runtime (verified in Chromium), no wallet, no login,
  no third-party ads, no external CTAs (portalMode removes publishing, gallery,
  claim and docs links).
- Progress is localStorage only (`tapefly.workshop.v1`).
- The itch build (`itch/`) is untouched in behavior: `autoPlay` defaults to off.
