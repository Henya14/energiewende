// Österreich: the Alps cover the west and the south, the towns sit in the
// valleys (Rheintal, Inntal, Salzach, Enns, Mur, Drau) and in the Danube and
// Vienna basins. Rule "pumped": a Speicher may go into the mountains and holds
// twice as much there (sim/rules.ts).
import { Kind, LineSize } from "../config";
import { L, addPlaceNames } from "../../i18n";
import type { Country } from "./types";

export const AT: Country = {
  id: "at",
  name: L("Österreich", "Austria"),
  rule: "pumped",
  ruleTitle: L("Pumpspeicher", "Pumped storage"),
  blurb: L(
    "Speicher dürfen in die Berge und fassen dort doppelt so viel. Trassen müssen durch die Täler.",
    "Storage may go into the mountains and holds twice as much there. Lines must run through the valleys.",
  ),
  // Wide and flat: the width sets the scale (Bodensee to Neusiedler See ~616 px).
  proj: { lon0: 9.5, lat0: 49.1, k: 120.0, cosLat: 0.673, originX: 323.5, originY: 230 },
  // Rough outline, clockwise from the Rhine mouth at the Bodensee.
  outline: [
  [9.55, 47.53], [9.75, 47.59], [9.97, 47.55], [10.45, 47.56], [10.9, 47.48], [11.25, 47.4],
  [11.6, 47.59], [12.2, 47.63], [12.78, 47.67], [13.0, 47.5], [12.95, 47.8], [12.85, 48.1],
  [13.05, 48.27], [13.42, 48.38], [13.48, 48.58], [13.82, 48.77], [14.45, 48.6], [14.98, 48.78],
  [15.03, 49.0], [15.55, 48.9], [16.1, 48.75], [16.94, 48.62], [16.88, 48.3], [17.16, 48.0],
  [17.08, 47.72], [16.75, 47.68], [16.42, 47.6], [16.65, 47.47], [16.45, 47.3], [16.15, 46.87],
  [15.98, 46.68], [15.6, 46.66], [15.0, 46.62], [14.55, 46.42], [13.7, 46.52], [12.75, 46.64],
  [12.4, 46.68], [12.2, 46.88], [12.15, 47.05], [11.5, 47.0], [10.95, 46.77], [10.47, 46.85],
  [9.6, 47.05], [9.52, 47.27],
],
  // Landlocked: no sea, no offshore.
  seas: [],
  rivers: [
  // Donau: Passau, Linz, Wachau, Tulln, Wien, Hainburg
  [[13.46, 48.57], [14.29, 48.31], [14.85, 48.22], [15.33, 48.23], [15.6, 48.41], [16.05, 48.33], [16.37, 48.22], [16.95, 48.15], [17.1, 48.1]],
  // Inn: Landeck, Innsbruck, Wörgl, Kufstein; again from Braunau to Passau
  [[10.5, 46.92], [10.57, 47.14], [11.0, 47.25], [11.39, 47.27], [11.7, 47.35], [12.07, 47.49], [12.17, 47.6], [12.2, 47.7]],
  [[12.95, 48.2], [13.05, 48.27], [13.42, 48.38], [13.46, 48.57]],
  // Salzach: Pinzgau, Bischofshofen, Salzburg
  [[12.15, 47.24], [12.8, 47.3], [13.17, 47.33], [13.2, 47.42], [13.12, 47.65], [13.04, 47.8], [12.93, 47.95], [12.85, 48.1], [12.95, 48.2]],
  // Enns: Radstadt, Liezen, Gesäuse, Steyr
  [[13.45, 47.38], [13.7, 47.4], [14.1, 47.5], [14.3, 47.57], [14.6, 47.6], [14.62, 47.85], [14.45, 48.04], [14.5, 48.23]],
  // Mur: Lungau, Judenburg, Leoben, Bruck, Graz, Radkersburg
  [[13.7, 47.12], [14.17, 47.11], [14.66, 47.17], [14.9, 47.22], [15.09, 47.38], [15.27, 47.41], [15.3, 47.25], [15.42, 47.07], [15.6, 46.75], [15.99, 46.68]],
  // Drau: Osttirol, Lienz, Spittal, Villach, Klagenfurter Becken
  [[12.3, 46.75], [12.77, 46.83], [13.2, 46.78], [13.5, 46.8], [13.85, 46.61], [14.3, 46.58], [14.9, 46.63], [15.1, 46.66]],
],
  /* The first mountain is the big one: rules.test.ts puts a Speicher at its
   * centre. Valleys stay free: Walgau/Arlberg (between Rätikon-Ötztal and
   * Lechtal), Inntal, Kufstein–Salzburg, Salzach, Ennstal (Dachstein /
   * Niedere Tauern), the Enns gorge to Steyr (between the two Nordalpen),
   * Mur, Neumarkter Sattel (Klagenfurt – Judenburg), Drau and the Lavamünd
   * gap south of the Koralpe. */
  mountains: [
    { name: "Hohe Tauern", poly: [[11.55, 47.1], [12.1, 47.2], [12.8, 47.22], [13.3, 47.2], [13.5, 47.08],
      [13.3, 46.95], [12.6, 46.93], [11.75, 46.98]] },
    { name: "Ötztaler Alpen", poly: [[9.65, 47.05], [9.9, 47.1], [10.3, 47.08], [10.7, 47.05], [11.0, 47.14],
      [11.3, 47.15], [11.5, 47.1], [11.5, 46.9], [11.0, 46.75], [10.45, 46.82], [10.0, 46.86], [9.7, 46.95]] },
    { name: "Lechtaler Alpen", poly: [[9.95, 47.38], [10.4, 47.42], [10.9, 47.4], [11.3, 47.47], [11.75, 47.52],
      [11.8, 47.44], [11.45, 47.38], [11.0, 47.3], [10.6, 47.24], [10.2, 47.25], [9.95, 47.3]] },
    { name: "Salzkammergut", poly: [[13.25, 47.82], [13.6, 47.86], [14.0, 47.84], [14.3, 47.76], [14.45, 47.62],
      [14.2, 47.53], [13.7, 47.48], [13.35, 47.5], [13.22, 47.64]] },
    { name: "Nordalpen", poly: [[14.72, 47.82], [15.0, 47.9], [15.5, 47.92], [15.9, 47.85], [16.0, 47.72],
      [15.7, 47.68], [15.3, 47.58], [14.95, 47.57], [14.75, 47.64]] },
    { name: "Niedere Tauern", poly: [[13.6, 47.28], [13.9, 47.31], [14.3, 47.41], [14.7, 47.46], [14.95, 47.42],
      [14.9, 47.3], [14.5, 47.26], [14.1, 47.23], [13.75, 47.18], [13.6, 47.2]] },
    { name: "Gurktaler Alpen", poly: [[13.65, 46.9], [13.9, 47.04], [14.4, 47.02], [14.45, 46.86], [14.2, 46.76],
      [13.9, 46.76]] },
    // Only the real Koralpe south of 47°: the Kainach basin west of Graz
    // (Voitsberg) stays free (play-test 4).
    { name: "Koralpe", poly: [[14.78, 46.98], [15.05, 47.0], [15.2, 46.9], [15.05, 46.7], [14.85, 46.72],
      [14.74, 46.85]] },
    { name: "Karawanken", poly: [[12.35, 46.7], [12.9, 46.68], [13.4, 46.63], [13.65, 46.56], [14.1, 46.52],
      [14.6, 46.53], [14.85, 46.5], [14.85, 46.4], [14.5, 46.36], [13.7, 46.42], [12.9, 46.5], [12.3, 46.6]] },
  ],
  zones: [
    // Wind in the east: the Parndorfer Platte is Austria's wind park field.
    { name: "Parndorfer Platte", kind: Kind.WIND, lon: 16.9, lat: 47.95, radius: 40.0, factor: 1.6 },
    { name: "Weinviertel", kind: Kind.WIND, lon: 16.35, lat: 48.63, radius: 42.0, factor: 1.35 },
    // Sun in the south, below the Alps.
    // Henrik, 2026-12-17: the Kärntner Becken zone sat half on the Gurktaler
    // Alpen (no solar farm there). The upper Drau valley around Spittal and
    // the Millstätter See is free of mountains and of towns.
    // 2026-12-21: further up the valley (was 13.4, 46.79). It lay on Villach's
    // spot, so a player who built here sent Villach beyond the mountains.
    { name: "Oberkärnten", kind: Kind.SOLAR, lon: 13.0, lat: 46.81, radius: 24.0, factor: 1.4 },
    { name: "Südsteiermark", kind: Kind.SOLAR, lon: 15.45, lat: 46.73, radius: 34.0, factor: 1.35 },
  ],
  /* Places. tier 0 = start, higher tiers appear later. demand in GW.
   * Regions instead of single towns, at least 46 px apart. Two places are
   * moved for spacing: Voitsberg (the former lignite plant west of Graz) sits
   * ~25 km further west, Villach a bit west of the town (next to Klagenfurt).
   * Play-test 4: the coal plant used to be Mellach, south-east of Graz, right
   * inside the Südsteiermark solar field: "viel zu nah aneinander". */
  places: [
  { name: "Dürnrohr", kind: Kind.COAL, lon: 15.85, lat: 48.36, tier: 0, label: "left" },
  { name: "Voitsberg", kind: Kind.COAL, lon: 14.78, lat: 47.1, tier: 0, label: "left" },
  { name: "Wien", kind: Kind.HOUSING, lon: 16.42, lat: 48.2, demand: 3.5, tier: 0, label: "right" },
  // voestalpine: steel, constant demand.
  { name: "Linz", kind: Kind.INDUSTRY, lon: 14.29, lat: 48.31, demand: 3.5, tier: 0 },
  { name: "Graz", kind: Kind.HOUSING, lon: 15.42, lat: 47.1, demand: 2.5, tier: 0, label: "left" },
  { name: "Salzburg", kind: Kind.HOUSING, lon: 13.06, lat: 47.8, demand: 2.5, tier: 1, label: "left" },
  { name: "Wiener Neustadt", kind: Kind.INDUSTRY, lon: 16.24, lat: 47.81, demand: 3.0, tier: 1, label: "right" },
  { name: "Klagenfurt", kind: Kind.HOUSING, lon: 14.35, lat: 46.62, demand: 2.0, tier: 1 },
  { name: "St. Pölten", kind: Kind.HOUSING, lon: 15.4, lat: 48.1, demand: 2.0, tier: 1 },
  { name: "Innsbruck", kind: Kind.HOUSING, lon: 11.39, lat: 47.27, demand: 3.0, tier: 2 },
  // Leoben, Kapfenberg: steel in the Mur-Mürz-Furche.
  { name: "Obersteiermark", kind: Kind.INDUSTRY, lon: 15.1, lat: 47.45, demand: 3.5, tier: 2, label: "left" },
  // Chips (Infineon).
  { name: "Villach", kind: Kind.INDUSTRY, lon: 13.75, lat: 46.66, demand: 3.0, tier: 2, label: "left" },
  { name: "Steyr", kind: Kind.INDUSTRY, lon: 14.48, lat: 47.93, demand: 3.5, tier: 2, label: "right" },
  // Kufstein, Wörgl, Kundl: industry in the lower Inn valley.
  { name: "Unterinntal", kind: Kind.INDUSTRY, lon: 12.1, lat: 47.52, demand: 2.5, tier: 2 },
  // Bregenz, Dornbirn, Feldkirch.
  { name: "Rheintal", kind: Kind.INDUSTRY, lon: 9.73, lat: 47.42, demand: 3.0, tier: 3, label: "right" },
  { name: "Waldviertel", kind: Kind.HOUSING, lon: 15.35, lat: 48.62, demand: 2.0, tier: 3 },
  { name: "Südburgenland", kind: Kind.HOUSING, lon: 16.15, lat: 47.18, demand: 2.0, tier: 3, label: "left" },
  { name: "Innviertel", kind: Kind.HOUSING, lon: 13.3, lat: 48.15, demand: 2.0, tier: 3, label: "left" },
],
  borders: [
  { name: "Import Deutschland", lon: 13.55, lat: 48.48, label: "left" },
  { name: "Import Tschechien", lon: 14.8, lat: 48.66 },
  { name: "Import Ungarn", lon: 16.55, lat: 47.45, label: "right" },
  // Through the Pustertal into the Drau valley.
  { name: "Import Italien", lon: 12.3, lat: 46.8, label: "left" },
],
  startLines: [
  ["Dürnrohr", "Wien", LineSize.BIG],
  ["Dürnrohr", "Linz", LineSize.BIG],
  ["Voitsberg", "Graz", LineSize.SMALL],
],
  regions: { northFromLat: 48.0, southBelowLat: 47.2 },
  // Little wind in the Alps, more in the north-east lowlands; sun best south of the Alps.
  climate: { northLat: 48.9, southLat: 46.5, windSouth: 0.4, windNorth: 0.9, sunSouth: 1.1, sunNorth: 0.85 },
  // Play-test 4: "Startbauwerke abhängig von Land". Same number of pieces, another mix.
  // Mountains and little wind: one Speicher more, one Windpark less.
  // Roadmap r9 (measured with test/bot_smart.ts, see test/roadmap_r9.test.ts):
  // the bot scored 77 here against 63 in Germany: the four border points share
  // what three would bring (import and export per day).
  // Play-test 4: the gold badges are reachable now (6 wind farms, Pumpspeicher)
  // and Austria went up to 85.5 against 72: the later towns (tier 2 and 3)
  // need +0.5 GW each.
  // 2026-12-20: the storage piece the new rules took is back, as in Germany, so
  // Austria (the storage country) still starts with more storage than level 1.
  // 0.8, second pass 2026-12-21: with the bigger lines the games that shut coal
  // down early lost a bit more often (62 % won of 240); a milder lull (was 1.3).
  balance: { lullCold: 1.2, greenFull: 0.93, startInventory: { wind: -1, battery: 1 }, sharedDayPoints: 3 },
};

// English names for the German zone, region and place names on the map.
addPlaceNames({
  "Ötztaler Alpen": "Ötztal Alps",
  "Lechtaler Alpen": "Lechtal Alps",
  "Nordalpen": "Northern Alps",
  "Niedere Tauern": "Lower Tauern",
  "Gurktaler Alpen": "Gurktal Alps",
  "Karawanken": "Karawanks",
  "Parndorfer Platte": "Parndorf Plateau",
  "Oberkärnten": "Upper Carinthia",
  "Südsteiermark": "South Styria",
  "Wien": "Vienna",
  "Obersteiermark": "Upper Styria",
  "Unterinntal": "Lower Inn Valley",
  "Rheintal": "Rhine Valley",
  "Südburgenland": "South Burgenland",
});
