// Italien: the boot with Sicily and Sardinia. Sun in the south, demand in the
// north: Mailand, Turin and the Po valley need the power, Apulia and Sicily
// have the sun and the wind. The Alps close the north, the Apennines run
// down the spine with passes (Bologna–Florenz, Rom–Pescara, Neapel–Bari).
import { Kind, LineSize } from "../config";
import { L, addPlaceNames } from "../../i18n";
import type { Country } from "./types";

export const IT: Country = {
  id: "it",
  name: L("Italien", "Italy"),
  rule: "heatwave",
  ruleTitle: L("Hitzewelle", "Heat wave"),
  blurb: L(
    "Sonne im Süden, Bedarf im Norden. An zwei heißen Tagen laufen nachmittags alle Klimaanlagen.",
    "Sun in the south, demand in the north. On two hot days every air conditioner runs in the afternoon.",
  ),
  // Italy is tall: the height (Alps to Capo Passero, 10.4°) fills the board.
  proj: { lon0: 6.6, lat0: 47.1, k: 56.0, cosLat: 0.743, originX: 386, originY: 105 },
  // Rough outline, clockwise from Ventimiglia: up the French border, along the
  // Alps, down the Adriatic, round the heel and the toe, up the Tyrrhenian coast.
  outline: [
  [7.53, 43.78], [7.68, 44.15], [6.9, 44.45], [7.05, 45.2], [6.8, 45.8], [7.9, 45.95],
  [8.4, 46.45], [8.75, 46.1], [9.0, 45.82], [9.3, 46.5], [10.45, 46.85], [12.2, 47.08],
  [12.6, 46.65], [13.7, 46.52], [13.9, 45.6], [13.15, 45.68], [12.3, 45.4], [12.55, 44.95],
  [12.3, 44.45], [13.6, 43.6], [14.2, 42.45], [15.1, 41.95], [16.2, 41.9], [15.95, 41.6],
  [16.9, 41.15], [17.95, 40.65], [18.5, 40.13], [18.37, 39.8], [17.25, 40.35], [16.6, 40.15],
  [17.15, 39.05], [16.55, 38.7], [16.05, 37.93], [15.62, 38.0], [15.7, 38.3], [16.15, 38.9],
  [15.65, 40.05], [14.35, 40.6], [13.6, 41.22], [12.6, 41.45], [12.25, 41.75], [11.65, 42.15],
  [11.1, 42.42], [10.5, 42.95], [10.3, 43.55], [9.85, 44.08], [8.95, 44.42], [8.15, 44.0],
],
  islands: [
    // Sicily
    [
  [12.45, 38.05], [12.73, 38.18], [13.35, 38.2], [14.0, 38.05], [14.75, 38.15], [15.55, 38.28],
  [15.3, 37.85], [15.15, 37.45], [15.3, 37.05], [15.1, 36.68], [14.25, 37.05], [13.1, 37.48],
  [12.45, 37.75],
],
    // Sardinia
    [
  [8.2, 41.0], [8.7, 40.92], [9.15, 41.25], [9.6, 40.9], [9.82, 40.5], [9.65, 39.9],
  [9.55, 39.15], [9.1, 39.2], [8.85, 38.88], [8.4, 39.05], [8.45, 39.75], [8.4, 40.4],
  [8.15, 40.6],
],
  ],
  seas: [
    // West of Corsica: Ligurian and Sardinian Sea down to Africa.
    [
  [3.5, 43.3], [6.0, 43.1], [7.0, 43.55], [7.55, 43.78], [8.2, 44.0], [9.4, 43.02],
  [9.3, 42.7], [8.75, 42.6], [8.6, 42.35], [8.6, 41.95], [8.8, 41.55], [9.15, 41.38],
  [9.3, 40.5], [9.3, 37.4], [8.6, 37.0], [7.8, 37.0], [3.5, 36.9],
],
    // East of Corsica: Tyrrhenian, Ionian and Adriatic Sea (Corsica, the
    // Balkans and Tunisia stay out; Italian land is drawn on top).
    [
  [8.2, 44.0], [8.9, 44.45], [10.0, 44.3], [12.2, 45.6], [13.1, 45.8], [13.75, 45.62],
  [13.55, 45.2], [13.95, 44.8], [14.5, 45.25], [15.2, 44.1], [16.45, 43.5], [18.1, 42.65],
  [19.4, 41.85], [19.45, 40.4], [20.2, 39.6], [20.8, 39.3], [21.1, 37.5], [21.5, 36.0],
  [11.2, 36.0], [11.1, 37.1], [10.2, 37.0], [9.85, 37.35], [9.3, 37.4], [9.3, 40.5],
  [9.15, 41.38], [9.3, 41.55], [9.5, 42.0], [9.55, 42.6], [9.4, 43.02],
],
  ],
  rivers: [
  // Po
  [[7.1, 44.7], [7.68, 45.0], [8.6, 45.1], [9.7, 45.05], [10.0, 45.13], [11.4, 44.95], [12.45, 44.95]],
  // Arno
  [[11.75, 43.8], [11.25, 43.75], [10.4, 43.68], [10.28, 43.68]],
  // Tiber
  [[12.05, 43.75], [12.4, 43.1], [12.45, 42.45], [12.47, 41.9], [12.25, 41.74]],
],
  mountains: [
    // The north border; open to the south at Lago Maggiore (Swiss import)
    // and at Gorizia (Slovenian import).
    { name: "Alpen", poly: [[6.3, 44.15], [7.2, 44.15], [7.25, 44.7], [7.35, 45.1], [7.7, 45.75],
      [8.15, 46.1], [8.4, 46.3], [8.75, 46.25], [9.0, 46.1], [9.3, 46.05], [10.0, 46.0],
      [10.6, 45.9], [11.2, 45.9], [12.0, 46.05], [12.6, 46.1], [13.2, 46.25], [13.6, 46.25],
      [14.2, 46.3], [14.2, 47.5], [6.3, 47.5]] },
    // Ligurian and Tuscan-Emilian Apennines; Genua stays on the coast west of it.
    { name: "Nördlicher Apennin", ellipse: [10.0, 44.4, 0.9, 0.2] },
    // Gap Bologna–Florenz west of here.
    { name: "Umbrisch-Märkischer Apennin", poly: [[11.6, 44.05], [12.1, 43.95], [12.9, 43.3], [13.35, 42.8],
      [13.1, 42.7], [12.6, 43.05], [11.85, 43.6], [11.45, 43.85]] },
    // Gap Rom–Pescara north of here (L'Aquila basin).
    { name: "Abruzzen", poly: [[13.9, 42.05], [14.35, 41.85], [14.8, 41.45], [14.6, 41.3], [14.05, 41.6], [13.6, 41.85]] },
    // Gap Neapel–Bari north of here; coast roads on both sides.
    { name: "Lukanischer Apennin", poly: [[15.05, 40.8], [15.65, 40.75], [16.15, 40.3], [16.2, 39.9],
      [15.95, 39.95], [15.55, 40.3], [15.1, 40.55]] },
    { name: "Sila", ellipse: [16.5, 39.3, 0.22, 0.22] },
    { name: "Ätna", ellipse: [15.0, 37.75, 0.15, 0.1] },
  ],
  // Play-test 4: no city sits inside a zone (test/it_layout.test.ts), so a
  // city, a wind area and a solar area do not pile up in one spot.
  zones: [
    { name: "Daunia", kind: Kind.WIND, lon: 15.35, lat: 41.4, radius: 40.0, factor: 1.5 },
    // Off Trapani and Marsala (where Italy's first floating wind farms are
    // planned), clear of Palermo. Italy's only sea zone: wind and storage at sea.
    { name: "Westsizilien offshore", kind: Kind.WIND, lon: 11.9, lat: 37.75, radius: 36.0, factor: 1.5, offshore: true },
    { name: "Sardinien Nord", kind: Kind.WIND, lon: 8.9, lat: 40.65, radius: 30.0, factor: 1.3 },
    // The Tavoliere north of Foggia, clear of Bari.
    { name: "Apulien", kind: Kind.SOLAR, lon: 15.5, lat: 41.7, radius: 42.0, factor: 1.5 },
    // Down the heel towards Lecce, clear of Tarent. The heel is narrow, so the
    // field is small: at radius 30 two thirds of it lay in the sea (a player,
    // 2026-12-21). Now more of it can be built on than before.
    { name: "Salento", kind: Kind.SOLAR, lon: 17.95, lat: 40.35, radius: 22.0, factor: 1.5 },
    // Inland Sicily (around Enna), between Palermo and Catania; off the south
    // coast it was 43 % sea. Smaller, with as much land as before.
    { name: "Sizilien", kind: Kind.SOLAR, lon: 14.05, lat: 37.6, radius: 30.0, factor: 1.55 },
    // The Campidano towards Oristano, clear of Cagliari.
    { name: "Sardinien Süd", kind: Kind.SOLAR, lon: 8.8, lat: 39.97, radius: 28.0, factor: 1.35 },
  ],
  /* Places. tier 0 = start, higher tiers appear later. demand in GW.
   * Coal and demand in the north and around Rom; the south comes later.
   * Positions nudged a little where real cities sit closer than 46 px. */
  places: [
  { name: "Fusina (Venedig)", kind: Kind.COAL, lon: 12.25, lat: 45.43, tier: 0, label: "right" },
  { name: "Civitavecchia", kind: Kind.COAL, lon: 11.68, lat: 42.33, tier: 0, label: "left" },
  { name: "Mailand", kind: Kind.INDUSTRY, lon: 9.19, lat: 45.46, demand: 4.5, tier: 0 },
  { name: "Rom", kind: Kind.HOUSING, lon: 12.65, lat: 41.87, demand: 4.0, tier: 0, label: "right" },
  { name: "Turin", kind: Kind.INDUSTRY, lon: 7.68, lat: 45.07, demand: 2.5, tier: 1 },
  { name: "Bologna", kind: Kind.INDUSTRY, lon: 11.4, lat: 44.53, demand: 2.5, tier: 1, label: "right" },
  { name: "Florenz", kind: Kind.HOUSING, lon: 11.15, lat: 43.7, demand: 2.0, tier: 1, label: "left" },
  { name: "Neapel", kind: Kind.HOUSING, lon: 14.3, lat: 40.88, demand: 3.0, tier: 1, label: "left" },
  { name: "Genua", kind: Kind.HOUSING, lon: 8.93, lat: 44.45, demand: 2.0, tier: 2, label: "left" },
  { name: "Verona", kind: Kind.HOUSING, lon: 10.99, lat: 45.44, demand: 2.0, tier: 2 },
  { name: "Bari", kind: Kind.HOUSING, lon: 16.58, lat: 41.15, demand: 2.0, tier: 2, label: "left" },
  { name: "Tarent", kind: Kind.INDUSTRY, lon: 17.2, lat: 40.45, demand: 3.5, tier: 2, label: "right" },
  { name: "Palermo", kind: Kind.HOUSING, lon: 13.35, lat: 38.08, demand: 2.0, tier: 2 },
  { name: "Ancona", kind: Kind.HOUSING, lon: 13.4, lat: 43.55, demand: 1.5, tier: 3, label: "right" },
  { name: "Pescara", kind: Kind.HOUSING, lon: 14.1, lat: 42.4, demand: 1.5, tier: 3, label: "right" },
  { name: "Catania", kind: Kind.HOUSING, lon: 15.0, lat: 37.48, demand: 2.0, tier: 3, label: "left" },
  { name: "Reggio Calabria", kind: Kind.HOUSING, lon: 15.78, lat: 38.15, demand: 1.5, tier: 3, label: "right" },
  { name: "Cagliari", kind: Kind.HOUSING, lon: 9.05, lat: 39.3, demand: 1.5, tier: 3 },
],
  borders: [
  { name: "Import Frankreich", lon: 7.6, lat: 43.85, label: "left" },
  { name: "Import Schweiz", lon: 8.45, lat: 46.05, label: "left" },
  { name: "Import Slowenien", lon: 13.62, lat: 45.92, label: "right" },
],
  startLines: [
  ["Fusina (Venedig)", "Mailand", LineSize.BIG],
  ["Civitavecchia", "Rom", LineSize.BIG],
],
  regions: { northFromLat: 44.3, southBelowLat: 41.5 },
  climate: { northLat: 47.0, southLat: 36.7, windSouth: 0.8, windNorth: 0.5, sunSouth: 1.3, sunNorth: 0.9 },
  // Play-test 4: "Startbauwerke abhängig von Land". Same number of pieces, another mix.
  // Sun country: one Solarpark more, one Windpark less.
  // Roadmap r9 (measured with test/bot_smart.ts, see test/roadmap_r9.test.ts):
  // the long country lost most games (bot 42 against 63 in Germany): a gas
  // plant instead of a small line, a bigger CO₂ budget, and the towns need 10 % less.
  // Rebalance 2026-12-21: full green points from 93 % (57 % of the games that
  // hunt for 100 came to 95+, the target is 30-40 %); with the
  // bigger lines from 95 % (again 58 %; from 96 % on nobody reached 100).
  balance: { co2NewRules: 0.7, lullCold: 1.5, greenFull: 0.95, newRulesInventory: { battery: -1, gas: -1 }, startInventory: { wind: -1, solar: 1, line_small: -1, gas: 1 }, co2Budget: 1800 },
};

// English names for the German zone, region and place names on the map.
addPlaceNames({
  "Alpen": "Alps",
  "Nördlicher Apennin": "Northern Apennines",
  "Umbrisch-Märkischer Apennin": "Umbria-Marche Apennines",
  "Abruzzen": "Abruzzo",
  "Lukanischer Apennin": "Lucanian Apennines",
  "Ätna": "Etna",
  "Westsizilien offshore": "West Sicily offshore",
  "Sardinien Nord": "North Sardinia",
  "Apulien": "Apulia",
  "Sizilien": "Sicily",
  "Sardinien Süd": "South Sardinia",
  "Fusina (Venedig)": "Fusina (Venice)",
  "Mailand": "Milan",
  "Rom": "Rome",
  "Florenz": "Florence",
  "Neapel": "Naples",
  "Genua": "Genoa",
  "Tarent": "Taranto",
});
