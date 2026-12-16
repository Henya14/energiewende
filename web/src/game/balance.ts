// The values and words of scripts/ui/balance_bar.gd (top bar: supply vs
// demand for the whole country right now, plus what is left unused), as pure
// data. The HTML interface draws the bar, the legend and the help box.
//
// Play-testing: testers did not understand the old bar ("Öko", "Reserve",
// a bare wedge). It reads at a glance without tooltips:
//   row 1  title, status, "?" (click: short explanation below the bar)
//   row 2  labelled zones: "Bedarf 14.3 GW" up to the wedge, "ungenutzt" after
//   row 3  the bar
//   row 4  legend in words with GW, under the zone it belongs to
import * as Config from "../sim/config";
import { formatFixed } from "../sim/gdmath";
import type { Sim } from "../sim/sim";
import { css, withAlpha } from "../map/draw";
import { type Short, shortStatusText } from "../map/shortage";

export const BG = "#f6ecd3";
export const TRACK = "#e2d3b0";
import * as Geo from "../sim/geo";

/** Title of the bar for the country being played. */
export function title(): string {
  return `Strom in ${Geo.country().name}, jetzt`;
}
export const TITLE = "Strom in Deutschland, jetzt";
export const HELP_LINES: readonly string[] = [
  "So liest du die Leiste (alle Werte in GW, Gigawatt):",
  "Bedarf, bis zum Dreieck: was alle Städte und die Industrie gerade brauchen,",
  "aufgeteilt nach Herkunft: Ökostrom (Wind, Sonne), Speicher und Kohle.",
  "Rot = fehlt: dieser Strom kommt nicht an. Bleibt das so, droht ein Blackout.",
  "Ungenutzt, rechts vom Dreieck: Kohle-Reserve, die gerade nicht gebraucht wird,",
  "und abgeregelter Ökostrom, der nicht wegkommt. Der Balken muss nicht voll sein:",
  "Ziel ist, dass links nichts Rotes fehlt.",
];

export const TIP_GAS = "Gaskraftwerke (Flüssiggas): springen an, wenn Ökostrom, Speicher und Import nicht reichen, vor der Kohle. Halb so viel CO₂ wie Kohle.";
export const TIP_NUCLEAR = "Atomkraft: CO₂-frei, aber kein Ökostrom. Ein AKW ändert seine Leistung nur langsam (15 % pro Stunde) und läuft auch, wenn Wind und Sonne reichen.";
export const TIP_GREEN = "Ökostrom: Strom aus Wind und Sonne, der gerade\nbei Städten und Industrie ankommt.";
export const TIP_WIND = "Wind: Ökostrom aus Windparks, der gerade\nbei Städten und Industrie ankommt.";
export const TIP_SOLAR = "Sonne: Ökostrom aus Solarparks, der gerade\nbei Städten und Industrie ankommt. Nachts nichts.";
export const TIP_IMPORT = "Import: Ökostrom aus den Nachbarländern (Wind und Wasser),\nbegrenzt pro Tag. Läuft nach Wind, Sonne und Speicher, vor der Kohle.";
export const TIP_STORAGE = "Speicher: gibt gespeicherten Ökostrom ab.";
export const TIP_COAL = "Kohle: läuft, weil Ökostrom nicht reicht.\nJede GWh kostet CO₂-Budget.";
export const TIP_MISSING = "Fehlt: Bedarf, der nicht gedeckt ist.\nBleibt das so, droht ein Blackout.";
export const TIP_RESERVE = "Kohle-Reserve: Kohle-Leistung, die gerade nicht\ngebraucht wird. Dein Puffer, kostet nichts.";
export const TIP_CURTAILED = "Abgeregelter Ökostrom: kommt nicht weg,\nweil Trassen fehlen oder gerade zu viel da ist.\nMehr Trassen oder ein Speicher helfen.";
export const TIP_DEMAND = "Bedarf: was alle Städte und die Industrie gerade\nbrauchen. Der Teil bis zum Dreieck zeigt, woher\nder Strom kommt.";
export const TIP_UNUSED = "Ungenutzt: Strom, der da wäre, aber gerade nicht\ngebraucht wird oder nicht wegkommt.";
export const TIP_HELP = "Klick: kurze Erklärung der Leiste ein/aus";
/** Tooltip anywhere else on the bar. */
export function tipGeneral(): string {
  return TIP_GENERAL.replace("ganz Deutschland", `ganz ${Geo.country().name}`);
}
export const TIP_GENERAL = "Der Strom in ganz Deutschland, jetzt gerade.\nBis zum Dreieck: der Bedarf und woher er kommt.\nRechts davon: was ungenutzt bleibt.\nDer Balken muss nicht voll sein: Ziel ist,\ndass links nichts Rotes fehlt.";

