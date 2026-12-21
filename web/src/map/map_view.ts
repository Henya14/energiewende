// Port of scripts/world_view.gd: draws the map board, the grid and the
// animated power flow. Reads the sim only.
// Look: the flat game map on a rounded board, with wooden board-game pieces,
// sticks (small lines), black cables (HVDC) and glass beads for the flow.
//
// Layers, bottom to top, as Godot's LAYERS: board, night, dusk, streaks,
// pulse, under, beads, over, anim. Still ones are cached in offscreen
// canvases at the camera's device resolution:
// - board: redrawn when show_zone_kind or the camera / canvas size changes;
// - pulse, under, over (red rims, lines, pieces, labels): when netSignature()
//   changes (every flow solve, every hover or selection change) or the camera;
// - night/dusk tint (one polygon fill), streaks, beads (pre-rendered sprites
//   via drawImage) and anim: every frame, cheaply.
// The constructor touches no DOM, so tests can use a MapView in Node.
import * as Config from "../sim/config";
import { Kind as K, LineSize } from "../sim/config";
import { PI, TAU, clampf, fmod, fposmod, formatFixed, lerpf, roundi, smoothstep } from "../sim/gdmath";
import * as Geo from "../sim/geo";
import type { PowerLine } from "../sim/power_line";
import type { PowerNode } from "../sim/power_node";
import { Rng } from "../sim/random";
import type { LinePreview, PlacePreview, Sim } from "../sim/sim";
import { Vec2 } from "../sim/vec2";
import type { Camera } from "./camera";
import { drawIncidents } from "./incidents_draw";
import {
  type ColorLike,
  type RGBA,
  type StyleBox,
  arc,
  circle,
  context2d,
  css,
  darkened,
  dashedLine,
  fillRect,
  hex,
  lerpColor,
  lightened,
  line,
  makeCanvas,
  polygon,
  polyline,
  rgba,
  roundRectPath,
  styleBox,
  text,
  textOutline,
  withAlpha,
  type P,
} from "./draw";
import {
  BOARD,
  FULL_LOAD,
  LinePaths,
  aimedPath,
  centroid,
  circle as circlePoly,
  clipToConvex,
  haloRadius,
  hasPoint,
  lineWidth,
  instanceId,
  lineAt as lineAtPaths,
  nodeAt as nodeAtSim,
  nodeExtent,
  nodeRadius,
  orthogonal,
  ringRadius,
  roundedRect,
  shifted,
  twinBands,
} from "./geometry";
import { type FontSpec, LabelLayout, type LayoutState, type Measure, PLATE_H, PLATE_LINE_H, type Placed, ROW_GAP, type Row, rowFont } from "./layout";
import { type BeadTrack, newTrack, stepBeads } from "./beads";
import { isShort } from "./shortage";
import { EASE_SECONDS, gameDaylight, rotorSpeed } from "./weather";
import * as Rules from "../sim/rules";
import * as Blackout from "../sim/blackout";
import { L } from "../i18n";
import { batteryChargeFraction, dropFringe, extractSprites, loadStyleSprites, MapSprite, nodeSpriteKey, spriteAnchor, type SpriteSet } from "./style_sprites";
import { drawStyledLine } from "./styled_line";
import { batteryDrop, drawStyledBattery } from "./styled_battery";
import { drawZoneMark, COSY_PEAKS, PIXEL_PEAKS, pictureScale, pieceRadius, drawCosyCoast, drawLandShadow, drawMountainSprites, drawParchmentFrame, drawRelief, drawStation, drawSwissHighlands, nightVeil, pieceScale } from "./styled_board";
import { windSpriteLayout } from "./styled_wind";
import { drawStyledMountains } from "./styled_mountains";
import { drawPixelTerrain, pixelLand } from "./pixel_terrain";
import { createStyledBeadSprites, hasCuratedBeadArtwork, loadFlowBeadArtwork } from "./styled_beads";

/** The drag preview's "no target yet" reason. sim.ts and game.ts set it as
 * L("Ziel wählen", "Pick a target"), so it is compared in the page's language
 * (and as the German key, for previews made before translation). */
function isPickTarget(reason: string): boolean {
  return reason === "Ziel wählen" || reason === L("Ziel wählen", "Pick a target");
}

/** Play-test 4 "Energy Vibe": the lit supply ring and its spark. */
const C_ENERGY = "#21c45d";
const C_SPARK = "#ffd21f";
/** The glow of green and storage power on the lines. */
const C_GLOW_GREEN = "#3cff7a";
const C_GLOW_BLUE = "#5cc8ff";
const C_GLOW_EMBER = "#ff8a3d";

/** Night tint over the board at full night (pieces and labels stay untinted). */
export const NIGHT_TINT = 0.36;
/** Wind park rotors: radians per second at an average breeze. */
export const ROTOR_SPEED = 4.5;
export const STREAKS = 16;
/** Glass bead picture: made for this radius, with room for the shadow. */
export const BEAD_R = 4.0;
/** Room around the bead in its sprite: the glow of the energy beads. */
export const BEAD_PAD = 5.0;

const C_NIGHT = rgba(0.09, 0.12, 0.25);
const SHADOW = rgba(0.08, 0.05, 0.03, 0.3);

export type LayerKey = "board" | "night" | "dusk" | "streaks" | "pulse" | "under" | "beads" | "over" | "anim";
/** Bottom to top. "pulse" holds the red rims of full lines; it is drawn with
 * the grid but blinks through its opacity, so blinking costs no redraw. */
export const LAYERS: readonly LayerKey[] = ["board", "night", "dusk", "streaks", "pulse", "under", "beads", "over", "anim"];

/** Load colour of a line: green up to half, then amber, red when full. */
export function loadColor(ratio: number): RGBA {
  if (ratio < 0.5) return hex(Config.C_GREEN);
  if (ratio < 0.8) return lerpColor(Config.C_GREEN, Config.C_AMBER, (ratio - 0.5) / 0.3);
  return lerpColor(Config.C_AMBER, Config.C_DANGER, clampf((ratio - 0.8) / 0.17, 0.0, 1.0));
}

/** What main.gd puts into drag_preview: a sim line preview, or {} (nothing). */
export type DragPreview = Partial<LinePreview> & { size?: number };
export type PlacePreviewLike = Partial<PlacePreview>;

// --- Still map data (world_view.gd _ready) -------------------------------------------

interface BoardData {
  boardPoly: Vec2[];
  outline: Vec2[];
  /** Main land and islands. */
  lands: Vec2[][];
  seas: Vec2[][];
  mountains: { polys: Vec2[][]; center: Vec2 }[];
  rivers: Vec2[][];
  zones: Geo.Zone[];
  /** per zone: per ring: clipped polygons */
  zonePolys: Vec2[][][][];
}

let _boardData: BoardData | null = null;
let _boardCountry = "";

/** The still map of the active country (rebuilt when the country changes). */
export function boardData(): BoardData {
  if (_boardData !== null && _boardCountry === Geo.countryId()) return _boardData;
  _boardCountry = Geo.countryId();
  const boardPoly = roundedRect(BOARD, Config.BOARD_RADIUS);
  const clip = (poly: Vec2[]): Vec2[][] => clipToConvex(poly, boardPoly);
  const seas: Vec2[][] = [];
  for (const sea of Geo.seas()) seas.push(...clip(sea));
  const mountains = Geo.mountains().map((m) => ({ polys: clip(m.poly), center: centroid(m.poly) }));
  const zones = Geo.zones();
  const zonePolys = zones.map((z) => {
    const rings: Vec2[][][] = [];
    for (let i = 0; i < 3; i++) rings.push(clip(circlePoly(z.center.x, z.center.y, z.radius * (1.0 - i * 0.22), 40)));
    return rings;
  });
  _boardData = { boardPoly, outline: Geo.outline(), lands: Geo.landParts(), seas, mountains, rivers: Geo.rivers(), zones, zonePolys };
  return _boardData;
}

// --- Text measuring ---------------------------------------------------------------------

/** A measurer for the label layout that asks a canvas (cached per text and font). */
export function canvasMeasure(): Measure {
  const ctx = context2d(makeCanvas(1, 1));
  const cache = new Map<string, { w: number; h: number }>();
  return (s: string, f: FontSpec) => {
    const key = `${f.weight} ${f.size}px ${f.family}|${s}`;
    let m = cache.get(key);
    if (m === undefined) {
      if (cache.size > 4000) cache.clear();
      ctx.font = `${f.weight} ${f.size}px ${f.family}`;
      const tm = ctx.measureText(s);
      m = { w: tm.width, h: f.size * 1.3 };
      cache.set(key, m);
    }
    return m;
  };
}

/** Deterministic measurer without a canvas (tests): width = chars * size * 0.55. */
export function fakeMeasure(s: string, f: FontSpec): { w: number; h: number } {
  return { w: [...s].length * f.size * 0.55, h: f.size * 1.3 };
}

// --- Label boxes (world_view.gd _box) ------------------------------------------------------

const BOXES: Record<"plate" | "ghost" | "badge_side" | "badge", StyleBox> = {
  plate: {
    bg: Config.C_PLATE,
    borderColor: rgba(0.48, 0.35, 0.23, 0.65),
    borderWidth: 1,
    radius: 3,
    shadowColor: rgba(0.08, 0.05, 0.03, 0.18),
    shadowSize: 2,
    shadowOffset: [1, 1.5],
  },
  ghost: { bg: Config.C_PLATE, radius: 3 },
  badge_side: { bg: Config.C_DANGER_DARK, radius: 6, shadowColor: rgba(0.08, 0.05, 0.03, 0.35), shadowSize: 4, shadowOffset: [2, 3] },
  badge: { bg: Config.C_DANGER, radius: 6 },
};

const BOARD_BOX: StyleBox = {
  bg: Config.C_BOARD,
  radius: Config.BOARD_RADIUS,
  shadowColor: rgba(0.05, 0.04, 0.03, 0.5),
  shadowSize: 22,
  shadowOffset: [0, 10],
};

interface MapPalette {
  board: string;
  land: string;
  sea: string;
  mountain: string;
  river: string;
  border: string;
  ink: string;
  softInk: string;
  plate: string;
  plateEdge: string;
}

const MAP_PALETTES: Readonly<Record<string, MapPalette>> = {
  cosy: { board: "#d9bd8e", land: "#8f9c4c", sea: "#cfdccb", mountain: "#d8bc99", river: "#5f9fb5", border: "#a77a57", ink: "#50352e", softInk: "#806351", plate: "#fff0cf", plateEdge: "#a96847" },
  minimal: { board: "#d5e0cd", land: "#eaecd6", sea: "#b7d0cc", mountain: "#c7cdbc", river: "#9cbfbd", border: "#6f8a80", ink: "#263d4c", softInk: "#5e7779", plate: "#f6f1dc", plateEdge: "#91a69b" },
  swiss: { board: "#e8efee", land: "#fffaf0", sea: "#b9dbe3", mountain: "#e4e9e5", river: "#6d9fac", border: "#67828c", ink: "#172d48", softInk: "#4b6170", plate: "#f9f8f2", plateEdge: "#a6b6b7" },
};

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

interface Layer {
  canvas: AnyCanvas;
  ctx: Ctx;
  dirty: boolean;
  /** Something was drawn into it (skip the blit if not). */
  used: boolean;
}

interface Pulse {
  pos: Vec2;
  t: number;
}

export class MapView implements LayoutState {
  sim: Sim | null = null;
  time = 0.0;

