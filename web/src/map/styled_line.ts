import type { P } from "./draw";
import { LineSize } from "../sim/config";

type Ctx = Pick<CanvasRenderingContext2D, "save" | "restore" | "beginPath" | "moveTo" | "lineTo" | "stroke" | "lineCap" | "lineJoin" | "strokeStyle" | "lineWidth">;

type CableColors = readonly [string, string, string];
const LINE_COLORS: Readonly<Record<string, Readonly<Record<number, CableColors>>>> = {
  cosy: { [LineSize.SMALL]: ["#785038", "#d9b07a", "#f0d0a2"], [LineSize.MEDIUM]: ["#785038", "#d9b07a", "#9c7244"], [LineSize.BIG]: ["#302832", "#66505a", "#a48482"] },
  minimal: { [LineSize.SMALL]: ["#74533b", "#d9b07a", "#f1d3a6"], [LineSize.MEDIUM]: ["#74533b", "#d9b07a", "#9c7244"], [LineSize.BIG]: ["#233040", "#526578", "#899aab"] },
  swiss: { [LineSize.SMALL]: ["#795737", "#d9b07a", "#f1d3a6"], [LineSize.MEDIUM]: ["#795737", "#d9b07a", "#9c7244"], [LineSize.BIG]: ["#1d334b", "#4d7186", "#a4c5cc"] },
};

/** Continuous strokes keep the generated styles' cable colours without sprite seams. */
export function drawStyledLine(ctx: Ctx, path: readonly P[], style: string, width: number, size: number): boolean {
  const colors = LINE_COLORS[style]?.[size];
  if (!colors || path.length < 2) return false;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(path[0].x, path[0].y);
  for (let i = 1; i < path.length; i++) ctx.lineTo(path[i].x, path[i].y);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [color, scale] of [[colors[0], 1], [colors[1], 0.65], [colors[2], 0.19]] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width * scale;
    ctx.stroke();
  }
  ctx.restore();
  return true;
}
