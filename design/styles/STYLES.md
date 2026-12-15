# Visual style candidates – Energiewende

Five mockups of the **same real game state** (`scene_problem.json`: day 2, 21:00, Hamburg short by 0.6 GW because its line from the wind park is full). Every page is 1280×720, self-contained, and inlines the scene JSON. Only web fonts are loaded from Google Fonts.

| # | File | Style |
|---|------|-------|
| 1 | `1_pixel.html` | Pixel-Netz: pixel art on a 640×360 canvas |
| 2 | `2_netzplan.html` | Netzplan: cyanotype blueprint / single-line diagram |
| 3 | `3_leitwarte.html` | Leitwarte: dark grid-operator mimic board |
| 4 | `4_skizze.html` | Skizzenbuch: ink and watercolour sketchbook |
| 5 | `5_brettspiel.html` | Brettspiel: printed board with wooden pieces under a desk lamp |

## Shared rules, the same in every mockup

- **Calm default view.** Consumers and coal plants show only their names and rings. Producers and hubs have no label.
- **Numbers only for problems.** A short area shows `delivered / demand GW` in red, directly under its own name (here Hamburg: `3.6 / 4.2 GW`). A full line (load ≥ 0.97) gets a red `flow / capacity GW` tag (`3.6 / 3.6 GW`). The tag sits above the line with a leader line pointing at the line's midpoint, so it never covers the nodes or Hamburg's own number. In the current game the pill sits on the line itself and covers both ends of this short line.
- **Lines.** Small and big lines are clearly different in every style: by width, and in four of the five styles also by form (double rail, hollow busbar, marker vs pen, wooden stick vs black cable). Where two lines share a corridor (wind parks → Umspannwerk), the small one is drawn beside the big one, like parallel metro lines. In the game it currently hides under the big line.
- **Flow dots.** These are static: spacing and colour mix follow the game's rule (`world_view.gd`). Green means renewable, brown means coal.
- **Rings.** The ring is green when an area is served. When it is short, an amber arc shows the served share, and an outer red arc shows the blackout timer (5 %). Coal plants show a brown output ring.
- **HUD.** A slim left panel shows the day (Tag 2 / 7), the time (21:00 Nacht), compact CO₂ and Öko meters, and the 8 tools with their counts from `summary.inventory`. Empty tools are dimmed and tool 1 is selected. A top balance bar shows green, coal and missing supply plus unused coal reserve, a demand marker, and the diagnosis "−0.6 GW: Strom wäre da, Trassen fehlen".
- **Ghost marker.** `scene_day.json`'s `upcoming` entry is *Hannover*, but Hannover is already built in the problem scene. The ghost therefore shows the next unbuilt tier-1 site, **Chemiedreieck**, placed with the game's own lon/lat projection at (739.8, 376.0). It reads "Bald: Chemiedreieck · in 3 h".
- **Night.** It is 21:00, so `darkness()` is 1. Each style shows night in its own way: a dusk palette, an underexposed print, the dark board itself, an indigo glaze, or lamp light.
- **Number format.** Numbers use a decimal point (`3.6`), the same as the game's `%.1f`. If the UI should be properly German, switch to a decimal comma in the game and in all mockups together.

## Why these five

Each one differs from flat-minimal and from the other four along at least two of these axes: light vs dark, flat vs material, precise vs hand-made, and low-res vs vector.

- **Pixel art** was required.
- **Blueprint** fits the grid-planning fantasy. It is precise and technical, and it is light-on-blue.
- **Control room** is the operator's view. It is dark and uses colour only for flow and alarms.
- **Sketchbook** is warm and human, the planner's notebook. It is the most "illustrated" of the five.
- **Board game** is tactile and toy-like, with physical depth.

I dropped a true isometric view. It skews the real map coordinates and makes "which number belongs to which node" harder. The board game gets the toy feel from extruded pieces instead and stays top-down.

**Not copied from any game.** Palettes, symbols and layouts were made for this game. The references are genres, standards and technique write-ups, not other games' art.

---

## 1 · Pixel-Netz (`1_pixel.html`)

**Idea:** A 16-bit strategy-handheld look at dusk. Every node is a tiny sprite, lines are hard 2 px / 4 px cables, wind and solar zones are Bayer-dithered, and lit windows and dithered city glow show that it is night.

**References**
- GDQuest, pixel art setup in Godot 4 (viewport stretch, integer scaling): https://www.gdquest.com/library/pixel_art_setup_godot4/
- Godot forum, integer-scale stretch: https://forum.godotengine.org/t/how-to-force-stretch-viewport-at-integer-scale/3716
- Lospec palette list (limited palettes): https://lospec.com/palette-list