  // Set by the page (main.gd in Godot) for previews and highlights.
  hoverNode = -1;
  hoverLine = -1;
  /** The hovered line would be upgraded on click (green), not demolished (red). */
  hoverUpgrade = false;
  selectedNode = -1;
  /** Cached Sim.flowLinks of the picked node (see _drawFlowLinks). */
  private _links: { key: string; nodes: [number, number][]; lines: Set<number> } | null = null;
  dragFrom = -1;
  dragPos: Vec2 = Vec2.ZERO;
  dragPreview: DragPreview = {};
  placeKind = -1;
  placePos: Vec2 = Vec2.ZERO;
  placePreview: PlacePreviewLike & { keep?: { path: Vec2[] }[]; drop?: number[] } = {};
  /** The node being moved: no dashed link to itself, its lines drawn to the new spot. */
  placeExcept = -1;
  showZoneKind = -1;
  /** Line whose numbers are shown because the mouse is over it. */
  infoLine = -1;
  /** Lit up from the statistics window (hover over a row). */
  focusLine = -1;
  focusNode = -1;
  /** Tab toggles numbers on every line. */
  showAllNumbers = false;
  pulses: Pulse[] = [];
  /** Extra reach for a finger (phones and tablets): set by the page on touch screens. */
  touchPad = 0.0;

  /** Design space -> screen. Without one, draw() maps design pixels 1:1. */
  camera: Camera | null = null;
  /** 0..1, eases towards 1 while a place lacks power: the rest of the map
   * (zones, streaks, beads) gets quieter and the short places get a red ring
   * (play-test: "too much happening, hard to tell which city lacks power"). */
  shortFade = 0.0;
  private _anyShort = false;

  /** Drawn line paths (with bundle offsets), rebuilt only when lines change. */
  readonly paths = new LinePaths();
  readonly labels: LabelLayout;

  // Weather, eased like the background (EASE_SECONDS) so nothing jumps.
  private _light = 1.0;
  private _wind = 0.5;
  private _easedSim: Sim | null = null;
  private _rotor = 0.0;
  private _rng = new Rng(11);
  // Wind streaks drifting over the board; fixed pool, no allocation per frame.
  private _streakX = new Float64Array(STREAKS);
  private _streakY = new Float64Array(STREAKS);
  private _streakAge = new Float64Array(STREAKS);
  private _streakLife = new Float64Array(STREAKS);

  // Layer state (world_view.gd _refresh_layers).
  private _layers: Record<"board" | "pulse" | "under" | "over", Layer> | null = null;
  private _netSig = "";
  private _zoneSig = "";
  private _camVersion = -1;
  private _boardDirty = true;
  private _gridDirty = true;
  private _nightAlpha = 0.0;
  private _duskAlpha = 0.0;
  private _pulseAlpha = 1.0;
  private _shapeCache = new Map<string, Vec2[]>();
  private _beadSprites = new Map<string, AnyCanvas>();
  private _beadScale = 0;
  private readonly _beadArtwork = new Map<string, HTMLCanvasElement>();
  private readonly _beadLoading = new Set<string>();
  private _segLenCache = new WeakMap<Vec2[], { lens: Float64Array; total: number }>();
  private _style = "original";
  private _sprites: SpriteSet | null = null;
  private readonly _styleSprites = new Map<string, SpriteSet>();
  private _cosyTerrain: HTMLImageElement | null = null;
  /** Painted mountain ranges per style, cut from a generated 4x3 sheet. */
  private readonly _peaks = new Map<string, HTMLCanvasElement[]>();

  constructor(measure?: Measure) {
    const measureText = measure ?? (typeof document !== "undefined" ? canvasMeasure() : fakeMeasure);
    this.labels = new LabelLayout((text, font) => measureText(text, this._mapFont(font)));
    for (let i = 0; i < STREAKS; i++) {
      this._spawnStreak(i);
      this._streakAge[i] = this._randf() * this._streakLife[i];
    }

  }

  private _mapFont(font: FontSpec): FontSpec {
    return this._style === "minimal" || this._style === "swiss" ? { ...font, family: "Nunito" } : font;
  }

  setStyle(style: string): void {
    if (this._style === style) return;
    this._style = style;
    this.paths.setToCentres(style === "swiss");
    this._beadScale = 0;
    this._sprites = this._styleSprites.get(style) ?? null;
    this._gridDirty = true;
    this._boardDirty = true;
    this.labels.layoutSig = "";
    if (hasCuratedBeadArtwork(style) && !this._beadArtwork.has(style) && !this._beadLoading.has(style)) {
      this._beadLoading.add(style);
      void loadFlowBeadArtwork(style).then((artwork) => {
        if (artwork === null) throw new Error(`Missing energy-bead artwork for style ${style}`);
        this._beadArtwork.set(style, artwork);
        if (this._style === style) this._beadScale = 0;
      }).catch((error: unknown) => console.error("Could not load energy-bead artwork", error))
        .finally(() => this._beadLoading.delete(style));
    }
    if (style === "cosy" && this._cosyTerrain === null && typeof Image !== "undefined") {
      const terrain = new Image();
      this._cosyTerrain = terrain;
      terrain.onload = () => { if (this._style === "cosy") this._boardDirty = true; };
      terrain.onerror = () => console.error("Could not load Cosy map terrain");
      terrain.src = `${import.meta.env.BASE_URL}styles/cosy/relief.jpg`;
    }
    if ((style === "cosy" || style === "minimal") && !this._peaks.has(style) && typeof Image !== "undefined") this._loadPeaks(style);
    if (style === "original" || this._sprites !== null || typeof Image === "undefined") return;
    void loadStyleSprites(style).then((sprites) => {
      this._styleSprites.set(style, sprites);
      if (this._style === style) {
        this._sprites = sprites;
        this._gridDirty = true;
      }
    }).catch((error: unknown) => console.error("Could not load map style", error));
  }

  private _loadPeaks(style: string): void {
    this._peaks.set(style, []);
    const image = new Image();
    image.onload = () => {
      const cells = Array.from({ length: 12 }, (_, i) => i);
      this._peaks.set(style, [...extractSprites(image, cells).values()].map(dropFringe));
      this._boardDirty = true;
    };
    image.onerror = () => console.error(`Could not load the ${style} mountains`);
    image.src = `${import.meta.env.BASE_URL}styles/${style}/mountains.jpg`;
  }

  /** line id -> path with the parallel offset applied (also used for hit tests) */
  get drawnPaths(): Map<number, Vec2[]> {
    return this.paths.drawnPaths;
  }

  // --- Per frame (world_view.gd _process) -------------------------------------------------

  update(delta: number): void {
    this.time += delta;
    this._beadDt += delta * this.flowRate;
    this.labels.layoutAge += delta;
    this._updateWeather(delta);
    this.labels.layoutFrames += 1;
    this._anyShort = false;
    if (this.sim !== null) for (const n of this.sim.nodes.values()) if (isShort(n)) { this._anyShort = true; break; }
    // About 0.6 s in, 1 s out: a short flicker of a shortage does not flash.
    const target = this._anyShort ? 1.0 : 0.0;
    const rate = this._anyShort ? 1.0 / 0.6 : 1.0 / 1.0;
    this.shortFade = target > this.shortFade ? Math.min(target, this.shortFade + rate * delta) : Math.max(target, this.shortFade - rate * delta);
    for (const p of this.pulses) p.t += delta;
    if (this.pulses.length > 0) this.pulses = this.pulses.filter((p) => p.t < 2.4);
    this._refreshLayers();
  }

  private _updateWeather(delta: number): void {
    const sim = this.sim;
    if (sim === null) return;
    const light = gameDaylight(sim.hourOfDay());
    const wind = sim.wind();
    if (sim !== this._easedSim) {
      this._easedSim = sim;
      this._light = light;
      this._wind = wind;
    } else {
      const k = 1.0 - Math.exp(-delta / EASE_SECONDS);
      this._light = lerpf(this._light, light, k);
      this._wind = lerpf(this._wind, wind, k);
    }
    this._rotor = fposmod(this._rotor + delta * ROTOR_SPEED * rotorSpeed(this._wind), TAU * 100.0);
    const [vx, vy] = this._streakVelocity();
    for (let i = 0; i < STREAKS; i++) {
      this._streakAge[i] += delta;
      this._streakX[i] += vx * delta;
      this._streakY[i] += vy * delta;
      if (this._streakAge[i] >= this._streakLife[i]) this._spawnStreak(i);
    }
  }

  /** 1 = day, 0 = night, eased. Public for tests. */
  daylight(): number {
    return this._light;
  }

  private _streakVelocity(): [number, number] {
    // Westerly wind, a little downhill on the map.
    const s = 20.0 + 120.0 * this._wind;
    return [1.0 * s, 0.12 * s];
  }

  /** RandomNumberGenerator.randf(). */
  private _randf(): number {
    return Math.fround(this._rng.next() * 2 ** -32);
  }

  private _spawnStreak(i: number): void {
    const ax = BOARD.x + 60;
    const ay = BOARD.y + 60;
    const aw = BOARD.w - 120;
    const ah = BOARD.h - 120;
    this._streakX[i] = ax + this._randf() * aw * 0.8;
    this._streakY[i] = ay + this._randf() * ah;
    this._streakAge[i] = 0.0;
    this._streakLife[i] = this._randf() * (4.2 - 2.2) + 2.2;
  }

  addPulse(pos: Vec2): void {
    this.pulses.push({ pos, t: 0.0 });
  }

  /** Per frame: only the moving layers; the grid when the sim or the
   * selection changed; the board when the zone highlight changed. */
  private _refreshLayers(): void {
    const hasSim = this.sim !== null;
    this._nightAlpha = (hasSim ? 1.0 - this._light : 0.0) * NIGHT_TINT;
    const dusk = hasSim ? 1.0 - Math.abs(this._light * 2.0 - 1.0) : 0.0;
    this._duskAlpha = dusk > 0.02 ? dusk * 0.08 : 0.0;
    this._pulseAlpha = 0.7 + 0.3 * Math.sin(this.time * 5.0);
    // The board also changes with the country (a new game on another map).
    const zoneSig = `${this.showZoneKind}|${Geo.countryId()}`;
    if (zoneSig !== this._zoneSig) {
      this._zoneSig = zoneSig;
      this._boardDirty = true;
    }
    const sig = this.netSignature();
    // Labels also follow the numbers a few times a second while time runs.
    if (sig !== this._netSig) {
      this._netSig = sig;
      this._gridDirty = true;
    }
  }

  /** Everything the grid layers show. Public for tests. */
  netSignature(): string {
    const sim = this.sim;
    if (sim === null) return "none";
    const soon = sim.areasAhead().map((a) => a.name).join();
    return `[${instanceId(sim)}, ${sim.revision}, ${sim.lines.size}, ${sim.nodes.size}, ${sim._nextId}, ${this.hoverNode}, ${this.hoverLine}, ${this.hoverUpgrade}, ${this.selectedNode}, ${this.infoLine}, ${this.focusNode}, ${this.focusLine}, ${this.showAllNumbers}, ${this.dragFrom}, ${this.placeKind}, ${this.showZoneKind}, "${soon}"]`;
  }

  // --- Hit tests ----------------------------------------------------------------------------

  nodeAt(p: Vec2): number {
    if (this.sim === null) return -1;
    return nodeAtSim(this.sim, p, this.touchPad);
  }

  lineAt(p: Vec2): number {
    if (this.sim !== null) this.paths.ensure(this.sim);
    return lineAtPaths(this.paths.drawnPaths, p, this.touchPad);
  }

  // --- Label layout ---------------------------------------------------------------------------

  /** Labels as last laid out. */
  get layout(): Placed[] {
    return this.labels.layout;
  }

  /** world_view.gd _make_layout(): a fresh layout (also used by tests). */
  /** The board minus 6 px (Godot's HARD_AREA), cut to what the screen shows
   * at zoom 1 (phone portrait shows only the land, see Camera.fitRect). */
  private _labelArea(): { x: number; y: number; w: number; h: number } {
    const hard = { x: BOARD.x + 6, y: BOARD.y + 6, w: BOARD.w - 12, h: BOARD.h - 12 };
    if (this.camera === null) return hard;
    const v = this.camera.fitView();
    const x0 = Math.max(hard.x, v.x + 4);
    const y0 = Math.max(hard.y, v.y + 4);
    const x1 = Math.min(hard.x + hard.w, v.x + v.w - 4);
    const y1 = Math.min(hard.y + hard.h, v.y + v.h - 4);
    return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : hard;
  }

