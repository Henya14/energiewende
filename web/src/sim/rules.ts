// The special rule of each country (countries/*.ts, Country.rule). One small
// function per hook; the sim calls them at one place each:
//   placeAllowsMountain  placePreview: Pumpspeicher in the mountains (AT)
//   batteryCapacityAt    placing a Speicher: 2x capacity in the mountains (AT)
//   lineNeedsBig         linePreview: over water only HGÜ (DK)
//   demandFactor         _updatePowerValues: Hitzewelle (IT), Tea Time (GB)
//   nuclear*             solve: AKW ramp and revision day (FR)
//   startTweaks          start: CO₂ budget, daily limits (country balance)
//   shutdownRewardFactor shutdownCoal: double Strukturhilfe (PL)
//   (Spain, the finale, has several of them at once: Country.rules)
//   dayEvents            the evening before: announcements as toasts
// Pure functions of the sim and its country; with the Godot rules
// (classicRules) every rule is off.
import { L, placeName } from "../i18n";
import * as Config from "./config";
import { countryById } from "./countries";
import type { RuleId } from "./countries/types";
import * as Geo from "./geo";
import type { PowerNode } from "./power_node";
import type { Vec2 } from "./vec2";

const K = Config.Kind;

/** Henrik, 2026-12-18: three times was too much. */
export const PUMPED_CAPACITY_FACTOR = 2.0;
export const HEAT_FACTOR = 1.35;
export const HEAT_FROM = 13.0;
export const HEAT_TO = 19.0;
export const HEAT_DAYS = 2;
export const TEA_FACTOR = 1.4;
export const TEA_FROM = 17.0;
export const TEA_TO = 17.5;
/** Spain eats late: no sun is left to help. */
export const DINNER_FACTOR = 1.3;
export const DINNER_FROM = 21.0;
export const DINNER_TO = 22.0;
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

/** Is `rule` on in this game: as the country's own rule or one of the finale's. */
export function hasRule(sim: { country: string; classicRules: boolean }, rule: RuleId): boolean {
  return ruleOf(sim) === rule || (!sim.classicRules && (countryById(sim.country)?.rules?.includes(rule) ?? false));
}

/** The same for texts that know no sim: the country on the map. */
export function mapHasRule(rule: RuleId): boolean {
  const c = Geo.country();
  return c.rule === rule || (c.rules?.includes(rule) ?? false);
}

// --- Österreich: Pumpspeicher --------------------------------------------------

export function placeAllowsMountain(sim: RuleSim, kind: number): boolean {
  return hasRule(sim, "pumped") && kind === K.BATTERY;
}

/** Capacity for a new Speicher at p; 0 means the default. */
export function batteryCapacityAt(sim: RuleSim, p: Vec2): number {
  if (!hasRule(sim, "pumped") || Geo.mountainAt(p) === "") return 0.0;
  return Config.BATTERY_CAPACITY * PUMPED_CAPACITY_FACTOR;
}

export function batteryCapacity(n: PowerNode): number {
  return n.capacity > 0.0 ? n.capacity : Config.BATTERY_CAPACITY;
}

// --- Dänemark: Seekabel ----------------------------------------------------------

/** True if a SMALL line on this path is not allowed (too much water). */
export function lineNeedsBig(sim: RuleSim, path: readonly Vec2[], size: number): boolean {
  // Only HVDC crosses water (the middle line too needs the big one there).
  if (!hasRule(sim, "seacable") || size === Config.LineSize.BIG) return false;
  return Geo.waterLength(path) > SEA_CABLE_TOLERANCE;
}

// --- Italien and Großbritannien: demand peaks --------------------------------------

export function demandFactor(sim: RuleSim, kind: number, hour: number): number {
  if (kind !== K.HOUSING) return 1.0;
  if (hasRule(sim, "heatwave") && sim.ruleDays.includes(sim.day()) && hour >= HEAT_FROM && hour < HEAT_TO) return HEAT_FACTOR;
  if (hasRule(sim, "teatime") && hour >= TEA_FROM && hour < TEA_TO) return TEA_FACTOR;
  if (hasRule(sim, "latedinner") && hour >= DINNER_FROM && hour < DINNER_TO) return DINNER_FACTOR;
  return 1.0;
}

// --- Old coal: base load (play-test 5) ---------------------------------------------

/** GW a coal plant must run this step (Config.COAL_BASE_SHARE of what it can
 * give); 0 under classic rules. Play-test 6: a self-built one too, else
 * "shut the old ones down on day 1, run your own as free backup" always won. */
export function coalBase(sim: RuleSim, n: PowerNode): number {
  if (sim.classicRules || n.kind !== K.COAL) return 0.0;
  return Config.COAL_BASE_SHARE * n.available;
}

/** The base load share in words: "ein Viertel" at 25 %, else the percent. */
export function coalBaseText(): string {
  const pct = Math.round(Config.COAL_BASE_SHARE * 100);
  if (pct === 25) return L("ein Viertel", "a quarter");
  if (pct === 50) return L("die Hälfte", "half");
  return `${pct} %`;
}

