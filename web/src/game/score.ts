// The rating at the end of a game, 0..100 points. Play-test 3: "Rating am
// Ende vom Spiel als Motivation - X von 100%", plus highscores (highscores.ts).
//
// What counts (Henrik's picks, 2026-12-16):
//   35 % green share of the week, 20 % CO₂ budget left, 20 % supply
//   (little unserved power), 10 % old coal plants shut down (before, nothing
//   rewarded shutting them down), 5 % export, 10 % for lasting the week.
// A lost game is scaled by how much of the week it lasted, so a blackout on
// day 2 with a clean start cannot beat a full week.
import * as Config from "../sim/config";
import { clampf, maxf } from "../sim/gdmath";
import type { Sim } from "../sim/sim";

export const WEIGHTS = { green: 35, co2: 20, supply: 20, coal: 10, export: 5, week: 10 } as const;
/** Unserved share at which the supply part is zero: 25 % of the power missing. */
export const UNSERVED_FOR_ZERO = 0.25;

export interface ScorePart {
  title: string;
  /** Points reached in this part (already weighted). */
  points: number;
  max: number;
}

export interface Score {
  total: number;
  parts: ScorePart[];
  /** 0..1: how much of the week the game lasted (1 when won). */
  lasted: number;
  label: string;
}

/** 0..1, how much of the week was played (a won game is 1). */
export function weekLasted(sim: Sim): number {
  if (sim.state === "won") return 1.0;
  const span = Config.DAYS_TO_WIN * 24.0 - Config.START_HOUR;
  return clampf((sim.hourTotal - Config.START_HOUR) / span, 0.0, 1.0);
}

/** 0..1: 1 when every GWh was delivered, 0 at UNSERVED_FOR_ZERO missing. */
export function supplyShare(sim: Sim): number {
  const asked = sim.totalDelivered + sim.totalUnserved;
  if (asked <= 0.01) return 1.0;
  return clampf(1.0 - sim.totalUnserved / asked / UNSERVED_FOR_ZERO, 0.0, 1.0);
}

/** 0..1: share of the old coal plants shut down (1 when the map had none). */
export function coalExitShare(sim: Sim): number {
  const total = sim.coalShutdowns + sim.oldCoalLeft();
  return total === 0 ? 1.0 : sim.coalShutdowns / total;
}

/** 0..1: export against one border point's full daily limit per day played. */
export function exportShare(sim: Sim): number {
  const days = maxf(0.5, (sim.hourTotal - Config.START_HOUR) / 24.0);
  return clampf(sim.totalExport / (Config.EXPORT_DAY_GWH * days), 0.0, 1.0);
}

export function scoreLabel(total: number): string {
  if (total >= 90) return "Energiewende-Profi";
  if (total >= 75) return "Sehr gut";
  if (total >= 60) return "Gut";
  if (total >= 40) return "Ausbaufähig";
  return "Da geht noch was";
}

export function score(sim: Sim): Score {
  const lasted = weekLasted(sim);
  const raw: ScorePart[] = [
    { title: "Ökostrom-Anteil", points: WEIGHTS.green * clampf(sim.greenShare(), 0.0, 1.0), max: WEIGHTS.green },
    { title: "CO₂-Budget übrig", points: WEIGHTS.co2 * clampf(1.0 - sim.co2Share(), 0.0, 1.0), max: WEIGHTS.co2 },
    { title: "Versorgung", points: WEIGHTS.supply * supplyShare(sim), max: WEIGHTS.supply },
    { title: "Kohleausstieg", points: WEIGHTS.coal * coalExitShare(sim), max: WEIGHTS.coal },
    { title: "Export", points: WEIGHTS.export * exportShare(sim), max: WEIGHTS.export },
    { title: "Woche durchgehalten", points: WEIGHTS.week, max: WEIGHTS.week },
  ];
  // Every part scales with the week lasted: the bonus for lasting included.
  const parts = raw.map((p) => ({ ...p, points: Math.round(p.points * lasted) }));
  const total = Math.min(100, parts.reduce((s, p) => s + p.points, 0));
  return { total, parts, lasted, label: scoreLabel(total) };
}
