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
import { type Rgba, css, darkened, hex, lerpColor, withAlpha } from "./colors";
import { H, LAYERS, MOON_POS, SUN_POS, SceneryModel, type Turbine, type MinimalSkyPalette, W, hill, minimalCelestialPosition, minimalIsSun, minimalSkyState, sceneryHour } from "./model";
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
  private minimalSkyKey = "";
  private style: Style;
  private readonly backgrounds = new Map<string, HTMLImageElement>();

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
    if (styleId === "original" || styleId === "minimal" || this.backgrounds.has(styleId)) return;
    const image = new Image();
    image.onload = () => { if (this.style.id === styleId) this.dirty = true; };
    image.onerror = () => console.error(`Could not load background for style ${styleId}`);
    this.backgrounds.set(styleId, image);
    image.src = `${import.meta.env.BASE_URL}styles/${styleId}/background.png`;
  }

  /** One frame: advance light, wind and rotors, then draw what changed.
   * Returns true when sky and hills were drawn again. */
  frame(delta: number, sim: Sim | null): boolean {
    const changed = this.model.update(delta, sim);
    this.celestialHour = sceneryHour(this.model.time, this.model.phaseOffset, sim);
    const sky = minimalSkyState(this.celestialHour);
    const skyKey = `${sky.upper}:${sky.lower}:${sky.boundary}`;
    if (changed || this.dirty || (this.style.id === "minimal" && skyKey !== this.minimalSkyKey)) {
      this.dirty = false;
      this.minimalSkyKey = skyKey;
      const background = this.style.id === "minimal" ? undefined : this.backgrounds.get(this.style.id);
      if (background?.complete && background.naturalWidth > 0) {
        this.drawBackground(background, this.model.drawnDaylight());
        return true;
      }
      this.drawStatic(this.model.drawnDaylight());
      this.composeAll();
      this.celestialBox = this.minimalCelestialBox();
      return true;
    }
    if (this.style.id === "minimal") {
      const next = this.minimalCelestialBox();
      if (JSON.stringify(next) !== JSON.stringify(this.celestialBox)) {
        if (this.celestialBox) this.patchBox(this.celestialBox);
        if (next) this.patchBox(next);
        this.celestialBox = next;
      }
    }
    if (this.style.id === "minimal" || !this.backgrounds.get(this.style.id)?.naturalWidth) this.patchRotors();
    return false;
  }

  private drawBackground(image: HTMLImageElement, day: number): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight);
    const iw = image.naturalWidth * scale;
    const ih = image.naturalHeight * scale;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.imageSmoothingEnabled = this.style.id === "swiss";
    this.ctx.drawImage(image, (w - iw) / 2, (h - ih) / 2, iw, ih);
    const dusk = (1 - Math.abs(day * 2 - 1)) * 0.18;
    if (this.style.id !== "swiss") {
      this.ctx.fillStyle = `rgba(226, 121, 56, ${dusk})`;
      this.ctx.fillRect(0, 0, w, h);
    }
    this.ctx.fillStyle = this.style.id === "swiss"
      ? `rgba(71, 102, 122, ${(1 - day) * 0.3})`
      : `rgba(13, 22, 49, ${(1 - day) * 0.7})`;
    this.ctx.fillRect(0, 0, w, h);
    if (this.style.id === "swiss") {
      const ctx = this.ctx;
      const cx = w * 0.88, cy = h * 0.15, radius = Math.max(6, h * 0.018);
      const sun = Math.max(0, day * 2 - 1), moon = Math.max(0, 1 - day * 2);
      ctx.save();
      ctx.strokeStyle = "#405f71";
      ctx.lineWidth = Math.max(1, h / 700);
      ctx.globalAlpha = Math.max(sun, moon) * 0.65;
      if (sun > 0) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, TAU);
        for (let i = 0; i < 8; i++) {
          const angle = i * TAU / 8;
          ctx.moveTo(cx + Math.cos(angle) * radius * 1.3, cy + Math.sin(angle) * radius * 1.3);
          ctx.lineTo(cx + Math.cos(angle) * radius * 1.6, cy + Math.sin(angle) * radius * 1.6);
        }
        ctx.stroke();
      } else if (moon > 0) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius, -Math.PI / 2, Math.PI / 2);
        ctx.quadraticCurveTo(cx - radius * 0.8, cy, cx, cy - radius);
        ctx.stroke();
      }
      ctx.restore();
    } else {
      const ctx = this.ctx;
      const unit = Math.max(2, Math.round(h / 240));
      const cx = Math.round(w * 0.88 / unit) * unit, cy = Math.round(h * 0.15 / unit) * unit;
      ctx.save();
      ctx.globalAlpha = Math.max(0, (day - 0.5) * 2);
      ctx.fillStyle = "#ffeba6";
      for (let row = -4; row <= 4; row++) {
        const half = Math.floor(Math.sqrt(25 - row * row));
        ctx.fillRect(cx - half * unit, cy + row * unit, (2 * half + 1) * unit, unit);
      }
      ctx.globalAlpha = 1 - day;
      ctx.fillStyle = "#e7ebd8";
      for (const star of this.model.stars) {
        if (star.y > 300) continue;
        const x = Math.round(star.x / W * w / unit) * unit;
        const y = Math.round(star.y / H * h / unit) * unit;
        ctx.fillRect(x, y, unit, unit);
      }
      ctx.globalAlpha = Math.max(0, 1 - day * 2);
      for (let row = -4; row <= 4; row++) {
        for (let col = -4; col <= 4; col++) {
          if (col * col + row * row <= 16 && (col - 2) ** 2 + (row + 2) ** 2 > 12) {
            ctx.fillRect(cx + col * unit, cy + row * unit, unit, unit);
          }
        }
      }
      ctx.restore();
    }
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
        if (this.style.id === "minimal" && i > 0) slab.ctx.lineTo(pts[i], pts[i - 1]);
        slab.ctx.lineTo(pts[i], pts[i + 1]);
      }
      slab.ctx.lineTo(W, H);
      slab.ctx.closePath();
      slab.ctx.fill();
      if (li + 1 < LAYERS.length) this.drawTowers(slab.ctx, li + 1, hillCols[li + 1], day);
    }
    for (let li = 0; li < LAYERS.length; li++) this.drawRotorSprite(li, this.turbineColor(li, hillCols[li], day));
    this.boxes = this.model.turbines.map((t) => this.rotorBox(t));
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
    const step = this.style.id === "minimal" ? 4 : 10;
    let x = Math.floor(this.xLeft / step) * step;
    while (x <= W) {
      const y = hill(L, x);
      out.push(x, this.style.id === "minimal" ? Math.round(y / step) * step : y);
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
    if (this.style.id === "minimal") {
      this.drawMinimalSky(ctx);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, css(top));
      g.addColorStop(540 / H, css(mid));
      g.addColorStop(1, css(low));
      ctx.fillStyle = g;
      ctx.fillRect(x0, 0, W - x0 + 1, H);
    }

    const starDay = this.style.id === "minimal"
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
    if (this.style.id === "minimal") return;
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

  private drawMinimalSky(ctx: CanvasRenderingContext2D): void {
    const palettes: Record<MinimalSkyPalette, readonly [Rgba, Rgba, Rgba]> = {
      day: [hex("#7ea3c0"), hex("#eca46e"), hex("#f7c77f")],
      warm: [hex("#e99a65"), hex("#f2ad70"), hex("#fbd08a")],
      night: [hex("#18283f"), hex("#35435a"), hex("#425064")],
    };
    const x0 = Math.floor(this.xLeft / 6) * 6;
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    const band = (start: number, upper: Rgba, lower: Rgba) => {
      for (let row = 0; row < 12; row++) {
        const below = row >= 6;
        const threshold = below ? (12 - row) / 12 * 16 : (row + 1) / 12 * 16;
        ctx.fillStyle = css(below ? upper : lower);
        for (let x = x0; x < W; x += 6) {
          const col = ((Math.round(x / 6) % 4) + 4) % 4;
          if (bayer[(row % 4) * 4 + col] < threshold) ctx.fillRect(x, start + row * 4, 2, 2);
        }
      }
    };
    const palette = (colors: readonly [Rgba, Rgba, Rgba], clipTop = 0) => {
      ctx.fillStyle = css(colors[0]);
      ctx.fillRect(x0, 0, W - x0, H);
      ctx.fillStyle = css(colors[1]);
      ctx.fillRect(x0, 220, W - x0, H - 220);
      ctx.fillStyle = css(colors[2]);
      ctx.fillRect(x0, 414, W - x0, H - 414);
      if (clipTop < 244) band(196, colors[0], colors[1]);
      if (clipTop < 438) band(390, colors[1], colors[2]);
    };
    const state = minimalSkyState(this.celestialHour);
    palette(palettes[state.upper]);
    if (state.upper !== state.lower && state.boundary < H) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, Math.max(0, state.boundary), W - x0, H);
      ctx.clip();
      palette(palettes[state.lower], state.boundary);
      ctx.restore();
      if (state.boundary > -24) {
        const index = state.boundary < 220 ? 0 : state.boundary < 414 ? 1 : 2;
        band(state.boundary - 24, palettes[state.upper][index], palettes[state.lower][index]);
      }
    }
  }

  private minimalCelestialBox(): Box | null {
    if (this.style.id !== "minimal") return null;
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
      const base = t.base + (this.style.id === "minimal" ? 5 : 0);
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