/** Below this share of its power over a day an old coal plant counts as
 * idle (evening hint). With a base load, idle means: hardly more than the
 * base load (COAL_IDLE_SHARE of the part above it). */
export function coalIdleShare(sim: RuleSim): number {
  if (sim.classicRules) return Config.COAL_IDLE_SHARE;
  return Config.COAL_BASE_SHARE + Config.COAL_IDLE_SHARE * (1.0 - Config.COAL_BASE_SHARE);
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
  if (!hasRule(sim, "heatwave")) return [];
  const fixed = countryById(sim.country)?.heatDays;
  if (fixed !== undefined) return [...fixed];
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

/** What shutting down one old plant pays in this game (Strukturhilfe). */
export function shutdownReward(sim: RuleSim): Config.Inventory {
  const base = sim.classicRules ? Config.COAL_SHUTDOWN_REWARD : Config.COAL_SHUTDOWN_REWARD_NEW;
  const out: Config.Inventory = {};
  for (const key in base) out[key] = base[key] * shutdownRewardFactor(sim);
  return out;
}

/** GWh the country's hydrogen store holds. Sven, 2026-12-17: "the capacity
 * should grow with every Elektrolyseur". The first one brings H2_CAP_GWH,
 * every further one as much again; never below one, so hydrogen stays when
 * the only Elektrolyseur is torn down or moved. */
export function h2Cap(sim: { nodes: ReadonlyMap<number, { kind: number }> }): number {
  let n = 0;
  for (const x of sim.nodes.values()) if (x.kind === K.ELECTROLYSER) n += 1;
  return Config.H2_CAP_GWH * Math.max(1, n);
}

export interface RuleEvent {
  text: string;
  pos: Vec2 | null;
}

/** Toasts for the coming day, given at the end of `finishedDay`. */
export function dayEvents(sim: RuleSim, finishedDay: number, nodes: Iterable<PowerNode>): RuleEvent[] {
  const next = finishedDay + 1;
  const out: RuleEvent[] = [];
  if (hasRule(sim, "heatwave") && sim.ruleDays.includes(next)) {
    out.push({
      text: L(
        `Morgen Hitzewelle: von ${HEAT_FROM}:00 bis ${HEAT_TO}:00 brauchen Wohngebiete 35 % mehr`,
        `Heat wave tomorrow: from ${HEAT_FROM}:00 to ${HEAT_TO}:00 residential areas need 35 % more`,
      ),
      pos: null,
    });
  }
  if (hasRule(sim, "nuclear")) {
    for (const n of nodes) {
      if (n.kind === K.NUCLEAR && n.offDay === next) out.push({
          text: L(`Morgen Revision: ${n.name} liefert den ganzen Tag keinen Strom`, `Maintenance tomorrow: ${placeName(n.name)} delivers no power all day`),
          pos: n.pos,
        });
    }
  }
  // An island needs an HVDC line in stock the moment it asks for power, so the
  // game says so on the two evenings before.
  for (const p of sim.classicRules ? [] : countryById(sim.country)?.places ?? []) {
    if (p.fromDay !== next && p.fromDay !== next + 1) continue;
    const when = p.fromDay === next ? L("Morgen", "Tomorrow") : L("Übermorgen", "The day after tomorrow");
    out.push({
      text: L(`${when} braucht ${p.name} Strom: Halte eine HGÜ bereit, über Wasser geht nichts anderes`, `${when} ${placeName(p.name)} needs power: keep an HVDC line ready, nothing else crosses water`),
      pos: Geo.project(p.lon, p.lat),
    });
  }
  return out;
}

/** The toast at the start of a game: what is special here. */
export function startEvent(sim: RuleSim): string {
  switch (ruleOf(sim)) {
    case "pumped":
      return L("Pumpspeicher: Speicher gehen auch ins Gebirge und fassen dort doppelt so viel", "Pumped storage: storage also goes into the mountains and holds twice as much there");
    case "seacable":
      return L("Seekabel: über Wasser gehen nur große Trassen (HGÜ)", "Subsea cable: only big lines (HVDC) cross water");
    case "nuclear":
      return L("Atomkraft: AKWs laufen CO₂-frei, ändern ihre Leistung aber nur langsam", "Nuclear power: nuclear plants run CO₂-free but change their output only slowly");
    case "heatwave":
      return L("Hitzewelle: an zwei Tagen brauchen Wohngebiete nachmittags viel mehr Strom", "Heat wave: on two days residential areas need much more power in the afternoon");
    case "teatime":
      return L("Tea Time: jeden Tag um 17 Uhr brauchen Wohngebiete eine halbe Stunde lang 40 % mehr", "Tea Time: every day at 5 pm residential areas need 40 % more for half an hour");
    case "finale":
      return L("Finale: alle Sonderregeln zugleich. Was an welchem Tag kommt, steht auf der Länderkarte (?)", "Finale: every special rule at once. The country card (?) says what comes on which day");
    case "coalexit":
      return L("Kohleausstieg: weniger CO₂-Budget, doppelte Strukturhilfe beim Abschalten", "Coal phase-out: smaller CO₂ budget, double transition aid for shutdowns");
    default:
      return "";
  }
}

/** The title of an evening card in the active country. Play-test 4: "rewards
 * depending on the country: in Austria no offshore can be built". The package
 * stays (its wind farms work on land, and the balance per country counts on
 * it); only its name fits a country without sea. */
export function upgradeTitle(id: string, title: string): string {
  if (id !== "deal_offshore" || Geo.zones().some((z) => z.offshore ?? false)) return title;
  return L("Wind-Paket", "Wind package");
}

/** The line trades on offer (play-test 5): new rules go one size up per
 * trade, classic trades small lines straight for an HVDC line. The buttons
 * and Sim.tradeLines both ask here. */
export function lineTrades(sim: { classicRules: boolean }): Config.LineTrade[] {
  return sim.classicRules ? ["small_big"] : ["small_medium", "medium_big", "big_medium", "medium_small"];
}

/** The country has a sea zone (offshore wind, storage at sea). */
export function hasSeaZone(): boolean {
  return Geo.zones().some((z) => z.offshore ?? false);
}

/** Gold builds on silver (Henrik, 2026-12-17): 6 wind farms, 2 of them at
 * sea (without sea: just the 6); 4 storage units, one at sea or (Austria)
 * in the mountains. */
export const WIND_GOLD = 6;
export const WIND_GOLD_SEA = 2;
export const STORAGE_GOLD = 4;

/** What the phase-out badge counts: old coal plants, or in France the AKWs. */
export interface PhaseOutSim {
  phaseOutDone(): number;
  oldPlantsLeft(): number;
}

/** Sven, 2026-12-17: France has no old coal, so its phase-out badge is the
 * Atomausstieg: the AKWs are the old plants that can be shut down. */
export function nuclearPhaseOut(sim: { country: string; classicRules: boolean }): boolean {
  return ruleOf(sim) === "nuclear";
}

/** The same, for texts that know no sim: the country on the map. */
function mapPhasesOutNuclear(): boolean {
  return Geo.country().rule === "nuclear";
}

/** Coal Phase-out gold: all old coal plants shut down by the end of this day.
 * Before the dark lull (day 5), and later where one shutdown a day needs more
 * days (Poland: 5 plants). */
export function coalGoldDay(sim: PhaseOutSim): number {
  return Math.max(Config.LULL_DAY - 1, sim.phaseOutDone() + sim.oldPlantsLeft());
}

/** Countries without old coal plants (France) have no Coal Phase-out badge. */
export function hasCoalBadge(sim: PhaseOutSim | null): boolean {
  return sim === null || sim.phaseOutDone() + sim.oldPlantsLeft() > 0;
}

/** Play-test 4 (Austria): "the two gold badges need the sea, which Austria
 * does not have". Same ids (saves and the badge list stay as they are), other
 * goals there: gold wind is 6 wind farms (like gold sun), gold storage has a
 * Pumpspeicher in the mountains (the Austrian rule). */
export function achievementFor(a: Config.Achievement): Config.Achievement {
  if (a.family === "coal" && mapPhasesOutNuclear()) return atomFor(a);
  if (hasSeaZone()) return a;
  if (a.id === "wind_sea_2") {
    const n = WIND_GOLD;
    return { ...a, text: L(`${n} Windparks am Netz`, `${n} wind farms on the grid`), goal: L(`${n} Windparks ans Netz bringen`, `Get ${n} wind farms on the grid`) };
  }
  if (a.id === "battery_sea") {
    const n = STORAGE_GOLD;
    return {
      ...a,
      text: L(`${n} Speicher am Netz, einer davon ein Pumpspeicher im Gebirge`, `${n} storage units on the grid, one a pumped storage in the mountains`),
      goal: L(`${n} Speicher ans Netz bringen, einer davon im Gebirge (Pumpspeicher)`, `Get ${n} storage units on the grid, one in the mountains (pumped storage)`),
    };
  }
  return a;
}

/** France: the coal badges become Atomausstieg (same steps, same rewards). */
function atomFor(a: Config.Achievement): Config.Achievement {
  const title = L("Atomausstieg", "Nuclear Phase-out");
  if (a.id === "coal_off") return { ...a, title, text: L("Ein AKW abgeschaltet", "A nuclear plant shut down"), goal: L("Ein AKW abschalten", "Shut down a nuclear plant") };
  if (a.id === "coal_off_2") return { ...a, title, text: L("Alle AKW abgeschaltet", "All nuclear plants shut down"), goal: L("Alle AKW abschalten", "Shut down all nuclear plants") };
  return { ...a, title, text: L("Alle AKW rechtzeitig abgeschaltet", "All nuclear plants shut down in time"), goal: L("Alle AKW bis zur Frist abschalten", "Shut down all nuclear plants by the deadline") };
}

/** The badge family's name on this map. */
export function familyTitle(f: { id: string; title: string }): string {
  return f.id === "coal" && mapPhasesOutNuclear() ? L("Atomausstieg", "Nuclear Phase-out") : f.title;
}