  makeLayout(): Placed[] {
    this.paths.ensure(this.sim!);
    return this.labels.makeLayout(this, this.paths);
  }

  // --- Drawing ----------------------------------------------------------------------------------

  /**
   * Draws the map into `ctx` (a canvas in device pixels). Re-renders the
   * cached layers that are out of date, then composites all layers.
   */
  draw(ctx: CanvasRenderingContext2D): void {
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const cam = this.camera;
    const tf: [number, number, number, number, number, number] = cam !== null ? cam.deviceTransform() : [1, 0, 0, 1, 0, 0];
    const scale = tf[0];
    const layers = this._ensureLayers(W, H);
    const camVersion = cam !== null ? cam.version : 0;
    if (camVersion !== this._camVersion) {
      this._camVersion = camVersion;
      this._boardDirty = true;
      this._gridDirty = true;
    }
    const sim = this.sim;
    if (sim !== null) this.paths.ensure(sim);

    if (this._boardDirty) {
      this._boardDirty = false;
      this._paint(layers.board, tf, (c) => this._drawBoard(c));
    }
    if (this._gridDirty) {
      this._gridDirty = false;
      this._paint(layers.pulse, tf, (c) => (sim !== null ? this._drawFullRims(c, sim) : false));
      this._paint(layers.under, tf, (c) => {
        if (sim === null) return false;
        for (const n of sim.nodes.values()) this._drawRing(c, n);
        this._drawLines(c, sim);
        return true;
      });
      this._paint(layers.over, tf, (c) => {
        if (sim !== null) {
          for (const n of sim.nodes.values()) this._drawNode(c, n, sim);
          const lab = this.labels;
          lab.area = this._labelArea();
          const sig = `${LabelLayout.signature(this)}|${lab.area.x.toFixed(1)},${lab.area.w.toFixed(1)}`;
          if (lab.layoutDue(sig)) {
            lab.layout = lab.makeLayout(this, this.paths);
            lab.layoutAge = 0.0;
            lab.layoutFrames = 0;
            lab.layoutSig = sig;
          }
          this._drawLayout(c, lab.layout);
        }
        if (this._style === "original") polyline(c, boardData().boardPoly, rgba(1, 1, 1, 0.18), 1.0, true);
        return true;
      });
    }

    // Composite, bottom to top.
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1.0;
    ctx.drawImage(layers.board.canvas, 0, 0);
    ctx.setTransform(...tf);
    const bp = boardData().boardPoly;
    // Quieter background while a place lacks power: a land-coloured veil over
    // zones and seas, under the night tint (so night stays night); streaks and
    // beads fade too. Pieces, lines and labels stay sharp.
    if (this.shortFade > 0.001) polygon(ctx, bp, withAlpha((this._style === "cosy" ? "#f2dfb6" : MAP_PALETTES[this._style]?.land) ?? Config.C_LAND, (this._style === "cosy" ? 0.3 : 0.55) * this.shortFade));
    // night, dusk: the board polygon in the tint colour, like the layer modulate.
    if (this._nightAlpha > 0.001) {
      const veil = nightVeil(this._style);
      polygon(ctx, bp, veil ? withAlpha(veil.color, this._nightAlpha * veil.strength) : withAlpha(C_NIGHT, this._nightAlpha));
    }
    if (this._duskAlpha > 0.0) polygon(ctx, bp, rgba(0.95, 0.55, 0.25, this._duskAlpha));
    if (sim !== null) {
      ctx.globalAlpha = 1.0 - 0.7 * this.shortFade;
      this._drawStreaks(ctx);
      ctx.globalAlpha = 1.0;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (layers.pulse.used) {
      ctx.globalAlpha = Math.max(0, Math.min(1, this._pulseAlpha));
      ctx.drawImage(layers.pulse.canvas, 0, 0);
      ctx.globalAlpha = 1.0;
    }
    if (layers.under.used) ctx.drawImage(layers.under.canvas, 0, 0);
    if (sim !== null) {
      ctx.setTransform(...tf);
      this._ensureBeadSprites(scale);
      ctx.globalAlpha = 1.0 - 0.45 * this.shortFade;
      for (const l of sim.lines.values()) {
        const path = this.paths.drawnPaths.get(l.id);
        if (path !== undefined) this._drawFlowBeads(ctx, l, path);
      }
      ctx.globalAlpha = 1.0;
      // Beads advance by the time since the last draw, once per frame.
      this._beadDt = 0.0;
      if (this._beadTracks.size > sim.lines.size) {
        for (const id of this._beadTracks.keys()) if (!sim.lines.has(id)) this._beadTracks.delete(id);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    ctx.drawImage(layers.over.canvas, 0, 0);
    if (sim !== null) {
      ctx.setTransform(...tf);
      this._drawAnimated(ctx, sim);
    }
    ctx.restore();
  }

  private _ensureLayers(W: number, H: number): Record<"board" | "pulse" | "under" | "over", Layer> {
    const make = (): Layer => {
      const canvas = makeCanvas(W, H);
      return { canvas, ctx: context2d(canvas), dirty: true, used: false };
    };
    if (this._layers === null) {
      this._layers = { board: make(), pulse: make(), under: make(), over: make() };
      this._boardDirty = true;
      this._gridDirty = true;
    } else if (this._layers.board.canvas.width !== W || this._layers.board.canvas.height !== H) {
      for (const l of Object.values(this._layers)) {
        l.canvas.width = W;
        l.canvas.height = H;
      }
      this._boardDirty = true;
      this._gridDirty = true;
    }
    return this._layers;
  }

  /** Clears a cached layer and draws into it in design coordinates. */
  private _paint(layer: Layer, tf: [number, number, number, number, number, number], fn: (c: Ctx) => boolean): void {
    const c = layer.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
    c.setTransform(...tf);
    layer.used = fn(c);
    layer.dirty = false;
  }

  // --- Board ----------------------------------------------------------------------------------

  private _drawBoard(c: Ctx): boolean {
    const d = boardData();
    const lands = this._style === "minimal" ? pixelLand(d.lands) : d.lands;
    const palette = MAP_PALETTES[this._style];
    const boardStyle: StyleBox = this._style === "swiss"
      ? { ...BOARD_BOX, bg: palette.board, radius: 5, borderColor: "#a6b6b7", borderWidth: 1, shadowSize: 5, shadowOffset: [0, 2] }
      : this._style === "minimal"
        ? { ...BOARD_BOX, bg: palette.board, radius: 4, borderColor: "#344859", borderWidth: 2, shadowSize: 4, shadowOffset: [0, 2] }
      : palette ? { ...BOARD_BOX, bg: palette.board } : BOARD_BOX;
    styleBox(c, BOARD.x, BOARD.y, BOARD.w, BOARD.h, boardStyle);
    if (this._style === "cosy") {
      styleBox(c, BOARD.x + 5, BOARD.y + 5, BOARD.w - 10, BOARD.h - 10, { bg: "#f2dfb6", radius: 2 });
      drawParchmentFrame(c, BOARD);
    }
    if (this._style !== "original") {
      const inset = this._style === "cosy" ? 22 : boardStyle.borderWidth ?? 0;
      const radius = this._style === "cosy" ? 0 : Math.max(0, boardStyle.radius - inset);
      c.save();
      c.beginPath();
      roundRectPath(c, BOARD.x + inset, BOARD.y + inset, BOARD.w - inset * 2, BOARD.h - inset * 2, radius);
      c.clip();
    }
    for (const sea of d.seas) polygon(c, sea, palette?.sea ?? Config.C_SEA);
    if (this._style === "cosy") drawLandShadow(c, d.lands);
    for (let i = 0; this._style === "original" && i < d.zones.length; i++) {
      const z = d.zones[i];
      const strong = this.showZoneKind === z.kind;
      const col = z.kind === K.WIND ? Config.C_WIND : Config.C_SOLAR;
      for (const ring of d.zonePolys[i]) for (const poly of ring) polygon(c, poly, withAlpha(col, strong ? 0.16 : 0.07));
    }
    for (const land of lands) polygon(c, land, palette?.land ?? Config.C_LAND);
    if (this._style === "cosy" && this._cosyTerrain?.complete && this._cosyTerrain.naturalWidth > 0) {
      drawRelief(c, this._cosyTerrain, d.lands, BOARD);
    }
    if (this._style === "minimal") drawPixelTerrain(c, lands, BOARD);
    if (this._style === "swiss") {
      c.save();
      c.beginPath();
      c.rect(BOARD.x + 2, BOARD.y + 2, BOARD.w - 4, BOARD.h - 4);
      c.clip();
      for (let x = BOARD.x; x <= BOARD.x + BOARD.w; x += 16) line(c, x, BOARD.y, x, BOARD.y + BOARD.h, withAlpha("#8ea6a9", 0.22), 0.6);
      for (let y = BOARD.y; y <= BOARD.y + BOARD.h; y += 16) line(c, BOARD.x, y, BOARD.x + BOARD.w, y, withAlpha("#8ea6a9", 0.22), 0.6);
      c.restore();
    }
    // Re-tint zones on land (the land polygon covers them).
    for (let i = 0; this._style === "original" && i < d.zones.length; i++) {
      const z = d.zones[i];
      if (z.offshore ?? false) continue;
      const strong = this.showZoneKind === z.kind;
      const col = z.kind === K.WIND ? Config.C_WIND : Config.C_SOLAR;
      for (const ring of d.zonePolys[i]) for (const poly of ring) polygon(c, poly, withAlpha(col, strong ? 0.15 : 0.06));
    }
    const styledMountains = this._style === "cosy" || this._style === "minimal" || this._style === "swiss";
    if (styledMountains) {
      const ranges = d.mountains.flatMap((m) => m.polys);
      if (this._style === "cosy") drawMountainSprites(c, this._peaks.get("cosy") ?? [], ranges, lands, COSY_PEAKS);
      else if (this._style === "minimal") drawMountainSprites(c, this._peaks.get("minimal") ?? [], ranges, lands, PIXEL_PEAKS);
      else {
        if (this._style === "swiss") drawSwissHighlands(c, ranges, lands);
        drawStyledMountains(c, ranges, lands, this._style);
      }
    }
    for (const r of d.rivers) {
      if (this._style === "cosy") polyline(c, r, "#3d5f63", 4.6);
      polyline(c, r, palette?.river ?? "#a9c7d6", this._style === "cosy" ? 3.0 : 2.0);
    }
    if (!styledMountains) {
      for (const m of d.mountains) {
        for (const poly of m.polys) polygon(c, poly, palette?.mountain ?? Config.C_MOUNTAIN);
        for (const dx of [-10.0, 0.0, 10.0]) {
          const bx = m.center.x + dx;
          const by = m.center.y + 3;
          if (hasPoint(BOARD, bx, by)) {
            polyline(c, [new Vec2(bx - 4, by), new Vec2(bx, by - 6), new Vec2(bx + 4, by)], palette?.softInk ?? "#b4a993", 1.5);
          }
        }
      }
    }
    if (this._style === "cosy") drawCosyCoast(c, lands);
    else for (const land of lands) polyline(c, land, palette?.border ?? Config.C_BORDER, 2.0, true);
    for (let i = 0; this._style !== "original" && i < d.zones.length; i++) {
      const z = d.zones[i];
      drawZoneMark(c, d.zonePolys[i], z.kind === K.WIND, this.showZoneKind === z.kind, this._zoneSignAvoid());
    }
    if (this._style !== "original") c.restore();
    return true;
  }

  /** Light streaks drifting with the wind: more and faster when it blows, none
   * in a calm. Under lines and pieces, so they never hide the game. */
  private _drawStreaks(c: Ctx): void {
    const active = STREAKS * smoothstep(0.12, 0.85, this._wind);
    if (active <= 0.0) return;
    const [vx, vy] = this._streakVelocity();
    const vl = Math.hypot(vx, vy);
    const dx = vx / vl;
    const dy = vy / vl;
    const length = 24.0 + 36.0 * this._wind;
    // Pencil strokes by day, pale ones at night; straight and tapered.
    const col = lerpColor(Config.C_INK_SOFT, "#e4ecf2", 1.0 - this._light);
    const endX = BOARD.x + BOARD.w;
    const endY = BOARD.y + BOARD.h;
    for (let i = 0; i < STREAKS; i++) {
      const px = this._streakX[i];
      const py = this._streakY[i];
      const tipX = px + dx * length;
      const tipY = py + dy * length;
      // Fade out before the board edge instead of popping off it.
      const edge = Math.min(endX - 24.0 - tipX, endY - 24.0 - tipY);
      const fade = clampf(active - i, 0.0, 1.0) * Math.sin((PI * this._streakAge[i]) / this._streakLife[i]) * clampf(edge / 40.0, 0.0, 1.0);
      if (fade <= 0.01) continue;
      for (let k = 0; k < 3; k++) {
        const a = (length * k) / 3.0;
        const b = (length * (k + 1)) / 3.0;
        line(c, px + dx * a, py + dy * a, px + dx * b, py + dy * b, withAlpha(col, (0.15 + 0.25 * k) * fade), 1.0 + 0.4 * k);
      }
    }
  }

  // --- Lines and flow ---------------------------------------------------------------------------

  private _drawLines(c: Ctx, sim: Sim): void {
    const dp = this.paths.drawnPaths;
    for (const l of sim.lines.values()) {
      const w = lineWidth(l.size) * (this._style === "minimal" ? 1.35 : 1);
      if (this._style === "swiss") polyline(c, dp.get(l.id)!, "#fdfcf7", w + 4.0);
      else if (this._style === "cosy") {
        polyline(c, dp.get(l.id)!, withAlpha("#ffe9a0", 0.22), w + 9.0);
        polyline(c, dp.get(l.id)!, withAlpha("#3b2a1c", 0.55), w + 2.0, false, 1, 2);
      } else polyline(c, dp.get(l.id)!, SHADOW, w, false, 2, 3);
    }
    this._drawTwinCasings(c, sim);
    for (const l of sim.lines.values()) {
      const path = dp.get(l.id)!;
      if (l.auto) {
        // Free link inside a park cluster: a short plain cable.
        if (!drawStyledLine(c, path, this._style, 5.0, LineSize.SMALL)) {
          polyline(c, path, Config.C_INK, 5.0);
          polyline(c, path, Config.C_PLATE, 1.6);
        }
        continue;
      }
      const big = l.size === LineSize.BIG;
      const w = lineWidth(l.size) * (this._style === "minimal" ? 1.35 : 1);
      const full = l.loadRatio() >= FULL_LOAD;
      if (l.id === this.hoverLine) {
        const hc = this.hoverUpgrade ? withAlpha(Config.C_GREEN, 0.45) : withAlpha(Config.C_DANGER, 0.35);
        polyline(c, path, this.dragFrom === -1 ? hc : withAlpha(Config.C_INK, 0.2), w + 7.0);
      }
      // Colour by load as a rim around the cable; the red rims of full lines
      // are on the "pulse" layer (_drawFullRims).
      if (!full && Math.abs(l.flow) > 0.05) {
        const styled = this._style !== "original";
        polyline(c, path, withAlpha(loadColor(l.loadRatio()), styled ? 0.38 : 0.55), w + (styled ? 3.0 : 5.0));
      }
      if (!full && drawStyledLine(c, path, this._style, w, l.size)) {
        continue;
      }
      if (big) {
        polyline(c, path, full ? Config.C_DANGER_DARK : Config.C_CABLE[0], w);
        polyline(c, path, full ? "#f08a7a" : Config.C_CABLE[1], 2.0, false, -1, -1.6);
      } else {
        polyline(c, path, full ? Config.C_DANGER_DARK : Config.C_STICK[1], w);
        polyline(c, path, full ? Config.C_DANGER : Config.C_STICK[0], w - 2.0);
        // The middle line: a wooden stick like the small one, wider, with a thin
        // brown stripe down the middle (play-test 4; a black core split it into
        // two strips that looked thinner than the small line).
        if (l.size === LineSize.MEDIUM) polyline(c, path, full ? Config.C_DANGER_DARK : Config.C_STICK[1], 1.2);
      }
    }
  }

  /** Play-test 4: "two lines on the same connection should be bundled
   * visually": one soft casing around lines that run edge to edge (twinBands). */
  private _drawTwinCasings(c: Ctx, sim: Sim): void {
    for (const { path, width } of twinBands(sim, this.paths.drawnPaths)) {
      // Round ends and corners, so it reads as one soft band (the screenshot
      // check found hard square corners).
      c.save();
      c.beginPath();
      c.moveTo(path[0].x, path[0].y);
      for (let i = 1; i < path.length; i++) c.lineTo(path[i].x, path[i].y);
      c.strokeStyle = css(withAlpha(Config.C_INK, 0.13));
      c.lineWidth = width;
      c.lineCap = "round";
      c.lineJoin = "round";
      c.stroke();
      c.restore();
    }
  }

  /** Full lines: a wide red rim with a dark edge. Blinks via the layer's
   * opacity, so it is drawn only when the grid changes. */
  private _drawFullRims(c: Ctx, sim: Sim): boolean {
    let any = false;
    for (const l of sim.lines.values()) {
      if (l.auto || l.loadRatio() < FULL_LOAD) continue;
      const w = lineWidth(l.size);
      const path = this.paths.drawnPaths.get(l.id)!;
      polyline(c, path, withAlpha(Config.C_DANGER_DARK, 0.75), w + 12.0);
      polyline(c, path, Config.C_DANGER, w + 8.0);
      any = true;
    }
    return any;
  }

  private _segLens(path: Vec2[]): { lens: Float64Array; total: number } {
    let e = this._segLenCache.get(path);
    if (e === undefined) {
      const lens = new Float64Array(Math.max(0, path.length - 1));
      let total = 0.0;
      for (let i = 0; i < lens.length; i++) {
        lens[i] = path[i].distanceTo(path[i + 1]);
        total += lens[i];
      }
      e = { lens, total };
      this._segLenCache.set(path, e);
    }
    return e;
  }

  /** One smooth bead track per line (src/map/beads.ts explains why). */
  private _beadTracks = new Map<number, BeadTrack>();
  private _beadDt = 0.0;
  /** Game speed factor for the beads (1 = normal, 2 = fast, 0 = paused); set
   * by the frame loop from Game.flowRate. */
  flowRate = 1.0;

  private _drawFlowBeads(c: Ctx, l: PowerLine, path: Vec2[]): void {
    const f = l.flow;
    if (Math.abs(f) < 0.05 || path.length < 2) {
      this._beadTracks.delete(l.id);
      return;
    }
    const dir = f > 0 ? 1 : -1;
    const load = clampf(l.loadRatio(), 0.0, 1.0);
    const { lens, total } = this._segLens(path);
    const mix = [Math.max(0.0, l.flowBySource[0] * dir), Math.max(0.0, l.flowBySource[1] * dir), Math.max(0.0, l.flowBySource[2] * dir)];
    let track = this._beadTracks.get(l.id);
    if (track === undefined) {
      // A new track starts at a line-specific phase, so parallel lines do not march in step.
      track = newTrack(dir, fposmod(l.id * 0.37, 1.0));
      this._beadTracks.set(l.id, track);
    }
    const beads = stepBeads(track, this._beadDt, load, dir, total, mix);
    // Play-test 4: "whether a line is full no longer shows, the bright light
    // of the power outshines the red". On a full line (the ones with a red rim,
    // _drawFullRims) the beads get smaller and see-through and lose their comet
    // tails, so the red rim and the red cable stay readable under them.
    const full = !l.auto && l.loadRatio() >= FULL_LOAD;
    const r = (l.size === LineSize.BIG ? 4.0 : 3.4) * (full ? 0.75 : 1.0) * (this._style === "swiss" ? 0.6 : this._style !== "original" ? 0.82 : 1);
    const alphaBefore = c.globalAlpha;
    if (full) c.globalAlpha = alphaBefore * 0.5;
    const half = (BEAD_R + BEAD_PAD) * (r / BEAD_R);
    const sprites = [this._beadSprites.get(Config.C_GREEN)!, this._beadSprites.get(Config.C_STORAGE)!, this._beadSprites.get(Config.C_COAL)!];
    const trail = [C_GLOW_GREEN, C_GLOW_BLUE, C_GLOW_EMBER];
    // _point_along: travel distance d (from the line's sending end) to a map point.
    const at = (d: number): [number, number] => {
      let rest = dir > 0 ? d : total - d;
      let i = 0;
      for (; i < lens.length; i++) {
        if (rest <= lens[i] || i === lens.length - 1) break;
        rest -= lens[i];
      }
      const t = clampf(rest / Math.max(lens[i], 0.001), 0.0, 1.0);
      const a = path[i];
      const bb = path[i + 1];
      return [a.x + (bb.x - a.x) * t, a.y + (bb.y - a.y) * t];
    };
    for (const b of beads) {
      const [x, y] = at(b.d);
      // Play-test 4 "Energy Vibe" for every bead: a short comet tail and a
      // little pulse. Coal power glows as an orange ember, not green.
      if (!full) {
        for (let k = 1; k <= 5; k++) {
          const back = b.d - k * r * 0.85;
          if (back < 0) break;
          const [tx, ty] = at(back);
          circle(c, tx, ty, r * (0.95 - k * 0.15), withAlpha(trail[b.color], (0.62 - k * 0.11) * (this._style === "swiss" ? 0.35 : this._style !== "original" ? 0.7 : 1)));
        }
      }
      const pulse = 1.0 + 0.12 * Math.sin(this.time * 9.0 + b.id * 1.7);
      const h = half * pulse;
      c.drawImage(sprites[b.color], x - h, y - h, h * 2, h * 2);
    }
    c.globalAlpha = alphaBefore;
  }

  /** The bead pictures, one per colour, at the current resolution (Godot's
   * bead_texture: shadow, body, lighter core and a small highlight). */
  private _ensureBeadSprites(scale: number): void {
    if (this._beadScale === scale && this._beadSprites.size > 0) return;
    this._beadScale = scale;
    const artwork = this._beadArtwork.get(this._style);
    if (artwork) {
      this._beadSprites = createStyledBeadSprites(this._style, scale, artwork);
      return;
    }
    this._beadSprites.clear();
    const units = (BEAD_R + BEAD_PAD) * 2.0; // 14 design px for a bead of radius 4
    const px = Math.max(4, Math.ceil(units * scale));
    const q = px / units;
    for (const col of [Config.C_GREEN, Config.C_STORAGE, Config.C_COAL]) {
      const cv = makeCanvas(px, px);
      const g = context2d(cv);
      g.setTransform(q, 0, 0, q, 0, 0);
      const m = units / 2;
      {
        // An energy orb: a soft glow (rings fading out), a bright body and a
        // hot core. Rings instead of a gradient: drawn once per scale.
        // Coal: a glowing ember (dark body, orange glow, yellow core).
        const coal = col === Config.C_COAL;
        const glow = col === Config.C_GREEN ? C_GLOW_GREEN : col === Config.C_STORAGE ? C_GLOW_BLUE : C_GLOW_EMBER;
        for (let k = 5; k >= 1; k--) circle(g, m, m, BEAD_R + k * 0.95, withAlpha(glow, 0.07 + (5 - k) * 0.025));
        circle(g, m, m, BEAD_R, coal ? col : lightened(col, 0.15));
        circle(g, m, m, BEAD_R * 0.72, glow);
        circle(g, m, m, BEAD_R * 0.42, coal ? "#ffe2a8" : "#f4fff6");
      }
      this._beadSprites.set(col, cv);
    }
  }

  // --- Pieces -------------------------------------------------------------------------------------

  private _shape(kind: string, r: number): Vec2[] {
    const key = `${kind}${formatFixed(r, 1)}`;
    const hit = this._shapeCache.get(key);
    if (hit !== undefined) return hit;
    let pts: Vec2[] = [];
    switch (kind) {
      case "disc":
        pts = circlePoly(0, 0, r, 28);
        break;
      case "square":
        pts = roundedRect({ x: -r, y: -r, w: r * 2, h: r * 2 }, Math.min(3.0, r * 0.4));
        break;
      case "oct":
        for (let k = 0; k < 8; k++) {
          const a = PI / 8 + (k * PI) / 4;
          pts.push(new Vec2(Math.cos(a) * r, Math.sin(a) * r));
        }
        break;
      case "tile":
        pts = roundedRect({ x: -r, y: -r * 0.72, w: r * 2, h: r * 1.44 }, 2.0);
        break;
      case "house":
        pts = [
          [-0.85, 0.85],
          [-0.85, -0.1],
          [0, -0.95],
          [0.85, -0.1],
          [0.85, 0.85],
        ].map(([x, y]) => new Vec2(x * r, y * r));
        break;
      case "factory":
        pts = [
          [-1, 0.85],
          [-1, -0.2],
          [-1.0 / 3, -0.8],
          [-1.0 / 3, -0.2],
          [1.0 / 3, -0.8],
          [1.0 / 3, -0.2],
          [1, -0.8],
          [1, 0.85],
        ].map(([x, y]) => new Vec2(x * r, y * r));
        break;
    }
    this._shapeCache.set(key, pts);
    return pts;
  }

  /** Wooden piece: soft shadow, stacked side for depth, then the top face. */
  private _piece(c: Ctx, kind: string, px: number, py: number, r: number, top: ColorLike, side: ColorLike, depth = 4): void {
    const shape = this._shape(kind, r);
    polygon(c, shape, rgba(0.08, 0.05, 0.03, 0.12), px + 3, py + 5 + depth, 1.08);
    polygon(c, shape, rgba(0.08, 0.05, 0.03, 0.22), px + 2, py + 3 + depth);
    for (let k = depth; k > 0; k--) polygon(c, shape, side, px, py + k);
    polygon(c, shape, top, px, py);
    polyline(c, shape, rgba(1, 1, 1, 0.22), 1.0, true, px, py, 0.9);
  }

  /** Under the lines: hover highlight, curtailment ring, supply pips, timer. */
  private _drawRing(c: Ctx, n: PowerNode): void {
    const p = n.pos;
    const r = nodeRadius(n);
    if (n.id === this.selectedNode || n.id === this.hoverNode) circle(c, p.x, p.y, nodeExtent(n) + 4.0, withAlpha(Config.C_INK, 0.1));
    if (n.curtailed > 0.2 && n.curtailed > n.available * 0.2) {
      for (let i = 0; i < 8; i++) {
        const a0 = (i * TAU) / 8.0;
        arc(c, p.x, p.y, r + 8, a0, a0 + TAU / 16.0, withAlpha(Config.C_INK_SOFT, 0.75), 2.0);
      }
    }
    if (n.isConsumer()) {
      this._pips(c, n, n.servedRatio(), false);
      this._timer(c, n);
    } else if (n.kind === K.COAL || n.kind === K.NUCLEAR || n.kind === K.GAS) {
      this._pips(c, n, n.available > 0.0 ? clampf(n.produced / n.available, 0.0, 1.0) : 0.0, true);
    }
  }

  /** Points the wind and sun signs keep clear of: every place, and for a
   * standing wind turbine its tower and rotor above the node as well. */
  private _zoneSignAvoid(): P[] {
    const points: P[] = [];
    for (const n of this.sim?.nodes.values() ?? []) {
      points.push(n.pos);
      if (n.kind !== K.WIND) continue;
      const tall = this._style === "swiss" ? 0 : nodeRadius(n) * pieceScale(this._style) * 1.8;
      for (const k of [0.35, 0.7, 1.0]) points.push({ x: n.pos.x, y: n.pos.y - tall * k });
    }
    return points;
  }

  /** Swiss station roundel radius. */
  private _stationRadius(n: PowerNode): number {
    return (n.kind === K.HOUSING || n.kind === K.INDUSTRY ? nodeRadius(n) : Math.max(10, nodeRadius(n))) * 1.2;
  }

  /** Where a wind turbine stands: its foot on the node; on a Swiss roundel
   * it stands inside the roundel, the rotor turning in its upper half. */
  private _windLayout(n: PowerNode, tower: HTMLCanvasElement, rotor: HTMLCanvasElement) {
    if (this._style === "swiss") {
      const r = this._stationRadius(n);
      return windSpriteLayout(this._style, tower, rotor, n.pos.x, n.pos.y + r * 0.62, r * 0.56);
    }
    return windSpriteLayout(this._style, tower, rotor, n.pos.x, n.pos.y, nodeRadius(n) * pieceScale(this._style));
  }

  /** Swiss: a roundel per node. Wind rotors turn on top in the animated pass;
   * the battery keeps its own square drawing on the roundel. */
  private _drawStationPiece(c: Ctx, n: PowerNode, sim: Sim): boolean {
    if (n.kind === K.HUB) return false;
    const r = this._stationRadius(n) * (n.kind === K.BATTERY ? 1.12 : 1);
    const powered = !(n.isConsumer() && n.demand > 0.001 && n.delivered <= 0.001);
    if (n.kind === K.BATTERY || n.kind === K.WIND) {
      drawStation(c, n.pos.x, n.pos.y, r, n.kind, { powered, rooftop: false }, undefined);
      if (n.kind === K.BATTERY) drawStyledBattery(c, n.pos.x, n.pos.y + batteryDrop(nodeRadius(n)), nodeRadius(n), batteryChargeFraction(n.stored, Rules.batteryCapacity(n)), this._style);
      const tower = this._sprites!.get(K.WIND), rotor = this._sprites!.get(MapSprite.ROTOR);
      const wind = n.kind === K.WIND && tower && rotor ? this._windLayout(n, tower, rotor) : null;
      if (wind && tower) {
        c.save();
        c.imageSmoothingEnabled = true;
        c.drawImage(tower, wind.towerX, wind.towerY, wind.towerWidth, wind.towerHeight);
        c.restore();
      }
      return true;
    }
    const icon = this._sprites!.get(n.kind);
    if (n.kind === K.SOLAR) c.filter = `brightness(${0.72 + 0.28 * clampf(sim.sun() * 1.5, 0, 1)})`;
    drawStation(c, n.pos.x, n.pos.y, r, n.kind, { powered, rooftop: n.rooftopPv > 0 }, icon, icon ? spriteAnchor(icon) : undefined);
    c.filter = "none";
    if (n.kind === K.ELECTROLYSER) {
      const level = batteryChargeFraction(sim.h2Stored, Rules.h2Cap(sim));
      fillRect(c, n.pos.x - r * 0.65, n.pos.y + r, r * 1.3, 3.5, "#27343a");
      fillRect(c, n.pos.x - r * 0.65 + 0.7, n.pos.y + r + 0.7, Math.max(0, r * 1.3 - 1.4) * level, 2.1, Config.C_H2);
    }
    return true;
  }

  /** Over the lines: the piece itself. */
  private _drawNode(c: Ctx, n: PowerNode, sim: Sim): void {
    const p = n.pos;
    const r = nodeRadius(n) * pieceScale(this._style);
    if (this._style === "swiss" && this._sprites && this._drawStationPiece(c, n, sim)) return;
    if (n.kind === K.BATTERY && drawStyledBattery(c, p.x, p.y + batteryDrop(nodeRadius(n)), nodeRadius(n), batteryChargeFraction(n.stored, Rules.batteryCapacity(n)), this._style)) return;
    const key = nodeSpriteKey(n.kind, n.rooftopPv, n.demand, n.delivered);
    const sprite = this._sprites?.get(key) ?? this._sprites?.get(n.kind);
    if (sprite) {
      const rotor = this._sprites?.get(MapSprite.ROTOR);
      const wind = n.kind === K.WIND && rotor ? this._windLayout(n, sprite, rotor) : null;
      if (wind) {
        c.save();
        c.imageSmoothingEnabled = this._style === "swiss";
        c.drawImage(sprite, wind.towerX, wind.towerY, wind.towerWidth, wind.towerHeight);
        c.restore();
        return;
      }
      const scale = pictureScale(sprite.width, sprite.height, pieceRadius(n.kind, nodeRadius(n)));
      const w = sprite.width * scale;
      const h = sprite.height * scale;
      c.save();
      c.imageSmoothingEnabled = this._style === "swiss";
      if (n.kind === K.SOLAR) c.filter = `brightness(${0.58 + 0.42 * clampf(sim.sun() * 1.5, 0, 1)})`;
      if (key === MapSprite.ROOFTOP_SOLAR && n.demand > 0.001 && n.delivered <= 0.001) c.filter = "brightness(0.55)";
      // Centred by the drawing's weight on the node, where the ring, the glow
      // and the line ends meet.
      const anchor = spriteAnchor(sprite);
      c.drawImage(sprite, p.x - anchor.x * scale, p.y - anchor.y * scale, w, h);
      c.restore();
      if (n.kind === K.ELECTROLYSER) {
        const level = batteryChargeFraction(sim.h2Stored, Rules.h2Cap(sim));
        fillRect(c, p.x - r * 0.65, p.y + r * 0.62, r * 1.3, 3.5, "#27343a");
        fillRect(c, p.x - r * 0.65 + 0.7, p.y + r * 0.62 + 0.7, Math.max(0, r * 1.3 - 1.4) * level, 2.1, Config.C_H2);
      }
      return;
    }
    const col: readonly [string, string] = Config.PIECE[n.kind] ?? ["#ffffff", "#bebebe"];
    switch (n.kind) {
      case K.INDUSTRY:
        this._piece(c, "square", p.x, p.y - 2, r * 0.82, col[0], col[1]);
        polygon(c, this._shape("factory", r * 0.5), Config.C_STAMP, p.x, p.y - 2);
        break;
      case K.HOUSING:
        this._piece(c, "disc", p.x, p.y - 2, r * 0.95, col[0], col[1]);
        polygon(c, this._shape("house", r * 0.5), Config.C_STAMP, p.x, p.y - 2.5);
        if (n.rooftopPv > 0.0) fillRect(c, p.x - r * 0.32, p.y - r * 0.2, r * 0.64, r * 0.18, Config.PIECE[K.SOLAR][0]);
        break;
      case K.COAL: {
        this._piece(c, "oct", p.x, p.y - 3, r, col[0], col[1], 5);
        const s = r * 0.5;
        const cx = p.x;
        const cy = p.y - 3;
        fillRect(c, cx - s, cy - s * 0.1, s * 1.3, s * 0.9, "#a98d72");
        fillRect(c, cx + s * 0.45, cy - s, s * 0.45, s * 1.8, "#a98d72");
        // Smoke: _drawAnimated.
        break;
      }
      case K.GAS: {
        // LNG: a round tank and a blue flame that burns as much as it runs.
        this._piece(c, "disc", p.x, p.y - 2, r, col[0], col[1]);
        const s = r * 0.55;
        const cy = p.y - 2;
        const run = n.available > 0.0 ? clampf(n.produced / n.available, 0.0, 1.0) : 0.0;
        const h = s * (0.8 + 0.5 * run);
        polygon(c, [new Vec2(0, -h * 1.25), new Vec2(s * 0.62, -h * 0.1), new Vec2(s * 0.5, s * 0.55), new Vec2(0, s * 0.8), new Vec2(-s * 0.5, s * 0.55), new Vec2(-s * 0.62, -h * 0.1)], Config.C_GAS, p.x, cy);
        polygon(c, [new Vec2(0, -h * 0.45), new Vec2(s * 0.28, s * 0.15), new Vec2(0, s * 0.55), new Vec2(-s * 0.28, s * 0.15)], "#bfe1ff", p.x, cy);
        break;
      }
      case K.NUCLEAR: {
        // Cooling tower: a waisted trapezoid on the piece, steam in _drawAnimated.
        this._piece(c, "oct", p.x, p.y - 3, r, col[0], col[1], 5);
        const s = r * 0.55;
        const cy = p.y - 3;
        polygon(c, [new Vec2(-s * 0.75, s), new Vec2(-s * 0.45, 0), new Vec2(-s * 0.6, -s), new Vec2(s * 0.6, -s), new Vec2(s * 0.45, 0), new Vec2(s * 0.75, s)], Config.C_NUCLEAR, p.x, cy);
        break;
      }
      case K.WIND:
        this._piece(c, "disc", p.x, p.y - 2, r, col[0], col[1]);
        // Rotors turn with the wind (still in a calm): _drawAnimated.
        break;
      case K.SOLAR: {
        // Sunshine: a warm glow and a glint now and then. Night: a dull panel.
        const sun = clampf(sim.sun() * 1.5, 0.0, 1.0);
        const cx = p.x;
        const cy = p.y - 2;
        const rr = r * 1.05;
        if (sun > 0.01) {
          circle(c, cx, cy, rr * 2.0, rgba(1.0, 0.8, 0.3, 0.09 * sun));
          circle(c, cx, cy, rr * 1.5, rgba(1.0, 0.84, 0.4, 0.15 * sun));
        }
        this._piece(c, "tile", cx, cy, rr, lerpColor(darkened(col[0], 0.3), "#3d68b0", sun), col[1], 3);
        const grid = rgba(1, 1, 1, 0.15 + 0.45 * sun);
        line(c, cx - rr * 0.35, cy - rr * 0.7, cx - rr * 0.35, cy + rr * 0.7, grid, 1.0);
        line(c, cx + rr * 0.35, cy - rr * 0.7, cx + rr * 0.35, cy + rr * 0.7, grid, 1.0);
        line(c, cx - rr, cy, cx + rr, cy, grid, 1.0);
        // Glint: _drawAnimated.
        break;
      }
      case K.BATTERY: {
        const cx = p.x;
        const cy = p.y - 3;
        this._piece(c, "disc", cx, cy, r * 0.85, col[0], col[1], 6);
        const level = clampf(n.stored / Rules.batteryCapacity(n), 0.0, 1.0);
        if (level > 0.01) arc(c, cx, cy, r * 0.55, -PI / 2, -PI / 2 + TAU * level, rgba(1, 1, 1, 0.85), 2.5);
        circle(c, cx, cy, 2.0, rgba(1, 1, 1, 0.85));
        break;
      }
      case K.IMPORT: {
        // A border post: a teal disc with an arrow pointing inland.
        const cx = p.x;
        const cy = p.y - 2;
        this._piece(c, "disc", cx, cy, r, col[0], col[1]);
        const dir = new Vec2(640, 380).sub(p).normalized();
        const o = orthogonal(dir);
        const tipX = cx + dir.x * r * 0.55;
        const tipY = cy + dir.y * r * 0.55;
        line(c, cx - dir.x * r * 0.55, cy - dir.y * r * 0.55, tipX, tipY, Config.C_STAMP, 2.5);
        polygon(
          c,
          [
            { x: tipX + dir.x * 2.0, y: tipY + dir.y * 2.0 },
            { x: tipX - dir.x * 5.0 + o.x * 4.0, y: tipY - dir.y * 5.0 + o.y * 4.0 },
            { x: tipX - dir.x * 5.0 - o.x * 4.0, y: tipY - dir.y * 5.0 - o.y * 4.0 },
          ],
          Config.C_STAMP,
        );
        break;
      }
      case K.ELECTROLYSER: {
        // Roadmap r3: a light tank with a hydrogen drop; the bar under the drop
        // is the country's hydrogen store, the drop glows while it takes surplus.
        const cx = p.x;
        const cy = p.y - 3;
        this._piece(c, "square", cx, cy, r * 0.8, col[0], col[1], 5);
        const s = r * 0.5;
        const busy = clampf(n.h2In / Config.RATED[K.ELECTROLYSER], 0.0, 1.0);
        if (busy > 0.01) circle(c, cx, cy - s * 0.3, s * 1.1, withAlpha(Config.C_H2, 0.25 * busy));
        polygon(c, [new Vec2(0, -s * 1.1), new Vec2(s * 0.55, -s * 0.05), new Vec2(s * 0.45, s * 0.35), new Vec2(0, s * 0.55), new Vec2(-s * 0.45, s * 0.35), new Vec2(-s * 0.55, -s * 0.05)], Config.C_H2, cx, cy - s * 0.3);
        const level = clampf(sim.h2Stored / Rules.h2Cap(sim), 0.0, 1.0);
        fillRect(c, cx - s, cy + s * 0.55, s * 2, 2.5, withAlpha(Config.C_INK, 0.2));
        if (level > 0.01) fillRect(c, cx - s, cy + s * 0.55, s * 2 * level, 2.5, Config.C_H2);
        break;
      }
      case K.HUB: {
        // Play-test 4: like the tool icon, a dark plate with an amber busbar in
        // the middle; the lines run under the plate into it, so it reads as the
        // point where they meet (it was a thin ring the lines crossed).
        circle(c, p.x + 1, p.y + 2.5, 8.0, rgba(0.08, 0.05, 0.03, 0.3));
        circle(c, p.x, p.y, 8.0, Config.C_INK);
        arc(c, p.x, p.y, 8.0, 0, TAU, col[1], 1.5);
        circle(c, p.x, p.y, 4.2, Config.C_AMBER);
        circle(c, p.x - 1.2, p.y - 1.2, 1.4, rgba(1, 1, 1, 0.55));
        break;
      }
    }
  }

  /** Supply as a printed ring of pips: lit = share delivered (or plant output). */
  /** The supply ring. Play-test 4 (Henrik): round green dots looked like
   * pills ("nicht Energy Vibe"). Now a segmented charge ring like a battery
   * meter that glows where it is lit, with a small bolt at the top; a spark
   * runs along the lit part (_spark, every frame). Plants (coal, gas, AKW)
   * get a quieter ring with an orange ember glow and no bolt. */
  private _pips(c: Ctx, n: PowerNode, share: number, coal: boolean): void {
    const px = n.pos.x;
    const py = this._ringY(n);
    const R = ringRadius(n);
    const ok = coal || share >= Config.SERVED_RATIO;
    const palette = MAP_PALETTES[this._style];
    if (palette) {
      const on = coal ? Config.C_COAL : ok ? Config.C_GREEN : Config.C_AMBER;
      const width = this._style === "swiss" ? 2.0 : 3.0;
      if (this._style === "cosy" && share >= 0.999) {
        if (!coal) for (const [grow, alpha] of [[4, 0.14], [-1, 0.2], [-6, 0.28]]) circle(c, px, py, R + grow, withAlpha("#ffe58f", alpha));
        return;
      }
      circle(c, px, py, haloRadius(n), withAlpha(this._style === "cosy" ? "#fbeac2" : palette.land, 0.9));
      arc(c, px, py, R, 0, TAU, withAlpha(palette.softInk, 0.3), width);
      if (share > 0.001) arc(c, px, py, R, -PI / 2, -PI / 2 + TAU * clampf(share, 0, 1), on, width);
      return;
    }
    circle(c, px, py, haloRadius(n), withAlpha(Config.C_LAND, 0.92));
    arc(c, px, py, haloRadius(n), 0, TAU, rgba(0.48, 0.35, 0.23, 0.3), 1.0);
    const count = coal ? 12 : 14;
    const lit = roundi(share * count);
    const on = coal ? Config.C_COAL : ok ? C_ENERGY : Config.C_AMBER;
    const off = coal ? "#d8c6b0" : ok ? "#cfe8d6" : "#f0c4bd";
    // Leave the top free for the bolt (consumers); segments with small gaps.
    const top = coal ? 0.0 : 0.5;
    const span = TAU - top;
    const seg = span / count;
    const gap = seg * 0.22;
    const w = coal ? 3.2 : 4.0;
    for (let k = 0; k < count; k++) {
      const a0 = -PI / 2 + top / 2 + k * seg + gap / 2;
      const a1 = a0 + seg - gap;
      if (k < lit) {
        // Glow: a wide soft stroke under the bright one (plants: an ember glow).
        arc(c, px, py, R, a0, a1, coal ? withAlpha(C_GLOW_EMBER, 0.3) : withAlpha(on, 0.28), w + 4.0);
        arc(c, px, py, R, a0, a1, on, w);
        if (!coal) arc(c, px, py, R + w * 0.18, a0 + gap * 0.2, a1 - gap * 0.2, withAlpha("#ffffff", 0.45), 1.0);
      } else {
        arc(c, px, py, R, a0, a1, off, w - 1.2);
      }
    }
    if (!coal && ok && lit === count) arc(c, px, py, R + w * 0.5 + 2.0, 0, TAU, withAlpha(C_ENERGY, 0.18), 3.0);
    // The bolt sits on the rim, above the piece.
    if (!coal) this._bolt(c, px, py - haloRadius(n) + 1.0, ok && lit === count ? C_SPARK : lit > 0 ? Config.C_AMBER : "#b9ab95");
  }

  /** A small lightning bolt centred at (x, y). */
  private _bolt(c: Ctx, x: number, y: number, color: string): void {
    const s = 5.4;
    const pts = [new Vec2(0.35 * s, -1.0 * s), new Vec2(-0.55 * s, 0.15 * s), new Vec2(-0.02 * s, 0.15 * s), new Vec2(-0.35 * s, 1.0 * s), new Vec2(0.55 * s, -0.2 * s), new Vec2(0.02 * s, -0.2 * s)];
    polygon(c, pts.map((q) => q.add(new Vec2(0.6, 0.8))), withAlpha(Config.C_INK, 0.35), x, y);
    polygon(c, pts, color, x, y);
  }

  /** Centre of a town's rings. The original board's pieces sit on their ring;
   * the flat style pictures are centred on the node, like the line ends. */
  private _ringY(n: PowerNode): number {
    return n.pos.y + (this._style === "original" ? 2 : 0);
  }

  /** Every frame: a spark running round the lit part of a town's ring, faster
   * the more power arrives. */
  private _spark(c: Ctx, n: PowerNode): void {
    const share = clampf(n.servedRatio(), 0.0, 1.0);
    if (n.demand <= 0.05 || share <= 0.02) return;
    const R = ringRadius(n);
    const px = n.pos.x;
    const py = this._ringY(n);
    const top = 0.5;
    const t = fposmod(this.time * (0.35 + 0.25 * share) + n.id * 0.37, 1.0);
    // Henrik: "the little ball jumps when it gets to the lightning icon".
    // Fully served: one closed loop round the whole ring, under the bolt
    // too, so the spark never jumps. Short: it runs over the lit part only
    // and fades out at its end and in at its start instead of popping back.
    const full = share >= 0.999;
    const from = full ? -PI / 2 : -PI / 2 + top / 2;
    const reach = full ? TAU : (TAU - top) * share;
    const ends = full ? 1.0 : smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.88, 1.0, t));
    for (let i = 0; i < 4; i++) {
      let tt = t - i * 0.035;
      if (tt < 0) {
        if (!full) continue;
        tt += 1.0; // the tail wraps round the loop with the head
      }
      const a = from + reach * tt;
      const qx = px + Math.cos(a) * R;
      const qy = py + Math.sin(a) * R;
      const fade = (1.0 - i / 4.0) * ends;
      if (fade <= 0.01) continue;
      if (i === 0) circle(c, qx, qy, 4.6, withAlpha(C_SPARK, 0.35 * ends));
      circle(c, qx, qy, 2.3 * (1.0 - i / 4.0) + 0.6, withAlpha(i === 0 ? "#fffbe0" : C_SPARK, 0.95 * fade));
    }
  }

  /** Blackout timer: red arc that fills while the area is short, with a cube. */
  private _timer(c: Ctx, n: PowerNode): void {
    if (n.pressure <= 0.005) return;
    const px = n.pos.x;
    const py = this._ringY(n);
    const R = ringRadius(n) + 8.0;
    const a1 = -PI / 2 + TAU * n.pressure;
    // Roadmap r4: the yellow stage draws its timer in amber (classic games keep stage 0: red).
    const yellow = n.blackoutStage === Blackout.STAGE_YELLOW;
    arc(c, px, py, R, -PI / 2, a1, yellow ? Config.C_AMBER : Config.C_DANGER, 3.0);
    this._piece(c, "square", px + Math.cos(a1) * R, py + Math.sin(a1) * R - 2, 3.5, yellow ? "#f0a840" : "#d9473a", yellow ? "#9c5a10" : Config.C_DANGER_DARK, 2);
  }

  // --- Moving parts, every frame --------------------------------------------------------------

  /** Rotors, smoke, glints, highlights, previews. */
  private _drawAnimated(c: Ctx, sim: Sim): void {
    for (const n of sim.nodes.values()) {
      if (n.isConsumer() && this._style === "original") this._spark(c, n);
      switch (n.kind) {
        case K.WIND: {
          const r = nodeRadius(n) * pieceScale(this._style);
          const spin = this._rotor * (0.85 + 0.3 * fposmod(n.id * 0.618, 1.0)) + n.id * 1.3;
          const cx = n.pos.x;
          const cy = n.pos.y - 2;
          const rotor = this._sprites?.get(MapSprite.ROTOR);
          const tower = this._sprites?.get(K.WIND);
          const wind = rotor && tower ? this._windLayout(n, tower, rotor) : null;
          if (rotor && wind) {
            c.save();
            c.imageSmoothingEnabled = this._style === "swiss";
            c.translate(wind.hubX, wind.hubY);
            c.rotate(spin);
            c.drawImage(rotor, wind.rotorX, wind.rotorY, wind.rotorWidth, wind.rotorHeight);
            c.restore();
          } else {
            for (let i = 0; i < 3; i++) {
              const a = spin + (i * TAU) / 3.0;
              line(c, cx, cy, cx + Math.cos(a) * r * 0.72, cy + Math.sin(a) * r * 0.72, Config.C_BLADE, 2.0);
            }
            circle(c, cx, cy, 1.9, Config.C_BLADE);
          }
          break;
        }
        case K.COAL: {
          const r2 = nodeRadius(n);
          const share = n.available > 0.0 ? clampf(n.produced / n.available, 0.0, 1.0) : 0.0;
          if (share > 0.0) {
            for (let i = 0; i < 3; i++) {
              const t = fposmod(this.time * 0.5 + i / 3.0, 1.0);
              circle(c, n.pos.x + r2 * 0.4 + t * 9.0, n.pos.y - r2 * 1.3 - t * 18.0, 3.0 + t * 4.0, rgba(0.45, 0.42, 0.4, (1.0 - t) * 0.5 * share));
            }
          }
          break;
        }
        case K.NUCLEAR: {
          // White steam, as much as it runs.
          const r2 = nodeRadius(n);
          const share = clampf(n.level, 0.0, 1.0);
          if (share > 0.0) {
            for (let i = 0; i < 3; i++) {
              const t = fposmod(this.time * 0.4 + i / 3.0, 1.0);
              circle(c, n.pos.x + t * 5.0, n.pos.y - r2 * 1.2 - t * 16.0, 3.5 + t * 5.0, rgba(0.97, 0.97, 0.97, (1.0 - t) * 0.6 * share));
            }
          }
          break;
        }
        case K.SOLAR: {
          const sun = clampf(sim.sun() * 1.5, 0.0, 1.0);
          const ph = fposmod(this.time * 0.3 + n.id * 0.37, 1.0);
          if (sun > 0.05 && ph < 0.3) {
            const rr = nodeRadius(n) * 1.05;
            const cx = n.pos.x;
            const cy = n.pos.y - 2;
            const x = lerpf(-rr * 0.75, rr * 0.75, ph / 0.3);
            const a3 = Math.sin((PI * ph) / 0.3) * 0.8 * sun;
            line(c, cx + x - rr * 0.22, cy + rr * 0.6, cx + x + rr * 0.22, cy - rr * 0.6, rgba(1, 1, 1, a3), 2.5);
          }
          break;
        }
      }
      if (this.shortFade > 0.001 && isShort(n) && !sim.classicRules && n.blackoutStage !== Blackout.STAGE_RED) {
        // Roadmap r4, stage 1 (gelb): a flickering amber ring, the warning before red.
        const flick = Math.sin(this.time * 12.0 + n.id) > -0.2 ? 1.0 : 0.3;
        arc(c, n.pos.x, n.pos.y, nodeExtent(n) + 5.0, 0.0, TAU, withAlpha(Config.C_AMBER, 0.9 * this.shortFade * flick), 3.5);
      } else if (this.shortFade > 0.001 && isShort(n)) {
        // A thick red ring that breathes slowly, plus a faint wave going out.
        const ext = nodeExtent(n);
        const breathe = 0.5 + 0.5 * Math.sin(this.time * 3.0);
        const a = this.shortFade;
        arc(c, n.pos.x, n.pos.y, ext + 5.0 + 2.0 * breathe, 0.0, TAU, withAlpha(Config.C_DANGER, 0.9 * a), 4.0);
        const wave = fmod(this.time * 0.8 + n.id * 0.37, 1.0);
        arc(c, n.pos.x, n.pos.y, ext + 8.0 + 18.0 * wave, 0.0, TAU, withAlpha(Config.C_DANGER, 0.45 * (1.0 - wave) * a), 2.5);
      }
      if (Blackout.isShed(sim, n)) {
        // Roadmap r4, Lastabwurf: a dashed grey ring that turns slowly (off the grid).
        const ext = nodeExtent(n) + 5.0;
        for (let i = 0; i < 10; i++) {
          const a0 = (i * TAU) / 10.0 + this.time * 0.4;
          arc(c, n.pos.x, n.pos.y, ext, a0, a0 + TAU / 20.0, withAlpha(Config.C_INK_SOFT, 0.85), 3.0);
        }
      }
      if (n.id === this.focusNode) {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 6.0);
        arc(c, n.pos.x, n.pos.y, nodeExtent(n) + 6.0 + 3.0 * pulse, 0.0, TAU, Config.C_AMBER, 3.0);
      }
    }
    this._drawFlowLinks(c, sim);
    const fl = this.focusLine;
    if (fl !== -1 && this.paths.drawnPaths.has(fl) && sim.lines.has(fl)) {
      const pulse2 = 0.5 + 0.5 * Math.sin(this.time * 6.0);
      const w = lineWidth(sim.lines.get(fl)!.size);
      polyline(c, this.paths.drawnPaths.get(fl)!, withAlpha(Config.C_AMBER, 0.2 + 0.25 * pulse2), w + 12.0);
    }
    this._drawUpcoming(c, sim);
    drawIncidents(c, sim, this.paths.drawnPaths, this.time,
      (x, y, s, ok, leftOf) => this._drawTag(c, x, y, s, ok, leftOf),
      (kind, x, y, size, angle) => {
        const key = kind === "storm" ? MapSprite.LINE_BROKEN : kind === "outage" ? MapSprite.PLANT_BROKEN : MapSprite.DEMAND_WARNING;
        const sprite = this._sprites?.get(key);
        if (!sprite) return false;
        const scale = size / Math.max(sprite.width, sprite.height);
        const w = sprite.width * scale, h = sprite.height * scale;
        c.save();
        c.imageSmoothingEnabled = this._style === "swiss";
        c.translate(x, y);
        c.rotate(angle);
        c.drawImage(sprite, -w / 2, -h / 2, w, h);
        c.restore();
        return true;
      });
    this._drawPreviews(c, sim);
    this._drawPulses(c);
  }

