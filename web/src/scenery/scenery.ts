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
import { H, LAYERS, MOON_POS, SUN_POS, SceneryModel, type Turbine, W, hill } from "./model";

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

const SKY_TOP: [Rgba, Rgba] = [hex("121a2e"), hex("7fa7c9")];
const SKY_MID: [Rgba, Rgba] = [hex("2a3550"), hex("cfe0e6")];
const SKY_DUSK = hex("e8a477");
const SKY_LOW: [Rgba, Rgba] = [hex("2f3a54"), hex("dde7e4")];
const TOWER_DAY = hex("eef1f2");
const MOON = hex("e9e4cf");
const LAYER_COLORS = LAYERS.map((L) => [hex(L.night), hex(L.day)] as const);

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
  /** Device pixels per design unit, and the design x at the left edge. */
  private scale = 1;
  private xLeft = 0;
  private boxes: (Box | null)[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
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
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    // Design height fills the window height; the right edge is design x = W.
    this.scale = ph / H;
    this.xLeft = W - pw / this.scale;
    this.dirty = true;
  }

  /** One frame: advance light, wind and rotors, then draw what changed.
   * Returns true when sky and hills were drawn again. */
  frame(delta: number, sim: Sim | null): boolean {
    const changed = this.model.update(delta, sim);
    if (changed || this.dirty) {
      this.dirty = false;
      this.drawStatic(this.model.drawnDaylight());
      this.composeAll();
      return true;
    }
    this.patchRotors();
    return false;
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
    const hillCols = LAYER_COLORS.map(([n, d]) => lerpColor(n, d, day));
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
      for (let i = 0; i < pts.length; i += 2) slab.ctx.lineTo(pts[i], pts[i + 1]);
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

  /** Hill outline [x, y, x, y, ...] every 10 design units across the window. */
  private hillPoints(li: number): number[] {
    const L = LAYERS[li];
    const out: number[] = [];
    let x = Math.floor(this.xLeft / 10) * 10;
    while (x <= W) {
      out.push(x, hill(L, x));
      x += 10.0;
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
    const top = lerpColor(SKY_TOP[0], SKY_TOP[1], day);
    const mid = lerpColor(lerpColor(SKY_MID[0], SKY_MID[1], day), SKY_DUSK, dusk * 0.55);
    const low = lerpColor(SKY_LOW[0], SKY_LOW[1], day);
    const x0 = this.xLeft - 1;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, css(top));
    g.addColorStop(540 / H, css(mid));
    g.addColorStop(1, css(low));
    ctx.fillStyle = g;
    ctx.fillRect(x0, 0, W - x0 + 1, H);

    if (day < 0.98) {
      // The star field is 1280 wide: repeated to the left on wide windows.
      for (let off = 0; off + W > this.xLeft; off -= W) {
        for (const st of this.model.stars) {
          const x = st.x + off;
          if (x + st.size < this.xLeft) continue;
          ctx.fillStyle = css([0.9, 0.92, 1.0, st.alpha * (1.0 - day)]);
          ctx.fillRect(x, st.y, st.size, st.size);
        }
      }
    }

    // Sun and moon fade and drift a little instead of crossing the sky:
    // the sun sinks to the right, the moon rises on the left, so they never meet.
    if (day > 0.02) {
      const sx = SUN_POS.x + 40 * (1.0 - day);
      const sy = SUN_POS.y + 90 * (1.0 - day);
      for (let i = 0; i < 5; i++) disc(ctx, sx, sy, 26.0 + i * 14.0, [1.0, 0.93, 0.7, 0.07 * day]);
      disc(ctx, sx, sy, 22.0, [1.0, 0.92, 0.66, day]);
    }
    if (day < 0.98) {
      const night = 1.0 - day;
      const mx = MOON_POS.x - 40 * day;
      const my = MOON_POS.y + 90 * day;
      for (let i = 0; i < 5; i++) disc(ctx, mx, my, 24.0 + i * 14.0, [0.94, 0.92, 0.84, 0.045 * night]);
      disc(ctx, mx, my, 20.0, withAlpha(MOON, night));
      disc(ctx, mx + 9, my - 6, 18.0, withAlpha(lerpColor(top, mid, 0.12), night));
    }
  }

  /** Night: a silhouette clearly darker than sky and hills, so the red light
   * always sits on a visible turbine. Day: pale grey, far ones fade into haze. */
  private turbineColor(li: number, hillCol: Rgba, day: number): Rgba {
    return lerpColor(darkened(hillCol, 0.35), lerpColor(TOWER_DAY, hillCol, 0.25 + li * 0.1), day);
  }

  private drawTowers(ctx: CanvasRenderingContext2D, li: number, hillCol: Rgba, day: number): void {
    ctx.fillStyle = css(this.turbineColor(li, hillCol, day));
    for (const t of this.model.turbines) {
      if (t.layer !== li) continue;
      const s = t.s;
      ctx.beginPath();
      ctx.moveTo(t.x - 3 * s, t.base);
      ctx.lineTo(t.x - 1.2 * s, t.y);
      ctx.lineTo(t.x + 1.2 * s, t.y);
      ctx.lineTo(t.x + 3 * s, t.base);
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
    for (let li = 0; li < LAYERS.length; li++) {
      this.drawRotors(li, null);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.over[li].canvas, 0, this.over[li].y0);
    }
  }

  /** Every other frame: only the squares around the rotors. Overlapping
   * squares are each built completely (all layers), so the order stays right. */
  private patchRotors(): void {
    const ctx = this.ctx;
    for (const box of this.boxes) {
      if (box === null) continue;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.beginPath();
      ctx.rect(box.x, box.y, box.w, box.h);
      ctx.clip();
      ctx.drawImage(this.sky.canvas, box.x, box.y, box.w, box.h, box.x, box.y, box.w, box.h);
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
