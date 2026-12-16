// Text widths for the few layouts that must know them before drawing (the
// balance bar's labels and legend, the mix bar's hints, long words in cards):
// Godot measured with Font.get_string_size, the page measures with a canvas.

/** Width in CSS px of `text` at `size` px; `head` = Fraunces, else Nunito. */
export type Measure = (text: string, size: number, weight?: number, head?: boolean) => number;

let ctx: CanvasRenderingContext2D | null = null;
const cache = new Map<string, number>();

export const measureText: Measure = (text, size, weight = 700, head = false) => {
  const key = `${head ? "h" : "b"}${weight}|${size}|${text}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  if (ctx === null) {
    if (typeof document === "undefined") return approxMeasure(text, size);
    ctx = document.createElement("canvas").getContext("2d");
    if (ctx === null) return approxMeasure(text, size);
  }
  ctx.font = `${weight} ${size}px ${head ? "Fraunces" : "Nunito"}`;
  const w = ctx.measureText(text).width;
  // Labels change every few frames (numbers): keep the cache small.
  if (cache.size > 4000) cache.clear();
  cache.set(key, w);
  return w;
};

/** Rough width for tests and pages without a canvas: Nunito averages about
 * 0.55 em per character. */
export function approxMeasure(text: string, size: number): number {
  return text.length * size * 0.55;
}
