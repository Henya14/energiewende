// The special rule of each country (countries/*.ts, Country.rule). One small
// function per hook; the sim calls them at one place each:
//   placeAllowsMountain  placePreview: Pumpspeicher in the mountains (AT)
//   batteryCapacityAt    placing a Speicher: 3x capacity in the mountains (AT)
//   lineNeedsBig         linePreview: over water only HGÜ (DK)
//   demandFactor         _updatePowerValues: Hitzewelle (IT), Tea Time (GB)
//   nuclear*             solve: AKW ramp and revision day (FR)
//   startTweaks          start: CO₂ budget, daily limits (country balance)
//   shutdownRewardFactor shutdownCoal: double Strukturhilfe (PL)
//   dayEvents            the evening before: announcements as toasts
// Pure functions of the sim and its country; with the Godot rules
// (classicRules) every rule is off.
import * as Config from "./config";
import { countryById } from "./countries";
import type { RuleId } from "./countries/types";
import * as Geo from "./geo";
import type { PowerNode } from "./power_node";
import type { Vec2 } from "./vec2";

const K = Config.Kind;

export const PUMPED_CAPACITY_FACTOR = 3.0;
export const HEAT_FACTOR = 1.35;
export const HEAT_FROM = 13.0;
export const HEAT_TO = 19.0;
export const HEAT_DAYS = 2;
export const TEA_FACTOR = 1.4;
export const TEA_FROM = 17.0;
export const TEA_TO = 17.5;
/** Share of its power an AKW can go up or down per hour. */
export const NUCLEAR_RAMP = 0.15;
export const NUCLEAR_START_LEVEL = 0.8;
export const COAL_EXIT_BUDGET = 0.7;
export const COAL_EXIT_REWARD = 2;
/** Water a SMALL line may cross before it needs to be HGÜ (board px). */
export const SEA_CABLE_TOLERANCE = 12.0;

/** The part of the sim the rules read (keeps rules.ts free of sim.ts). */
export interface RuleSim {
  country: string;
  classicRules: boolean;
  ruleDays: number[];
  day(): number;
}

export function ruleOf(sim: { country: string; classicRules: boolean }): RuleId {
  if (sim.classicRules) return "none";
  return countryById(sim.country)?.rule ?? "none";
}

// --- Österreich: Pumpspeicher --------------------------------------------------

export function placeAllowsMountain(sim: RuleSim, kind: number): boolean {
  return ruleOf(sim) === "pumped" && kind === K.BATTERY;
}

/** Capacity for a new Speicher at p; 0 means the default. */
export function batteryCapacityAt(sim: RuleSim, p: Vec2): number {
  if (ruleOf(sim) !== "pumped" || Geo.mountainAt(p) === "") return 0.0;
  return Config.BATTERY_CAPACITY * PUMPED_CAPACITY_FACTOR;
}

export function batteryCapacity(n: PowerNode): number {
  return n.capacity > 0.0 ? n.capacity : Config.BATTERY_CAPACITY;
}

// --- Dänemark: Seekabel ----------------------------------------------------------

/** True if a SMALL line on this path is not allowed (too much water). */
export function lineNeedsBig(sim: RuleSim, path: readonly Vec2[], size: number): boolean {
  if (ruleOf(sim) !== "seacable" || size !== Config.LineSize.SMALL) return false;
  return Geo.waterLength(path) > SEA_CABLE_TOLERANCE;
}

// --- Italien and Großbritannien: demand peaks --------------------------------------

export function demandFactor(sim: RuleSim, kind: number, hour: number): number {
  if (kind !== K.HOUSING) return 1.0;
  const rule = ruleOf(sim);
  if (rule === "heatwave" && sim.ruleDays.includes(sim.day()) && hour >= HEAT_FROM && hour < HEAT_TO) return HEAT_FACTOR;
  if (rule === "teatime" && hour >= TEA_FROM && hour < TEA_TO) return TEA_FACTOR;
  return 1.0;
}

// --- Frankreich: Atomkraft -------------------------------------------------------

export function nuclearRated(n: PowerNode): number {
  return n.rated > 0.0 ? n.rated : Config.RATED[K.NUCLEAR];
}

/** [must-run GW, most GW] for an AKW this step: it can only move NUCLEAR_RAMP
 * of its power per hour from where it ran last; on its revision day it is off. */
export function nuclearWindow(sim: RuleSim, n: PowerNode): [number, number] {
  if (n.offDay > 0 && sim.day() === n.offDay) return [0.0, 0.0];
  const rated = nuclearRated(n);
  const step = NUCLEAR_RAMP * Config.TICK_HOURS;
  const lo = Math.max(0.0, n.level - step);
  const hi = Math.min(1.0, n.level + step);
  return [lo * rated, hi * rated];
}

// --- Setup and announcements --------------------------------------------------------

/** Which days a rule hits, picked once per game. `pick(lo, hi)` is the sim's rng. */
export function pickRuleDays(sim: RuleSim, pick: (lo: number, hi: number) => number): number[] {
  if (ruleOf(sim) !== "heatwave") return [];
  const days: number[] = [];
  while (days.length < HEAT_DAYS) {
    const d = pick(3, Config.DAYS_TO_WIN - 1);
    if (!days.includes(d)) days.push(d);
  }
  return days.sort((a, b) => a - b);
}

export function co2BudgetFactor(sim: RuleSim): number {
  return ruleOf(sim) === "coalexit" ? COAL_EXIT_BUDGET : 1.0;
}

export function shutdownRewardFactor(sim: RuleSim): number {
  return ruleOf(sim) === "coalexit" ? COAL_EXIT_REWARD : 1;
}

export interface RuleEvent {
  text: string;
  pos: Vec2 | null;
}

/** Toasts for the coming day, given at the end of `finishedDay`. */
export function dayEvents(sim: RuleSim, finishedDay: number, nodes: Iterable<PowerNode>): RuleEvent[] {
  const next = finishedDay + 1;
  const out: RuleEvent[] = [];
  const rule = ruleOf(sim);
  if (rule === "heatwave" && sim.ruleDays.includes(next)) {
    out.push({ text: `Morgen Hitzewelle: von ${HEAT_FROM}:00 bis ${HEAT_TO}:00 brauchen Wohngebiete 35 % mehr`, pos: null });
  }
  if (rule === "nuclear") {
    for (const n of nodes) {
      if (n.kind === K.NUCLEAR && n.offDay === next) out.push({ text: `Morgen Revision: ${n.name} liefert den ganzen Tag keinen Strom`, pos: n.pos });
    }
  }
  return out;
}

/** The toast at the start of a game: what is special here. */
export function startEvent(sim: RuleSim): string {
  switch (ruleOf(sim)) {
    case "pumped":
      return "Pumpspeicher: Speicher gehen auch ins Gebirge und fassen dort dreimal so viel";
    case "seacable":
      return "Seekabel: über Wasser gehen nur große Trassen (HGÜ)";
    case "nuclear":
      return "Atomkraft: AKWs laufen CO₂-frei, ändern ihre Leistung aber nur langsam";
    case "heatwave":
      return "Hitzewelle: an zwei Tagen brauchen Wohngebiete nachmittags viel mehr Strom";
    case "teatime":
      return "Tea Time: jeden Tag um 17 Uhr brauchen Wohngebiete eine halbe Stunde lang 40 % mehr";
    case "coalexit":
      return "Kohleausstieg: weniger CO₂-Budget, doppelte Strukturhilfe beim Abschalten";
    default:
      return "";
  }
}
