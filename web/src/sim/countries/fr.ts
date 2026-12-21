// Frankreich: mainland only (no Corsica). Three nuclear plants at the start,
// the Rhône valley as the route from Lyon to the south, wind in the north and
// sun in the south.
import { Kind, LineSize } from "../config";
import { L, addPlaceNames } from "../../i18n";
import type { Country } from "./types";

export const FR: Country = {
  id: "fr",
  name: L("Frankreich", "France"),
  rule: "nuclear",
  ruleTitle: L("Atomkraft", "Nuclear power"),
  blurb: L(
    "Atomstrom ist sauber, aber träge: Die AKW fahren nur langsam herunter, und jedes hat einen Revisionstag.",
    "Nuclear power is clean but sluggish: the plants ramp down only slowly, and each has a maintenance day.",
  ),
  proj: { lon0: -4.8, lat0: 51.1, k: 66.0, cosLat: 0.686, originX: 339, originY: 108 },
  // Rough outline, clockwise from the Belgian coast at Dunkerque.
  outline: [
  [2.55, 51.09], [3.2, 50.75], [4.2, 50.3], [5.8, 49.55], [7.1, 49.12],
  [8.2, 48.97], [7.8, 48.5], [7.6, 47.6], [6.9, 47.4], [6.1, 46.55], [6.0, 46.15],
  [6.8, 46.35], [7.0, 45.9], [7.1, 45.25], [6.75, 44.95], [7.05, 44.45], [7.5, 43.8],
  [7.0, 43.55], [6.6, 43.15], [5.9, 43.08], [5.3, 43.3], [4.6, 43.4], [3.5, 43.27],
  [3.05, 42.9], [3.15, 42.43], [1.7, 42.5], [0.7, 42.85], [-0.5, 42.8], [-1.78, 43.35],
  [-1.25, 44.3], [-1.15, 45.6], [-2.2, 46.9], [-2.5, 47.3], [-4.35, 47.8], [-4.75, 48.35],
  [-4.2, 48.7], [-3.0, 48.8], [-2.0, 48.65], [-1.55, 48.65], [-1.85, 49.7], [-1.15, 49.35],
  [0.15, 49.45], [1.4, 50.1], [1.6, 50.8], [1.9, 50.97],
],
  seas: [
    // Ärmelkanal and the southern North Sea
    [
  [-6.5, 51.9], [3.6, 51.9], [3.0, 51.3], [2.55, 51.09], [1.9, 50.97], [1.6, 50.8],
  [1.4, 50.1], [0.15, 49.45], [-1.15, 49.35], [-1.85, 49.7], [-1.55, 48.65], [-2.0, 48.65],
  [-3.0, 48.8], [-4.2, 48.7], [-6.5, 48.7],
],
    // Atlantic and the Bay of Biscay
    [
  [-6.5, 48.7], [-4.2, 48.7], [-4.75, 48.35], [-4.35, 47.8], [-2.5, 47.3], [-2.2, 46.9],
  [-1.15, 45.6], [-1.25, 44.3], [-1.78, 43.35], [-3.0, 43.45], [-6.5, 43.55],
],
    // Mediterranean
    [
  [3.15, 42.43], [3.05, 42.9], [3.5, 43.27], [4.6, 43.4], [5.3, 43.3], [5.9, 43.08],
  [6.6, 43.15], [7.0, 43.55], [7.5, 43.8], [8.5, 43.95], [9.8, 43.5], [9.8, 41.3],
  [3.0, 41.3], [3.25, 42.0],
],
  ],
  rivers: [
  // Seine
  [[4.7, 47.8], [4.1, 48.3], [3.4, 48.4], [2.6, 48.55], [2.35, 48.85], [2.0, 49.0], [1.4, 49.15], [1.1, 49.4], [0.5, 49.45], [0.15, 49.45]],
  // Loire
  [[4.2, 44.85], [4.1, 45.5], [4.0, 46.4], [3.1, 47.0], [2.9, 47.4], [2.4, 47.65], [1.9, 47.9], [1.3, 47.6], [0.7, 47.4], [0.1, 47.25], [-0.55, 47.45], [-1.55, 47.2], [-2.2, 47.27]],
  // Saône and Rhône
  [[5.9, 47.95], [5.2, 47.25], [4.85, 46.78], [4.83, 46.3], [4.85, 45.75], [4.85, 45.1], [4.75, 44.5], [4.8, 43.95], [4.63, 43.68], [4.6, 43.4]],
  [[6.15, 46.2], [5.8, 45.95], [5.4, 45.8], [4.85, 45.75]],
  // Garonne and Gironde
  [[0.7, 42.85], [1.0, 43.1], [1.44, 43.6], [0.95, 44.05], [0.3, 44.4], [-0.55, 44.85], [-1.0, 45.3], [-1.15, 45.6]],
  // Rhine (the border to Germany)
  [[7.6, 47.6], [7.55, 48.1], [7.8, 48.6], [8.2, 48.97]],
],
  /* The Rhône valley (Lyon, Valence, Avignon, Marseille) stays free between
   * the Massif Central and the Alps, and there are routes around the Massif
   * Central on both sides. */
  mountains: [
    { name: "Alpen", poly: [[6.35, 46.25], [7.0, 46.1], [7.1, 45.3], [6.8, 44.9], [7.1, 44.3], [7.3, 43.95],
      [6.8, 43.85], [6.3, 44.05], [5.9, 44.4], [5.75, 44.8], [5.95, 45.05], [6.0, 45.45], [6.05, 45.75]] },
    { name: "Pyrenäen", poly: [[-1.45, 43.0], [-0.5, 43.05], [0.5, 42.95], [1.5, 42.8], [2.4, 42.65],
      [2.7, 42.5], [2.4, 42.3], [1.0, 42.4], [-0.5, 42.6], [-1.5, 42.8]] },
    { name: "Massif Central", ellipse: [2.9, 44.95, 1.1, 0.6] },
    { name: "Jura", poly: [[5.75, 46.35], [6.1, 46.45], [6.6, 46.85], [7.2, 47.3], [6.9, 47.42],
      [6.4, 47.2], [5.85, 46.8], [5.6, 46.55]] },
    { name: "Vogesen", ellipse: [6.95, 48.05, 0.22, 0.45] },
  ],
  zones: [
    { name: "Ärmelkanal offshore", kind: Kind.WIND, lon: 0.4, lat: 50.26, radius: 44.0, factor: 1.65, offshore: true },
    { name: "Bretagne offshore", kind: Kind.WIND, lon: -3.3, lat: 49.2, radius: 40.0, factor: 1.5, offshore: true },
    { name: "Picardie", kind: Kind.WIND, lon: 2.3, lat: 49.85, radius: 46.0, factor: 1.3 },
    // The Tramontane blows down between the Pyrenees and the Massif Central.
    { name: "Languedoc", kind: Kind.WIND, lon: 3.2, lat: 43.2, radius: 22.0, factor: 1.45 },
    { name: "Provence", kind: Kind.SOLAR, lon: 5.85, lat: 43.95, radius: 38.0, factor: 1.55 },
    { name: "Okzitanien", kind: Kind.SOLAR, lon: 2.28, lat: 43.45, radius: 30.0, factor: 1.5 },
  ],
  /* Places. tier 0 = start, higher tiers appear later. demand in GW.
   * Regions instead of single cities, at least ~48 px apart. Dunkerque's
   * steel is part of Lille/Nord: on this scale it would sit on Gravelines. */
  places: [
  { name: "Gravelines", kind: Kind.NUCLEAR, lon: 2.15, lat: 50.95, tier: 0, label: "left" },
  { name: "Chinon", kind: Kind.NUCLEAR, lon: 0.17, lat: 47.23, tier: 0, label: "left" },
  { name: "Tricastin", kind: Kind.NUCLEAR, lon: 4.73, lat: 44.33, tier: 0, label: "left" },
  { name: "Paris", kind: Kind.HOUSING, lon: 2.35, lat: 48.86, demand: 5.0, tier: 0 },
  { name: "Lille/Nord", kind: Kind.INDUSTRY, lon: 3.1, lat: 50.62, demand: 4.5, tier: 0, label: "right" },
  { name: "Lyon", kind: Kind.HOUSING, lon: 4.85, lat: 45.76, demand: 3.5, tier: 0, label: "left" },
  // Airbus.
  // Play-test 5 balance: France lost on days 4-5 and the shorter Dunkelflaute
  // did not help it (bot 63 against 80.5). Toulouse 3.0 -> 2.5 GW.
  { name: "Toulouse", kind: Kind.INDUSTRY, lon: 1.44, lat: 43.6, demand: 2.5, tier: 1 },
  { name: "Marseille", kind: Kind.HOUSING, lon: 5.37, lat: 43.3, demand: 3.0, tier: 1 },
  { name: "Bordeaux", kind: Kind.HOUSING, lon: -0.58, lat: 44.84, demand: 2.0, tier: 1 },
  { name: "Strasbourg", kind: Kind.INDUSTRY, lon: 7.7, lat: 48.58, demand: 3.0, tier: 1, label: "left" },
  { name: "Nantes", kind: Kind.HOUSING, lon: -1.55, lat: 47.22, demand: 2.0, tier: 1 },
  // Le Havre and Rouen: port, refineries, chemistry.
  { name: "Seine-Mündung", kind: Kind.INDUSTRY, lon: 0.6, lat: 49.45, demand: 3.0, tier: 2 },
  { name: "Grenoble", kind: Kind.INDUSTRY, lon: 5.72, lat: 45.19, demand: 2.5, tier: 2, label: "left" },
  { name: "Nizza", kind: Kind.HOUSING, lon: 7.26, lat: 43.7, demand: 2.0, tier: 2, label: "left" },
  { name: "Montpellier", kind: Kind.HOUSING, lon: 3.88, lat: 43.61, demand: 1.5, tier: 2 },
  { name: "Rennes", kind: Kind.HOUSING, lon: -1.68, lat: 48.11, demand: 1.5, tier: 3 },
  // Michelin.
  { name: "Clermont-Ferrand", kind: Kind.INDUSTRY, lon: 3.08, lat: 45.78, demand: 2.0, tier: 3 },
  { name: "Dijon", kind: Kind.HOUSING, lon: 5.04, lat: 47.32, demand: 1.5, tier: 3 },
  { name: "Orléans", kind: Kind.HOUSING, lon: 1.9, lat: 47.9, demand: 1.5, tier: 3 },
],
  borders: [
  { name: "Import Belgien", lon: 4.3, lat: 50.22, label: "right" },
  { name: "Import Schweiz", lon: 6.0, lat: 46.2, label: "left" },
  { name: "Import Spanien", lon: -1.7, lat: 43.3, label: "right" },
],
  startLines: [
  ["Gravelines", "Lille/Nord", LineSize.BIG],
  ["Chinon", "Paris", LineSize.BIG],
  ["Tricastin", "Lyon", LineSize.BIG],
],
  regions: { northFromLat: 48.0, southBelowLat: 45.5 },
  climate: { northLat: 51.0, southLat: 42.5, windSouth: 0.55, windNorth: 1.0, sunSouth: 1.2, sunNorth: 0.75 },
  // Play-test 4: "Startbauwerke abhängig von Land". Same number of pieces, another mix.
  // Nuclear instead of coal: no Kohlekraftwerk.
  // Roadmap r9 (measured with test/bot_smart.ts, see test/roadmap_r9.test.ts):
  // the AKWs cannot ramp up for the Dunkelflaute, every game was lost on day 5.
  // A gas plant instead of the coal plant and a Speicher instead of a small line.
  // Rebalance 2026-12-21: without coal nearly every game scored 97+; full green
  // points only from 96 %. (Losses at Nice and Grenoble were Sim._freeSpot.)
  // Bigger lines: still 95 % at 95+, whatever the lull; one wind farm less,
  // and 95 %, so that 100 points stay within reach.
  balance: { lullCold: 1.05, greenFull: 0.95, newRulesInventory: { gas: 1, wind: -1 }, startInventory: { coal: -1, gas: 1, hub: -1, battery: 1 } },
};

// English names for the German zone, region and place names on the map.
addPlaceNames({
  "Alpen": "Alps",
  "Pyrenäen": "Pyrenees",
  "Vogesen": "Vosges",
  "Ärmelkanal offshore": "Channel offshore",
  "Bretagne offshore": "Brittany offshore",
  "Picardie": "Picardy",
  "Okzitanien": "Occitania",
  "Seine-Mündung": "Seine estuary",
  "Nizza": "Nice",
});
