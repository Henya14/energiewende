// Design space (Godot's fixed 1280x720 viewport) -> screen. Fits the design
// rect into the window like Godot's stretch mode "canvas_items" with aspect
// "keep" (letterbox, centred), devicePixelRatio aware, plus pan and zoom of
// the map. Pure: no DOM.
import { BOARD } from "../sim/config";

export const DESIGN_W = 1280;
export const DESIGN_H = 720;
export const MIN_ZOOM = 1.0;
export const MAX_ZOOM = 3.0;

export class Camera {
  /** Window size in CSS pixels and the device pixel ratio. */
  cssW = DESIGN_W;
  cssH = DESIGN_H;
  dpr = 1;
  zoom = 1.0;
  /** Screen position (CSS px) of the design origin. */
  ox = 0;
  oy = 0;
  /** Bumped on every change, so cached layers know when to redraw. */
  version = 0;

  constructor(cssW = DESIGN_W, cssH = DESIGN_H, dpr = 1) {
    this.resize(cssW, cssH, dpr);
  }

  /** Scale of the letterboxed design space at zoom 1. */
  get base(): number {
    return Math.min(this.cssW / DESIGN_W, this.cssH / DESIGN_H);
  }

  /** CSS pixels per design pixel. */
  get scale(): number {
    return this.base * this.zoom;
  }

  /** Device pixels per design pixel (the resolution cached layers use). */
  get deviceScale(): number {
    return this.scale * this.dpr;
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    if (cssW === this.cssW && cssH === this.cssH && dpr === this.dpr && this.version > 0) return;
    // Keep the design point in the window centre where it is.
    const cx = (this.cssW / 2 - this.ox) / this.scale;
    const cy = (this.cssH / 2 - this.oy) / this.scale;
    const first = this.version === 0;
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.dpr = dpr > 0 ? dpr : 1;
    if (first) {
      this._fit();
    } else {
      this.ox = this.cssW / 2 - cx * this.scale;
      this.oy = this.cssH / 2 - cy * this.scale;
      this._clamp();
    }
    this.version += 1;
  }

  /** Letterbox offset at zoom 1. */
  private _fit(): void {
    this.ox = (this.cssW - DESIGN_W * this.base) / 2;
    this.oy = (this.cssH - DESIGN_H * this.base) / 2;
  }

  /** Zoom by `factor` around a screen point (CSS px), keeping that point still. */
  zoomAt(sx: number, sy: number, factor: number): void {
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor));
    if (z === this.zoom) return;
    const dx = (sx - this.ox) / this.scale;
    const dy = (sy - this.oy) / this.scale;
    this.zoom = z;
    this.ox = sx - dx * this.scale;
    this.oy = sy - dy * this.scale;
    this._clamp();
    this.version += 1;
  }

  /** Move the map by a screen delta (CSS px). */
  panBy(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    const ox = this.ox;
    const oy = this.oy;
    this.ox += dx;
    this.oy += dy;
    this._clamp();
    if (this.ox !== ox || this.oy !== oy) this.version += 1;
  }

  /** At zoom 1 the design space sits letterboxed as in Godot. Zoomed in, the
   * board stays on screen: a board smaller than the window stays inside it,
   * a larger one always covers it. */
  private _clamp(): void {
    if (this.zoom <= MIN_ZOOM) {
      this.zoom = MIN_ZOOM;
      this._fit();
      return;
    }
    const s = this.scale;
    this.ox = clampAxis(this.ox, BOARD.x * s, BOARD.w * s, this.cssW);
    this.oy = clampAxis(this.oy, BOARD.y * s, BOARD.h * s, this.cssH);
  }

  /** Screen (CSS px) -> design. */
  toDesign(sx: number, sy: number): [number, number] {
    return [(sx - this.ox) / this.scale, (sy - this.oy) / this.scale];
  }

  /** Design -> screen (CSS px). */
  toScreen(dx: number, dy: number): [number, number] {
    return [dx * this.scale + this.ox, dy * this.scale + this.oy];
  }

  /** setTransform arguments for drawing design coordinates on a device-pixel canvas. */
  deviceTransform(): [number, number, number, number, number, number] {
    const s = this.deviceScale;
    return [s, 0, 0, s, this.ox * this.dpr, this.oy * this.dpr];
  }
}

/** Origin `o` such that the board span [o + start, o + start + len] stays on [0, view]. */
function clampAxis(o: number, start: number, len: number, view: number): number {
  const lo = len <= view ? -start : view - len - start;
  const hi = len <= view ? view - len - start : -start;
  return Math.min(hi, Math.max(lo, o));
}
