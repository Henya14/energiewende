import { fillRect } from "./draw";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const PALETTES: Readonly<Record<string, readonly [string, string, string, string]>> = {
  cosy: ["#503b39", "#72a49b", "#f0d7ad", "#70d6a1"],
  minimal: ["#293d4d", "#8ba6a2", "#e7ead2", "#7dca92"],
  swiss: ["#1d334b", "#eaf1ee", "#d0e0df", "#50b6a4"],
};

/** How far to move the drawing down so that the whole battery, terminals
 * included, is centred on the node: it is drawn 2 up and its terminals add to the top. */
export function batteryDrop(radius: number): number {
  return 2 + radius * 1.12 * 0.08;
}

/** One replaceable meter, rather than a static meter plus a second live bar. */
export function drawStyledBattery(ctx: Ctx, x: number, y: number, radius: number, level: number, style: string): boolean {
  const colors = PALETTES[style];
  if (!colors) return false;
  const [edge, body, panel, charge] = colors;
  const w = radius * 1.65, h = radius * 1.12;
  const left = x - w / 2, top = y - h / 2 - 2;
  const border = Math.max(1, radius * 0.12);
  fillRect(ctx, left + w * 0.18, top - h * 0.16, w * 0.2, h * 0.18, edge);
  fillRect(ctx, left + w * 0.62, top - h * 0.16, w * 0.2, h * 0.18, edge);
  fillRect(ctx, left, top, w, h, edge);
  fillRect(ctx, left + border, top + border, w - 2 * border, h - 2 * border, body);
  fillRect(ctx, left + w * 0.12, top + h * 0.28, w * 0.76, h * 0.48, edge);
  fillRect(ctx, left + w * 0.12 + border, top + h * 0.28 + border, w * 0.76 - 2 * border, h * 0.48 - 2 * border, panel);
  fillRect(ctx, left + w * 0.12 + border, top + h * 0.28 + border, (w * 0.76 - 2 * border) * Math.max(0, Math.min(1, level)), h * 0.48 - 2 * border, charge);
  return true;
}