**Palette** (24 colours, dusk)
`#1b1e2c` void · `#1b3253` sea · `#2c4f7c` waves · `#3c5640` land · `#46644a` land texture · `#b7a46c` coast · `#4f8cc9` river · `#5a5048` / `#7e7262` / `#e6e1d3` mountains · `#4a9c94` wind zone · `#2f7a86` wind zone at sea · `#b8973c` solar zone · `#12131c` ink · `#7c8396` / `#a7aec0` steel · `#e4ddc4` small cable · `#f2ecd8` white · `#52d86a` green · `#a8764f` / `#5e3f2c` coal · `#a083e6` storage · `#ff4d4d` / `#7d2230` red · `#ffb03a` amber · `#ffd95e` lit window

**Fonts:** Silkscreen (Jason Kottke), SIL Open Font License 1.1, from Google Fonts. It is drawn at 8 px and thresholded to hard pixels, and at 16 px (2×) for "TAG 2 / 7".

**Godot effort: M**
- Base resolution 640×360. Use stretch mode `viewport` with integer scaling, the nearest texture filter, and snap 2D transforms to pixels. Alternatively render only the map in a SubViewport and keep the HUD at full resolution.
- Nodes become a small sprite atlas (about 10 sprites, plus lit and unlit windows).
- Lines are `draw_line` / `draw_polyline` with integer widths at 45°/90° (the router already produces those angles). Antialiasing must stay off.
- Dithered zones come from a canvas shader with a Bayer matrix. Day and night come from a palette-swap shader (lookup texture) rather than a tint.
- The pixel font is imported with antialiasing off and hinting none.

**Readability**
- **+** Very calm, strong silhouettes. Red and amber pop against the muted dusk palette, and each kind is recognisable by its sprite.
- **−** 8 px text is the hard limit: long names ("RHEINISCHES REVIER") get wide, and no zoom is possible. Small rings (2 px) are less exact for reading the served share.

---

## 2 · Netzplan (`2_netzplan.html`)

**Idea:** The network as an engineering drawing. White technical ink on cyanotype blue with a drafting grid, IEC-style symbols (generator circle with "~", transformer as two circles, battery plates), hatching instead of colour fills, HVDC as a double rail, and a drawing title block.

**References**
- IEC 60617 graphical symbols database (generator and transformer symbols): https://library.iec.ch/iec60617
- Autodesk, IEC-60617 generator symbol preview: https://help.autodesk.com/cloudhelp/2022/ENU/AutoCAD-Electrical/files/GUID-09BE3BB5-9118-4302-8061-3888692E538F.htm
- Godot shader for hand-drawn highlight hatching on blueprints: https://godotshaders.com/?p=15564

**Palette**
`#173f70` paper · `#10305a` deep paper · `#1d4a80` land · `#eef4ff` ink · `#b9cdea` soft ink · `#7fa0cc` faint ink · `#8fb4e0` water hatch · `#9cc3ef` river · `#7fe0d0` wind hatch · `#ffe08a` solar stipple · `#6cf5a8` green · `#e7b57a` coal · `#c8a8ff` storage · `#ff6f61` red (coral) · `#ffc857` amber

**Fonts:** IBM Plex Mono 400/500/600 (IBM), SIL Open Font License 1.1, from Google Fonts.

**Godot effort: S**
- Everything is `_draw()`: `draw_polyline` and `draw_arc` in one ink colour.
- The double rail is `Geometry2D.offset_polyline` ±3 px.
- Hatching and stipple use a small canvas shader in world space (stripes or dots) on a Polygon2D or circle mask.
- The grid is a shader on the background ColorRect, plus a tiling noise texture for the paper.
- Night is a darker paper colour, a lerp.

**Readability**
- **+** Maximum clarity. One ink colour means the few colours left (green and brown flow, coral problems) carry all the meaning. Monospaced numbers line up, and the symbols are unambiguous once learned.
- **−** It is the least "warm", so it may feel like work rather than play. The IEC symbols need a one-time legend, and white-on-blue can be tiring over long sessions.

---

## 3 · Leitwarte (`3_leitwarte.html`)

**Idea:** You are the night shift in a grid control room. A dark mimic board with an LED dot-matrix map, where the potential zones are the faintly lit dots. The normal state stays grey (ISA-101 "high-performance HMI" idea). Rings are segmented LED rings, flow is glowing capsules, and problems are alarm tags coded by shape, colour and text together, never by colour alone.

