# TapeFly CrazyGames QA — 2026-11-18

Build under test: `crazygames/dist` (Basic Launch, no SDK).
**Submitted and accepted into review on the same day.** Game ID 176864, build ID
`e5176ade-cd4b-43db-a052-1890b4a3a2b3`, status AWAITING REVIEW, submission date
18.11.2026. Portal submission URL:
`https://developer.crazygames.com/games/79a879a4-7a13-4094-9302-f04b20f16c31`.
The exact files uploaded to the portal are preserved in `crazygames/submission/`
(including the flat-path build, 800×1200 portrait / 800×800 square covers, and
separate landscape/portrait preview videos under 20 s).

## Package facts

- Files in `crazygames/dist`: 14 (limit 1,500) — game.js 647 KB + game.css 141 KB + 9 fonts + html/svg/json, ~1.0 MB total
- Submission zip: 531 KB compressed — far below the 50 MB limit and the 20 MB mobile-home guideline
- No external network requests at runtime (verified in Chromium: all requests localhost)
- No external links, wallet, login, ads or third-party SDK
- English by default on first visit (`LangProvider initial="en"`; a returning player's language choice persists via `tapefly.lang` in localStorage)

## Verified in Chromium (automated, 2026-11-18)

- [x] First load opens directly in Chapter 1 Level 1 ("Lift-off") build screen — zero clicks from gameplay
- [x] No console errors on load, during flight, or on the level map
- [x] Pressing Fly starts the deterministic simulation; "Lift-off: cleared" results dialog appears with par verdicts
- [x] Clean URL with a seeded save auto-enters the next unfinished level (verified: level 1 cleared → entered Level 2 "Sprint")
- [x] A URL with `?l=<level>` restores that level on refresh (players keep their place)
- [x] Share-link flow works end-to-end: `?l=liftoff&d=<code>` loads a design into the level, it flies and clears
- [x] Results dialog "Next level →" jumps to the next level; "← Levels" returns to the map showing "1 / 21 levels cleared"
- [x] Level map has no portal-forbidden CTAs: no Publish, no gallery link, no Genesis claim, no docs link, no Steam/Discord/GitHub (checked the rendered page)
- [x] Language toggle EN ⇄ 中文 works in the portal build
- [x] Keyboard: Space replays from the results dialog (replay shortcut functional)
- [x] `-webkit-touch-callout: none` and `user-select: none` present in the built `game.css`
- [x] Performance: 10 s renderer trace across load — no tasks over 50 ms, main thread mostly idle (well within the 20 s time-to-playable budget)

## Sound on tab hidden

Verified by construction: `app/evo/sound.ts` synthesizes every sound on demand with short WebAudio envelopes (≤0.5 s). No looping audio nodes exist, and the game loop is rAF-driven, so a hidden tab schedules no new sounds. Nothing to pause.

## Still to verify manually (not automatable here)

- [ ] Safari (macOS) and mobile Safari landscape
- [ ] Edge (Chromium — same engine, expected fine)
- [ ] Low-end profile: reach first playable frame under 20 s on a throttled connection (bundle is ~1 MB uncompressed, ~350 KB gzipped, so there is large margin)
- [ ] Touch: place, erase, wire, rotate, replay all reachable without a keyboard
- [ ] Long-press shows no callout menu on a real device; safe-area insets on a notched phone in landscape
- [ ] Preview video (see below)

## Preview video

Done: `preview.mp4` — 20.3 s, 1920×1080 H.264, ~0.9 MB. Recorded from the real
build in the developer's Chrome via the browse tab recorder, then cut with
ffmpeg: 2.5 s cover intro → build view → full Level-1 flight and clear →
results with par scores → next-level build view. Blur-filled to 16:9, silent
track.

## Known deviations from Full Launch requirements (intentional for Basic Launch)

- No CrazyGames SDK: no `init()`, no `gameplayStart()/gameplayStop()`, no ads
- Landing is one press from gameplay: auto-entry lands directly in the build screen; pressing Fly (that press IS gameplay) starts it
- Local save only; CrazyGames data storage API not wired

## Full Launch upgrade notes

- Load `https://sdk.crazygames.com/crazygames-sdk-v3.js` only in the `crazygames/` entry, never in the itch or website builds
- Call `gameplayStart()` when Fly is pressed in a real level; `gameplayStop()` on completion, menus, pause and `visibilitychange` hidden
- Replace/augment the local save with CrazyGames data storage behind the same `WSave` shape
- Ad breaks only between levels or on retry, never mid-flight
