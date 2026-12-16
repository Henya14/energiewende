// The info card's stacked bar and legend (mix_bar.gd): where a place gets its
// power from, or what a line carries. Pure geometry and words.
import { C_DANGER } from "../sim/config";
import type { MixPart } from "../game/api";
import type { Measure } from "./measure";

export interface MixSeg {
  /** Share of the bar width, 0..1. */
  share: number;
  color: string;
  hatch: boolean;
}

export interface MixRow {
  label: string;
  /** "(Wind, Sonne)": shown small, only when it does not touch the number. */
  hint: string;
  value: string;
  color: string;
  hatch: boolean;
  /** "danger" | "weak" | "" */
  tone: string;
}

export interface MixLayout {
  segments: MixSeg[];
  rows: MixRow[];
}

const TEXT_SIZE = 12;
const HINT_SIZE = 10;
/** Swatch and gap before the label (mix_bar.gd draws the label at x = 15). */
const LABEL_X = 15;

export function layoutMix(parts: readonly MixPart[], total: number, width: number, measure: Measure): MixLayout {
  const sum = parts.reduce((a, p) => a + p.amount, 0);
  const full = Math.max(total, sum, 0.001);
  const segments: MixSeg[] = [];
  for (const p of parts) {
    const share = p.amount / full;
    if (width * share > 0.3) segments.push({ share, color: p.color, hatch: p.color === C_DANGER });
    else segments.push({ share, color: "transparent", hatch: false });
  }
  const rows = parts.map((p): MixRow => {
    const danger = p.color === C_DANGER;
    const cut = p.name.indexOf(" (");
    const label = cut === -1 ? p.name : p.name.slice(0, cut);
    let hint = cut === -1 ? "" : p.name.slice(cut + 1);
    if (hint !== "") {
      const hx = LABEL_X + measure(`${label} `, TEXT_SIZE);
      const room = width - measure(p.value, TEXT_SIZE) - 8.0;
      if (hx + measure(hint, HINT_SIZE) > room) hint = "";
    }
    return { label, hint, value: p.value, color: p.color, hatch: danger, tone: danger ? "danger" : p.amount > 0.05 ? "" : "weak" };
  });
  return { segments, rows };
}