**References**
- ISA, "The High Performance HMI" (grey normal state, colour for abnormal): https://www.isa.org/web/acom/article/the-high-performance-hmi
- Control.com, "Going Gray: A New HMI Standard": https://control.com/technical-articles/going-gray/
- Godot docs, environment and post-processing (glow in 2D with the Canvas background mode): https://docs.godotengine.org/en/4.4/tutorials/3d/environment_and_post_processing.html

**Palette**
`#0a0e13` background · `#0c1117` outside · `#070c12` sea · `#111921` land · `#3a4d5e` border · `#1c3b55` river · `#c5d2de` symbol ink · `#8394a6` soft · `#56677a` faint · `#1b2631` unlit LED · `#5d7083` small line · `#8ea3b6` big line (busbar) · `#2ee07f` green · `#b98a62` coal · `#a98bff` storage · `#ff4545` alarm red · `#ffb020` amber · `#3ad1e6` cyan (selection, upcoming)

**Fonts:** Chakra Petch 400/500/600 (Cadson Demak) and Share Tech Mono (Carrois Apostrophe), both SIL Open Font License 1.1, from Google Fonts.

**Godot effort: S–M**
- Segmented rings are a loop of `draw_arc`.
- The dot matrix is a shader on the land polygon: a grid of dots tinted by distance to the zone centres, passed as uniforms.
- Glow comes from WorldEnvironment glow with HDR 2D and the Canvas background mode, or cheaper, from an additive blurred copy of the flow layer.
- The HUD is a Theme with StyleBoxFlat.

**Readability**
- **+** The best "something is wrong" signal of all five: in a grey world, the red tag and the amber ring are seen instantly in peripheral vision. Night time comes for free, and numbers in a mono font are easy to compare.
- **−** Day and night look almost the same, so the day/night cycle needs another cue (clock, sun icon, solar parks dimming). A dark UI with glow can feel cold, and stacking glow effects can turn into neon soup if overused.

---

## 4 · Skizzenbuch (`4_skizze.html`)

**Idea:** The planner's sketchbook. Watercolour washes for the land, sea and potential zones, with pigment pooling at the edges. Wobbly ink lines: a fine pen for small lines, a broad marker for HVDC. Hand-drawn icons, handwriting, and a red pencil for problems (circled timer, wavy underline, a pinned paper note for the full line). Night is an indigo glaze. The HUD is taped-on paper cards.

**References**
- Godot shader "Line Jitter / Stroke Shake" (hand-drawn boil for 2D): https://godotshaders.com/shader/line-jitter-stroke-shake-effect/
- Godot shader "Squigglevision": https://godotshaders.com/shader/squigglevision/
- Godot shader "wobly 2D": https://godotshaders.com/shader/wobly-2d-sokpop-based/

**Palette**
`#f3ead6` paper · `#fbf5e6` card · `#3b332c` ink · `#7b6f62` soft ink · `#6fa0c4` sea wash · `#e2d2a8` land wash · `#56a89e` wind bloom · `#ecb240` solar bloom · `#b09670` mountain wash · `#5f93b8` river · `#3f9b5a` green · `#8b5e3c` coal · `#7c5bb5` storage · `#c8382c` red pencil · `#d9822b` amber · `#f2c75c` lamp yellow (windows, marker)

**Fonts:** Patrick Hand (Patrick Wagesreiter) and Caveat 500/700 (Impallari Type), both SIL Open Font License 1.1, from Google Fonts.

**Godot effort: M–L**
- Wobble means a seeded, jittered copy of every polyline, rebuilt only when the network changes. An optional "boil" shader re-seeds it at 6–8 fps.
- Watercolour is a Polygon2D with a paper texture and an edge-darkening shader (distance to edge, plus noise).
- The night glaze uses CanvasModulate or a multiply ColorRect.
- The biggest cost is art: the icons should really be hand-drawn by an illustrator and imported as textures. Procedural doodles only go so far.

**Readability**
- **+** The friendliest and most inviting of the five. The red pencil for problems feels natural ("someone marked this"), and the handwritten numbers are big.
- **−** Handwriting is slower to read than a UI font, and the wobble and texture add visual noise, so the "calm" rule must be enforced hard. Small and big lines differ by thickness only, which is subtle when zoomed out.

---

## 5 · Brettspiel (`5_brettspiel.html`)

