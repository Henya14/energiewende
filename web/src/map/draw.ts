// Small Canvas 2D helpers that stand in for Godot's CanvasItem drawing calls
// (draw_colored_polygon, draw_polyline, draw_arc, draw_circle, draw_string,
// draw_style_box with StyleBoxFlat) and for Godot colours (float RGBA).
//
// Every helper draws in the context's current transform (design pixels under
// the camera transform), except where it says otherwise.

/** A Godot Color: r, g, b, a as floats 0..1. */
export type RGBA = readonly [number, number, number, number];
export type ColorLike = RGBA | string;

const _hexCache = new Map<string, RGBA>();

/** Color("3a2e22") / "#3a2e22" -> floats. */
export function hex(h: string): RGBA {
  let c = _hexCache.get(h);
  if (c === undefined) {
    const s = h.startsWith("#") ? h.slice(1) : h;
    const r = parseInt(s.slice(0, 2), 16) / 255;
    const g = parseInt(s.slice(2, 4), 16) / 255;
    const b = parseInt(s.slice(4, 6), 16) / 255;
    const a = s.length >= 8 ? parseInt(s.slice(6, 8), 16) / 255 : 1.0;
    c = [r, g, b, a];
    _hexCache.set(h, c);
  }
  return c;
}

export function rgba(r: number, g: number, b: number, a = 1.0): RGBA {
  return [r, g, b, a];
}

function col(c: ColorLike): RGBA {
  return typeof c === "string" ? hex(c) : c;
}

/** Color(c, alpha): the same colour with another alpha. */
export function withAlpha(c: ColorLike, a: number): RGBA {
  const x = col(c);
  return [x[0], x[1], x[2], a];
}

/** Color.lerp. */
export function lerpColor(a: ColorLike, b: ColorLike, t: number): RGBA {
  const x = col(a);
  const y = col(b);
  return [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t, x[3] + (y[3] - x[3]) * t];
}

/** Color.lightened(amount). */
export function lightened(c: ColorLike, amount: number): RGBA {
  const x = col(c);
  return [x[0] + (1.0 - x[0]) * amount, x[1] + (1.0 - x[1]) * amount, x[2] + (1.0 - x[2]) * amount, x[3]];
}

/** Color.darkened(amount). */
export function darkened(c: ColorLike, amount: number): RGBA {
  const x = col(c);
  return [x[0] * (1.0 - amount), x[1] * (1.0 - amount), x[2] * (1.0 - amount), x[3]];
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** CSS colour string. */
export function css(c: ColorLike): string {
  if (typeof c === "string" && c.startsWith("#") && c.length === 7) return c;
  const x = col(c);
  return `rgba(${Math.round(clamp01(x[0]) * 255)},${Math.round(clamp01(x[1]) * 255)},${Math.round(clamp01(x[2]) * 255)},${clamp01(x[3])})`;
}

export interface P {
  readonly x: number;
  readonly y: number;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function tracePoly(ctx: Ctx, pts: readonly P[], dx = 0, dy = 0, k = 1): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i].x * k + dx;
    const y = pts[i].y * k + dy;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
}

/** draw_colored_polygon(Transform2D(0, Vector2(k, k), 0, (dx, dy)) * pts, color). */
export function polygon(ctx: Ctx, pts: readonly P[], color: ColorLike, dx = 0, dy = 0, k = 1): void {
  if (pts.length < 3) return;
  tracePoly(ctx, pts, dx, dy, k);
  ctx.closePath();
  ctx.fillStyle = css(color);
  ctx.fill();
}

/** draw_polyline(pts, color, width): butt ends, mitred bends. */
export function polyline(ctx: Ctx, pts: readonly P[], color: ColorLike, width: number, closed = false, dx = 0, dy = 0, k = 1): void {
  if (pts.length < 2) return;
  tracePoly(ctx, pts, dx, dy, k);
  if (closed) ctx.closePath();
  ctx.strokeStyle = css(color);
  ctx.lineWidth = width;
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
  ctx.miterLimit = 2.0;
  ctx.stroke();
}

/** draw_line(a, b, color, width). */
export function line(ctx: Ctx, ax: number, ay: number, bx: number, by: number, color: ColorLike, width: number): void {
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.strokeStyle = css(color);
  ctx.lineWidth = width;
  ctx.lineCap = "butt";
  ctx.stroke();
}

/** draw_dashed_line(a, b, color, width, dash). */
export function dashedLine(ctx: Ctx, ax: number, ay: number, bx: number, by: number, color: ColorLike, width: number, dash: number): void {
  ctx.save();
  ctx.setLineDash([dash, dash]);
  line(ctx, ax, ay, bx, by, color, width);
  ctx.restore();
}

