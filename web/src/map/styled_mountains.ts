import { polygon, polyline, withAlpha, type P } from "./draw";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Draw mountain detail clipped to both the mountain and the country land. */
export function drawStyledMountains(
  ctx: Ctx,
  mountains: readonly (readonly P[])[],
  lands: readonly (readonly P[])[],
  style: string,
): boolean {
  if (style !== "cosy" && style !== "minimal" && style !== "swiss") return false;

  const valid = (poly: readonly P[]): boolean =>
    poly.length >= 3 && poly.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const landParts = lands.filter(valid);
  if (landParts.length === 0) return true;

  for (const mountain of mountains) {
    if (!valid(mountain)) continue;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of mountain) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    if (maxX <= minX || maxY <= minY) continue;

    ctx.save();
    trace(ctx, landParts);
    ctx.clip();
    trace(ctx, [mountain]);
    ctx.clip();

    polygon(ctx, mountain, style === "cosy" ? withAlpha("#786949", 0.22)
      : style === "minimal" ? withAlpha("#8ba082", 0.15) : withAlpha("#95a4a6", 0.12));

    // A world-anchored lattice keeps detail stable through redraws and changes
    // of polygon fragmentation. Cap work for unusually large input bounds.
    const nominal = style === "cosy" ? 22 : style === "minimal" ? 28 : 38;
    const step = Math.max(nominal, Math.ceil(Math.max(maxX - minX, maxY - minY) / 120));
    const firstX = Math.floor(minX / step) - 1;
    const lastX = Math.ceil(maxX / step) + 1;
    const firstY = Math.floor(minY / step) - 1;
    const lastY = Math.ceil(maxY / step) + 1;
    for (let row = firstY; row <= lastY; row++) {
      for (let col = firstX; col <= lastX; col++) {
        const x = (col + (Math.abs(row % 2) === 1 ? 0.5 : 0)) * step;
        const y = row * step;
        const variation = noise(col, row);
        if (style === "cosy") cosyPeak(ctx, x, y, step, variation);
        else if (style === "minimal") pixelPeak(ctx, x, y, step);
        else swissPeak(ctx, x, y, step);
      }
    }
    // Areas narrower than the lattice still show as mountains.
    if (maxX - minX < step * 2 || maxY - minY < step * 2) {
      const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      if (style === "cosy") cosyPeak(ctx, cx, cy, step, 0.5);
      else if (style === "minimal") pixelPeak(ctx, cx, cy, step);
      else swissPeak(ctx, cx, cy, step);
    }
    ctx.restore();
  }
  return true;
}

function trace(ctx: Ctx, polys: readonly (readonly P[])[]): void {
  ctx.beginPath();
  for (const poly of polys) {
    ctx.moveTo(poly[0].x, poly[0].y);
    for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
    ctx.closePath();
  }
}

function noise(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function cosyPeak(ctx: Ctx, x: number, y: number, step: number, n: number): void {
  const w = step * (0.62 + n * 0.18);
  const h = step * (0.42 + n * 0.18);
  const summit = { x: x + (n - 0.5) * step * 0.2, y: y - h };
  const foot = { x, y: y + step * 0.25 };
  polygon(ctx, [{ x: x - w, y: foot.y }, summit, foot], withAlpha("#ecd7a4", 0.27));
  polygon(ctx, [summit, { x: x + w, y: foot.y }, foot], withAlpha("#5d5c44", 0.20));
  polyline(ctx, [{ x: x - w * 0.65, y: y + step * 0.08 }, summit,
    { x: x + w * 0.65, y: y + step * 0.08 }], withAlpha("#685744", 0.30), 1.1);
  polyline(ctx, [summit, { x: x - w * 0.06, y: y - h * 0.37 },
    { x: x + w * 0.12, y: y - h * 0.18 }], withAlpha("#ffefcd", 0.55), 1.3);
}

function pixelPeak(ctx: Ctx, x: number, y: number, step: number): void {
  const pixel = step / 11;
  ctx.fillStyle = "rgba(104,128,120,0.9)";
  // Two stepped peaks, rather than anti-aliased diagonal strokes.
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(x - (4 - i) * pixel, y - i * pixel, pixel, pixel);
    ctx.fillRect(x + i * pixel, y - (3 - i) * pixel, pixel, pixel);
    ctx.fillRect(x + (3 + i) * pixel, y - (i + 1) * pixel, pixel, pixel);
    ctx.fillRect(x + (7 + i) * pixel, y - (4 - i) * pixel, pixel, pixel);
  }
  ctx.fillStyle = "rgba(250,250,232,0.95)";
  ctx.fillRect(x, y - 3 * pixel, pixel, pixel);
  ctx.fillRect(x + 7 * pixel, y - 4 * pixel, pixel, pixel);
}

function swissPeak(ctx: Ctx, x: number, y: number, step: number): void {
  const s = step / 38;
  polyline(ctx, [{ x: x - 9 * s, y }, { x: x - 5 * s, y: y - 6 * s },
    { x: x - 1 * s, y }, { x: x + 3 * s, y: y - 6 * s },
    { x: x + 7 * s, y }], withAlpha("#4f6b78", 0.95), 0.8);
}
