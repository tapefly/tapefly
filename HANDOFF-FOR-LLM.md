# TapeFly CrazyGames Handoff

This archive is the latest TapeFly source used to prepare a browser-game
submission. The immediate goal is a polished CrazyGames build of the Workshop
game, not a redesign of the deterministic circuit engine.

## Current status

- Next.js 15 / React 18 / TypeScript project.
- Main game: `app/workshop`.
- Static portal build: `itch/`.
- Existing static output: `itch/dist` (about 744 KB, 14 files).
- Portal mode already disables site navigation, wallet, gallery APIs, telemetry
  publishing and direct external links.
- Latest verification on 2026-11-18:
  - `npm run typecheck`: passed
  - `npm test`: 166 passed
  - `npm run contracts:test`: 6 passed
  - `npm run build`: passed

## CrazyGames build (done 2026-11-18)

- `crazygames/` now contains the dedicated build (do not reuse itch metadata):
  - `crazygames/build.mjs` → `crazygames/dist` (14 files, ~1 MB); zip it with
    `index.html` at the root for upload.
  - `crazygames/src/main.tsx` renders `<Workshop portalMode autoPlay />`:
    English default, and the game lands directly in the player's next
    unfinished level (`autoPlay` is off by default, so itch/web keep the map).
  - `crazygames/src/cg.css`: no text selection, no long-press callout, no tap
    highlight, touch-action none.
  - `crazygames/covers/`: landscape/portrait/square, regenerate with
    `node crazygames/make-covers.mjs`.
  - `crazygames/store-copy.md`: paste-ready English store text.
  - `docs/CRAZYGAMES-QA.md`: what was verified and what still needs a human.
- Verified in Chromium: auto-entry into gameplay, full level clear via the
  official solution through the share-link flow, next-level CTA, no forbidden
  CTAs on the map, zero console errors, zero external requests, no 50 ms+
  tasks in a load trace.
- Still open: the manual Safari / mobile-Safari / touch / throttled-network
  pass. Note: the submission was made after logging in and completing all four
  portal steps (upload, QA, details, submit); Game ID 176864, status AWAITING
  REVIEW as of 2026-11-18. The portal does not accept ZIP archives — the 14 game
  files were uploaded flat, with font URLs rewritten to the root; the exact
  uploaded files and portal-sized covers/videos are in `crazygames/submission/`.

## Product definition

TapeFly is a browser puzzle game. The player assembles a robot fly from parts,
wires its sensors into a NAND logic brain, and watches it solve a level without
manual controls.

The core is exact:

- deterministic simulation;
- each level can be replayed;
- the player's brain compiles to a real NAND circuit;
- every possible input is checked before the design is called eligible.

Do not replace this with a generic platformer or physics sandbox.

## CrazyGames target

### Phase 1: Basic Launch

Submit without the CrazyGames SDK first if needed.

Requirements already satisfied:

- initial and total package far below 50 MB;
- 14 files, far below the 1,500-file limit;
- no external network requests in the portal build;
- no external login;
- no wallet;
- no third-party ads;
- English default;
- landscape desktop support;
- pointer/touch input and safe-area CSS exist.

Things to finish:

- ~~create a dedicated `crazygames/` build instead of reusing itch metadata~~ (done, see above)
- ~~make the first screen one click or zero clicks from gameplay~~ (done: auto-entry into the next unfinished level)
- validate on Chrome, Edge, Safari, a 4 GB Chromebook profile and mobile Safari;
- ~~generate landscape, portrait and square covers~~ (done in `crazygames/covers/`); plus a preview video;
- ~~remove any CrazyGames-irrelevant copy or external CTA~~ (verified on the rendered map).

### Phase 2: Full Launch / monetization

Only after CrazyGames selects the game:

- load `https://sdk.crazygames.com/crazygames-sdk-v3.js`;
- await `CrazyGames.SDK.init()`;
- call `gameplayStart()` when the player enters an actually playable level;
- call `gameplayStop()` on pause, completion, menus and tab loss;
- use CrazyGames user/storage APIs if account-linked progress is required;
- use only CrazyGames SDK ads;
- no external ads or login;
- land new users directly in gameplay or at most one click away.

Do not put the SDK script only in the main website build. Keep the portal build
isolated so itch and normal web builds retain their current behavior.

## Recommended CrazyGames flow

1. Open the game map in English.
2. Automatically continue the next unfinished real level, or show one prominent
   Continue button.
3. Load the rest of the map and assets while the player is in the first level.
4. On level failure, offer Rewind, Inspect and Retry.
5. On clear, show the score and the next-level CTA.
6. Do not show wallet, deployment, X Layer, GitHub or external community links.

## Important files

- `app/workshop/Workshop.tsx`: main game shell and level map.
- `app/workshop/BuildCanvas.tsx`: board interactions.
- `app/workshop/FlyCanvas.tsx`: deterministic flight rendering.
- `app/workshop/Timeline.tsx`: replay and failure diagnosis.
- `app/workshop/ChipView.tsx`: compiled NAND view.
- `sim/workshop/*`: game, levels, compiler, physical simulation and sealing.
- `itch/src/main.tsx`: current isolated browser build.
- `itch/build.mjs`: current esbuild pipeline.
- `itch/src/portal.css`: portal-only overrides.
- `itch/store/*`: current store screenshots. They are inspiration only and do not
  replace CrazyGames cover requirements.

## Build

```bash
npm ci
npm run typecheck
npm test
npm run build

npm run build
# The portal builder is currently invoked from the itch folder:
node itch/build.mjs
```

For a clean CrazyGames package:

```bash
node crazygames/build.mjs
# Upload zip: the contents of crazygames/dist (index.html at the zip root)
```

Do not include `node_modules`, `.next`, large promo videos, Steam trailer assets
or the full documentation archive in the submitted ZIP.

## Design constraints

- The first 30 seconds must show a fly moving, not explain the blockchain.
- A level failure must identify the exact tick and wire to change.
- Keep the deterministic engine intact.
- No paid advantage, betting or token mechanic inside the game.
- No fake user counts, awards or live-service claims.
- Touch users need the same ability to place, erase, wire, rotate and replay.
- Sound must pause or mute correctly when the tab is hidden.
- Local progress must survive refresh.

## Suggested next deliverables

- `crazygames/dist` self-contained ZIP.
- `crazygames/covers/landscape.png`
- `crazygames/covers/portrait.png`
- `crazygames/covers/square.png`
- `crazygames/preview.mp4`
- `crazygames/store-copy.md`
- `docs/CRAZYGAMES-QA.md`

## Acceptance checklist

- Build opens directly into playable content.
- No external URLs or API calls are required.
- No browser console errors.
- Desktop mouse and keyboard pass.
- Mobile landscape touch pass.
- Reach first playable frame in under 20 seconds on a throttled connection.
- Package is under 20 MB for mobile-home eligibility.
- All levels remain deterministic.
- Existing tests still pass.