/** Colours of the unused parts: Color(C_COAL, 0.28), Color(C_GREEN, 0.3). */
export const C_RESERVE = css(withAlpha(Config.C_COAL, 0.28));
export const C_CURTAILED = css(withAlpha(Config.C_GREEN, 0.3));

/** GW right now, from the last flow solve (balance_bar.gd set_values). */
export interface BalanceValues {
  green: number;
  wind: number;
  solar: number;
  imported: number;
  storage: number;
  coal: number;
  /** AKW power (France); 0 elsewhere. */
  nuclear: number;
  missing: number;
  demand: number;
  coalReserve: number;
  /** Gas power now, and the gas part of coalReserve (play-test 4). */
  gas: number;
  gasReserve: number;
  curtailed: number;
}

export function balanceValues(sim: Sim): BalanceValues {
  const split = sim.greenSplit();
  return {
    green: sim.nowGreen,
    wind: split[0],
    solar: split[1],
    imported: split[2],
    storage: sim.nowStorage,
    coal: sim.nowCoal,
    nuclear: sim.nowNuclear,
    missing: sim.nowUnserved,
    demand: sim.nowDemand,
    coalReserve: sim.nowCoalReserve,
    gas: sim.nowGas,
    gasReserve: sim.nowGasReserve,
    curtailed: sim.nowCurtailed,
  };
}

export interface BalanceStatus {
  text: string;
  color: string;
}

/** Short diagnosis: is the grid or the generation the problem? With the short
 * places (map/shortage.ts) it also says where: "−0.4 GW in Nürnberg: Trassen
 * fehlen" (play-test: "hard to tell which city has not enough power"). */
export function status(v: BalanceValues, short: readonly Short[] = []): BalanceStatus {
  const unused = v.coalReserve + v.curtailed;
  if (v.missing <= 0.05) return { text: "Bedarf gedeckt", color: Config.C_GREEN };
  const grid = unused > 0.3;
  if (short.length > 0) return { text: shortStatusText(v.missing, short, grid), color: Config.C_DANGER };
  if (grid) return { text: `−${formatFixed(v.missing, 1)} GW: Strom wäre da, Trassen fehlen`, color: Config.C_DANGER };
  return { text: `−${formatFixed(v.missing, 1)} GW: zu wenig Kraftwerke`, color: Config.C_DANGER };
}

/** The whole bar in GW: demand plus what is unused (never 0). */
export function total(v: BalanceValues): number {
  return Math.max(0.01, v.demand + v.coalReserve + v.curtailed);
}

/** Where the demand wedge sits, as a share 0..1 of the bar. */
export function demandShare(v: BalanceValues): number {
  return v.demand / total(v);
}

/** "Bedarf 14.3 GW" over the demand zone. */
export function demandText(v: BalanceValues): string {
  return `Bedarf ${formatFixed(v.demand, 1)} GW`;
}

/** "ungenutzt 9.0 GW" over the unused zone, or "" when there is (almost) none. */
export function unusedText(v: BalanceValues): string {
  const unused = v.coalReserve + v.curtailed;
  return unused <= 0.05 ? "" : `ungenutzt ${formatFixed(unused, 1)} GW`;
}

