// Germany: the original map (moved here unchanged from geo.ts).
import { Kind, LineSize } from "../config";
import { L, addPlaceNames } from "../../i18n";
import type { Country } from "./types";

export const DE: Country = {
  id: "de",
  name: L("Deutschland", "Germany"),
  rule: "none",
  ruleTitle: L("Das Grundspiel", "The basic game"),
  blurb: L(
    "Wind im Norden, Sonne im Süden, Kohle im Westen und Osten. Der Klassiker.",
    "Wind in the north, sun in the south, coal in the west and east. The classic.",
  ),
  proj: { lon0: 5.2, lat0: 55.55, k: 80.0, cosLat: 0.63, originX: 392, originY: 40 },
  // Rough outline, clockwise from the Ems estuary.
  outline: [
  [7.2, 53.25], [6.95, 53.5], [7.5, 53.72], [8.05, 53.6], [8.55, 53.88], [8.95, 54.05],
  [8.62, 54.45], [8.7, 54.9], [9.45, 54.82], [10.0, 54.6], [10.85, 54.42], [10.9, 53.98],
  [11.5, 54.05], [12.1, 54.2], [13.0, 54.45], [13.45, 54.65], [14.2, 53.95], [14.4, 53.3],
  [14.6, 52.6], [14.7, 52.0], [15.0, 51.3], [14.8, 50.85], [14.3, 50.9], [13.9, 50.75],
  [12.95, 50.4], [12.2, 50.3], [12.5, 49.8], [12.9, 49.35], [13.8, 48.8], [13.0, 48.3],
  [13.0, 47.5], [12.2, 47.7], [11.0, 47.4], [10.2, 47.3], [9.6, 47.55], [8.6, 47.7],
  [7.6, 47.6], [7.55, 48.1], [8.2, 48.95], [7.0, 49.15], [6.4, 49.5], [6.1, 50.1],
  [6.3, 50.5], [6.0, 50.75], [6.1, 51.2], [5.95, 51.8], [6.8, 52.1], [7.05, 52.6],
],
  seas: [
    // North Sea
    [
  [3.5, 56.2], [8.25, 56.2], [8.3, 54.9], [8.55, 54.5], [8.75, 53.95], [8.2, 53.45],
  [7.2, 53.2], [6.2, 53.3], [3.5, 53.3],
],
    // Baltic
    [
  [10.6, 56.2], [16.5, 56.2], [16.5, 54.1], [14.25, 53.85], [13.3, 54.1], [12.0, 54.05],
  [11.0, 53.85], [10.7, 54.0], [10.15, 54.35], [9.95, 54.75], [10.7, 55.2], [10.4, 56.2],
],
  ],
  rivers: [
  [[7.6, 47.58], [7.55, 48.1], [8.2, 48.95], [8.45, 49.5], [8.27, 50.0], [7.6, 50.36], [7.0, 50.94], [6.75, 51.4], [6.15, 51.85], [5.6, 51.95]],
  [[14.25, 50.85], [13.74, 51.05], [12.65, 51.87], [11.85, 52.05], [11.65, 52.85], [10.95, 53.35], [10.0, 53.55], [9.0, 53.85], [8.7, 53.95]],
  [[8.5, 47.95], [9.4, 48.15], [10.0, 48.45], [11.4, 48.75], [12.1, 49.02], [13.0, 48.85], [13.45, 48.57], [14.2, 48.3]],
  [[8.27, 50.0], [8.9, 50.1], [9.9, 49.8], [10.6, 50.0], [11.4, 50.1]],
],
  mountains: [
    { name: "Alpen", poly: [[9.8, 47.7], [10.6, 47.66], [11.3, 47.66], [12.0, 47.8],
      [12.8, 47.8], [13.1, 47.55], [12.9, 47.2], [11.0, 47.1], [10.0, 47.1], [9.7, 47.45]] },
    { name: "Schwarzwald", ellipse: [8.15, 48.3, 0.22, 0.5] },
    { name: "Harz", ellipse: [10.65, 51.75, 0.42, 0.14] },
    { name: "Thüringer Wald", ellipse: [10.75, 50.65, 0.45, 0.12] },
    { name: "Erzgebirge", ellipse: [13.0, 50.62, 0.7, 0.11] },
    { name: "Bayerischer Wald", ellipse: [13.15, 49.05, 0.4, 0.2] },
  ],
  zones: [
    { name: "Nordsee offshore", kind: Kind.WIND, lon: 7.0, lat: 54.35, radius: 58.0, factor: 1.7, offshore: true },
    // Play-test 3: "Ostsee Offshore Gebiet etwas größer". A bit north so it
    // does not swallow Rügen.
    { name: "Ostsee offshore", kind: Kind.WIND, lon: 13.3, lat: 54.95, radius: 44.0, factor: 1.5, offshore: true },
    { name: "Küste Schleswig-Holstein", kind: Kind.WIND, lon: 9.3, lat: 54.25, radius: 50.0, factor: 1.35 },
    { name: "Küste Niedersachsen", kind: Kind.WIND, lon: 7.9, lat: 53.25, radius: 46.0, factor: 1.3 },
    { name: "Uckermark", kind: Kind.WIND, lon: 13.0, lat: 53.35, radius: 50.0, factor: 1.15 },
    { name: "Bayern Süd", kind: Kind.SOLAR, lon: 11.7, lat: 48.55, radius: 70.0, factor: 1.35 },
    // Play-test 2: the first zone covered Stuttgart, the second sat on the
    // Schwarzwald where nothing can be built. West of the Schwarzwald the
    // map ends at the Rhine, so the zone is the Rhine plain at Karlsruhe.
    { name: "Oberrhein", kind: Kind.SOLAR, lon: 8.3, lat: 49.0, radius: 30.0, factor: 1.3 },
    { name: "Brandenburg", kind: Kind.SOLAR, lon: 13.6, lat: 52.0, radius: 44.0, factor: 1.15 },
  ],
  /* Places. tier 0 = start, higher tiers appear later. demand in GW.
   * Regions instead of single cities (Rhein-Ruhr covers Köln, Essen, Duisburg, ...)
   * and at least ~48 px between places, so the map stays readable. */
  places: [
  { name: "Rheinisches Revier", kind: Kind.COAL, lon: 6.3, lat: 50.85, tier: 0, label: "left" },
  { name: "Lausitz", kind: Kind.COAL, lon: 14.35, lat: 51.62, tier: 0 },
  { name: "Rhein-Ruhr", kind: Kind.INDUSTRY, lon: 7.15, lat: 51.48, demand: 6.0, tier: 0, label: "right" },
  { name: "Berlin", kind: Kind.HOUSING, lon: 13.4, lat: 52.52, demand: 3.0, tier: 0, label: "left" },
  { name: "Hamburg", kind: Kind.HOUSING, lon: 10.0, lat: 53.55, demand: 3.0, tier: 1 },
  { name: "Hannover", kind: Kind.HOUSING, lon: 9.73, lat: 52.37, demand: 2.0, tier: 1 },
  // Play-test 2: the real south (Baden-Württemberg, Bayern) came only on day 6.
  { name: "Stuttgart", kind: Kind.INDUSTRY, lon: 9.18, lat: 48.78, demand: 3.0, tier: 1 },
  { name: "Chemiedreieck", kind: Kind.INDUSTRY, lon: 12.1, lat: 51.35, demand: 3.0, tier: 1, label: "left" },
  // Housing, the airport and the data centres: constant demand like industry.
  { name: "Frankfurt/Rhein-Main", kind: Kind.INDUSTRY, lon: 8.68, lat: 50.11, demand: 3.0, tier: 1, label: "right" },
  { name: "Nürnberg", kind: Kind.HOUSING, lon: 11.08, lat: 49.45, demand: 2.0, tier: 1 },
  { name: "Rhein-Neckar", kind: Kind.INDUSTRY, lon: 8.43, lat: 49.40, demand: 4.0, tier: 2, label: "left" },
  { name: "Wolfsburg", kind: Kind.INDUSTRY, lon: 10.78, lat: 52.42, demand: 3.0, tier: 2 },
  { name: "Bremen", kind: Kind.HOUSING, lon: 8.8, lat: 53.08, demand: 2.0, tier: 2 },
  { name: "Dresden", kind: Kind.HOUSING, lon: 13.74, lat: 51.05, demand: 2.0, tier: 2 },
  { name: "München", kind: Kind.HOUSING, lon: 11.58, lat: 48.14, demand: 3.0, tier: 2 },
  { name: "Kiel", kind: Kind.HOUSING, lon: 10.13, lat: 54.32, demand: 1.5, tier: 3 },
  { name: "Rostock", kind: Kind.HOUSING, lon: 12.1, lat: 54.09, demand: 1.5, tier: 3 },
  { name: "Erfurt", kind: Kind.HOUSING, lon: 11.03, lat: 50.98, demand: 1.5, tier: 3 },
  { name: "Ingolstadt", kind: Kind.INDUSTRY, lon: 11.42, lat: 48.85, demand: 3.0, tier: 3, label: "right" },
  { name: "Freiburg", kind: Kind.HOUSING, lon: 7.85, lat: 47.99, demand: 1.5, tier: 3 },
],
  borders: [
  { name: "Import Skandinavien", lon: 9.3, lat: 54.75, label: "right" },
  { name: "Import Alpen", lon: 13.3, lat: 48.7, label: "left" },
  // Play-test 4: "Frankreich und Bene-Lux sind ja starke Exporteure in echt".
  // Saarbrücken and the Lower Rhine at Emmerich.
  { name: "Import Frankreich", lon: 6.98, lat: 49.22, label: "left", newRules: true },
  { name: "Import Benelux", lon: 6.15, lat: 51.85, label: "left", newRules: true },
],
  startLines: [
  ["Rheinisches Revier", "Rhein-Ruhr", LineSize.BIG],
  ["Lausitz", "Berlin", LineSize.BIG],
],
  regions: { northFromLat: 52.0, southBelowLat: 50.0 },
  climate: { northLat: 54.9, southLat: 47.4, windSouth: 0.45, windNorth: 1.0, sunSouth: 1.05, sunNorth: 0.7 },
  // Four border points share what the two old ones brought (Henrik: same difficulty).
  // 2026-12-20, Germany is level 1 of the campaign and must be easy for
  // newcomers (Henrik; the beginner bot won 8/16, real players lost on day 5):
  // a milder dark lull (+5 % instead of +20 % for homes) and the storage and
  // small line Germany used to lose at the start are back. Beginner bot 14/16.
  balance: { co2NewRules: 0.68, lullCold: 1.05, sharedDayPoints: 2 },
};

// English names for the German zone, region and place names on the map.
addPlaceNames({
  "Alpen": "Alps",
  "Schwarzwald": "Black Forest",
  "Thüringer Wald": "Thuringian Forest",
  "Erzgebirge": "Ore Mountains",
  "Bayerischer Wald": "Bavarian Forest",
  "Nordsee offshore": "North Sea offshore",
  "Ostsee offshore": "Baltic offshore",
  "Küste Schleswig-Holstein": "Schleswig-Holstein coast",
  "Küste Niedersachsen": "Lower Saxony coast",
  "Bayern Süd": "South Bavaria",
  "Oberrhein": "Upper Rhine",
  "Rheinisches Revier": "Rhenish coalfield",
  "Lausitz": "Lusatia",
  "Rhein-Ruhr": "Rhine-Ruhr",
  "Hannover": "Hanover",
  "Chemiedreieck": "Chemical Triangle",
  "Frankfurt/Rhein-Main": "Frankfurt/Rhine-Main",
  "Nürnberg": "Nuremberg",
  "Rhein-Neckar": "Rhine-Neckar",
  "München": "Munich",
});
