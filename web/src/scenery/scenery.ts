// The wind farm landscape behind the whole page (scripts/background.gd):
// sky by daylight, sun and moon, stars at night, three hill layers with
// turbines whose rotors turn with the game wind and blink at night.
//
// Performance (the Godot web build lagged): sky, hills and towers are drawn
// into cached canvases only when the light changes by more than REDRAW_STEP
// or the window size changes. Every other frame only the small square around
// each rotor is put together again from those caches: the layers behind it,
// the turning rotor (one pre-drawn sprite, drawImage with rotation), the
// layers in front of it.
//
// Godot's 1280x720 design space is scaled to the window height and anchored
// on the right: the sun and moon stay top right, the hills run along the
// whole bottom edge (the hill curve is continued to the left on wide
// screens; a narrow phone shows the right part with most turbines).
import type { Sim } from "../sim/sim";
import { TAU } from "../sim/gdmath";
import { fposmod } from "../sim/gdmath";
import { type Rgba, css, darkened, hex, lerpColor, withAlpha } from "./colors";
import { H, LAYERS, MOON_POS, SUN_POS, SceneryModel, type Turbine, W, hill, skyColors, minimalCelestialPosition, minimalIsSun, sceneryHour } from "./model";
import { type Style, getStyle } from "./styles";

/** Upper bounds for the scenery canvas: it is a soft background, so less
 * than the map's 4K cap. A phone at 3x would otherwise fill 3 MP per layer
 * on every light step at dawn and dusk. */
export const MAX_SCENERY_PIXELS = 1920 * 1200;
export const MAX_SCENERY_DPR = 2;

/** One blade along +x, length 52 at scale 1 (background.gd _blade_texture). */
const BLADE: readonly (readonly [number, number])[] = [
  [0, -2.2],
  [15.6, -3.0],
  [36.4, -1.8],
  [52, 0],
  [26, 1.2],
  [0, 1.6],
];
/** Reach of a rotor around its hub, design units at s = 1 (blade + light glow). */
const ROTOR_REACH = 52;

function canvas2d(w = 1, h = 1): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (ctx === null) throw new Error("no 2d canvas");
  return [c, ctx];
}

/** A cached layer: rows y0 .. y0 + canvas.height of the window (device px). */
interface Slab {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  y0: number;
}

