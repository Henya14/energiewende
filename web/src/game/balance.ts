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
import { COUNTRY_EN, L, placeName } from "../i18n";

/** The played country's name as a person reads it (data keeps the German name). */
function countryName(): string {
  const n = Geo.country().name;
  return L(n, COUNTRY_EN[n] ?? placeName(n));
}

/** Title of the bar for the country being played. */
export function title(): string {
  const n = countryName();
  return L(`Strom in ${n}, jetzt`, `Power in ${n}, now`);
}
export const TITLE = L("Strom in Deutschland, jetzt", "Power in Germany, now");
export const HELP_LINES: readonly string[] = [
  L("So liest du die Leiste (alle Werte in GW, Gigawatt):", "How to read the bar (all values in GW, gigawatts):"),
  L("Bedarf, bis zum Dreieck: was alle Städte und die Industrie gerade brauchen,", "Demand, up to the triangle: what all cities and industry need right now,"),
  L("aufgeteilt nach Herkunft: Ökostrom (Wind, Sonne), Speicher und Kohle.", "split by source: green power (wind, sun), storage and coal."),
  L("Rot = fehlt: dieser Strom kommt nicht an. Bleibt das so, droht ein Blackout.", "Red = missing: this power does not arrive. If that lasts, a blackout looms."),
  L("Ungenutzt, rechts vom Dreieck: Kohle-Reserve, die gerade nicht gebraucht wird,", "Unused, right of the triangle: coal reserve that is not needed right now,"),
  L("und abgeregelter Ökostrom, der nicht wegkommt. Der Balken muss nicht voll sein:", "and curtailed green power that cannot get away. The bar need not be full:"),
  L("Ziel ist, dass links nichts Rotes fehlt.", "the goal is that nothing red is missing on the left."),
];

export const TIP_GAS = L(
  "Gaskraftwerke (Flüssiggas): springen an, wenn Ökostrom, Speicher und Import nicht reichen, vor der Kohle. Halb so viel CO₂ wie Kohle.",
  "Gas plants (liquefied gas): kick in when green power, storage and import are not enough, before coal. Half the CO₂ of coal.",
);
/** Roadmap r3. */
export const TIP_H2 = L(
  "Wasserstoff: Gaskraftwerke verbrennen ihn zuerst. Er kommt aus Ökostrom-Überschuss (Elektrolyseur), darum Ökostrom und ohne CO₂.",
  "Hydrogen: gas plants burn it first. It comes from surplus green power (electrolyser), so it is green and CO₂-free.",
);
export const TIP_NUCLEAR = L(
  "Atomkraft: CO₂-frei, aber kein Ökostrom. Ein AKW ändert seine Leistung nur langsam (15 % pro Stunde): Nach einem sonnigen Mittag ist es heruntergefahren und braucht Stunden bis zur vollen Leistung am Abend.",
  "Nuclear: CO₂-free, but not green power. A nuclear plant changes its output only slowly (15 % per hour): after a sunny noon it has ramped down and needs hours to reach full power in the evening.",
);
export const TIP_GREEN = L("Ökostrom: Strom aus Wind und Sonne, der gerade\nbei Städten und Industrie ankommt.", "Green power: power from wind and sun that is\nreaching cities and industry right now.");
export const TIP_WIND = L("Wind: Ökostrom aus Windparks, der gerade\nbei Städten und Industrie ankommt.", "Wind: green power from wind farms that is\nreaching cities and industry right now.");
export const TIP_SOLAR = L("Sonne: Ökostrom aus Solarparks, der gerade\nbei Städten und Industrie ankommt. Nachts nichts.", "Solar: green power from solar farms that is\nreaching cities and industry right now. None at night.");
export const TIP_IMPORT = L(
  "Import: Ökostrom aus den Nachbarländern (Wind und Wasser),\nbegrenzt pro Tag. Läuft nach Wind, Sonne und Speicher, vor der Kohle.",
  "Import: green power from neighbouring countries (wind and hydro),\nlimited per day. Runs after wind, sun and storage, before coal.",
);
export const TIP_STORAGE = L("Speicher: gibt gespeicherten Ökostrom ab.", "Storage: releases stored green power.");
export const TIP_COAL = L("Kohle: läuft, weil Ökostrom nicht reicht.\nJede GWh kostet CO₂-Budget.", "Coal: running because green power is not enough.\nEvery GWh costs CO₂ budget.");
export const TIP_MISSING = L("Fehlt: Bedarf, der nicht gedeckt ist.\nBleibt das so, droht ein Blackout.", "Missing: demand that is not met.\nIf that lasts, a blackout looms.");
export const TIP_RESERVE = L("Kohle-Reserve: Kohle-Leistung, die gerade nicht\ngebraucht wird. Dein Puffer, kostet nichts.", "Coal reserve: coal capacity that is not\nneeded right now. Your buffer, costs nothing.");
export const TIP_CURTAILED = L(
  "Abgeregelter Ökostrom: kommt nicht weg,\nweil Trassen fehlen oder gerade zu viel da ist.\nMehr Trassen oder ein Speicher helfen.",
  "Curtailed green power: cannot get away,\nbecause lines are missing or there is too much right now.\nMore lines or storage help.",
);
export const TIP_DEMAND = L(
  "Bedarf: was alle Städte und die Industrie gerade\nbrauchen. Der Teil bis zum Dreieck zeigt, woher\nder Strom kommt.",
  "Demand: what all cities and industry need\nright now. The part up to the triangle shows where\nthe power comes from.",
);
export const TIP_UNUSED = L("Ungenutzt: Strom, der da wäre, aber gerade nicht\ngebraucht wird oder nicht wegkommt.", "Unused: power that is available but not needed\nright now or cannot get away.");
export const TIP_HELP = L("Klick: kurze Erklärung der Leiste ein/aus", "Click: short explanation of the bar on/off");
/** Tooltip anywhere else on the bar. */
export function tipGeneral(): string {
  return generalTip(countryName());
}
/** The general tooltip for a country name, one whole sentence per language. */
function generalTip(n: string): string {
  return L(
    `Der Strom in ganz ${n}, jetzt gerade.\nBis zum Dreieck: der Bedarf und woher er kommt.\nRechts davon: was ungenutzt bleibt.\nDer Balken muss nicht voll sein: Ziel ist,\ndass links nichts Rotes fehlt.`,
    `Power across ${n}, right now.\nUp to the triangle: demand and where it comes from.\nRight of it: what stays unused.\nThe bar need not be full: the goal is\nthat nothing red is missing on the left.`,
  );
}
export const TIP_GENERAL = generalTip(L("Deutschland", "Germany"));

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
  /** Roadmap r3: the part of `gas` that burns hydrogen (green, CO₂-free);
   * optional so values built elsewhere need not know it. */
  h2?: number;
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
    h2: sim.nowH2Out,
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
  if (v.missing <= 0.05) return { text: L("Bedarf gedeckt", "Demand met"), color: Config.C_GREEN };
  const grid = unused > 0.3;
  if (short.length > 0) return { text: shortStatusText(v.missing, short, grid), color: Config.C_DANGER };
  const gw = formatFixed(v.missing, 1);
  if (grid) return { text: L(`−${gw} GW: Strom wäre da, Trassen fehlen`, `−${gw} GW: power is there, lines missing`), color: Config.C_DANGER };
  return { text: L(`−${gw} GW: zu wenig Kraftwerke`, `−${gw} GW: too few plants`), color: Config.C_DANGER };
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
  const gw = formatFixed(v.demand, 1);
  return L(`Bedarf ${gw} GW`, `Demand ${gw} GW`);
}

