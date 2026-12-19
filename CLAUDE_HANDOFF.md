# Energiewende visual styles: handoff

## Context and working rules

Continue the existing work in `/Users/henrikelo/projs/energiewende`. The
branch is `visual-style-handoff` on `origin`, and the visual-style
implementation commit is `19b9c5feb5e1864f4babc55b1ab4042066fa0683`.
Fetch and switch to that branch to continue. This handoff is committed in a
subsequent commit on the same branch. This is a Vite/Preact/TypeScript game
in `web/`. The user wants to
compare and eventually choose between the original look and three cohesive,
concept-art-inspired styles:

1. Cosy Sunset / Cosy 16-bit Abendrot (`cosy`)
2. Minimal Pixel Grid (`minimal`)
3. Swiss Transit Blueprint (`swiss`)

**Important:** At handoff, the implementation is committed on the branch.
Two pre-existing untracked items, `roadmap/` and `scripts/style_system.gd`,
were left out and untouched. Inspect and preserve any existing working-tree
changes; do not reset, revert, overwrite, or assume they are disposable.

The user explicitly said **do not read `.env`**. Do not print or inspect it or
expose API keys. The user authorized generating additional art when useful;
the existing local generator can load the key from the environment without
revealing it. See `tools/ASSET_GENERATION.md`. Calls send prompts and supplied
reference images to Google and may cost money; use only user-authorized
references. No new art was generated for the latest HUD pass.
The user previously chose fresh text-only generation rather than sending the
concept art to Gemini; respect that preference and check before uploading
reference images to an external generator.

The user is concerned that previous assistants missed requirements or claimed
completion too early. Audit actual behavior and compare it visually with the
concepts. Clearly distinguish implemented changes from remaining
approximations; do not claim perfect fidelity based on tests alone.

## User's overarching goals

- Each style should feel like its concept throughout the game, not simply be
  the original map/UI with different colors: terrain, mountains, background,
  day/night cycle, buildings, power lines and animated energy, HUD, menus,
  overlays and evening cards should belong together.
- The style-check page should show a populated map and allow switching styles
  without losing the selected tab or preview state. The user wants to compare
  all elements comfortably rather than repeatedly scrolling.
- The moving sun should leave as the moon rises and reverse at sunrise.
  Minimal's sky should use pixel-art dithered blue/yellow/orange transitions.
- Power lines should retain meaningful original size/source colors, not only
  thickness; animated beads should also match each style. Lines should join
  cleanly and connect to turbine bases. Rotors must pivot around their hubs.
- Map frame and land/sea should remain visually clear, particularly in Swiss.
- The user liked the current redesigned battery: preserve it unless asked
  otherwise. Avoid duplicate baked-in and live charge bars. Solar panels
  should retain a consistent grounded silhouette at night.

## Concept references

These are outside the repository on this machine:

- `/Users/henrikelo/Downloads/Energiewende - Concept Arts/01_Selected_Cosy_16bit_Abendrot.png`
- `/Users/henrikelo/Downloads/Energiewende - Concept Arts/02_Selected_Minimal_16bit_Grid.png`
- `/Users/henrikelo/Downloads/Energiewende - Concept Arts/05_Selected_Swiss_Transit_Blueprint.png`
- Other curated art and sheets are in
  `/Users/henrikelo/Downloads/Energiewende - Concept Arts/`; game assets are
  under `web/public/styles/`.

The references are conceptual targets, not fixed maps. The game has multiple
countries and data-driven geometry, so preserve geographic correctness,
gameplay, responsiveness, and readability while improving fidelity.

## Implemented so far

- Four selectable visual styles and a populated comparison page at
  `/style-guide.html`, with map, game-interface/evening-card, and artwork
  previews. Style switching preserves preview state.
- Styled terrain, mountains, frames, pieces, and backgrounds. Swiss land and
  sea received distinct colors. The result remains an approximation: the user
  specifically felt the maps still resembled the original too closely.
- Minimal hour-driven pixel sky with dithered transitions and moving celestial
  bodies; day/night backgrounds also change in the other styles.
- Turbine rotor pivots and ground anchors were calibrated. Styled lines
  connect to bases; their size colors, overload semantics and animated,
  source-tinted curated bead artwork were preserved.
