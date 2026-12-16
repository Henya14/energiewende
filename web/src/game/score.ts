// The rating at the end of a game, 0..100 points. Play-test 3: "Rating am
// Ende vom Spiel als Motivation - X von 100%", plus highscores (highscores.ts).
//
// What counts (Henrik's picks, 2026-12-16):
//   35 % green share of the week, 20 % CO₂ budget left, 20 % supply
//   (little unserved power), 10 % old coal plants shut down (before, nothing
//   rewarded shutting them down), 5 % export, 10 % for lasting the week.
// A lost game is scaled by how much of the week it lasted, so a blackout on
// day 2 with a clean start cannot beat a full week.
//
// Play-test 4 (Henrik): "Das Spiel soll Spaß machen, während du spielst. Die
// Bewertung am Ende soll aber härter sein" - you learn while playing, the
// rating shows what was not optimal, and you play again to improve. So every
// part starts counting only past a fair baseline and is full only for a
// really good week; each part says on the end screen where full points start.
import * as Config from "../sim/config";
import { clampf, maxf } from "../sim/gdmath";
import type { Sim } from "../sim/sim";

export const WEIGHTS = { green: 35, co2: 20, supply: 20, coal: 10, export: 5, week: 10 } as const;
/** Unserved share at which the supply part is zero: 5 % of the power missing. */
export const UNSERVED_FOR_ZERO = 0.05;
/** Green share of the week: no points up to GREEN_ZERO, full from GREEN_FULL. */
export const GREEN_ZERO = 0.3;
export const GREEN_FULL = 0.9;
/** CO₂ budget left: no points up to CO2_LEFT_ZERO, full from CO2_LEFT_FULL. */
export const CO2_LEFT_ZERO = 0.2;
export const CO2_LEFT_FULL = 0.8;

export interface ScorePart {
  title: string;
  /** Points reached in this part (already weighted). */
  points: number;
  max: number;
  /** What was reached and where full points start ("62 % · voll ab 90 %"). */
  hint: string;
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
  if (total >= 92) return "Energiewende-Profi";
  if (total >= 80) return "Sehr gut";
  if (total >= 65) return "Gut";
  if (total >= 45) return "Ausbaufähig";
  return "Da geht noch was";
}

/** 0..1 between `zero` (nothing) and `full` (everything). */
function ramp(x: number, zero: number, full: number): number {
  return clampf((x - zero) / (full - zero), 0.0, 1.0);
}

const pct = (x: number): string => `${Math.round(x * 100)} %`;

export function score(sim: Sim): Score {
  const lasted = weekLasted(sim);
  const green = sim.greenShare();
  const left = clampf(1.0 - sim.co2Share(), 0.0, 1.0);
  const asked = sim.totalDelivered + sim.totalUnserved;
  const missing = asked <= 0.01 ? 0.0 : sim.totalUnserved / asked;
  const coalTotal = sim.coalShutdowns + sim.oldCoalLeft();
  const raw: ScorePart[] = [
    { title: "Ökostrom-Anteil", points: WEIGHTS.green * ramp(green, GREEN_ZERO, GREEN_FULL), max: WEIGHTS.green, hint: `${pct(green)} · Punkte ab ${pct(GREEN_ZERO)}, voll ab ${pct(GREEN_FULL)}` },
    { title: "CO₂-Budget übrig", points: WEIGHTS.co2 * ramp(left, CO2_LEFT_ZERO, CO2_LEFT_FULL), max: WEIGHTS.co2, hint: `${pct(left)} übrig · voll ab ${pct(CO2_LEFT_FULL)}` },
    { title: "Versorgung", points: WEIGHTS.supply * supplyShare(sim), max: WEIGHTS.supply, hint: `${missing < 0.0005 ? "0" : (missing * 100).toFixed(1).replace(".", ",")} % fehlte · null Punkte ab ${pct(UNSERVED_FOR_ZERO)}` },
    { title: "Kohleausstieg", points: WEIGHTS.coal * coalExitShare(sim), max: WEIGHTS.coal, hint: coalTotal === 0 ? "keine alten Kohlekraftwerke" : `${sim.coalShutdowns} von ${coalTotal} alten abgeschaltet` },
    { title: "Export", points: WEIGHTS.export * exportShare(sim), max: WEIGHTS.export, hint: `${Math.round(sim.totalExport)} GWh · voll ab ${Math.round(Config.EXPORT_DAY_GWH)} GWh am Tag` },
    { title: "Woche durchgehalten", points: WEIGHTS.week, max: WEIGHTS.week, hint: sim.state === "won" ? "geschafft" : `bis Tag ${Math.min(sim.day(), Config.DAYS_TO_WIN)}` },
  ];
  // Every part scales with the week lasted: the bonus for lasting included.
  const parts = raw.map((p) => ({ ...p, points: Math.round(p.points * lasted) }));
  const total = Math.min(100, parts.reduce((s, p) => s + p.points, 0));
  return { total, parts, lasted, label: scoreLabel(total) };
}