export interface BarPart {
  /** GW */
  value: number;
  /** css colour */
  color: string;
  tip: string;
  /** Drawn hatched (the missing part). */
  hatched: boolean;
}

/** The segments in bar order: the demand part first, then the unused part. */
export function parts(v: BalanceValues): BarPart[] {
  const p = (value: number, color: string, tip: string): BarPart => ({ value, color, tip, hatched: color === Config.C_DANGER });
  return [
    p(v.wind, Config.C_WIND, TIP_WIND),
    p(v.solar, Config.C_SOLAR, TIP_SOLAR),
    p(v.imported, Config.C_IMPORT, TIP_IMPORT),
    p(v.storage, Config.C_STORAGE, TIP_STORAGE),
    p(v.nuclear, Config.C_NUCLEAR, TIP_NUCLEAR),
    p(v.gas, Config.C_GAS, TIP_GAS),
    p(v.coal, Config.C_COAL, TIP_COAL),
    p(v.missing, Config.C_DANGER, TIP_MISSING),
    p(v.coalReserve, C_RESERVE, TIP_RESERVE),
    p(v.curtailed, C_CURTAILED, TIP_CURTAILED),
  ];
}

export interface LegendEntry {
  long: string;
  short: string;
  /** GW */
  value: number;
  color: string;
  tip: string;
  /** Belongs to the unused zone (right of the wedge, softer text). */
  unused: boolean;
}

/** Legend entries. Wind, Sonne and Kohle always show, the rest only when there is some. */
export function legend(v: BalanceValues): LegendEntry[] {
  // Play-test 2: Ökostrom split into wind and sun.
  const out: LegendEntry[] = [
    { long: "Wind", short: "Wind", value: v.wind, color: Config.C_WIND, tip: TIP_WIND, unused: false },
    { long: "Sonne", short: "Sonne", value: v.solar, color: Config.C_SOLAR, tip: TIP_SOLAR, unused: false },
  ];
  if (v.imported > 0.05) out.push({ long: "Import", short: "Import", value: v.imported, color: Config.C_IMPORT, tip: TIP_IMPORT, unused: false });
  if (v.storage > 0.05) out.push({ long: "Speicher", short: "Speicher", value: v.storage, color: Config.C_STORAGE, tip: TIP_STORAGE, unused: false });
  if (v.nuclear > 0.05) out.push({ long: "Atomkraft", short: "Atom", value: v.nuclear, color: Config.C_NUCLEAR, tip: TIP_NUCLEAR, unused: false });
  if (v.gas > 0.05) out.push({ long: "Gas", short: "Gas", value: v.gas, color: Config.C_GAS, tip: TIP_GAS, unused: false });
  out.push({ long: "Kohle", short: "Kohle", value: v.coal, color: Config.C_COAL, tip: TIP_COAL, unused: false });
  if (v.missing > 0.05) out.push({ long: "fehlt", short: "fehlt", value: v.missing, color: Config.C_DANGER, tip: TIP_MISSING, unused: false });
  if (v.coalReserve > 0.05) out.push({ long: v.gasReserve > 0.05 ? "Reserve" : "Kohle-Reserve", short: "Reserve", value: v.coalReserve, color: C_RESERVE, tip: TIP_RESERVE, unused: true });
  if (v.curtailed > 0.05) out.push({ long: "abgeregelter Ökostrom", short: "abgeregelt", value: v.curtailed, color: C_CURTAILED, tip: TIP_CURTAILED, unused: true });
  return out;
}

/** A legend text at a shortening level: 0 "Kohle-Reserve 2.0 GW", 1 without
 * the unit, 2 the short name. The bar picks the first level that fits. */
export function legendText(it: LegendEntry, level: number): string {
  const label = level >= 2 ? it.short : it.long;
  return `${label} ${formatFixed(it.value, 1)}${level === 0 ? " GW" : ""}`;
}
