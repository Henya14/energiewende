// Board and station painting that goes beyond a palette swap: the Cosy painted
// relief and the Swiss transit-map stations, after the concept art.
import { Kind as K } from "../sim/config";
import { circle, polygon, polyline, withAlpha, type P } from "./draw";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Bounds = { x: number; y: number; w: number; h: number };

/** How much bigger than the board-game piece each style draws its buildings. */
export const PIECE_SCALE: Readonly<Record<string, number>> = { cosy: 1.7, minimal: 1.9 };

export const pieceScale = (style: string): number => PIECE_SCALE[style] ?? 1;

/** Half the side of the square a building's picture should weigh, in design
 * pixels: towns and works a little larger than plants, links smallest. */
export function pieceRadius(kind: number, radius: number): number {
  if (kind === K.IMPORT || kind === K.HUB) return 14;
  if (kind === K.ELECTROLYSER) return 16;
  if (kind === K.HOUSING || kind === K.INDUSTRY) return Math.max(19, Math.min(23, radius * 1.5));
  return 19;
}

/** Scale a picture to cover the same area as a square of side 1.8 r, without
 * letting a very wide or tall one grow past 2.4 r. */
export function pictureScale(width: number, height: number, r: number): number {
  return Math.min(1.8 * r / Math.sqrt(width * height), 2.4 * r / Math.max(width, height));
}

/** Night veil over the board: warm purple for Cosy, a light navy for Swiss. */
export function nightVeil(style: string): { color: string; strength: number } | null {
  if (style === "cosy") return { color: "#3b2352", strength: 0.95 };
  if (style === "swiss") return { color: "#14284a", strength: 0.55 };
  return null;
}

function trace(ctx: Ctx, polys: readonly (readonly P[])[]): void {
  ctx.beginPath();
  for (const poly of polys) {
    if (poly.length < 3) continue;
    ctx.moveTo(poly[0].x, poly[0].y);
    for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
    ctx.closePath();
  }
}

/** A wind or sun area: a soft tint that deepens toward the middle, one dashed
 * edge on a light under-line and one small sign. */
export function drawZoneMark(ctx: Ctx, rings: readonly (readonly (readonly P[])[])[], wind: boolean, strong: boolean,
  avoid: readonly P[] = []): void {
  const tint = wind ? "#35b6e6" : "#ffc21f";
  const ink = wind ? "#0e5f86" : "#a86400";
  const polys = rings.flat().filter((poly) => poly.length >= 3);
  if (polys.length === 0) return;
  for (const poly of polys) polygon(ctx, poly, withAlpha(tint, strong ? 0.16 : 0.09));
  const span = (poly: readonly P[]) => Math.max(...poly.map((p) => p.x)) - Math.min(...poly.map((p) => p.x));
  const edge = polys.reduce((widest, poly) => span(poly) > span(widest) ? poly : widest);
  polyline(ctx, edge, withAlpha("#fffdf2", 0.75), 3, true);
  ctx.save();
  ctx.setLineDash([6, 5]);
  polyline(ctx, edge, ink, 1.5, true);
  ctx.restore();
  const cx = edge.reduce((sum, p) => sum + p.x, 0) / edge.length;
  const cy = edge.reduce((sum, p) => sum + p.y, 0) / edge.length;
  // The sign steps aside from towns and plants, and is left out if no spot is free.
  const reach = span(edge) * 0.32;
  const spot = [[0, 0], [0, 1], [-1, 0], [1, 0], [0, -1]].map(([dx, dy]) => ({ x: cx + dx * reach, y: cy + dy * reach }))
    .find((s) => avoid.every((p) => Math.hypot(p.x - s.x, p.y - s.y) > 30));
  if (!spot) return;
  const { x, y } = spot;
  circle(ctx, x, y, 9, withAlpha("#fffdf2", 0.92));
  if (wind) {
    for (const [dy, w] of [[-3.5, 8], [0, 11], [3.5, 6]]) polyline(ctx, [{ x: x - 5.5, y: y + dy }, { x: x - 5.5 + w, y: y + dy }], ink, 1.6);
  } else {
    circle(ctx, x, y, 3.4, ink);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      polyline(ctx, [{ x: x + Math.cos(a) * 5, y: y + Math.sin(a) * 5 }, { x: x + Math.cos(a) * 7.5, y: y + Math.sin(a) * 7.5 }], ink, 1.3);
    }
  }
}

/** The country as a raised piece of land on the parchment. */
export function drawLandShadow(ctx: Ctx, lands: readonly (readonly P[])[]): void {
  ctx.save();
  ctx.translate(2, 6);
  trace(ctx, lands);
  ctx.fillStyle = "rgba(96,62,36,0.35)";
  ctx.fill();
  ctx.restore();
}

