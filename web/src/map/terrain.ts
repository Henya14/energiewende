import type { P } from "./draw";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Paint one continuous texture through all land outlines, including islands. */
export function drawTerrain(ctx: Ctx, image: CanvasImageSource, lands: readonly (readonly P[])[],
  board: { x: number; y: number; w: number; h: number }): void {
  ctx.save();
  ctx.beginPath();
  for (const land of lands) {
    if (land.length < 3) continue;
    ctx.moveTo(land[0].x, land[0].y);
    for (let i = 1; i < land.length; i++) ctx.lineTo(land[i].x, land[i].y);
    ctx.closePath();
  }
  ctx.clip();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, board.x, board.y, board.w, board.h);
  ctx.restore();
}