**Idea:** A printed game board on a walnut table at night, under a desk lamp. Consumers are wooden pieces: red discs for housing, blue-grey cubes for industry. Coal plants are black octagons, wind parks are white discs, and solar parks are blue tiles. Small lines are light wooden sticks and big lines are thick black cables. Flow is little glass beads. Rings are printed pip tracks, the blackout timer is a red arc with a little red cube on it, and names sit on printed name plates. Problems are red cardboard tokens placed on the board. The balance bar is a printed score track with a wooden pawn for demand.

**References**
- Stonemaier Games on distinct, high-contrast pieces on a map: https://stonemaiergames.com/?p=25651
- "18xx tiles and 18xx maps" (map readability: one or two facts per spot): https://medium.com/grandtrunkgames/mawgd4-18xx-tiles-and-18xx-maps-8a409bba4230
- Godot docs, 2D lights and shadows (desk-lamp night): https://docs.godotengine.org/en/4.5/tutorials/2d/2d_lights_and_shadows.html
- Godot shader "2D Drop Shadow": https://godotshaders.com/shader/2d-drop-shadow/

**Palette**
`#4a3020` table · `#e9dcc0` board · `#b49b6e` board edge · `#ddcda8` outside print · `#f3e8cc` land · `#a9cfd0` sea · `#d7ecea` wave print · `#6fa3c0` river · `#7a5a3a` border · `#3a2e22` ink · `#7a6a55` soft · `#409696` wind halftone · `#dea028` solar halftone · `#d9b07a` / `#9c7244` stick · `#34363f` / `#6a6e7c` cable · `#c0533f` housing piece · `#5f7590` industry piece · `#3a3330` coal piece · `#2e4a78` solar tile · `#7a5bb5` storage · `#3f9e5e` green · `#8a5a3a` coal · `#c0392b` red token · `#e08a1e` amber

**Fonts:** Fraunces 600/800 (Undercase Type) and Nunito 600/700/800 (Vernon Adams), both SIL Open Font License 1.1, from Google Fonts.

**Godot effort: M**
- Pieces are small pre-rendered sprites (top face, side, baked shadow) or `_draw()` shapes with an offset darker copy for the extrusion.
- Shadows come from the 2D drop-shadow shader or a blurred offset copy.
- The board, linen and wood are tiling textures.
- The lamp at night is a CanvasModulate (dark blue) plus one PointLight2D, or a radial gradient multiply overlay.
- Beads are a gradient texture.

**Readability**
- **+** Every node kind has its own shape *and* material, so you learn it at a glance. Name plates make it unmistakable which name and which number belong to which node. Problem tokens look "placed on top", the clearest separation between map and alert.
- **−** It is the busiest of the five: depth, shadows and textures compete with the data. Pieces must stay small or crowded areas (Rhein-Ruhr with battery and solar) get cramped. The lamp vignette darkens the corners and the left panel at night.

---

## Mischstil (6/7)

The direction picked from style 5, rebuilt on the game's own map:

- **Map:** the flat map from the game (`shots/9_aufgeraeumt.png`), with no board print. That means cream land `#f6f3ec` with a `#c9c1b2` border, flat sea `#dbe6ea`, neighbour land `#e7e2d7`, soft three-step zone circles (wind `#2d9cb3`, solar `#f0a32a`), rivers `#a9c7d6`, flat mountains `#ddd5c6` with `^` marks, and the game's night tint `rgba(23,31,64,0.22)`. The map sits on a rounded "map board" (x 292–982) that casts a shadow onto the background.
- **Pieces and UI** come from style 5: wooden/token pieces, sticks for small lines, black cables for big lines, glass beads for flow, red number badges, name plates, the player-card panel with coin tokens for counts, and the score-track balance bar with a pawn for demand.
- **Fonts:** the bundled `assets/fonts/Fraunces.ttf` (headings) and `assets/fonts/Nunito.ttf` (text), both SIL OFL 1.1, loaded with `@font-face` from `../../assets/fonts/`. The pages make no network requests.
  - Over HTTP (e.g. `python3 -m http.server` in the project root) both fonts load. I checked this.
  - Opened directly as `file://`: not checked. Some browsers block font files from a parent folder, and viewers that turn the page into a `data:` URL cannot resolve the relative path. In both cases the fallback font shows.
- **Label layout (fixes the style 5 overlap):** every label, badge and tag is a rectangle, placed in priority order: problem badges, then full-line tags, then names, then "Bald". A position is only accepted if it touches no piece or ring (the full outer radius including the timer and piece depth), no earlier label, no UI box, and stays inside the board. Positions that cross a line are avoided when another free one exists. A test on all seven pages with the real fonts found 0 overlaps. In style 5 the "Bald: Chemiedreieck" card now sits under its marker instead of over the Rhein-Ruhr plate.
- **Shared code:** all seven pages come from one template. Only `VARIANT` (a/b/c) and `BG` change.