/** A turbine's rotor square on the screen (device px, whole pixels). */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class Scenery {
  readonly model = new SceneryModel();
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  /** Sky, sun, moon, stars and the far towers. */
  private readonly sky: Slab;
  /** After the rotors of layer i: hill i and the towers of layer i + 1. */
  private readonly over: Slab[];
  /** Three blades and the hub of a layer's turbines, in today's colour. */
  private readonly rotors: [HTMLCanvasElement, CanvasRenderingContext2D][];
  private dirty = true;
  private sized = false;
  /** Device pixels per design unit, and the design x at the left edge. */
  private scale = 1;
  private xLeft = 0;
  private boxes: (Box | null)[] = [];
  private celestialHour = 12;
  private celestialBox: Box | null = null;
  private skyKey = "";
  private cloudDrift = 0;
  private sinceCompose = 0;
  private style: Style;

  constructor(canvas: HTMLCanvasElement, styleId: string = "original") {
    this.canvas = canvas;
    this.style = getStyle(styleId);
    const ctx = canvas.getContext("2d", { alpha: false });
    if (ctx === null) throw new Error("no 2d canvas");
    this.ctx = ctx;
    const slab = (): Slab => {
      const [c, x] = canvas2d();
      return { canvas: c, ctx: x, y0: 0 };
    };
    this.sky = slab();
    this.over = LAYERS.map(slab);
    this.rotors = LAYERS.map(() => canvas2d());
    // A lost canvas (GPU reset) comes back empty: draw everything again.
    canvas.addEventListener("contextrestored", () => {
      this.dirty = true;
    });
  }

  /** The window size in CSS pixels changed (or the device pixel ratio). */
  resize(cssW: number, cssH: number, devicePixelRatio: number): void {
    const w = Math.max(1, cssW);
    const h = Math.max(1, cssH);
    const dpr = Math.min(devicePixelRatio || 1, MAX_SCENERY_DPR, Math.sqrt(MAX_SCENERY_PIXELS / (w * h)));
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (this.sized && this.canvas.width === pw && this.canvas.height === ph) return;
    this.sized = true;
    this.canvas.width = pw;
    this.canvas.height = ph;
    // Design height fills the window height; the right edge is design x = W.
    this.scale = ph / H;
    this.xLeft = W - pw / this.scale;
    this.dirty = true;
  }

  /** Change the visual style and redraw everything. */
  setStyle(styleId: string): void {
    if (this.style.id === styleId) return;
    this.style = getStyle(styleId);
    this.dirty = true;
  }

  /** One frame: advance light, wind and rotors, then draw what changed.
   * Returns true when sky and hills were drawn again. */
  frame(delta: number, sim: Sim | null): boolean {
    const changed = this.model.update(delta, sim);
    this.celestialHour = sceneryHour(this.model.time, this.model.phaseOffset, sim);
    // The pixel skies and Swiss paper repaint every twelfth of an hour, so
    // their colours, sun and moon move smoothly.
    const skyKey = this.style.id === "original" ? "" : `${Math.floor(this.celestialHour * 12)}`;
    if (changed || this.dirty || skyKey !== this.skyKey) {
      this.dirty = false;
      this.skyKey = skyKey;
      if (this.style.id === "swiss") {
        this.drawSwiss(this.celestialHour, this.model.drawnDaylight());
        return true;
      }
      this.drawStatic(this.model.drawnDaylight());
      this.composeAll();
      this.celestialBox = this.minimalCelestialBox();
      return true;
    }
    if (this.style.id === "swiss") return false;
    if (!this.pixelSky()) {
      this.patchRotors();
      return false;
    }
    // Clouds drift with the wind, so the pixel skies are put together again
    // about twenty times a second; the hills stay cached.
    this.cloudDrift += delta * (6 + 18 * this.model.wind());
    this.sinceCompose += delta;
    if (this.sinceCompose >= 0.05) {
      this.sinceCompose = 0;
      this.composeAll();
    } else this.patchRotors();
    return false;
  }

  private pixelSky(): boolean {
    return this.style.id === "minimal" || this.style.id === "cosy";
  }

  /** Drafting paper that turns into a navy blueprint at night. The sun and
   * moon run along a timetable arc with one tick per two hours. */
  private drawSwiss(hour: number, day: number): void {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Warm through dawn and dusk, so the half-light is not a flat grey.
    const dusk = 1 - Math.abs(day * 2 - 1);
    const paper = css(lerpColor(lerpColor(hex("#1b2c47"), hex("#f7f5ee"), day), hex("#ffd9ae"), dusk * 0.45));
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, w, h);
    const line = css(withAlpha(lerpColor(hex("#9fc4dc"), hex("#55788a"), day), 0.18));
    const cell = Math.max(16, Math.round(h / 18));
    ctx.fillStyle = line;
    for (let x = w % cell; x < w; x += cell) ctx.fillRect(x, 0, 1, h);
    for (let y = 0; y < h; y += cell) ctx.fillRect(0, y, w, 1);

    const ink = css(lerpColor(hex("#cfe2ee"), hex("#294a63"), day));
    const sun = minimalIsSun(hour);
    const cx = w * 0.88, cy = h * 0.4;
    const reach = Math.min(w * 0.07, h * 0.13);
    const at = (progress: number) => ({ x: cx - Math.cos(Math.PI * progress) * reach, y: cy - Math.sin(Math.PI * progress) * reach });
    ctx.save();
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineWidth = Math.max(1.5, h / 450);
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.arc(cx, cy, reach, Math.PI, TAU);
    ctx.moveTo(cx - reach * 1.25, cy);
    ctx.lineTo(cx + reach * 1.25, cy);
    ctx.stroke();
    for (let i = 0; i <= 6; i++) {
      const tick = at(i / 6);
      ctx.beginPath();
      ctx.arc(tick.x, tick.y, ctx.lineWidth * 1.4, 0, TAU);
      ctx.fill();
    }
    const progress = sun ? (fposmod(hour, 24) - 5.5) / 13 : fposmod(hour - 18.5, 24) / 11;
    const body = at(Math.max(0, Math.min(1, progress)));
    const radius = Math.max(8, h * 0.022);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(body.x, body.y, radius, 0, TAU);
    ctx.fillStyle = sun ? "#f0a93c" : "#e8eef2";
    ctx.fill();
    ctx.stroke();
    if (!sun) {
      ctx.beginPath();
      ctx.arc(body.x + radius * 0.45, body.y - radius * 0.3, radius * 0.75, 0, TAU);
      ctx.fillStyle = paper;
      ctx.fill();
    }
    ctx.restore();
  }

  // --- Cached layers (only when the light changes) ------------------------

  private drawStatic(day: number): void {
    const pw = this.canvas.width;
    const ph = this.canvas.height;
    const sky = this.sky;
    if (sky.canvas.width !== pw || sky.canvas.height !== ph) {
      sky.canvas.width = pw;
      sky.canvas.height = ph;
    }
    this.design(sky.ctx, 0);
    this.drawSky(sky.ctx, day);
    const hillCols = this.style.layers.map(([n, d]) => lerpColor(n, d, day));
    this.drawTowers(sky.ctx, 0, hillCols[0], day);
    for (let li = 0; li < LAYERS.length; li++) {
      const slab = this.over[li];
      // Only the rows from the highest hill point or tower top down.
      let top = this.hillTop(li);
      if (li + 1 < LAYERS.length) {
        for (const t of this.model.turbines) if (t.layer === li + 1) top = Math.min(top, t.y - 3.0 * t.s);
      }
      const y0 = Math.max(0, Math.floor(top * this.scale) - 2);
      const hgt = Math.max(1, ph - y0);
      if (slab.canvas.width !== pw || slab.canvas.height !== hgt) {
        slab.canvas.width = pw;
        slab.canvas.height = hgt;
      } else {
        slab.ctx.setTransform(1, 0, 0, 1, 0, 0);
        slab.ctx.clearRect(0, 0, pw, hgt);
      }
      slab.y0 = y0;
      this.design(slab.ctx, y0);
      slab.ctx.fillStyle = css(hillCols[li]);
      slab.ctx.beginPath();
      const pts = this.hillPoints(li);
      slab.ctx.moveTo(pts[0], H);
      for (let i = 0; i < pts.length; i += 2) {
        if (this.pixelSky() && i > 0) slab.ctx.lineTo(pts[i], pts[i - 1]);
        slab.ctx.lineTo(pts[i], pts[i + 1]);
      }
      slab.ctx.lineTo(W, H);
      slab.ctx.closePath();
      slab.ctx.fill();
      if (this.style.id === "cosy") this.drawRidgeDetail(slab.ctx, li, hillCols[li], day);
      if (li + 1 < LAYERS.length) this.drawTowers(slab.ctx, li + 1, hillCols[li + 1], day);
    }
    for (let li = 0; li < LAYERS.length; li++) this.drawRotorSprite(li, this.turbineColor(li, hillCols[li], day));
    this.boxes = this.model.turbines.map((t) => this.rotorBox(t));
  }

  /** Stepped fir trees along a Cosy ridge, and warm windows after dark. */
  private drawRidgeDetail(ctx: CanvasRenderingContext2D, li: number, hillCol: Rgba, day: number): void {
    const L = LAYERS[li];
    const size = 1 + li * 0.45;
    ctx.fillStyle = css(darkened(hillCol, 0.22));
    for (let x = Math.floor(this.xLeft / 26) * 26, i = 0; x <= W; x += 26, i++) {
      const n = Math.abs(Math.sin(x * 12.9898 + li * 78.233) * 43758.5453) % 1;
      if (n > 0.55) continue;
      const y = Math.round(hill(L, x) / 4) * 4 + 6;
      for (const [w, up] of [[14, 0], [10, 6], [6, 12], [2, 18]]) ctx.fillRect(x - w * size / 2, y - (up + 6) * size, w * size, 6 * size);
    }
    if (day > 0.45 || li === 0) return;
    ctx.fillStyle = css([1, 0.84, 0.45, (0.45 - day) * 2]);
    for (let x = Math.floor(this.xLeft / 97) * 97 + li * 31; x <= W; x += 97) {
      ctx.fillRect(x, hill(L, x) + 26, 4, 4);
      ctx.fillRect(x + 11, hill(L, x + 11) + 30, 4, 4);
    }
  }

  /** Design units -> device pixels of a slab whose first row is y0. */
  private design(ctx: CanvasRenderingContext2D, y0: number): void {
    const k = this.scale;
    ctx.setTransform(k, 0, 0, k, -this.xLeft * k, -y0);
  }

  /** Hill outline [x, y, x, y, ...] across the window. */
  private hillPoints(li: number): number[] {
    const L = LAYERS[li];
    const out: number[] = [];
    const step = this.pixelSky() ? 4 : 10;
    let x = Math.floor(this.xLeft / step) * step;
    while (x <= W) {
      const y = hill(L, x);
      out.push(x, this.pixelSky() ? Math.round(y / step) * step : y);
      x += step;
    }
    return out;
  }

  private hillTop(li: number): number {
    const pts = this.hillPoints(li);
    let top = H;
    for (let i = 1; i < pts.length; i += 2) top = Math.min(top, pts[i]);
    return top;
  }

  private drawSky(ctx: CanvasRenderingContext2D, day: number): void {
    const dusk = 1.0 - Math.abs(day * 2.0 - 1.0); // peaks halfway through dawn/dusk
    const top = lerpColor(this.style.sky.topNight, this.style.sky.topDay, day);
    const mid = lerpColor(lerpColor(this.style.sky.midNight, this.style.sky.midDay, day), this.style.sky.dusk, dusk * 0.55);
    const low = lerpColor(this.style.sky.lowNight, this.style.sky.lowDay, day);
    const x0 = this.xLeft - 1;
    if (this.pixelSky()) {
      this.drawPixelSky(ctx);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, css(top));
      g.addColorStop(540 / H, css(mid));
      g.addColorStop(1, css(low));
      ctx.fillStyle = g;
      ctx.fillRect(x0, 0, W - x0 + 1, H);
    }

    const starDay = this.pixelSky()
      ? Math.min(1, Math.max(0, (this.celestialHour - 4.5) / 2), Math.max(0, (19.5 - this.celestialHour) / 2))
      : day;
    if (starDay < 0.98) {
      // The star field is 1280 wide: repeated to the left on wide windows.
      for (let off = 0; off + W > this.xLeft; off -= W) {
        for (const st of this.model.stars) {
          const x = st.x + off;
          if (x + st.size < this.xLeft) continue;
          ctx.fillStyle = css([0.9, 0.92, 1.0, st.alpha * (1.0 - starDay)]);
          ctx.fillRect(x, st.y, st.size, st.size);
        }
      }
    }

    // Fade each body to zero before the other appears.
    const sun = Math.max(0, day * 2 - 1);
    const moon = Math.max(0, 1 - day * 2);
    if (this.pixelSky()) return;
    if (sun > 0) {
      const sx = SUN_POS.x + 40 * (1.0 - day);
      const sy = SUN_POS.y + 90 * (1.0 - day);
      for (let i = 0; i < 5; i++) disc(ctx, sx, sy, 26.0 + i * 14.0, [1.0, 0.93, 0.7, 0.07 * sun]);
      disc(ctx, sx, sy, 22.0, [1.0, 0.92, 0.66, sun]);
    }
    if (moon > 0) {
      const mx = MOON_POS.x - 40 * day;
      const my = MOON_POS.y + 90 * day;
      for (let i = 0; i < 5; i++) disc(ctx, mx, my, 24.0 + i * 14.0, [0.94, 0.92, 0.84, 0.045 * moon]);
      disc(ctx, mx, my, 20.0, withAlpha(this.style.tower.moon, moon));
      disc(ctx, mx + 9, my - 6, 18.0, withAlpha(lerpColor(top, mid, 0.12), moon));
    }
  }

  /** Flat colour steps joined by dithered seams, after the concept skies. */
  private drawPixelSky(ctx: CanvasRenderingContext2D): void {
    const stops = skyColors(this.style.id as "cosy" | "minimal", this.celestialHour).map((c) => hex(c));
    const bands = 7;
    const colour = (i: number) => {
      const t = i / (bands - 1) * 2;
      return css(t <= 1 ? lerpColor(stops[0], stops[1], t) : lerpColor(stops[1], stops[2], t - 1));
    };
    const x0 = Math.floor(this.xLeft / 6) * 6;
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    const top = (i: number) => i === 0 ? 0 : 70 + (i - 1) * 90;
    for (let i = 0; i < bands; i++) {
      ctx.fillStyle = colour(i);
      ctx.fillRect(x0, top(i), W - x0, H - top(i));
    }
    for (let i = 1; i < bands; i++) {
      for (let row = 0; row < 8; row++) {
        const below = row >= 4;
        const threshold = below ? (8 - row) / 8 * 16 : (row + 1) / 8 * 16;
        ctx.fillStyle = colour(below ? i - 1 : i);
        for (let x = x0; x < W; x += 6) {
          const col = ((Math.round(x / 6) % 4) + 4) % 4;
          if (bayer[(row % 4) * 4 + col] < threshold) ctx.fillRect(x, top(i) - 16 + row * 4, 3, 3);
        }
      }
    }
  }

  /** Stepped clouds, lit by the horizon colour. */
  private drawClouds(ctx: CanvasRenderingContext2D): void {
    const [, mid, low] = skyColors(this.style.id as "cosy" | "minimal", this.celestialHour);
    const span = W - this.xLeft + 300;
    ctx.fillStyle = css(withAlpha(lerpColor(hex(low), hex(mid), 0.25), 0.75));
    for (const [at, y, size] of [[80, 120, 1.3], [430, 215, 0.8], [700, 80, 1], [980, 250, 1.1], [1190, 165, 0.7]]) {
      const x = Math.round((this.xLeft - 150 + fposmod(at + this.cloudDrift, span)) / 4) * 4;
      for (const [dx, dy, w] of [[36, -16, 56], [16, -8, 112], [0, 0, 168], [24, 8, 104]]) {
        ctx.fillRect(x + dx * size, y + dy * size, w * size, 8 * size);
      }
    }
  }

  private minimalCelestialBox(): Box | null {
    if (!this.pixelSky()) return null;
    const pos = minimalCelestialPosition(this.celestialHour, minimalIsSun(this.celestialHour));
    const x = Math.max(0, Math.floor((pos.x - 56 - this.xLeft) * this.scale));
    const y = Math.max(0, Math.floor((pos.y - 56) * this.scale));
    const x1 = Math.min(this.canvas.width, Math.ceil((pos.x + 56 - this.xLeft) * this.scale));
    const y1 = Math.min(this.canvas.height, Math.ceil((pos.y + 56) * this.scale));
    return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null;
  }

  private drawMinimalCelestial(ctx: CanvasRenderingContext2D): void {
    const sun = minimalIsSun(this.celestialHour);
    const alpha = 1;
    const { x, y } = minimalCelestialPosition(this.celestialHour, sun);
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    ctx.fillStyle = css(withAlpha(hex(sun ? "#ffe99b" : "#e8ecd8"), alpha * 0.55));
    for (let row = -25; row <= 25; row++) {
      for (let col = -25; col <= 25; col++) {
        const r = Math.hypot(col * 2, row * 2);
        if (r <= 22 || r > 50) continue;
        const threshold = (50 - r) / 28 * 12;
        if (bayer[((row + 28) % 4) * 4 + ((col + 28) % 4)] < threshold) {
          ctx.fillRect(x + col * 2, y + row * 2, 1, 1);
        }
      }
    }
    ctx.fillStyle = css(withAlpha(hex(sun ? "#ffe99b" : "#e8ecd8"), alpha));
    ctx.beginPath();
    for (let row = -11; row <= 11; row++) {
      let start: number | null = null;
      for (let col = -11; col <= 11; col++) {
        const inside = col * col + row * row <= 121 && (sun || (col - 5) ** 2 + (row + 4) ** 2 > 85);
        if (inside && start === null) start = col;
        if (start !== null && (!inside || col === 11)) {
          ctx.rect(x + start * 2, y + row * 2, (col - start + (inside ? 1 : 0)) * 2, 2);
          start = null;
        }
      }
    }
    ctx.fill();
  }

  /** Night: a silhouette clearly darker than sky and hills, so the red light
   * always sits on a visible turbine. Day: pale grey, far ones fade into haze. */
  private turbineColor(li: number, hillCol: Rgba, day: number): Rgba {
    return lerpColor(darkened(hillCol, 0.35), lerpColor(this.style.tower.day, hillCol, 0.25 + li * 0.1), day);
  }

  private drawTowers(ctx: CanvasRenderingContext2D, li: number, hillCol: Rgba, day: number): void {
    ctx.fillStyle = css(this.turbineColor(li, hillCol, day));
    for (const t of this.model.turbines) {
      if (t.layer !== li) continue;
      const s = t.s;
      ctx.beginPath();
      const base = t.base + (this.pixelSky() ? 5 : 0);
      ctx.moveTo(t.x - 3 * s, base);
      ctx.lineTo(t.x - 1.2 * s, t.y);
      ctx.lineTo(t.x + 1.2 * s, t.y);
      ctx.lineTo(t.x + 3 * s, base);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      for (let k = 0; k < 12; k++) {
        const a = (k * TAU) / 12.0;
        ctx.lineTo(t.x + 2 * s + Math.cos(a) * 5 * s, t.y + Math.sin(a) * 2.6 * s);
      }
      ctx.closePath();
      ctx.fill();
    }
  }

  /** Three blades and the hub, centred, at the layer's size on screen. */
  private drawRotorSprite(li: number, col: Rgba): void {
    const [c, ctx] = this.rotors[li];
    const s = LAYERS[li].h / 150.0;
    const r = ROTOR_REACH * s * this.scale;
    const size = Math.ceil(2 * r) + 4;
    if (c.width !== size || c.height !== size) {
      c.width = size;
      c.height = size;
    } else {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, size, size);
    }
    const k = s * this.scale;
    ctx.fillStyle = css(col);
    for (let b = 0; b < 3; b++) {
      const a = (b * TAU) / 3.0;
      const cos = Math.cos(a) * k;
      const sin = Math.sin(a) * k;
      ctx.setTransform(cos, sin, -sin, cos, size / 2, size / 2);
      ctx.beginPath();
      for (const [x, y] of BLADE) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.setTransform(k, 0, 0, k, size / 2, size / 2);
    disc(ctx, 0, 0, 2.4, darkened(col, 0.08));
  }

  private rotorBox(t: Turbine): Box | null {
    const k = this.scale;
    const r = (ROTOR_REACH + 1) * t.s * k + 2;
    const cx = (t.x - this.xLeft) * k;
    const cy = t.y * k;
    const x = Math.max(0, Math.floor(cx - r));
    const y = Math.max(0, Math.floor(cy - r));
    const x1 = Math.min(this.canvas.width, Math.ceil(cx + r));
    const y1 = Math.min(this.canvas.height, Math.ceil(cy + r));
    return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null;
  }

  // --- Putting it together ------------------------------------------------

  /** The whole picture, after the caches changed. */
  private composeAll(): void {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.sky.canvas, 0, 0);
    if (this.minimalCelestialBox()) {
      this.design(ctx, 0);
      this.drawMinimalCelestial(ctx);
    }
    if (this.pixelSky()) {
      this.design(ctx, 0);
      this.drawClouds(ctx);
    }
    for (let li = 0; li < LAYERS.length; li++) {
      this.drawRotors(li, null);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.over[li].canvas, 0, this.over[li].y0);
    }
  }

  /** Every other frame: only the squares around the rotors. Overlapping
   * squares are each built completely (all layers), so the order stays right. */
  private patchRotors(): void {
    for (const box of this.boxes) {
      if (box === null) continue;
      this.patchBox(box);
    }
  }

  private patchBox(box: Box): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    ctx.drawImage(this.sky.canvas, box.x, box.y, box.w, box.h, box.x, box.y, box.w, box.h);
    const body = this.minimalCelestialBox();
    if (body && box.x < body.x + body.w && box.x + box.w > body.x &&
        box.y < body.y + body.h && box.y + box.h > body.y) {
      this.design(ctx, 0);
      this.drawMinimalCelestial(ctx);
    }
    if (this.pixelSky()) {
      this.design(ctx, 0);
      this.drawClouds(ctx);
    }
    for (let li = 0; li < LAYERS.length; li++) {
      this.drawRotors(li, box);
      const slab = this.over[li];
      const y = Math.max(box.y, slab.y0);
      const y1 = Math.min(box.y + box.h, slab.y0 + slab.canvas.height);
      if (y1 > y) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(slab.canvas, box.x, y - slab.y0, box.w, y1 - y, box.x, y, box.w, y1 - y);
      }
    }
    ctx.restore();
  }

  /** Aviation lights and rotors of one layer (all, or those touching a box). */
  private drawRotors(li: number, within: Box | null): void {
    const ctx = this.ctx;
    const k = this.scale;
    const day = this.model.daylight();
    const sprite = this.rotors[li][0];
    const half = sprite.width / 2;
    const turbines = this.model.turbines;
    for (let i = 0; i < turbines.length; i++) {
      const t = turbines[i];
      const box = this.boxes[i];
      if (t.layer !== li || box === null) continue;
      if (within !== null && (box.x >= within.x + within.w || box.x + box.w <= within.x || box.y >= within.y + within.h || box.y + box.h <= within.y)) continue;
      const cx = (t.x - this.xLeft) * k;
      const cy = t.y * k;
      // Aviation light on top of the nacelle, drawn before the blades so a
      // passing blade covers it, as on a real turbine.
      const light = this.model.aviationLight(t, day);
      const s = t.s;
      ctx.setTransform(k, 0, 0, k, cx, cy);
      disc(ctx, 2 * s, -2.6 * s, 3.0 + s * 1.5, [1.0, 0.3, 0.24, 0.16 * light]);
      disc(ctx, 2 * s, -2.6 * s, 1.2 + s * 0.5, [1.0, 0.35, 0.28, light]);
      const cos = Math.cos(t.angle);
      const sin = Math.sin(t.angle);
      ctx.setTransform(cos, sin, -sin, cos, cx, cy);
      ctx.drawImage(sprite, -half, -half);
    }
  }
}

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, col: Rgba): void {
  if (col[3] <= 0) return;
  ctx.fillStyle = css(col);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

/** The full-window canvas behind the page (the page background). */
export function createSceneryCanvas(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.className = "ew-scenery";
  c.setAttribute("aria-hidden", "true");
  // Behind everything, never in the way of a click. Inline, so the page's
  // stylesheet (src/ui/style.css) needs no rule for it.
  Object.assign(c.style, {
    position: "fixed",
    inset: "0",
    width: "100%",
    height: "100%",
    display: "block",
    zIndex: "-1",
    pointerEvents: "none",
  });
  document.body.insertBefore(c, document.body.firstChild);
  // The body's own background would be painted over a z-index -1 element;
  // the html element keeps the page colour (seen until the first frame).
  document.body.style.background = "transparent";
  return c;
}
