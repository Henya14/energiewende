// The picture for sharing a grid (src/game/share.ts): the whole map at zoom 1,
// drawn by its own MapView (the player's camera, zoom and open info card do
// not matter), and a dark caption bar under it with the result.
import * as Config from "../sim/config";
import type { Sim } from "../sim/sim";
import { Camera } from "./camera";
import { CLEAR_COLOR, MapView } from "./map_view";

/** Picture size: the board is square (Config.BOARD, every country), so the
 * map is too, with the caption bar under it: 1080 x 1220, near the 4:5 a
 * phone shows big in a chat or a feed. */
export const SHARE_W = 1080;
export const SHARE_MAP_H = 1080;
export const SHARE_BAR_H = 140;

export interface ShareImageLayout {
  w: number;
  h: number;
  map: { x: number; y: number; w: number; h: number };
  bar: { x: number; y: number; w: number; h: number };
  /** Baselines of the two caption lines and their font sizes. */
  line1: { x: number; y: number; size: number };
  line2: { x: number; y: number; size: number };
}

export function shareImageLayout(): ShareImageLayout {
  const w = SHARE_W;
  const pad = 36;
  return {
    w,
    h: SHARE_MAP_H + SHARE_BAR_H,
    map: { x: 0, y: 0, w, h: SHARE_MAP_H },
    bar: { x: 0, y: SHARE_MAP_H, w, h: SHARE_BAR_H },
    line1: { x: pad, y: SHARE_MAP_H + 62, size: 42 },
    line2: { x: pad, y: SHARE_MAP_H + 110, size: 28 },
  };
}

/** Font size so `text` fits `maxW` (measured with the context's font at `size`). */
export function fitSize(measure: (size: number) => number, size: number, maxW: number, min = 16): number {
  let s = size;
  while (s > min && measure(s) > maxW) s -= 1;
  return s;
}

/** Draws the share picture of `sim` (the active country must be the sim's). */
export function renderShareCanvas(sim: Sim, title: string, sub: string): HTMLCanvasElement {
  const lay = shareImageLayout();
  const canvas = document.createElement("canvas");
  canvas.width = lay.w;
  canvas.height = lay.h;
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("no 2d context");

  // The map: a view of its own, zoom 1, the whole board in the picture
  // (a square canvas fits the board, not the land-only crop of portrait).
  const view = new MapView();
  view.sim = sim;
  view.camera = new Camera(lay.map.w, lay.map.h, 1);
  const map = document.createElement("canvas");
  map.width = lay.map.w;
  map.height = lay.map.h;
  const mctx = map.getContext("2d");
  if (mctx === null) throw new Error("no 2d context");
  mctx.fillStyle = CLEAR_COLOR;
  mctx.fillRect(0, 0, map.width, map.height);
  view.draw(mctx);
  ctx.drawImage(map, lay.map.x, lay.map.y);

  // The caption bar.
  ctx.fillStyle = "#2b231b";
  ctx.fillRect(lay.bar.x, lay.bar.y, lay.bar.w, lay.bar.h);
  ctx.fillStyle = Config.C_GREEN;
  ctx.fillRect(lay.bar.x, lay.bar.y, lay.bar.w, 6);
  const maxW = lay.w - 2 * lay.line1.x;
  const head = `600 SIZEpx Fraunces, Georgia, serif`;
  const body = `600 SIZEpx Nunito, system-ui, sans-serif`;
  const s1 = fitSize((s) => ((ctx.font = head.replace("SIZE", String(s))), ctx.measureText(title).width), lay.line1.size, maxW);
  ctx.font = head.replace("SIZE", String(s1));
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(title, lay.line1.x, lay.line1.y);
  const s2 = fitSize((s) => ((ctx.font = body.replace("SIZE", String(s))), ctx.measureText(sub).width), lay.line2.size, maxW);
  ctx.font = body.replace("SIZE", String(s2));
  ctx.fillStyle = "#cfe8c4";
  ctx.fillText(sub, lay.line2.x, lay.line2.y);
  return canvas;
}

/** The canvas as a PNG file (null when the browser cannot encode it). */
export function canvasToPng(canvas: HTMLCanvasElement, name: string): Promise<File | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob === null ? null : new File([blob], name, { type: "image/png" })), "image/png");
    } catch {
      resolve(null); // a tainted canvas or no memory: no picture
    }
  });
}