### Varianten (gleicher neutraler Hintergrund)

| File | Name | What changes |
|---|---|---|
| `6a_holzfiguren.html` | **Holzfiguren** | Closest to style 5: wooden pieces 4 px deep with a soft shadow, a printed pip track (14 pips) as the supply ring, a red timer cube, glass beads, printed cream name plates in Fraunces. |
| `6b_flache_marken.html` | **Flache Marken** | Built for maximum readability. Flat tokens only 1.5 px deep with a hint of shadow, the game's continuous ring arc instead of pips, flat beads with a white rim (as in the game), and labels as plain Nunito text on a cream halo with no box. Problems are flat red badges. The panel is light and flat. |
| `6c_spielzeugkiste.html` | **Spielzeugkiste** | Chunky glossy toy pieces, 7 px deep and 12 % larger, in saturated colours. Housing is a little red house, industry a blue factory block with lit windows, coal a cooling tower with an orange rim. Thick donut rings, thicker sticks (yellow-orange) and cables (black with a yellow stripe), glossy beads, white pill name plates with a colour dot for the piece kind, coloured tool icons and big gold coins in the panel. |

**Neutral background:** a dark slate gradient (`#3b4350` → `#272d36`) with a faint dot grid.

### Hintergründe (alle mit Variante 6a)

All four are night scenes, darkened and low in contrast so the bright map stays the focus. They are drawn procedurally on the canvas: no image files.

| File | Background | Drawing |
|---|---|---|
| `7a_solarfeld.html` | **Solarfeld** | A top-down PV field: rows of dark blue modules (6×3 cells) with silver frames, dark grass aisles, alternate rows offset, a diagonal moonlight sheen, and a dark veil over everything. |
| `7b_windpark.html` | **Windpark** | A night sky with stars and a crescent moon, three layers of rolling hills, and turbine silhouettes sized by distance, each with a red aviation light. |
| `7c_hochspannung.html` | **Hochspannung** | High-voltage pylons (Donau type, lattice with two cross-arms) with sagging cables sweeping behind the board, a small pylon line along the horizon, and a faint orange town glow. |
| `7d_schaltplan.html` | **Schaltplan** | A grid-operator schematic: traces with 45° turns on a 20 px grid, a few heavier busbars and faint green "live" lines, and ends with junction dots, transformer symbols and earth symbols. |

### What it would take in Godot

- **Map:** already in the game (`world_view.gd` `_draw_map`). Only the rounded board frame with its shadow is new: a Panel with StyleBoxFlat (corner radius, shadow) behind the map node, and the map clipped with `clip_children`.
- **Pieces: M.**
  - The best approach is pre-rendered sprites per kind (top face, side and baked shadow; about 7 sprites per variant), plus a colour-modulated ring drawn in `_draw()`.
  - Alternatively draw them in `_draw()`: extrusion is the shape drawn several times 1 px lower in the side colour, then the top face. The variant 6c gloss is a gradient texture.
  - Pip, arc and donut rings are `draw_circle` / `draw_arc` loops.
- **Lines and beads: S.**
  - Sticks are two `draw_polyline` calls: a darker edge, then a lighter core.
  - Cables are one thick polyline plus a highlight or stripe.
  - The shadow is the same polyline offset by (2, 3) in a transparent dark colour.
  - Beads are a small radial-gradient texture drawn with `draw_texture`.
- **Label layout: S–M.** Port the placer as one function in `world_view.gd`:
  - It collects node circles (`node_radius` plus ring and timer), the balance-bar rectangle and the board bounds.
  - It sizes each label with `Font.get_string_size`, tries candidate rectangles in priority order, and draws the winners.
  - Run it only when nodes, lines or problems change, not every frame. Badges and plates are `draw_style_box` with a StyleBoxFlat.
- **UI: S.** A Theme with Fraunces and Nunito as FontFiles from `assets/fonts` (the variable axes are set with `FontVariation`), StyleBoxFlat cards with shadow and an inset bottom border, and coin tokens as small TextureRects or `_draw()` ellipses.
- **Backgrounds: S each.**
  - Draw once into a `SubViewport` (or bake to a texture at startup) behind the map. Nothing animates, except optionally blinking aviation lights in 7b (one shader parameter).
  - 7a is a tiling texture of one module block. 7b and 7c are a handful of Polygon2D and Line2D shapes. 7d is a seeded random walk drawn into a texture.
  - For a day version, lerp the sky and darkness per hour with the game's `darkness()`.
