// Polen: wide and fairly square, Baltic coast in the north, Karpaten and
// Sudeten as a low, narrow band along the south border. Five old coal plants
// run the country at the start; the rule (Kohleausstieg) is about shutting
// them down: less CO₂ budget, double Strukturhilfe per plant.
import { Kind, LineSize } from "../config";
import { L, addPlaceNames } from "../../i18n";
import type { Country } from "./types";

export const PL: Country = {
  id: "pl",
  name: L("Polen", "Poland"),
  rule: "coalexit",
  ruleTitle: L("Kohleausstieg", "Coal phase-out"),
  blurb: L(
    "Fünf alte Kohlekraftwerke, wenig CO₂-Budget: Wind von der Ostsee, Sonne im Südosten, dann abschalten.",
    "Five old coal plants, a small CO₂ budget: wind from the Baltic, sun in the southeast, then shut them down.",
  ),
  proj: { lon0: 14.1, lat0: 54.85, k: 92.0, cosLat: 0.617, originX: 350, originY: 162 },
  // Rough outline, clockwise from Świnoujście (Hel peninsula and the lagoons left out).
  outline: [
  [14.22, 53.93], [14.8, 54.04], [15.58, 54.18], [16.4, 54.43], [16.85, 54.59], [17.55, 54.76],
  [18.33, 54.83], [18.55, 54.55], [18.72, 54.4], [19.4, 54.37], [19.65, 54.45], [21.0, 54.35],
  [22.79, 54.36], [23.35, 54.22], [23.5, 53.95], [23.92, 53.2], [23.9, 52.7], [23.4, 52.2],
  [23.6, 51.55], [24.14, 50.86], [23.98, 50.4], [22.65, 49.55], [22.88, 49.0], [21.9, 49.38],
  [21.1, 49.42], [20.3, 49.4], [19.9, 49.2], [19.45, 49.55], [18.85, 49.52], [18.6, 49.88],
  [17.85, 50.15], [17.2, 50.38], [16.95, 50.22], [16.6, 50.14], [16.35, 50.5], [16.0, 50.62],
  [15.6, 50.76], [15.2, 50.95], [14.95, 50.85], [14.82, 50.87], [14.97, 51.3], [14.65, 52.05],
  [14.55, 52.35], [14.13, 52.85], [14.4, 53.25], [14.27, 53.7],
],
  seas: [
    // Baltic (Ostsee)
    [
  [13.0, 56.5], [21.5, 56.5], [21.2, 55.4], [20.5, 54.95], [19.95, 54.75], [19.65, 54.45],
  [19.4, 54.37], [18.72, 54.4], [18.55, 54.55], [18.33, 54.83], [17.55, 54.76], [16.85, 54.59],
  [16.4, 54.43], [15.58, 54.18], [14.8, 54.04], [14.22, 53.93], [13.8, 54.05], [13.4, 54.2],
  [13.0, 54.5],
],
  ],
  rivers: [
  // Wisła
  [[19.2, 50.0], [19.94, 50.05], [21.0, 50.3], [21.75, 50.68], [21.95, 51.42], [21.03, 52.25], [19.7, 52.55], [18.6, 53.0], [18.75, 53.48], [18.95, 54.36]],
  // Oder
  [[18.2, 49.95], [18.2, 50.1], [17.93, 50.67], [17.03, 51.11], [16.08, 51.66], [15.6, 51.95], [14.6, 52.35], [14.6, 52.6], [14.15, 52.85], [14.4, 53.25], [14.55, 53.43], [14.4, 53.8]],
  // Warta
  [[19.3, 50.65], [19.1, 50.81], [18.6, 51.5], [17.6, 52.1], [16.93, 52.41], [15.25, 52.73], [14.63, 52.59]],
],
  // Low and narrow along the south border: towns stay north of them,
  // Cieszyn and the Turów corner stay free.
  mountains: [
    { name: "Karpaten", poly: [[19.0, 49.72], [19.6, 49.8], [20.3, 49.74], [21.0, 49.7], [21.8, 49.62],
      [22.5, 49.45], [22.95, 49.15], [22.8, 48.9], [22.0, 49.1], [21.0, 49.22], [20.2, 49.15],
      [19.6, 49.3], [19.0, 49.4]] },
    { name: "Tatra", ellipse: [20.0, 49.22, 0.32, 0.1] },
    { name: "Sudeten", poly: [[15.35, 50.76], [15.85, 50.72], [16.35, 50.6], [16.85, 50.4], [17.35, 50.22],
      [17.25, 50.05], [16.7, 50.12], [16.2, 50.35], [15.7, 50.55], [15.3, 50.66]] },
  ],
  zones: [
    // North of Łeba, where the Baltic wind farms are planned.
    { name: "Ostsee offshore", kind: Kind.WIND, lon: 17.6, lat: 55.08, radius: 44.0, factor: 1.6, offshore: true },
    { name: "Küste Pommern", kind: Kind.WIND, lon: 16.2, lat: 54.12, radius: 50.0, factor: 1.35 },
    { name: "Großpolen", kind: Kind.WIND, lon: 17.53, lat: 52.83, radius: 40.0, factor: 1.15 },
    { name: "Lubelskie", kind: Kind.SOLAR, lon: 22.98, lat: 50.53, radius: 61.0, factor: 1.35 },
  ],
  /* Sven, 2026-12-17: "Polish city names are not German". Cities with a German
   * name in everyday use have it here (the data is German in every country),
   * the others keep the Polish one. */
  /* Places. tier 0 = start, higher tiers appear later. demand in GW.
   * Five coal plants at the start, each with its own line (the Kohleausstieg
   * rule). Bełchatów, Łódź and Częstochowa are close in reality: nudged a bit
   * so they stay ~48 px apart. Labels sit away from the start lines. */
  places: [
  { name: "Bełchatów", kind: Kind.COAL, lon: 19.15, lat: 51.3, tier: 0, label: "left" },
  { name: "Kozienice", kind: Kind.COAL, lon: 21.57, lat: 51.6, tier: 0 },
  { name: "Opole", kind: Kind.COAL, lon: 17.93, lat: 50.67, tier: 0, label: "left" },
  { name: "Turów", kind: Kind.COAL, lon: 15.0, lat: 51.0, tier: 0 },
  { name: "Połaniec", kind: Kind.COAL, lon: 21.28, lat: 50.43, tier: 0 },
  { name: "Warschau", kind: Kind.HOUSING, lon: 21.01, lat: 52.23, demand: 4.0, tier: 0, label: "right" },
  { name: "Schlesien", kind: Kind.INDUSTRY, lon: 19.02, lat: 50.26, demand: 4.5, tier: 0 },
  { name: "Lodz", kind: Kind.HOUSING, lon: 19.55, lat: 51.8, demand: 2.0, tier: 0, label: "right" },
  { name: "Krakau", kind: Kind.HOUSING, lon: 19.94, lat: 50.06, demand: 2.0, tier: 0 },
  { name: "Breslau", kind: Kind.HOUSING, lon: 17.03, lat: 51.11, demand: 2.5, tier: 1 },
  { name: "Posen", kind: Kind.HOUSING, lon: 16.93, lat: 52.41, demand: 2.0, tier: 1 },
  { name: "Danzig", kind: Kind.HOUSING, lon: 18.5, lat: 54.38, demand: 2.5, tier: 1 },
  { name: "Częstochowa", kind: Kind.INDUSTRY, lon: 18.98, lat: 50.79, demand: 2.0, tier: 1, label: "left" },
  { name: "Stettin", kind: Kind.HOUSING, lon: 14.6, lat: 53.43, demand: 1.5, tier: 2, label: "right" },
  { name: "Lublin", kind: Kind.HOUSING, lon: 22.57, lat: 51.25, demand: 1.5, tier: 2 },
  { name: "Bydgoszcz-Toruń", kind: Kind.HOUSING, lon: 18.3, lat: 53.08, demand: 2.0, tier: 2 },
  // Orlen refinery.
  { name: "Płock", kind: Kind.INDUSTRY, lon: 19.7, lat: 52.55, demand: 2.5, tier: 2 },
  { name: "Białystok", kind: Kind.HOUSING, lon: 23.16, lat: 53.13, demand: 1.5, tier: 3 },
  { name: "Rzeszów", kind: Kind.HOUSING, lon: 22.0, lat: 50.04, demand: 1.5, tier: 3 },
  { name: "Olsztyn", kind: Kind.HOUSING, lon: 20.48, lat: 53.78, demand: 1.5, tier: 3 },
  // KGHM copper (Legnica, Lubin, Głogów).
  { name: "Legnica", kind: Kind.INDUSTRY, lon: 16.16, lat: 51.21, demand: 2.5, tier: 3, label: "left" },
],
  borders: [
  { name: "Import Deutschland", lon: 14.6, lat: 52.3, label: "right" },
  { name: "Import Tschechien", lon: 18.63, lat: 49.75, label: "left" },
  { name: "Import Litauen", lon: 23.3, lat: 54.15, label: "left" },
  // SwePol cable, lands near Słupsk.
  { name: "Import Schweden", lon: 16.85, lat: 54.55, label: "right" },
],
  startLines: [
  ["Bełchatów", "Lodz", LineSize.BIG],
  ["Kozienice", "Warschau", LineSize.BIG],
  ["Opole", "Schlesien", LineSize.BIG],
  ["Turów", "Schlesien", LineSize.BIG],
  ["Połaniec", "Krakau", LineSize.BIG],
],
  regions: { northFromLat: 53.0, southBelowLat: 51.0 },
  climate: { northLat: 54.8, southLat: 49.0, windSouth: 0.5, windNorth: 1.05, sunSouth: 1.0, sunNorth: 0.72 },
  // Play-test 4: "Startbauwerke abhängig von Land". Same number of pieces, another mix.
  // Coal country: one Kohlekraftwerk more, one Windpark less.
  // Roadmap r9 (measured with test/bot_smart.ts, see test/roadmap_r9.test.ts):
  // the CO₂ budget ran out in every game (bot 39 against 63 in Germany): a
  // bigger base budget (the Kohleausstieg rule still takes 30 % off), a Speicher
  // instead of a small line, and the towns need about 15 % less.
  // Play-test 5 balance: after the shorter Dunkelflaute Poland was at the
  // edge (69 against 80.5); CO₂ budget 2200 -> 2500. Harder start: five old
  // coal plants with a base load burn through 2500 (bot 45 against 57.5,
  // half the games lost on CO₂); 3000.
  // Rebalance 2026-12-21 (test/bot_human.ts, 96 games per play style): nobody got
  // past 93 points, as five old coal plants keep the green share near 70 % and
  // one a day can go. A bigger CO₂ budget, full green points from
  // 70 %, and from 75 % with the bigger lines (58 % came to 95+).
  balance: { co2NewRules: 1.4, greenFull: 0.75, lullCold: 1.3, newRulesInventory: { battery: -1, line_small: -1 }, startInventory: { coal: 1, wind: -1, line_small: -1, battery: 1 }, co2Budget: 3000 },
};

// English names for the German zone, region and place names on the map.
addPlaceNames({
  "Karpaten": "Carpathians",
  "Tatra": "Tatras",
  "Sudeten": "Sudetes",
  "Ostsee offshore": "Baltic offshore",
  "Küste Pommern": "Pomeranian coast",
  "Großpolen": "Greater Poland",
  "Warschau": "Warsaw",
  "Schlesien": "Silesia",
  "Lodz": "Łódź",
  "Krakau": "Kraków",
  "Breslau": "Wrocław",
  "Posen": "Poznań",
  "Stettin": "Szczecin",
  "Danzig": "Gdańsk",
});
