// Großbritannien: the island of Great Britain only (no Ireland, no Shetland,
// no Orkney). A tall map: lots of offshore wind in the North Sea, wind in
// Scotland, a little sun on the south coast, and coal in the Midlands and
// Yorkshire. Ireland and the continent stay foreign land (no sea there).
import { Kind, LineSize } from "../config";
import { L, addPlaceNames } from "../../i18n";
import type { Country } from "./types";

export const GB: Country = {
  id: "gb",
  name: L("Großbritannien", "Great Britain"),
  rule: "teatime",
  ruleTitle: L("Tea Time", "Tea Time"),
  blurb: L(
    "Um 17 Uhr kocht das ganze Land Tee: Wohngebiete brauchen eine halbe Stunde lang 40 % mehr Strom.",
    "At 5 pm the whole country makes tea: residential areas need 40 % more power for half an hour.",
  ),
  proj: { lon0: -2.2, lat0: 58.7, k: 67.0, cosLat: 0.584, originX: 634, originY: 103.2 },
  // Rough outline, clockwise from Duncansby Head (John o' Groats).
  outline: [
  [-3.05, 58.64], [-3.95, 57.9], [-4.2, 57.5], [-2.0, 57.7], [-2.05, 57.15], [-2.6, 56.27],
  [-3.5, 56.05], [-2.5, 55.98], [-1.55, 55.3], [-1.15, 54.62], [-0.08, 54.1], [0.12, 53.6],
  [0.3, 52.85], [1.3, 52.95], [1.75, 52.55], [1.25, 51.8], [0.6, 51.52], [1.45, 51.38],
  [1.35, 51.12], [0.25, 50.74], [-1.95, 50.6], [-3.4, 50.62], [-3.65, 50.22], [-4.2, 50.33],
  [-5.2, 49.96], [-5.7, 50.07], [-4.5, 51.0], [-3.4, 51.2], [-2.7, 51.55], [-3.2, 51.42],
  [-4.25, 51.55], [-5.25, 51.75], [-4.1, 52.4], [-4.75, 52.8], [-4.6, 53.3], [-3.1, 53.35],
  [-3.05, 53.85], [-3.6, 54.5], [-3.1, 54.95], [-4.9, 54.65], [-4.65, 55.5], [-4.85, 55.92],
  [-6.2, 56.72], [-5.7, 57.3], [-5.0, 58.62],
],
  seas: [
    // North Sea and the Channel, up to the coasts of the continent
    [
  [-3.0, 61.0], [8.0, 61.0], [8.0, 53.6], [7.0, 53.45], [6.0, 53.45], [4.75, 52.95],
  [4.55, 52.4], [4.1, 52.0], [3.6, 51.45], [2.55, 51.09], [1.85, 50.95], [1.6, 50.7],
  [1.55, 50.2], [1.2, 49.95], [0.15, 49.45], [-1.25, 49.7], [-1.9, 49.65], [-1.6, 48.9],
  [-3.0, 48.9],
],
    // Atlantic and the Irish Sea, around Ireland (foreign land)
    [
  [-3.0, 48.9], [-12.0, 48.9], [-12.0, 51.3], [-10.5, 51.45], [-8.5, 51.6], [-7.0, 52.1],
  [-6.35, 52.2], [-6.0, 52.95], [-6.1, 53.35], [-6.25, 54.0], [-5.5, 54.35], [-5.7, 54.8],
  [-6.1, 55.2], [-7.4, 55.4], [-8.5, 55.2], [-10.1, 54.25], [-12.0, 54.25], [-12.0, 61.0],
  [-3.0, 61.0],
],
  ],
  rivers: [
  // Thames
  [[-2.0, 51.68], [-1.25, 51.75], [-0.97, 51.47], [-0.5, 51.45], [-0.12, 51.5], [0.6, 51.5]],
  // Severn
  [[-3.5, 52.55], [-3.15, 52.66], [-2.75, 52.71], [-2.22, 52.19], [-2.25, 51.86], [-2.7, 51.55]],
  // Trent and Humber
  [[-2.18, 53.0], [-1.63, 52.8], [-1.15, 52.95], [-0.8, 53.08], [-0.77, 53.4], [-0.6, 53.7], [0.12, 53.6]],
],
  /* The Central Belt (Glasgow–Edinburgh) and the east coast up to Aberdeen
   * stay free of the Highlands. The Pennines leave routes north–south on
   * both sides: between them and the Lake District in the west, along the
   * Vale of York in the east, and below them (Manchester–Yorkshire). */
  mountains: [
    { name: "Highlands", poly: [[-5.5, 56.45], [-4.65, 56.15], [-3.9, 56.35], [-3.3, 56.65], [-3.0, 56.9],
      [-2.95, 57.2], [-3.5, 57.4], [-4.1, 57.35], [-4.5, 57.55], [-4.3, 57.95], [-4.6, 58.35],
      [-4.9, 58.4], [-5.15, 57.9], [-5.45, 57.3], [-5.75, 56.8]] },
    { name: "Pennines", ellipse: [-2.2, 54.3, 0.22, 0.7] },
    { name: "Lake District", ellipse: [-3.15, 54.5, 0.28, 0.18] },
    { name: "Snowdonia", ellipse: [-3.9, 53.0, 0.3, 0.17] },
    { name: "Kambrische Berge", ellipse: [-3.65, 52.3, 0.35, 0.35] },
  ],
  zones: [
    // Dogger Bank: the biggest offshore wind zone of the game.
    // Play-test 4 ("GB is too easy at the start"): the offshore zones a bit
    // weaker (were 1.7 / 1.6 / 1.6).
    { name: "Dogger Bank offshore", kind: Kind.WIND, lon: 2.0, lat: 54.95, radius: 75.0, factor: 1.6, offshore: true },
    { name: "Hornsea / East Anglia offshore", kind: Kind.WIND, lon: 2.21, lat: 53.3, radius: 48.0, factor: 1.5, offshore: true },
    { name: "Moray Firth offshore", kind: Kind.WIND, lon: -3.0, lat: 58.2, radius: 36.0, factor: 1.5, offshore: true },
    { name: "Irische See offshore", kind: Kind.WIND, lon: -3.7, lat: 54.0, radius: 38.0, factor: 1.5, offshore: true },
    { name: "Southern Uplands", kind: Kind.WIND, lon: -3.55, lat: 55.13, radius: 45.0, factor: 1.4 },
    { name: "Caithness", kind: Kind.WIND, lon: -3.5, lat: 58.4, radius: 30.0, factor: 1.5 },
    { name: "Cornwall", kind: Kind.SOLAR, lon: -5.1, lat: 50.35, radius: 29.0, factor: 1.3 },
    { name: "Südküste", kind: Kind.SOLAR, lon: -0.29, lat: 50.86, radius: 34.0, factor: 1.3 },
    { name: "East Anglia", kind: Kind.SOLAR, lon: 1.11, lat: 52.04, radius: 31.0, factor: 1.15 },
  ],
  /* Places. tier 0 = start, higher tiers appear later. demand in GW.
   * Regions instead of single cities, at least 46 px apart. England is
   * narrow on this tall map: Manchester and Liverpool are one place, and
   * Leeds and Sheffield have no room next to Drax and Ratcliffe. Lots of
   * housing for Tea Time. */
  places: [
  { name: "Drax", kind: Kind.COAL, lon: -0.95, lat: 53.72, tier: 0, label: "right" },
  { name: "Ratcliffe", kind: Kind.COAL, lon: -1.2, lat: 52.9, tier: 0, label: "right" },
  { name: "London", kind: Kind.HOUSING, lon: -0.12, lat: 51.5, demand: 6.0, tier: 0 },
  { name: "Birmingham", kind: Kind.INDUSTRY, lon: -2.1, lat: 52.42, demand: 3.5, tier: 0, label: "left" },
  { name: "Manchester/Liverpool", kind: Kind.HOUSING, lon: -2.5, lat: 53.45, demand: 4.0, tier: 0, label: "left" },
  { name: "Glasgow", kind: Kind.HOUSING, lon: -4.35, lat: 55.85, demand: 3.0, tier: 1, label: "left" },
  { name: "Bristol", kind: Kind.HOUSING, lon: -2.45, lat: 51.42, demand: 2.5, tier: 1 },
  { name: "Teesside", kind: Kind.INDUSTRY, lon: -1.25, lat: 54.52, demand: 4.0, tier: 1, label: "right" },
  // The Fawley refinery and the port.
  { name: "Southampton", kind: Kind.INDUSTRY, lon: -1.4, lat: 50.92, demand: 3.0, tier: 1 },
  { name: "Edinburgh", kind: Kind.HOUSING, lon: -3.1, lat: 55.9, demand: 2.5, tier: 2, label: "right" },
  { name: "Newcastle", kind: Kind.HOUSING, lon: -1.95, lat: 55.12, demand: 2.5, tier: 2, label: "left" },
  { name: "Cardiff", kind: Kind.HOUSING, lon: -3.65, lat: 51.63, demand: 2.5, tier: 2, label: "left" },
  // Labs and data centres: constant demand like industry.
  { name: "Cambridge", kind: Kind.INDUSTRY, lon: 0.12, lat: 52.22, demand: 2.0, tier: 2, label: "right" },
  // Oil and gas service industry.
  { name: "Aberdeen", kind: Kind.INDUSTRY, lon: -2.25, lat: 57.15, demand: 2.0, tier: 3, label: "left" },
  { name: "Norwich", kind: Kind.HOUSING, lon: 1.3, lat: 52.63, demand: 1.5, tier: 3 },
  { name: "Plymouth", kind: Kind.HOUSING, lon: -4.14, lat: 50.42, demand: 1.5, tier: 3 },
],
  borders: [
  { name: "Interconnector Frankreich", lon: 1.3, lat: 50.95, label: "below" },
  { name: "Interconnector Niederlande", lon: 1.0, lat: 51.55, label: "right" },
  { name: "Interconnector Norwegen", lon: -1.0, lat: 55.45, label: "right" },
],
  startLines: [
  ["Drax", "Manchester/Liverpool", LineSize.BIG],
  ["Ratcliffe", "Birmingham", LineSize.BIG],
  // From London's end, so the line runs west of Cambridge, not through it.
  ["London", "Ratcliffe", LineSize.BIG],
],
  regions: { northFromLat: 55.0, southBelowLat: 52.0 },
  climate: { northLat: 58.6, southLat: 50.0, windSouth: 0.8, windNorth: 1.05, sunSouth: 0.85, sunNorth: 0.6 },
  // Play-test 4: "Startbauwerke abhängig von Land". Same number of pieces, another mix.
  // Offshore wind: one Windpark more, one Solarpark less.
  // Roadmap r9 (measured with test/bot_smart.ts, see test/roadmap_r9.test.ts):
  // a little above the others: the three interconnectors share what 2.5 would bring.
  // Rebalance 2026-12-21: a middle level; a harder lull and full green points
  // from 93 % (48 % of the games that hunt for 100 came to 95+); 95 % with the
  // bigger lines (from 97 % on nobody reached 100).
  balance: { lullCold: 1.2, greenFull: 0.95, newRulesInventory: { gas: 2 }, startInventory: { wind: 1, solar: -1 }, sharedDayPoints: 2.5 },
};

// English names for the German zone, region and place names on the map.
addPlaceNames({
  "Kambrische Berge": "Cambrian Mountains",
  "Irische See offshore": "Irish Sea offshore",
  "Südküste": "South Coast",
  "Interconnector Frankreich": "Interconnector France",
  "Interconnector Niederlande": "Interconnector Netherlands",
  "Interconnector Norwegen": "Interconnector Norway",
});
