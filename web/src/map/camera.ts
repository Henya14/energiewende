// Design space (Godot's fixed 1280x720 viewport) -> screen. At zoom 1 the
// board (Config.BOARD) fills the canvas, centred with a small margin: the
// HTML panels sit beside the canvas, so the rest of Godot's 1280x720 design
// is not shown. devicePixelRatio aware, plus pan and zoom of the map.
// On phones a bottom sheet can cover the lower part of the canvas: the board
// is then lifted (drawn higher) so the selected place stays in sight.
// Pure: no DOM.
import { BOARD } from "../sim/config";
import * as Geo from "../sim/geo";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What has to be visible: the land, every zone (offshore wind included) and
 * the import points, with a little room, inside the board. In portrait the
 * camera fits this instead of the square board, so a phone shows the map
 * about a third larger (the board's empty sea and corners are cut off). */
let _content: { id: string; rect: Rect } | null = null;

/** CONTENT of the active country (cached per country). */
export function contentRect(): Rect {
  if (_content === null || _content.id !== Geo.countryId()) _content = { id: Geo.countryId(), rect: _computeContent() };
  return _content.rect;
}

function _computeContent(): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const take = (x: number, y: number, r = 0) => {
    x0 = Math.min(x0, x - r);
    y0 = Math.min(y0, y - r);
    x1 = Math.max(x1, x + r);
    y1 = Math.max(y1, y + r);
  };
  for (const part of Geo.landParts()) for (const p of part) take(p.x, p.y);
  for (const z of Geo.zones()) take(z.center.x, z.center.y, z.radius);
  for (const i of Geo.IMPORTS) {
    const p = Geo.project(i.lon, i.lat);
    take(p.x, p.y, 30);
  }
  // Labels of places at the edge of the land sit beside them ("Rheinisches
  // Revier" in the far west): more room left and right than above and below.
  const padX = 44;
  const padY = 14;
  x0 = Math.max(BOARD.x, x0 - padX);
  y0 = Math.max(BOARD.y, y0 - padY);
  x1 = Math.min(BOARD.x + BOARD.w, x1 + padX);
  y1 = Math.min(BOARD.y + BOARD.h, y1 + padY);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export const DESIGN_W = 1280;
export const DESIGN_H = 720;
export const MIN_ZOOM = 1.0;
export const MAX_ZOOM = 3.0;
/** Free space (CSS px) around the board at zoom 1. */
export const FIT_MARGIN = 10;

export class Camera {
  /** Window size in CSS pixels and the device pixel ratio. */
  cssW = DESIGN_W;
  cssH = DESIGN_H;
  dpr = 1;
  zoom = 1.0;
  /** Screen position (CSS px) of the design origin, before the lift. */
  ox = 0;
  oy = 0;
  /** CSS px at the bottom of the canvas covered by a sheet (phone info card). */
  insetBottom = 0;
  /** CSS px the board is drawn higher than its place (0 .. insetBottom),
   * so a place under the sheet comes into sight. Applied after the clamp. */
  lift = 0;
  /** Bumped on every change, so cached layers know when to redraw. */
  version = 0;

  constructor(cssW = DESIGN_W, cssH = DESIGN_H, dpr = 1) {
    this.resize(cssW, cssH, dpr);
  }

  /** The part of the design that fills the canvas at zoom 1: the whole board,
   * or in a canvas taller than wide (phone portrait) the land and its zones. */
  get fitRect(): Rect {
    return this.cssH > this.cssW ? contentRect() : BOARD;
  }

  /** Scale at zoom 1: the fit rect fits the canvas minus the margin. */
  get base(): number {
    const w = Math.max(1, this.cssW - 2 * FIT_MARGIN);
    const h = Math.max(1, this.cssH - 2 * FIT_MARGIN);
    const f = this.fitRect;
    return Math.min(w / f.w, h / f.h);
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
    const cy = (this.cssH / 2 - this.top) / this.scale;
    const first = this.version === 0;
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.dpr = dpr > 0 ? dpr : 1;
    if (first) {
      this._fit();
    } else {
      this.ox = this.cssW / 2 - cx * this.scale;
      this.oy = this.cssH / 2 - cy * this.scale + this.lift;
      this._clamp();
    }
    this.version += 1;
  }

  /** Offset at zoom 1: the board centred in the canvas. */
  private _fit(): void {
    const f = this.fitRect;
    this.ox = this.cssW / 2 - (f.x + f.w / 2) * this.base;
    this.oy = this.cssH / 2 - (f.y + f.h / 2) * this.base;
  }

  /** Zoom by `factor` around a screen point (CSS px), keeping that point still. */
  zoomAt(sx: number, sy: number, factor: number): void {
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor));
    if (z === this.zoom) return;
    const dx = (sx - this.ox) / this.scale;
    const dy = (sy - this.top) / this.scale;
    this.zoom = z;
    this.ox = sx - dx * this.scale;
    this.oy = sy - dy * this.scale + this.lift;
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

  /** Zoomed in, move the map so the design point is in the middle (as far as
   * the clamp allows). At zoom 1 the whole board is in sight already. */
  centerOn(dx: number, dy: number): void {
    if (this.zoom <= MIN_ZOOM) return;
    this.ox = this.cssW / 2 - dx * this.scale;
    this.oy = this.cssH / 2 - dy * this.scale + this.lift;
    this._clamp();
    this.version += 1;
  }

  /** At zoom 1 the board sits centred (see _fit). Zoomed in, the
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

  /** The design rect the canvas shows at zoom 1 (independent of zoom, pan and
   * lift, so labels do not move while the player zooms). */
  fitView(): Rect {
    const b = this.base;
    const f = this.fitRect;
    const cx = f.x + f.w / 2;
    const cy = f.y + f.h / 2;
    const w = this.cssW / b;
    const h = this.cssH / b;
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }

  /** Screen y (CSS px) of the design origin as drawn: with the lift. */
  get top(): number {
    return this.oy - this.lift;
  }

  /** A sheet now covers `px` CSS px at the bottom of the canvas (0: none).
   * The lift never exceeds it. */
  setInsetBottom(px: number): void {
    const inset = Math.max(0, Math.min(this.cssH, px));
    if (inset === this.insetBottom) return;
    this.insetBottom = inset;
    this.setLift(this.lift);
  }

  /** Draw the board `px` CSS px higher (clamped to 0 .. insetBottom). */
  setLift(px: number): void {
    const lift = Math.max(0, Math.min(this.insetBottom, px));
    if (lift === this.lift) return;
    this.lift = lift;
    this.version += 1;
  }

  /** The lift that brings design point (dx, dy) above the sheet with `margin`
   * CSS px to spare: never less than the current lift (no jumping back while
   * the sheet stays), at most insetBottom. */
  liftFor(dx: number, dy: number, margin = 24): number {
    const sy = dy * this.scale + this.top;
    const need = sy - (this.cssH - this.insetBottom - margin);
    return Math.max(this.lift, Math.min(this.insetBottom, this.lift + need));
  }

  /** Screen (CSS px) -> design. */
  toDesign(sx: number, sy: number): [number, number] {
    return [(sx - this.ox) / this.scale, (sy - this.top) / this.scale];
  }

  /** Design -> screen (CSS px). */
  toScreen(dx: number, dy: number): [number, number] {
    return [dx * this.scale + this.ox, dy * this.scale + this.top];
  }

  /** setTransform arguments for drawing design coordinates on a device-pixel canvas. */
  deviceTransform(): [number, number, number, number, number, number] {
    const s = this.deviceScale;
    return [s, 0, 0, s, this.ox * this.dpr, this.top * this.dpr];
  }
}

/** Origin `o` such that the board span [o + start, o + start + len] stays on [0, view]. */
function clampAxis(o: number, start: number, len: number, view: number): number {
  const lo = len <= view ? -start : view - len - start;
  const hi = len <= view ? view - len - start : -start;
  return Math.min(hi, Math.max(lo, o));
}
