// Dänemark: Jütland and the islands, wind everywhere. The rule: over water
// only HGÜ (rules.ts lineNeedsBig), so the islands start with more big lines.
import { Kind, LineSize } from "../config";
import { L, addPlaceNames } from "../../i18n";
import type { Country } from "./types";

export const DK: Country = {
  id: "dk",
  name: L("Dänemark", "Denmark"),
  rule: "seacable",
  ruleTitle: L("Seekabel", "Subsea cable"),
  blurb: L(
    "Inseln und viel Wind: über Wasser gehen nur HGÜ-Trassen, offshore weht es am stärksten.",
    "Islands and lots of wind: only HVDC lines cross water, and offshore the wind is strongest.",
  ),
  // Skagen at the top (y 110), Lolland-Falster at the bottom (y ~684).
  proj: { lon0: 8.0, lat0: 57.75, k: 180.0, cosLat: 0.56, originX: 398, originY: 110 },
  // Jütland, clockwise from the west coast at the German border. Vendsyssel
  // north of the Limfjord counts as one piece with it; Als is part of it.
  outline: [
  [8.66, 54.91], [8.6, 55.12], [8.42, 55.42], [8.08, 55.56], [8.17, 55.85], [8.12, 56.1],
  [8.15, 56.45], [8.25, 56.75], [8.6, 57.1], [9.05, 57.16], [9.55, 57.42], [9.95, 57.6],
  [10.65, 57.75], [10.52, 57.58], [10.48, 57.45], [10.55, 57.22], [10.35, 56.98], [10.28, 56.75],
  [10.35, 56.55], [10.95, 56.45], [10.85, 56.28], [10.55, 56.2], [10.22, 56.15], [10.2, 55.9],
  [9.95, 55.72], [9.72, 55.56], [9.6, 55.45], [9.62, 55.2], [9.75, 55.05], [9.98, 55.0],
  [9.62, 54.88], [9.2, 54.84],
],
  // Fyn, Sjælland, Lolland-Falster (Bornholm is left out). The belts between
  // them stay water: at least ~15 px between the coasts.
  islands: [
    // Fyn
    [
  [9.85, 55.52], [10.2, 55.6], [10.62, 55.6], [10.75, 55.42], [10.85, 55.3], [10.75, 55.1],
  [10.6, 55.05], [10.25, 55.05], [9.98, 55.15], [9.82, 55.35],
],
    // Sjælland, clockwise from Røsnæs
    [
  [10.95, 55.72], [11.15, 55.82], [11.18, 55.97], [11.5, 55.93], [11.85, 55.97], [12.3, 56.12],
  [12.6, 56.05], [12.58, 55.85], [12.62, 55.68], [12.4, 55.55], [12.2, 55.45], [12.45, 55.3],
  [12.2, 55.15], [11.95, 55.05], [11.75, 55.03], [11.5, 55.1], [11.25, 55.2], [11.12, 55.32],
  [11.1, 55.5], [11.05, 55.65],
],
    // Lolland-Falster
    [
  [10.98, 54.85], [11.3, 54.88], [11.6, 54.88], [11.85, 54.92], [12.05, 54.95], [12.18, 54.85],
  [12.05, 54.68], [11.95, 54.56], [11.7, 54.65], [11.4, 54.64], [11.05, 54.72],
],
  ],
  // The land is drawn over the seas, so their land side may cut through it;
  // the other side follows the Swedish and German coasts.
  seas: [
    // North Sea and Skagerrak
    [
  [4.5, 54.3], [8.85, 54.3], [8.62, 54.9], [8.7, 55.1], [8.5, 55.45], [8.2, 55.58],
  [8.25, 56.1], [8.3, 56.75], [8.65, 57.05], [9.1, 57.1], [9.55, 57.35], [9.95, 57.55],
  [10.6, 57.7], [10.75, 57.85], [11.2, 58.4], [11.0, 59.2], [4.5, 59.2],
],
    // Kattegat
    [
  [10.75, 57.85], [11.2, 58.4], [11.7, 58.0], [12.0, 57.6], [12.4, 57.0], [12.85, 56.6],
  [12.75, 56.3], [12.68, 56.08], [12.55, 55.9], [11.8, 55.85], [11.0, 55.65], [10.4, 55.48],
  [9.8, 55.45], [9.85, 55.72], [10.1, 56.0], [10.15, 56.3], [10.2, 56.7], [10.3, 57.1],
  [10.4, 57.5],
],
    // Belts, Øresund and the Baltic
    [
  [9.65, 55.6], [10.4, 55.5], [11.0, 55.65], [11.8, 55.85], [12.55, 55.9], [12.68, 56.08],
  [12.9, 55.85], [13.0, 55.6], [12.85, 55.4], [13.15, 55.37], [13.8, 55.43], [14.4, 55.6],
  [15.5, 55.6], [15.5, 54.0], [14.2, 54.1], [13.7, 54.3], [13.4, 54.68], [12.9, 54.45],
  [12.5, 54.47], [12.1, 54.2], [11.6, 54.1], [11.1, 54.2], [11.2, 54.5], [10.85, 54.4],
  [10.2, 54.4], [9.95, 54.75], [9.6, 54.82], [9.55, 55.2], [9.55, 55.5],
],
  ],
  rivers: [
  // Gudenå: Silkeborg lakes to Randers Fjord
  [[9.55, 55.95], [9.6, 56.1], [9.75, 56.2], [9.95, 56.35], [10.05, 56.47], [10.3, 56.55]],
],
  // Denmark is flat: no mountains.
  mountains: [],
  zones: [
    // First offshore zone: the rule test builds a park here (clearly at sea,
    // ~40 px off the coast at Blåvands Huk).
    // Play-test 4 balance: the weaker Dunkelflaute helped Denmark most; its
    // offshore zones a bit weaker (were 1.7 / 1.6). Play-test 5: the shorter
    // Dunkelflaute lifted Denmark again; West Jutland 1.35 -> 1.25.
    { name: "Horns Rev", kind: Kind.WIND, lon: 7.85, lat: 55.5, radius: 40.0, factor: 1.5, offshore: true },
    { name: "Kriegers Flak", kind: Kind.WIND, lon: 12.9, lat: 55.0, radius: 38.0, factor: 1.45, offshore: true },
    { name: "Westjütland", kind: Kind.WIND, lon: 8.35, lat: 56.03, radius: 55.0, factor: 1.25 },
    { name: "Thy", kind: Kind.WIND, lon: 8.75, lat: 56.95, radius: 38.0, factor: 1.3 },
    { name: "Lolland", kind: Kind.WIND, lon: 11.3, lat: 54.78, radius: 34.0, factor: 1.35 },
    // Weak sun: one small solar zone in the south of Jütland.
    { name: "Sønderjylland", kind: Kind.SOLAR, lon: 9.15, lat: 55.15, radius: 40.0, factor: 1.15 },
  ],
  /* Places. tier 0 = start, higher tiers appear later. demand in GW.
   * Regions instead of single towns, at least 46 px apart. Aalborg sits a bit
   * south-west of the city so it keeps its distance to Nordjyllandsværket. */
  places: [
  { name: "Nordjyllandsværket", kind: Kind.COAL, lon: 10.1, lat: 57.1, tier: 0, label: "right" },
  { name: "Asnæs", kind: Kind.COAL, lon: 11.12, lat: 55.67, tier: 0, label: "left" },
  { name: "København", kind: Kind.HOUSING, lon: 12.55, lat: 55.68, demand: 6.5, tier: 0 },
  { name: "Aarhus", kind: Kind.HOUSING, lon: 10.15, lat: 56.16, demand: 3.5, tier: 0 },
  { name: "Aalborg", kind: Kind.HOUSING, lon: 9.68, lat: 56.95, demand: 3.0, tier: 1, label: "left" },
  { name: "Odense", kind: Kind.HOUSING, lon: 10.39, lat: 55.4, demand: 3.0, tier: 1 },
  // Vejle, Fredericia, Kolding
  { name: "Trekantområdet", kind: Kind.INDUSTRY, lon: 9.55, lat: 55.6, demand: 4.5, tier: 1, label: "left" },
  { name: "Roskilde", kind: Kind.HOUSING, lon: 12.08, lat: 55.64, demand: 2.0, tier: 1 },
  // Harbour and offshore industry
  { name: "Esbjerg", kind: Kind.INDUSTRY, lon: 8.5, lat: 55.48, demand: 3.5, tier: 1, label: "right" },
  { name: "Herning", kind: Kind.INDUSTRY, lon: 8.97, lat: 56.14, demand: 2.5, tier: 2 },
  { name: "Sønderborg", kind: Kind.INDUSTRY, lon: 9.72, lat: 54.97, demand: 3.5, tier: 2 },
  { name: "Randers", kind: Kind.HOUSING, lon: 10.04, lat: 56.46, demand: 2.0, tier: 2 },
  { name: "Nordsjælland", kind: Kind.HOUSING, lon: 12.15, lat: 55.93, demand: 3.5, tier: 2 },
  { name: "Holstebro", kind: Kind.INDUSTRY, lon: 8.62, lat: 56.36, demand: 2.5, tier: 2 },
  { name: "Viborg", kind: Kind.HOUSING, lon: 9.4, lat: 56.45, demand: 2.0, tier: 3 },
  { name: "Frederikshavn", kind: Kind.HOUSING, lon: 10.3, lat: 57.42, demand: 2.0, tier: 3 },
  { name: "Næstved", kind: Kind.HOUSING, lon: 11.76, lat: 55.23, demand: 2.0, tier: 3 },
  { name: "Slagelse", kind: Kind.HOUSING, lon: 11.35, lat: 55.4, demand: 2.0, tier: 3 },
  { name: "Lolland-Falster", kind: Kind.HOUSING, lon: 11.85, lat: 54.77, demand: 2.0, tier: 3 },
],
  borders: [
  { name: "Import Deutschland", lon: 9.2, lat: 54.87, label: "left" },
  // The Skagerrak cables land on the north coast of Vendsyssel.
  { name: "Import Norwegen", lon: 9.75, lat: 57.45, label: "left" },
  // Øresund coast between Helsingør and København
  { name: "Import Schweden", lon: 12.6, lat: 56.0, label: "right" },
],
  // One per land part: no start line crosses water.
  startLines: [
  ["Nordjyllandsværket", "Aarhus", LineSize.BIG],
  ["Asnæs", "København", LineSize.BIG],
],
  regions: { northFromLat: 56.6, southBelowLat: 55.55 },
  climate: { northLat: 57.75, southLat: 54.56, windSouth: 0.85, windNorth: 1.0, sunSouth: 0.75, sunNorth: 0.65 },
  // The islands need HGÜ from the first day; exports take a little more.
  // Islands: 3 HGÜ more for the sea cables. Play-test 4: windy, one Windpark more, one Solarpark less.
  // Roadmap r9 (measured with test/bot_smart.ts, see test/roadmap_r9.test.ts):
  // the easiest country (bot 89 against 63 in Germany): the three border points
  // share what 2.5 would bring, and the bigger towns need +0.5 GW each.
  // Play-test 4 balance (bot 91.5 against 72 after the weaker Dunkelflaute):
  // exports like everyone else, and the later towns need +0.5 GW each (tier 2
  // and 3): the wind surplus was so big that weaker zones changed nothing.
  // Rebalance 2026-12-21: shutting coal down early lost two of three games and
  // never came near 100: the sea cables ran out and kept the price at its
  // limit. Two HVDC lines more, a price that falls faster, one gas plant less,
  // and full green points from 85 %.
  // Same day, bigger lines: from 93 %. With 85 % safe play came to 98 points, so
  // the third star left no room for a mistake.
  balance: { co2NewRules: 1.15, lullCold: 1.05, newRulesInventory: { gas: 1, battery: 1, line_big: 2 }, priceFallMore: 0.3, greenFull: 0.93, startInventory: { line_big: 3, wind: 1, solar: -1 }, sharedDayPoints: 2.5 },
};

// English names for the German zone, region and place names on the map.
addPlaceNames({
  "Westjütland": "West Jutland",
  "Sønderjylland": "South Jutland",
  "København": "Copenhagen",
  "Trekantområdet": "Triangle Region",
  "Nordsjælland": "North Zealand",
});