/** draw_circle(c, r, color). */
export function circle(ctx: Ctx, cx: number, cy: number, r: number, color: ColorLike): void {
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(0, r), 0, Math.PI * 2);
  ctx.fillStyle = css(color);
  ctx.fill();
}

/** draw_arc(c, r, from, to, _, color, width): angles grow clockwise on screen. */
export function arc(ctx: Ctx, cx: number, cy: number, r: number, from: number, to: number, color: ColorLike, width: number): void {
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(0, r), from, to, to < from);
  ctx.strokeStyle = css(color);
  ctx.lineWidth = width;
  ctx.lineCap = "butt";
  ctx.stroke();
}

/** draw_rect(rect, color) filled. */
export function fillRect(ctx: Ctx, x: number, y: number, w: number, h: number, color: ColorLike): void {
  ctx.fillStyle = css(color);
  ctx.fillRect(x, y, w, h);
}

// --- Text ---------------------------------------------------------------------------

export interface FontLike {
  family: string;
  weight: number;
  size: number;
}

export function fontCss(f: FontLike): string {
  return `${f.weight} ${f.size}px ${f.family}`;
}

/** draw_string(font, pos, text, ..., size, color): pos is the left end of the baseline. */
export function text(ctx: Ctx, f: FontLike, x: number, y: number, s: string, color: ColorLike): void {
  ctx.font = fontCss(f);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = css(color);
  ctx.fillText(s, x, y);
}

/** draw_string_outline(font, pos, text, ..., size, outline_size, color). */
export function textOutline(ctx: Ctx, f: FontLike, x: number, y: number, s: string, outline: number, color: ColorLike): void {
  ctx.font = fontCss(f);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.strokeStyle = css(color);
  ctx.lineWidth = outline;
  ctx.lineJoin = "round";
  ctx.strokeText(s, x, y);
}

// --- StyleBoxFlat --------------------------------------------------------------------

export interface StyleBox {
  bg: ColorLike;
  radius: number;
  borderColor?: ColorLike;
  borderWidth?: number;
  shadowColor?: ColorLike;
  shadowSize?: number;
  shadowOffset?: [number, number];
}

export function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

/** Far enough to put the shape off the canvas while its shadow lands on it. */
const SHADOW_SHIFT = 30000;

/**
 * draw_style_box(StyleBoxFlat, rect): shadow, border (inside the rect) and
 * background. Godot's shadow is the box moved by shadow_offset and faded out
 * over shadow_size pixels; here a blurred copy of the box grown by half that,
 * drawn alone (the shape itself is off the canvas, only its shadow shows).
 */
export function styleBox(ctx: Ctx, x: number, y: number, w: number, h: number, box: StyleBox): void {
  if (box.shadowColor !== undefined && (box.shadowSize ?? 0) > 0) {
    const m = ctx.getTransform();
    const s = Math.hypot(m.a, m.b);
    const size = box.shadowSize!;
    const [ox, oy] = box.shadowOffset ?? [0, 0];
    const g = size / 2;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.shadowColor = css(box.shadowColor);
    ctx.shadowBlur = size * s;
    ctx.shadowOffsetX = ox * s - SHADOW_SHIFT;
    ctx.shadowOffsetY = oy * s;
    ctx.beginPath();
    roundRectPath(ctx, (x - g) * s + m.e + SHADOW_SHIFT, (y - g) * s + m.f, (w + 2 * g) * s, (h + 2 * g) * s, (box.radius + g) * s);
    ctx.fillStyle = "#000";
    ctx.fill();
    ctx.restore();
  }
  const bw = box.borderWidth ?? 0;
  if (bw > 0 && box.borderColor !== undefined) {
    ctx.beginPath();
    roundRectPath(ctx, x, y, w, h, box.radius);
    roundRectPath(ctx, x + bw, y + bw, w - 2 * bw, h - 2 * bw, Math.max(0, box.radius - bw));
    ctx.fillStyle = css(box.borderColor);
    ctx.fill("evenodd");
    ctx.beginPath();
    roundRectPath(ctx, x + bw, y + bw, w - 2 * bw, h - 2 * bw, Math.max(0, box.radius - bw));
  } else {
    ctx.beginPath();
    roundRectPath(ctx, x, y, w, h, box.radius);
  }
  ctx.fillStyle = css(box.bg);
  ctx.fill();
}

// --- Pictures -------------------------------------------------------------------------

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

/** A canvas of the given pixel size (OffscreenCanvas where there is no DOM). */
export function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

export function context2d(c: AnyCanvas): Ctx {
  const ctx = c.getContext("2d") as Ctx | null;
  if (ctx === null) throw new Error("no 2d context");
  return ctx;
}
