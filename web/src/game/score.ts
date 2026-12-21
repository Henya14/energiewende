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
import { countryById } from "../sim/countries";
import type { Sim } from "../sim/sim";
import { L } from "../i18n";

export const WEIGHTS = { green: 35, co2: 20, supply: 20, coal: 10, export: 5, week: 10 } as const;
/** Unserved share at which the supply part is zero: 5 % of the power missing. */
export const UNSERVED_FOR_ZERO = 0.05;
/** Henrik, 2026-12-21: 100 points must be reachable. A player hunting for them
 * still lost about 3 supply points to a few short moments in a won week, so
 * up to this share missing the supply part stays full. */
export const UNSERVED_FULL = 0.005;
/** Export GWh a day for the full export part (2026-12-21: was one border
 * point's whole daily limit, Config.EXPORT_DAY_GWH, which hardly anyone met). */
export const EXPORT_FULL_DAY_GWH = 10.0;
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

/** Green share for the full green points in this game's country. */
export function greenFull(sim: { country: string }): number {
  return countryById(sim.country)?.balance?.greenFull ?? GREEN_FULL;
}

/** 0..1, how much of the week was played (a won game is 1). */
export function weekLasted(sim: Sim): number {
  if (sim.state === "won") return 1.0;
  const span = Config.DAYS_TO_WIN * 24.0 - Config.START_HOUR;
  return clampf((sim.hourTotal - Config.START_HOUR) / span, 0.0, 1.0);
}

/** 0..1: 1 with at most UNSERVED_FULL missing, 0 at UNSERVED_FOR_ZERO missing. */
export function supplyShare(sim: Sim): number {
  // Roadmap r4: power switched off by Lastabwurf counts as not delivered.
  const missing = sim.totalUnserved + sim.totalShed;
  const asked = sim.totalDelivered + missing;
  if (asked <= 0.01) return 1.0;
  return 1.0 - ramp(missing / asked, UNSERVED_FULL, UNSERVED_FOR_ZERO);
}

/** 0..1: share of the old coal plants shut down (1 when the map had none). */
export function coalExitShare(sim: Sim): number {
  const total = sim.coalShutdowns + sim.oldCoalLeft();
  return total === 0 ? 1.0 : sim.coalShutdowns / total;
}

/** 0..1: export against EXPORT_FULL_DAY_GWH per day played. */
export function exportShare(sim: Sim): number {
  const days = maxf(0.5, (sim.hourTotal - Config.START_HOUR) / 24.0);
  return clampf(sim.totalExport / (EXPORT_FULL_DAY_GWH * days), 0.0, 1.0);
}

export function scoreLabel(total: number): string {
  if (total >= 92) return L("Energiewende-Profi", "Energiewende Pro");
  if (total >= 80) return L("Sehr gut", "Very good");
  if (total >= 65) return L("Gut", "Good");
  if (total >= 45) return L("Ausbaufähig", "Room to grow");
  return L("Da geht noch was", "Keep going");
}

/** 0..1 between `zero` (nothing) and `full` (everything). */
function ramp(x: number, zero: number, full: number): number {
  return clampf((x - zero) / (full - zero), 0.0, 1.0);
}

const pct = (x: number): string => `${Math.round(x * 100)} %`;

/** The points while playing (a player's wish, 2026-12-21): the final score if
 * the week were over and won with the numbers as they stand. Not scaled by the
 * days played, or it would only show the calendar. Of three ways measured on
 * 336 won bot games this one came closest to the final score. */
export function scoreNow(sim: Sim): Score {
  return score(sim, sim.state === "lost" ? weekLasted(sim) : 1.0);
}