  /** Play-test 3: a picked town shows the plants its power comes from, a
   * picked plant the places it feeds, and the lines in between glow. The
   * trace (Sim.flowLinks) is redone twice a second, not every frame. */
  private _drawFlowLinks(c: Ctx, sim: Sim): void {
    const id = this.selectedNode;
    if (id === -1 || !sim.nodes.has(id)) {
      this._links = null;
      return;
    }
    const key = `${instanceId(sim)}|${id}|${sim.revision}|${Math.floor(this.time * 2.0)}`;
    if (this._links === null || this._links.key !== key) this._links = { key, ...sim.flowLinks(id) };
    const links = this._links;
    if (links.nodes.length === 0) return;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 4.0);
    for (const lid of links.lines) {
      const path = this.paths.drawnPaths.get(lid);
      const line = sim.lines.get(lid);
      if (path === undefined || line === undefined) continue;
      const w = lineWidth(line.size);
      polyline(c, path, withAlpha(Config.C_AMBER, 0.18 + 0.17 * pulse), w + 10.0);
    }
    for (const [nid, gw] of links.nodes.slice(0, 6)) {
      const n = sim.nodes.get(nid);
      if (n === undefined) continue;
      const col = MapView.kindColor(n.kind);
      arc(c, n.pos.x, n.pos.y, nodeExtent(n) + 5.0 + 2.0 * pulse, 0.0, TAU, col, 3.0);
      // Below the piece: the name labels sit beside or above it (screenshot: the tag covered "Rhein-Ruhr").
      this._drawTag(c, n.pos.x - 14, n.pos.y + nodeExtent(n) + 18, `${formatFixed(gw, 1)} GW`, true);
    }
  }

  /** Ring colour of a partner in the flow highlight. */
  static kindColor(kind: number): string {
    if (kind === Config.Kind.WIND) return Config.C_WIND;
    if (kind === Config.Kind.SOLAR) return Config.C_SOLAR;
    if (kind === Config.Kind.COAL) return Config.C_COAL;
    if (kind === Config.Kind.NUCLEAR) return Config.C_NUCLEAR;
    if (kind === Config.Kind.GAS) return Config.C_GAS;
    if (kind === Config.Kind.BATTERY) return Config.C_STORAGE;
    if (kind === Config.Kind.IMPORT) return Config.C_IMPORT;
    if (kind === Config.Kind.ELECTROLYSER) return Config.C_H2;
    return Config.C_AMBER;
  }

  private _drawUpcoming(c: Ctx, sim: Sim): void {
    // All of the next 24 hours; the one that comes within the hours of the
    // "Bald" message pulses.
    for (const soon of sim.areasAhead()) {
      const near = soon.hours <= Config.SPAWN_WARNING_HOURS;
      const p = soon.pos;
      const pulse = near ? 0.5 + 0.5 * Math.sin(this.time * 3.0) : 1.0;
      if (!sim.classicRules) {
        // A plain dashed ring was easy to miss on the dark map (Henrik,
        // 2026-12-18): a light disc with the house or factory that comes.
        circle(c, p.x, p.y, 14, Config.C_PLATE);
        const sprite = this._sprites?.get(soon.kind);
        if (sprite) {
          const scale = Math.min(20 / sprite.width, 20 / sprite.height);
          const w = sprite.width * scale, h = sprite.height * scale;
          c.save();
          c.imageSmoothingEnabled = this._style === "swiss";
          c.drawImage(sprite, p.x - w / 2, p.y - h / 2, w, h);
          c.restore();
        } else {
          polygon(c, this._shape(soon.kind === K.INDUSTRY ? "factory" : "house", 7.5), Config.C_DANGER, p.x, p.y);
        }
      }
      const col = withAlpha(sim.classicRules ? Config.C_INK : Config.C_DANGER, 0.4 + 0.5 * pulse);
      for (let i = 0; i < 12; i++) {
        const a0 = (i * TAU) / 12.0 + (near ? this.time * 0.3 : 0.0);
        arc(c, p.x, p.y, sim.classicRules ? 14 : 16, a0, a0 + TAU / 24.0, col, sim.classicRules ? 2.0 : 3.0);
      }
    }
  }

  private _drawPreviews(c: Ctx, sim: Sim): void {
    if (this.dragFrom !== -1 && sim.nodes.has(this.dragFrom)) {
      const from = sim.nodes.get(this.dragFrom)!.pos;
      let path: Vec2[] = this.dragPreview.path ?? [from, this.dragPos];
      if (isPickTarget(this.dragPreview.reason ?? "")) path = Geo.route(from, this.dragPos).path;
      // As it will be drawn once built.
      if (this._style === "swiss") {
        const at = (p: Vec2): PowerNode | undefined => [...sim.nodes.values()].find((n) => n.pos.distanceTo(p) < 0.5);
        path = aimedPath(path, at(path[0]), at(path[path.length - 1]));
      }
      const ok = this.dragPreview.ok ?? false;
      if (ok && this._style !== "original") {
        c.save();
        c.globalAlpha *= 0.8;
        const drawn = drawStyledLine(c, path, this._style, 6.0, this.dragPreview.size ?? LineSize.SMALL);
        c.restore();
        if (!drawn) polyline(c, path, withAlpha(Config.C_STICK[1], 0.8), 6.0);
      } else {
        polyline(c, path, ok ? withAlpha(Config.C_STICK[1], 0.8) : withAlpha(Config.C_DANGER, 0.6), 6.0);
      }
      this._drawTag(c, this.dragPos.x + 14, this.dragPos.y - 10, MapView.linePreviewText(this.dragPreview), ok);
    }
    const pv = this.placePreview;
    if (this.placeKind !== -1 && Object.keys(pv).length > 0) {
      const ok2 = pv.ok ?? false;
      const at = pv.pos ?? this.placePos;
      circle(c, at.x, at.y, 12, withAlpha(ok2 ? Config.C_INK : Config.C_DANGER, 0.25));
      if (ok2) {
        for (const k of pv.keep ?? []) polyline(c, k.path, withAlpha(Config.C_STICK[1], 0.7), 5.0);
        for (const id of sim.autoLinkPartners(this.placeKind, at, this.placeExcept)) {
          const q = sim.nodes.get(id)!.pos;
          dashedLine(c, at.x, at.y, q.x, q.y, Config.C_INK_SOFT, 2.0, 4.0);
        }
      }
      let text2: string;
      if (this.placeKind === K.WIND || this.placeKind === K.SOLAR) {
        const pct = roundi((pv.factor ?? 1.0) * 100);
        text2 = L(`Ertrag ${pct} %`, `Yield ${pct} %`);
        const zone = pv.zone;
        if (zone !== undefined && zone.name !== "") {
          const slot = `${zone.used + 1}/${Config.ZONE_SLOTS}`;
          text2 += L(` · Platz ${slot}`, ` · Spot ${slot}`);
        }
      } else if (this.placeKind === K.COAL) {
        const gw = formatFixed(Config.NEW_COAL_RATED, 0);
        text2 = L(`Kohlekraftwerk · ${gw} GW`, `Coal plant · ${gw} GW`);
      } else {
        text2 = L(Config.KIND_NAMES[this.placeKind], Config.KIND_NAMES_EN[this.placeKind]);
      }
      if (pv.splitsLine !== undefined) text2 += L(" · Wird in die Trasse eingefügt", " · Goes into the line");
      const back = pv.drop?.length ?? 0;
      if (back === 1) text2 += L(" · 1 Trasse zurück in den Vorrat", " · 1 line back to stock");
      else if (back > 1) text2 += L(` · ${back} Trassen zurück in den Vorrat`, ` · ${back} lines back to stock`);
      if ((pv.ct ?? 0) > 0) text2 += ` · +${Config.ctText(pv.ct!)} ct/kWh`;
      if (!ok2) text2 = pv.reason ?? "";
      this._drawTag(c, this.placePos.x + 16, this.placePos.y - 12, text2, ok2);
    }
  }

  static linePreviewText(p: DragPreview): string {
    const reason = p.reason ?? "";
    if (reason !== "" && !isPickTarget(reason)) return reason;
    const cap = p.capacity ?? 0.0;
    const km = roundi(p.km ?? 0.0);
    const gw = formatFixed(cap, 1);
    let t = L(`${km} km · ${gw} GW nutzbar`, `${km} km · ${gw} GW usable`);
    const loss = 1.0 - (p.efficiency ?? 1.0);
    if (loss > 0.01) {
      const pct = roundi(loss * 100);
      if (p.viaHub) t += L(` (−${pct} % Verlust, halbiert)`, ` (−${pct} % loss, halved)`);
      else t += L(` (−${pct} % Verlust)`, ` (−${pct} % loss)`);
    }
    if ((p.ct ?? 0) > 0) t += ` · +${Config.ctText(p.ct!)} ct/kWh`;
    if (isPickTarget(reason)) t = L("Ziehen bis zu einem Punkt", "Drag to a point");
    return t;
  }

  /** A small label at (x, y); `leftOf` puts it to the left of x instead. */
  private _drawTag(c: Ctx, x: number, y: number, s: string, ok: boolean, leftOf = false): void {
    const row: Row = { text: s, style: ok ? "num" : "badge", col: Config.C_INK };
    const size = this.labels.rowSize(row);
    // Inside what the screen shows (the label area): on a phone the board is
    // cut to the land and a tag at the edge lost its first letters.
    const area = this._labelArea();
    let rx = leftOf ? x - size.w + 6 : x - 6;
    if (rx + size.w > area.x + area.w) rx = leftOf ? area.x + area.w - size.w : rx - size.w - 32;
    if (rx < area.x) rx = area.x;
    const ry = y - 14;
    this._drawRow(c, row, rx, ry, size.w, size.h);
  }

  private _drawPulses(c: Ctx): void {
    for (const p of this.pulses) {
      const t = p.t / 2.4;
      for (let i = 0; i < 2; i++) {
        const tt = fposmod(t * 2.0 + i * 0.5, 1.0);
        arc(c, p.pos.x, p.pos.y, 10 + tt * 40, 0, TAU, withAlpha(Config.C_INK, (1.0 - tt) * 0.5 * (1.0 - t)), 2.0);
      }
    }
  }

  // --- Labels ---------------------------------------------------------------------------------------

  private _drawLayout(c: Ctx, layout: readonly Placed[]): void {
    for (const g of layout) {
      const rc = g.rect;
      if (g.tag ?? false) {
        const anchor = g.anchor!;
        // Leader from the badge's nearest edge to the line, ending in a dot on
        // the line itself, so it is clear which of several lines is meant.
        const ex = clampf(anchor.x, rc.x + 6, rc.x + rc.w - 6);
        const ey = clampf(anchor.y, rc.y + 4, rc.y + rc.h - 4);
        const col = g.rows[0].style === "badge" ? Config.C_DANGER : Config.C_INK_SOFT;
        line(c, ex, ey, anchor.x, anchor.y, col, 2.0);
        circle(c, anchor.x, anchor.y, 4.0, col);
        circle(c, anchor.x, anchor.y, 1.8, Config.C_STAMP);
      } else if (g.center !== undefined && !g.key.startsWith("z")) {
        // Label pushed away from its piece: a thin leader shows what it belongs to.
        const cc = g.center;
        const nx = clampf(cc.x, rc.x, rc.x + rc.w);
        const ny = clampf(cc.y, rc.y, rc.y + rc.h);
        const dist = Math.hypot(nx - cc.x, ny - cc.y);
        const r = g.r ?? 0;
        if (dist > r + 16.0) {
          const fx = cc.x + ((nx - cc.x) / dist) * (r - 2.0);
          const fy = cc.y + ((ny - cc.y) / dist) * (r - 2.0);
          line(c, fx, fy, nx, ny, withAlpha(Config.C_INK_SOFT, 0.7), 1.0);
        }
      }
      let y = rc.y;
      const side = g.side;
      for (let k = 0; k < g.rows.length; k++) {
        const s = g.sizes[k];
        let x: number;
        if (side === "left" || side.endsWith("Left") || side.endsWith("L")) x = rc.x + rc.w - s.w;
        else if (side === "right" || side.endsWith("Right") || side.endsWith("R")) x = rc.x;
        else x = rc.x + (rc.w - s.w) / 2.0;
        this._drawRow(c, g.rows[k], x, y, s.w, s.h);
        y += s.h + ROW_GAP;
      }
    }
  }

  private _drawRow(c: Ctx, row: Row, x: number, y: number, w: number, h: number): void {
    const style = row.style;
    const f = this._mapFont(rowFont(style));
    const palette = MAP_PALETTES[this._style];
    const plate = palette ? { ...BOXES.plate, bg: palette.plate, borderColor: palette.plateEdge } : BOXES.plate;
    const ghost = palette ? { ...BOXES.ghost, bg: palette.plate } : BOXES.ghost;
    let textCol: ColorLike = palette?.ink ?? Config.C_INK;
    switch (style) {
      case "badge":
        styleBox(c, x, y + 2, w, h - 2, BOXES.badge_side);
        styleBox(c, x, y, w, h - 2, BOXES.badge);
        text(c, f, x + 8, y + (h - 2) / 2 + 4.6, row.text, "#fff6ea");
        return;
      case "ghost":
      case "ghost_sub": {
        styleBox(c, x, y, w, h, ghost);
        const dash = Config.C_DANGER;
        const cs = [
          [x, y],
          [x + w, y],
          [x + w, y + h],
          [x, y + h],
        ];
        for (let i = 0; i < 4; i++) {
          const [ax, ay] = cs[i];
          const [bx, by] = cs[(i + 1) % 4];
          dashedLine(c, ax, ay, bx, by, dash, 1.0, 3.0);
        }
        textCol = style === "ghost" ? (palette?.ink ?? Config.C_INK) : (palette?.softInk ?? Config.C_INK_SOFT);
        break;
      }
      case "zone":
        textOutline(c, f, x + 3, y + 11, row.text, 4, withAlpha(Config.C_LAND, 0.9));
        text(c, f, x + 3, y + 11, row.text, Config.C_INK_SOFT);
        return;
      case "sub":
        styleBox(c, x, y, w, h, plate);
        textCol = palette?.softInk ?? Config.C_INK_SOFT;
        break;
      case "num":
        styleBox(c, x, y, w, h, plate);
        textCol = row.col ?? palette?.ink ?? Config.C_INK;
        break;
      default: {
        const bare = this._style === "cosy" || this._style === "swiss";
        if (!bare) styleBox(c, x, y, w, h, plate);
        const halo = this._style === "cosy" ? "#fbeac2" : "#fdfcf7";
        if (row.lines !== undefined && row.lines.length > 1) {
          // Each line centred in the plate, first baseline where a one-line plate has it.
          for (let i = 0; i < row.lines.length; i++) {
            const t = row.lines[i];
            const tx = x + (w - this.labels.measure(t, f).w) / 2.0, ty = y + PLATE_H / 2 + 4.4 + i * PLATE_LINE_H;
            if (bare) textOutline(c, f, tx, ty, t, 4, halo);
            text(c, f, tx, ty, t, textCol);
          }
          return;
        }
        if (bare) textOutline(c, f, x + 7, y + h / 2 + 4.4, row.text, 4, halo);
      }
    }
    text(c, f, x + 7, y + h / 2 + 4.4, row.text, textCol);
  }
}

/** For the page: the css of Godot's default clear colour Color(0.86, 0.9, 0.92). */
export const CLEAR_COLOR = css(rgba(0.86, 0.9, 0.92));
