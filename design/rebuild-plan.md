# Rebuild plan: Energiewende in TypeScript

## The story (agreed)

1. Players open Energiewende in the browser, on a laptop or a phone.
2. The Godot web build is heavy: 10 MB download, lag at 2×, it crashed (WebGL object overflow, fixed for now). On phones it shrinks to half size, and toasts cover southern cities (München).
3. The rebuild runs smoothly at 2×, loads in about a second and fits phones properly, with the same rules and balance.

Data: rules, balance, cities, zones and routes come from `scripts/config.gd`, `scripts/geo.gd` and `scripts/sim/` and are ported 1:1. The 88 test functions (3,675 checks) are the spec. Saves stay in the browser. Feedback goes to the existing Cloudflare worker (`tools/feedback-worker`, unchanged).

## Stack

| Part | Choice | Why |
|---|---|---|
| Language, build | TypeScript, Vite | Small output, hashed file names (solves the cache problem by itself) |
| Simulation | Plain TypeScript, no framework, no DOM | Runs in tests and in a bot without a browser |
| Map | Canvas 2D | ~40 places, ~60 lines, ~600 beads: easy for Canvas 2D at 60 fps; no WebGL objects that can leak |
| Panels, cards, menus, toasts | HTML + CSS, Preact (3 KB) | Real text wrapping, tooltips, touch, responsive phone layout |
| Tests | Vitest (logic), Playwright (browser, screenshots, performance) | |
| Hosting | GitHub Pages, same repo | `tools/publish_web.sh` switches to `vite build` at the end |

Not three.js: the game is a flat 2D board. three.js would make lines with width, text and UI harder, not easier. PixiJS stays a fallback if a profile ever shows Canvas 2D is too slow.

## Architecture

```mermaid
flowchart LR
  A[1 sim/<br/>rules, flow, days] --> B[2 store<br/>revision counter]
  B --> C[3 map/ Canvas 2D<br/>layers: board, grid, moving]
  B --> D[4 ui/ HTML<br/>panels, cards, toasts]
  D -- actions --> A
  A --> E[5 save/<br/>localStorage]
  D --> F[6 feedback<br/>Cloudflare worker]
```

- **Steps 1–2:** The sim owns all state and bumps `revision` on every change. Map and UI redraw only when it changes.
- **Step 3:** Map layers:
  - Board (sea, zones, mountains): drawn once into an offscreen canvas.
  - Grid (lines, pieces, labels): redrawn on a revision change.
  - Moving parts (beads, rotors, smoke): every frame, cheap.
- **Step 4:** Toasts sit in a column at the top right, never over the map. On phones they are a thin strip at the top.
- **Phones:**
  - The map fills the screen; pinch and drag to zoom and pan.
  - The build tools are a bottom bar; the info card is a bottom sheet.

Folder: `web/` on main, next to the Godot project. Godot stays the published version until the rebuild reaches parity.

## Milestones

| # | What | Done when |
|---|---|---|
| M0 | Setup: Vite, TS, Vitest, Playwright, fonts (Fraunces, Nunito, OFL) | `npm test` and `npm run dev` work |
| M1 | Sim port: config, geo, flow solver, sim, undo, days, spawns, eco, achievements, imports, hub, save | All sim tests ported and green, **and** golden master equal (below) |
| M2 | Map: board, lines side by side, pieces, beads, labels without overlap, previews, pan/zoom | Screenshots match the Godot look; labels never overlap (ported test) |
| M3 | UI: left panel, top bar, info card, evening cards, menu, statistics, achievements, feedback, toasts, tooltips | Playwright plays a full day by clicks |
| M4 | Feel: background scenery, day/night, sounds (WebAudio), phone layout | Screenshots on a 390×844 phone and a 844×390 phone |
| M5 | Proof and switch: 30-min run at 2× on a big map, bot balance run, publish | p95 frame < 20 ms, no memory growth, bot results like Godot, Pages switched |

M2 and M3 can run in parallel after M1; both need only the sim.

**Golden master (M1):** the Godot sim exports a trace for fixed seeds (per game hour: delivered, green, coal, CO₂, unserved, per-node pressure, plus every spawn and evening choice). The TS sim must produce the same trace (within 1e-6). This proves the balance did not drift, which the ported tests alone cannot.