export function score(sim: Sim, lasted = weekLasted(sim)): Score {
  const green = sim.greenShare();
  const left = clampf(1.0 - sim.co2Share(), 0.0, 1.0);
  // The same missing power as supplyShare (Lastabwurf included), so the hint
  // explains the points next to it.
  const asked = sim.totalDelivered + sim.totalUnserved + sim.totalShed;
  const missing = asked <= 0.01 ? 0.0 : (sim.totalUnserved + sim.totalShed) / asked;
  const shed = asked <= 0.01 ? 0.0 : sim.totalShed / asked;
  const coalTotal = sim.coalShutdowns + sim.oldCoalLeft();
  const pct1 = (x: number): string => (x < 0.0005 ? "0" : L((x * 100).toFixed(1).replace(".", ","), (x * 100).toFixed(1)));
  const missingText = pct1(missing);
  const shedText = shed < 0.0005 ? "" : L(`, davon ${pct1(shed)} % durch Lastabwurf`, `, ${pct1(shed)} % of it by load shedding`);
  const raw: ScorePart[] = [
    {
      title: L("Ökostrom-Anteil", "Green power share"),
      points: WEIGHTS.green * ramp(green, GREEN_ZERO, greenFull(sim)),
      max: WEIGHTS.green,
      hint: L(`${pct(green)} · Punkte ab ${pct(GREEN_ZERO)}, voll ab ${pct(greenFull(sim))}`, `${pct(green)} · points from ${pct(GREEN_ZERO)}, full from ${pct(greenFull(sim))}`),
    },
    {
      title: L("CO₂-Budget übrig", "CO₂ budget left"),
      points: WEIGHTS.co2 * ramp(left, CO2_LEFT_ZERO, CO2_LEFT_FULL),
      max: WEIGHTS.co2,
      hint: L(`${pct(left)} übrig · voll ab ${pct(CO2_LEFT_FULL)}`, `${pct(left)} left · full from ${pct(CO2_LEFT_FULL)}`),
    },
    {
      title: L("Versorgung", "Supply"),
      points: WEIGHTS.supply * supplyShare(sim),
      max: WEIGHTS.supply,
      hint: L(`${missingText} % fehlte${shedText} · voll bis ${pct1(UNSERVED_FULL)} %, null ab ${pct(UNSERVED_FOR_ZERO)}`, `${missingText} % missing${shedText} · full up to ${pct1(UNSERVED_FULL)} %, zero from ${pct(UNSERVED_FOR_ZERO)}`),
    },
    {
      title: L("Kohleausstieg", "Coal phase-out"),
      points: WEIGHTS.coal * coalExitShare(sim),
      max: WEIGHTS.coal,
      hint: coalTotal === 0 ? L("keine alten Kohlekraftwerke", "no old coal plants") : L(`${sim.coalShutdowns} von ${coalTotal} alten abgeschaltet`, `${sim.coalShutdowns} of ${coalTotal} old ones shut down`),
    },
    {
      title: L("Export", "Export"),
      points: WEIGHTS.export * exportShare(sim),
      max: WEIGHTS.export,
      hint: L(`${Math.round(sim.totalExport)} GWh · voll ab ${Math.round(EXPORT_FULL_DAY_GWH)} GWh am Tag`, `${Math.round(sim.totalExport)} GWh · full from ${Math.round(EXPORT_FULL_DAY_GWH)} GWh a day`),
    },
    {
      title: L("Woche durchgehalten", "Lasted the week"),
      points: WEIGHTS.week,
      max: WEIGHTS.week,
      hint: sim.state === "won" ? L("geschafft", "done") : L(`bis Tag ${Math.min(sim.day(), Config.DAYS_TO_WIN)}`, `until day ${Math.min(sim.day(), Config.DAYS_TO_WIN)}`),
    },
  ];
  // Every part scales with the week lasted: the bonus for lasting included.
  const parts = raw.map((p) => ({ ...p, points: Math.round(p.points * lasted) }));
  const total = Math.min(100, parts.reduce((s, p) => s + p.points, 0));
  return { total, parts, lasted, label: scoreLabel(total) };
}