- The board frame is clipped against map contents. Battery and solar
  adjustments described above were made.
- The most recent pass styled desktop and mobile HUD status cards, stat icons,
  meters, touch controls and the day/night dial for all three new styles.
  Original retains its dial and hides the new decorative stat icons.
  Portrait phone labels were given extra room; warning borders remain red.
- Evening cards reuse the same `KeyStats` component. Existing UI work also
  includes themed panels, menus and a two-column Cosy desktop tool grid, but
  these surfaces should still be reviewed for concept fidelity.

## Known gaps and recommended next work

1. **Map fidelity is the clearest outstanding gap.** Compare all three styles
   against their concepts in the actual game and guide, including mountainous
   regions and multiple countries. Develop genuinely style-specific terrain,
   land/sea treatment, terrain-to-background integration, and map framing;
   don't just recolor the original geometry. Consider generated assets only
   where they improve the result; ensure they tile/clip cleanly and work with
   country geometry and day/night lighting.
2. **Audit the entire interface, not just the HUD.** Compare menus, cards,
   side panels, control states, overlays, toolbars, evening cards and mobile
   layouts against each concept. The latest pass improved them but was not a
   complete visual recreation. Ensure labels, warning/disabled/selected states
   and live game controls remain legible and usable.
3. **Visually recheck the user's specific complaints**: mountain shapes,
   rotor pivots at multiple angles, turbine bases and connections, border
   alignment, differently colored cables and beads, day/night motion, and
   solar/battery appearance. Existing tests provide useful regressions but do
   not prove all aesthetic requirements are satisfied.
4. Inspect the reference and curated sheets to identify any missing elements
   before generating assets. If an asset is genuinely missing, generate it
   using the existing local workflow and integrate and verify it; do not
   generate merely to claim new art exists.

## Key files

- `web/src/map/map_view.ts`: map rendering, styled boards, palettes and beads.
- `web/src/map/terrain.ts`, `pixel_terrain.ts`, `styled_mountains.ts`:
  terrain and mountain rendering.
- `web/src/map/styled_wind.ts`, `styled_line.ts`, `styled_beads.ts`,
  `styled_battery.ts`, `style_sprites.ts`: style-specific pieces and flow.
- `web/src/scenery/model.ts`, `scenery.ts`, `styles.ts`: background and
  hour-driven sky/celestial behavior.
- `web/src/ui/style_themes.css`, `style_art.ts`, `style_picker.tsx`: theme
  styling, curated artwork loading, style selection.
- `web/src/ui/left_panel.tsx`, `key_stats.tsx`, `phone.tsx`, `app.tsx`,
  `overlays.tsx`: HUD and UI surfaces. Base styles are in `style.css`.
- `web/src/lab/style_guide.tsx`, `style_guide_fixture.ts`, and
  `web/e2e/style_guide.mjs`: comparison and browser tests.
- `tools/ASSET_GENERATION.md`, `tools/generate-asset.mjs`: local Gemini
  asset-generation workflow; do not inspect `.env`.

Curated UI art loads asynchronously. The root gets `data-art-ready="true"`
when the themed artwork is ready; Original intentionally uses its fallback.
The styled sun/moon HUD icons indicate light level; the moving celestial
objects in the background are controlled separately.

## Preview and verification

At handoff, the Vite server responded at
`http://127.0.0.1:5173/style-guide.html`. It may not still be running in a
later session. If necessary, start it from the repository root with
`npm --prefix web run dev -- --host 127.0.0.1` and verify it responds.

Last checks passed on the current working tree:

```bash
npm --prefix web run build
npm --prefix web test -- test/styles.test.ts test/map.test.ts test/scenery.test.ts test/scenery_render.test.ts test/styled_beads.test.ts test/beads.test.ts test/styled_mountains.test.ts test/pixel_terrain.test.ts test/style_guide.test.ts test/game.test.ts test/save.test.ts test/line_order.test.ts
node web/e2e/style_guide.mjs
git diff --check
git diff --cached --check
```

The targeted suite reported 105 passing tests. Browser checks require a
running Vite server and Chrome; they covered style switching, map borders,
Swiss land/sea contrast, backgrounds, HUD day/night artwork, alert borders,
selected tools, evening-card stats, and responsive layouts in English and
German. These checks are a baseline, not a substitute for visual review.