## Failure paths & concurrency

| Write / side effect | If it fails | If it runs twice at once | Protection | Test |
|---|---|---|---|---|
| Save game to `localStorage` (after every action, every 2 s, day end) | Quota full or private mode: `setItem` throws, old save stays (one `setItem` is atomic), toast "Speichern geht gerade nicht", game goes on | Two tabs with the same game overwrite each other | `BroadcastChannel` claim: the newest tab owns the save; the older tab stops autosaving and shows "Spiel ist in einem anderen Tab offen" | Quota error keeps the old save; two tabs: only the owner writes |
| Save settings | Same as above, defaults stay | Last write wins (harmless, same user) | One `setItem` | Round trip, defaults on error |
| Load save | Corrupt, foreign or old version: ignored, start menu without "Weiterspielen" | — | Version field and plausibility check (ported from `save_game.gd`) | Ported corrupt-save tests |
| Feedback POST (side effect) | Network or 4xx/5xx: text stays in the box, error shown, retry possible | Double click, retry after timeout | Button disabled while sending; one client `id` per message, the worker already ignores a known id | Double submit sends one id; failure keeps the text |
| Undo after a build | Refused undo changes nothing (ported tests) | — | All checks before any change (as in Godot) | Ported undo tests |

Owner and key: one save slot per browser origin, key `energiewende.save.v2`. Old Godot saves live in Godot's own IndexedDB and are not migrated: players start a new game once (the start menu says so).

## Risks

- **Label layout** (no-overlap placement, ~400 lines in `world_view.gd`) is the hardest port. Its tests are ported first.
- **Balance drift**: covered by the golden master.
- **Effort**: about 9,400 lines of GDScript. Realistic: several working sessions, M1 alone about one.

## Out of scope

- No new features during the port; fixes for south toasts and phone layout come from the new layout itself.
- No change to the feedback worker.

## Progress

### M0 + M1 done (2026-12-16)

- `web/`: Vite + TypeScript (strict) + Vitest.
  - `npm test` runs 105 tests (19 todo).
  - `npm run build` builds.
  - No Node types needed.
- `web/src/sim/`: the complete simulation, ported 1:1.
  - Godot's math: float32 `Vec2`, PCG32 random numbers, FastNoiseLite in single precision, Godot's `sort_custom` and printf rounding.
- **Golden master:** `tools/golden/trace.gd` writes 4 games to `web/test/golden/*.json`, and `web/test/golden.test.ts` replays them.
  - The 4 games: two token weeks, a money week, a real lost game, and 30+ scripted actions with undo, Bürger-PV, shutdown and imports.
  - Every hour, every node and every line match.
  - Changing one constant (line loss 0.0008 → 0.00081) makes all four fail.
- **Ported tests:**
  - `sim_part1`: 155 of 172 checks.
  - `sim_part2`: 198 of 253.
  - `save`: the save/load tests.
  - The remaining checks are map/UI or file storage. They are listed at the end of each test file under "Deferred to the map/UI milestone" and come with M2/M3.
- **Known limit:** `Math.sin` differs from Godot's libm by one bit at 6 hours of the day. `sim.ts` corrects them with a small table (`SIN_TICK_FIX`, values from macOS). Only matters for the golden master.
- **Old saves:** TS saves use class names (`"obj":"PowerNode"`), so they are not compatible with Godot saves (as planned).

### M2 done (2026-12-16)

- **`web/src/map/`**: the map drawn in Canvas 2D. Files:
  - `geometry.ts`: line paths and bundles, float32 as in Godot.
  - `layout.ts`: label layout.
  - `draw.ts`: drawing helpers.
  - `map_view.ts`: layers.
  - `camera.ts`: zoom 1–3×, pan, pinch.
  - `demo.ts`: screenshot scenarios as in `main.gd`, plus `&speed=N` and `&endless=1` for measuring.
- **Redraw rules:**
  - Board: only when the zone view or the camera changes.
  - Lines, pieces and labels: when the grid changes.
  - Beads, rotors and tint: every frame, as sprites.
