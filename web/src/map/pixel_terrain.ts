import type { P } from "./draw";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Snap the illustrated outline, while retaining islands too small for the grid. */
export function pixelLand(lands: readonly (readonly P[])[], step = 4): P[][] {
  return lands.map((land) => {
    if (land.length === 0) return [];
    const xs = land.map((p) => p.x), ys = land.map((p) => p.y);
    if (Math.max(...xs) - Math.min(...xs) < step * 3 || Math.max(...ys) - Math.min(...ys) < step * 3) return [...land];
    const points = land.map((p) => ({ x: Math.round(p.x / step), y: Math.round(p.y / step) }));
    const result: P[] = [{ x: points[0].x * step, y: points[0].y * step }];
    for (let i = 0; i < points.length; i++) {
      const start = points[i], end = points[(i + 1) % points.length];
      const dx = end.x - start.x, dy = end.y - start.y;
      const steps = Math.max(Math.abs(dx), Math.abs(dy));
      let x = start.x, y = start.y;
      for (let j = 1; j <= steps; j++) {
        const nextX = Math.round(start.x + dx * j / steps), nextY = Math.round(start.y + dy * j / steps);
        if (nextX !== x) {
          x = nextX;
          result.push({ x: x * step, y: y * step });
        }
        if (nextY !== y) {
          y = nextY;
          result.push({ x: x * step, y: y * step });
        }
      }
    }
    return result;
  });
}

/** Subtle stepped patches stay inside land and below gameplay overlays. */
export function drawPixelTerrain(ctx: Ctx, lands: readonly (readonly P[])[], bounds: { x: number; y: number; w: number; h: number }): void {
  ctx.save();
  ctx.beginPath();
  for (const land of lands) {
    if (land.length < 3) continue;
    ctx.moveTo(land[0].x, land[0].y);
    for (let i = 1; i < land.length; i++) ctx.lineTo(land[i].x, land[i].y);
    ctx.closePath();
  }
  ctx.clip();
  for (let y = Math.floor(bounds.y / 36) * 36; y < bounds.y + bounds.h; y += 36) {
    for (let x = Math.floor(bounds.x / 36) * 36; x < bounds.x + bounds.w; x += 36) {
      const n = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      if (n > 0.45) continue;
      ctx.fillStyle = n < 0.2 ? "rgba(255,255,225,0.22)" : "rgba(123,158,130,0.10)";
      ctx.fillRect(x, y, 12, 4);
      ctx.fillRect(x + 4, y + 4, 12, 4);
      ctx.fillRect(x + 8, y + 8, 8, 4);
    }
  }
  ctx.restore();
}