/** Tile the painted texture at a fixed map scale, clipped to the country. */
export function drawRelief(ctx: Ctx, image: CanvasImageSource, lands: readonly (readonly P[])[], bounds: Bounds): void {
  const tile = 620;
  ctx.save();
  trace(ctx, lands);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.globalAlpha = 0.42;
  for (let y = bounds.y; y < bounds.y + bounds.h; y += tile) {
    for (let x = bounds.x; x < bounds.x + bounds.w; x += tile) ctx.drawImage(image, x, y, tile, tile);
  }
  ctx.restore();
}

/** Where the peaks of one mountain area stand: a staggered lattice inside it,
 * or its middle when the area falls between the points. */
function peakSpots(poly: readonly P[], step: number): P[] {
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const spots: P[] = [];
  let row = 0;
  for (let y = minY + step * 0.3; y <= maxY; y += step * 0.6, row++) {
    for (let x = minX + (row % 2) * step * 0.5; x <= maxX; x += step) {
      if (inside(x, y, poly)) spots.push({ x, y });
    }
  }
  return spots.length > 0 ? spots : [{ x: (minX + maxX) / 2, y: (minY + maxY) / 2 }];
}

export interface PeakLook { step: number; width: number; alpha: number; smooth: boolean }
/** Painted alpine ranges, and Minimal's small crisp pixel peaks. */
export const COSY_PEAKS: PeakLook = { step: 44, width: 57, alpha: 0.85, smooth: true };
export const PIXEL_PEAKS: PeakLook = { step: 60, width: 34, alpha: 1, smooth: false };

/** Stamp whole ranges over each mountain area, back to front, on land only. */
export function drawMountainSprites(ctx: Ctx, sprites: readonly HTMLCanvasElement[],
  mountains: readonly (readonly P[])[], lands: readonly (readonly P[])[], look: PeakLook): void {
  if (sprites.length === 0) return;
  ctx.save();
  trace(ctx, lands);
  ctx.clip();
  ctx.imageSmoothingEnabled = look.smooth;
  ctx.globalAlpha = look.alpha;
  let pick = 0;
  for (const poly of mountains) {
    if (poly.length < 3) continue;
    for (const spot of peakSpots(poly, look.step)) {
      const sprite = sprites[(pick += 5) % sprites.length];
      const h = look.width * sprite.height / sprite.width;
      ctx.drawImage(sprite, spot.x - look.width / 2, spot.y - h * 0.62, look.width, h);
    }
  }
  ctx.restore();
}

function inside(x: number, y: number, poly: readonly P[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

/** Inked coastline with a light inner edge. */
export function drawCosyCoast(ctx: Ctx, lands: readonly (readonly P[])[]): void {
  for (const land of lands) {
    polyline(ctx, land, "#5a3b28", 3.6, true);
    polyline(ctx, land, withAlpha("#f4dfa6", 0.7), 1.0, true);
  }
}

/** The double dashed border of the parchment sheet. */
export function drawParchmentFrame(ctx: Ctx, b: Bounds): void {
  ctx.save();
  ctx.strokeStyle = "#a4805a";
  ctx.lineWidth = 5;
  ctx.setLineDash([9, 4]);
  ctx.strokeRect(b.x + 14, b.y + 14, b.w - 28, b.h - 28);
  ctx.setLineDash([]);
  ctx.strokeStyle = "#b18a62";
  ctx.lineWidth = 2;
  ctx.strokeRect(b.x + 8, b.y + 8, b.w - 16, b.h - 16);
  ctx.lineWidth = 1;
  ctx.strokeRect(b.x + 20, b.y + 20, b.w - 40, b.h - 40);
  ctx.restore();
}

/** Soft grey highland blobs under the Swiss chevrons. */
export function drawSwissHighlands(ctx: Ctx, mountains: readonly (readonly P[])[], lands: readonly (readonly P[])[]): void {
  ctx.save();
  trace(ctx, lands);
  ctx.clip();
  for (const poly of mountains) polygon(ctx, poly, withAlpha("#9aa8ad", 0.22));
  ctx.restore();
}

/** A transit-map station. Homes are interchange rings; everything else is a
 * white roundel that carries its pictogram. */
export function drawStation(ctx: Ctx, x: number, y: number, r: number, kind: number,
  state: { powered: boolean; rooftop: boolean }, icon: HTMLCanvasElement | undefined,
  anchor: { x: number; y: number } = icon ? { x: icon.width / 2, y: icon.height / 2 } : { x: 0, y: 0 }): void {
  const ink = "#172d48";
  circle(ctx, x, y, r, ink);
  circle(ctx, x, y, r - Math.max(2, r * 0.18), "#fdfcf7");
  if (kind === K.HOUSING) {
    circle(ctx, x, y, r * 0.55, state.powered ? ink : "#c0392b");
    circle(ctx, x, y, r * 0.3, "#fdfcf7");
    if (state.rooftop) circle(ctx, x, y, r * 0.18, "#e6a52c");
    return;
  }
  if (!icon) return;
  const size = r * 1.35;
  const scale = Math.min(size / icon.width, size / icon.height);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(icon, x - anchor.x * scale, y - anchor.y * scale, icon.width * scale, icon.height * scale);
  ctx.restore();
}