/** "ungenutzt 9.0 GW" over the unused zone, or "" when there is (almost) none. */
export function unusedText(v: BalanceValues): string {
  const unused = v.coalReserve + v.curtailed;
  if (unused <= 0.05) return "";
  const gw = formatFixed(unused, 1);
  return L(`ungenutzt ${gw} GW`, `unused ${gw} GW`);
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
    p(v.gas - (v.h2 ?? 0), Config.C_GAS, TIP_GAS),
    p(v.h2 ?? 0, Config.C_H2, TIP_H2),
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
    { long: L("Sonne", "Solar"), short: L("Sonne", "Solar"), value: v.solar, color: Config.C_SOLAR, tip: TIP_SOLAR, unused: false },
  ];
  if (v.imported > 0.05) out.push({ long: "Import", short: "Import", value: v.imported, color: Config.C_IMPORT, tip: TIP_IMPORT, unused: false });
  if (v.storage > 0.05) out.push({ long: L("Speicher", "Storage"), short: L("Speicher", "Storage"), value: v.storage, color: Config.C_STORAGE, tip: TIP_STORAGE, unused: false });
  if (v.nuclear > 0.05) out.push({ long: L("Atomkraft", "Nuclear"), short: L("Atom", "Nuclear"), value: v.nuclear, color: Config.C_NUCLEAR, tip: TIP_NUCLEAR, unused: false });
  const h2 = v.h2 ?? 0;
  if (v.gas - h2 > 0.05) out.push({ long: "Gas", short: "Gas", value: v.gas - h2, color: Config.C_GAS, tip: TIP_GAS, unused: false });
  if (h2 > 0.05) out.push({ long: L("Wasserstoff", "Hydrogen"), short: "H₂", value: h2, color: Config.C_H2, tip: TIP_H2, unused: false });
  out.push({ long: L("Kohle", "Coal"), short: L("Kohle", "Coal"), value: v.coal, color: Config.C_COAL, tip: TIP_COAL, unused: false });
  if (v.missing > 0.05) out.push({ long: L("fehlt", "missing"), short: L("fehlt", "missing"), value: v.missing, color: Config.C_DANGER, tip: TIP_MISSING, unused: false });
  if (v.coalReserve > 0.05) out.push({ long: v.gasReserve > 0.05 ? L("Reserve", "Reserve") : L("Kohle-Reserve", "Coal reserve"), short: L("Reserve", "Reserve"), value: v.coalReserve, color: C_RESERVE, tip: TIP_RESERVE, unused: true });
  if (v.curtailed > 0.05) out.push({ long: L("abgeregelter Ökostrom", "curtailed green power"), short: L("abgeregelt", "curtailed"), value: v.curtailed, color: C_CURTAILED, tip: TIP_CURTAILED, unused: true });
  return out;
}

/** A legend text at a shortening level: 0 "Kohle-Reserve 2.0 GW", 1 without
 * the unit, 2 the short name. The bar picks the first level that fits. */
export function legendText(it: LegendEntry, level: number): string {
  const label = level >= 2 ? it.short : it.long;
  return `${label} ${formatFixed(it.value, 1)}${level === 0 ? " GW" : ""}`;
}