- **Compared with Godot (hour 30, same section):**
  - Nearly pixel-identical; only the bead and rotor positions differ.
  - Godot's polygons are not antialiased, the canvas ones are.
  - Shadows are a canvas blur instead of Godot's linear fade.
- **Measured on a Mac in the browser pane:** 23 places, 19 lines, 2× speed, 20 s.
  - 0.29 ms per frame on average, 2.6 ms at worst.
  - Steady 120 fps, 7 MB heap, no console errors.
  - Zooming and panning: worst frame 5.3 ms.
  - Godot web build for comparison: 7.2 ms average, 21 ms worst.
- **Build:** 820 KB in total (the fonts are most of it). The JS is 33 KB gzipped; Godot was about 10 MB.
- **Tests:** `test/map.test.ts` ports the map checks. Still open: Selection, Hud, StatsPanel, Menu, Background (M3/M4).

### M3 done (2026-12-16)

- **`web/src/game/`**: the game logic, ported from `main.gd`, `selection.gd`, the logic of `menu.gd` and `feedback.gd`, and the data of `stats_panel.gd` and `balance_bar.gd`.
  - The UI reads it through the contract in `game/api.ts`.
- **Saving:** in `localStorage`, using the keys `energiewende.save.v2` and `energiewende.settings.v2`.
  - When a write fails, the old save stays and a toast says so once.
  - With two tabs open, the newest tab saves and the older tab says so.
- **Feedback:** each message keeps one id, so a double click or a retry sends it once.
- **`web/src/ui/`**: the interface in Preact and HTML.
  - Left panel.
  - Top bar above the map (no longer over it).
  - Right column with the buttons, statistics, toasts and info card. Toasts no longer cover the map (south cities).
  - Overlays: start, menu, evening cards, confirm, end, achievements, credits, feedback.
- **Click test** `npm run e2e` (`web/e2e/play_day.mjs`) runs in the installed Chrome via playwright-core and checks:
  - start, wind park, HGÜ line by dragging, info card, undo;
  - 2× until the evening, cards, day 2;
  - save, reload, "Weiterspielen";
  - no console errors.
  - Result: 13/13 ok. At 2×: 0.30 ms of work per frame, steady 60 fps, worst frame gap 16.8 ms.
- **Hour 30 matches Godot exactly** in the top bar: demand 13.7 GW, wind 4.5, sun 2.7, coal 5.3, reserve 12.7.
- **Godot bug found:** the statistics window counted every achievement as reached. Fixed in the new version.
- **Still open, M4:** scenery (`background.gd`), sounds (`audio.gd`), phone layout (portrait/landscape, rotate hint), then M5.

### M4 done (2026-12-16)

- **Scenery (`web/src/scenery/`):** sky, sun and moon, stars, hills with turbines, in a full-window canvas behind the page.
  - Cached; per frame only the rotors are drawn.
  - 0.2 ms per frame on average, 1.3 ms at worst.
- **Sounds (`web/src/audio/`):** the procedural sounds of `audio.gd` in WebAudio.
  - They start after the first click or key.
  - Sound off suspends the AudioContext, and a hidden tab suspends it too.
- **Phone layout (`web/src/ui/phone.tsx`, `layout.ts`):**
  - **Portrait:** status strip, compact balance bar, toast strip, map, tool bar and info sheet. The map lifts so the selected place stays above the sheet.
  - **Landscape:** tool rail on the left and a status/info column on the right.
  - **Touch:** long press works as a right click, with a ring. The hit radius is larger for fingers.
  - **Portrait fit:** the camera fits the land and the zones instead of the square board, so the map is about 35 % larger. Labels stay inside the visible area.
- **Smooth beads (`web/src/map/beads.ts`, also in Godot):** beads travel at constant speed and keep their colour. Play-test: "the beads jump at 2×".
- **Checks:**
  - `npm run e2e` (desktop) and `npm run e2e:phone` (390×844 touch, about 40 checks) pass.
  - 196 unit tests pass.
- **Open for M5:** one frame with ~23 ms of work per day at 2× (frame gaps still 16.8 ms in headless Chrome); find what it is. Tool help texts still say "Klicke"/"Rechtsklick" on phones.
