// Where the balance bar puts its parts, zone labels and legend (balance_bar.gd
// _draw_zones, _draw_bar, _draw_legend), in px from the bar's left end. The
// values, colours and words come from the game (src/game/balance.ts); this
// file only does the geometry, so the DOM bar stays dumb. Pure.
import { C_DANGER } from "../sim/config";
import { type BalanceValues, demandText, legend, legendText, parts, total, unusedText } from "../game/balance";
import type { Measure } from "./measure";

export interface PlacedSeg {
  x: number;
  w: number;
  color: string;
  tip: string;
  hatch: boolean;
}

export interface PlacedLabel {
  text: string;
  x: number;
}

export interface PlacedLegend {
  x: number;
  w: number;
  text: string;
  color: string;
  tip: string;
  hatch: boolean;
  /** "danger" | "soft" | "" */
  tone: string;
}

export interface BarLayout {
  /** x of the demand wedge. */
  dx: number;
  segments: PlacedSeg[];
  demand: PlacedLabel;
  unused: PlacedLabel | null;
  legend: PlacedLegend[];
  /** 0 full names with GW, 1 without the unit, 2+ short names. */
  level: number;
}

export const LABEL_SIZE = 11;
export const LEGEND_GAP = 12.0;
/** Swatch plus its gap before the text. */
export const SWATCH_W = 13.0;

/** Godot's CLAMP: below min gives min, else above max gives max. */
function clampG(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Layout for a bar `width` px wide. */
export function layoutBalance(v: BalanceValues, width: number, measure: Measure): BarLayout {
  const sum = total(v);
  const dx = (width * v.demand) / sum;

  const segments: PlacedSeg[] = [];
  let x = 0;
  for (const p of parts(v)) {
    const w = (width * p.value) / sum;
    if (w > 0.3) segments.push({ x, w, color: p.color, tip: p.tip, hatch: p.hatched });
    x += w;
  }

  // Zone labels: "Bedarf 14.3 GW" centred over the demand part, "ungenutzt"
  // after the wedge only when there is room (the legend still names it).
  const dText = demandText(v);
  const dw = measure(dText, LABEL_SIZE, 800);
  const dl = clampG(dx / 2 - dw / 2, 0, Math.max(0, dx - dw - 6));
  const usedEnd = dl + dw;
  let unused: PlacedLabel | null = null;
  const uText = unusedText(v);
  if (uText !== "" && width - dx >= 4.0) {
    const uw = measure(uText, LABEL_SIZE, 700);
    // Godot clamped first and could push the label past the bar's end when
    // there was no room at all; here it is simply left out then.
    if (width - uw >= usedEnd + 10) unused = { text: uText, x: clampG((dx + width) / 2 - uw / 2, usedEnd + 10, width - uw) };
  }

  // Legend: shorter words (and no unit) only when everything would not fit.
  const items = legend(v);
  let level = 0;
  let widths: number[] = [];
  while (level < 3) {
    widths = items.map((it) => SWATCH_W + measure(legendText(it, level), LABEL_SIZE, 700));
    const need = widths.reduce((a, w) => a + w + LEGEND_GAP, 0) - LEGEND_GAP;
    if (need <= width) break;
    level += 1;
  }
  const placed: PlacedLegend[] = [];
  let lx = 0;
  let unusedStarted = false;
  items.forEach((it, i) => {
    if (it.unused && !unusedStarted) {
      unusedStarted = true;
      let rest = 0;
      for (let j = i; j < items.length; j++) rest += widths[j] + LEGEND_GAP;
      // Play-test 4: "Reserve and curtailed green power jump with the
      // distribution in the bar". They used to start right after the demand
      // wedge, which moves with every change of demand. Now they end at the
      // bar's right end (still under the unused zone, which reaches there), so
      // only their own numbers move them; right after the others if the row is full.
      lx = Math.max(lx, width - (rest - LEGEND_GAP));
    }
    const hatch = it.color === C_DANGER;
    placed.push({ x: lx, w: widths[i], text: legendText(it, level), color: it.color, tip: it.tip, hatch, tone: hatch ? "danger" : it.unused ? "soft" : "" });
    lx += widths[i] + LEGEND_GAP;
  });

  return { dx, segments, demand: { text: dText, x: dl }, unused, legend: placed, level };
}
