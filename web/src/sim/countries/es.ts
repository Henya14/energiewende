// Spanien, the finale (Henrik, 2026-12-21): every twist of the other countries
// at once, spread over the week. Locked until all of them have a star
// (game/campaign.ts), and never the daily challenge (game/daily.ts).
//   always  mountains with pumped storage, HVDC only over water, two AKWs,
//           homes need more at 21:00 (late dinner)
//   day 3   Almaraz is off for maintenance (Ascó on day 7)
//   day 4   heat wave
//   day 5   dark lull (as everywhere)
//   day 6   Palma asks for power: a subsea cable to Mallorca
//   day 7   Ibiza too, a second cable (Henrik's idea, 2026-12-21)
// The Canaries are left out; Portugal and Morocco stay foreign land.
import { Kind, LineSize } from "../config";
import { L, addPlaceNames } from "../../i18n";
import type { Country } from "./types";

export const ES: Country = {
  id: "es",
  name: L("Spanien", "Spain"),
  rule: "finale",
  rules: ["pumped", "seacable", "nuclear", "heatwave", "latedinner"],
  heatDays: [4],
  offDays: { "Almaraz": 3, "Ascó": 7 },
  ruleTitle: L("Das Finale", "The finale"),
  blurb: L(
    "Alles auf einmal: träge Atomkraft, Hitzewelle, Pumpspeicher, Seekabel und spätes Abendessen.",
    "Everything at once: sluggish nuclear, heat wave, pumped storage, subsea cable and late dinner.",
  ),
  // Galicia to Menorca is ~625 px wide.
  proj: { lon0: -9.3, lat0: 43.8, k: 60.0, cosLat: 0.766, originX: 322, originY: 165 },
  // Rough outline, clockwise from Cabo Fisterra.
  outline: [
  [-9.27, 42.9], [-8.9, 43.3], [-8.3, 43.45], [-7.7, 43.79], [-7.0, 43.57], [-5.85, 43.66],
  [-4.7, 43.42], [-3.8, 43.5], [-3.0, 43.42], [-1.78, 43.38], [-1.4, 43.05], [-0.7, 42.88],
  [0.7, 42.8], [1.45, 42.58], [2.0, 42.4], [3.17, 42.43], [3.3, 42.3], [3.1, 41.85],
  [2.2, 41.32], [1.2, 41.08], [0.85, 40.7], [0.0, 39.95], [-0.32, 39.45], [-0.1, 39.0],
  [0.2, 38.75], [-0.5, 38.3], [-0.7, 37.6], [-1.5, 37.4], [-2.2, 36.73], [-3.0, 36.73],
  [-4.4, 36.68], [-5.2, 36.35], [-5.4, 36.08], [-5.65, 36.0], [-6.25, 36.5], [-6.9, 37.15], [-7.4, 37.2],
  [-7.5, 37.6], [-7.0, 38.1], [-7.25, 38.7], [-7.0, 39.05], [-7.5, 39.65], [-6.9, 39.75],
  [-6.85, 40.3], [-6.8, 40.95], [-6.2, 41.55], [-6.6, 41.95], [-7.2, 41.87], [-8.2, 41.95],
  [-8.87, 41.87], [-8.8, 42.3], [-9.1, 42.6],
],
  islands: [
    // Mallorca
    [
  [2.35, 39.58], [2.75, 39.85], [3.15, 39.97], [3.47, 39.72], [3.25, 39.35], [3.02, 39.27],
  [2.78, 39.42], [2.5, 39.46],
],
    // Menorca
    [
  [3.8, 40.02], [4.1, 40.08], [4.32, 39.88], [4.1, 39.82], [3.85, 39.92],
],
    // Ibiza
    [
  [1.2, 38.95], [1.5, 39.1], [1.62, 39.0], [1.4, 38.84],
],
  ],
  // The land is drawn over the seas; the other sides follow the coasts of
  // Portugal, France and North Africa.
  seas: [
    // Atlantic and the Bay of Biscay
    [
  [-20.0, 48.5], [-4.0, 48.5], [-2.5, 47.3], [-1.15, 45.6], [-1.3, 44.3], [-1.6, 43.3],
  [-3.0, 43.3], [-5.85, 43.5], [-7.7, 43.6], [-8.9, 43.1], [-8.9, 42.2], [-8.75, 41.5],
  [-8.65, 41.0], [-8.9, 40.2], [-9.4, 39.4], [-9.45, 38.75], [-8.8, 38.4], [-8.8, 37.9],
  [-8.95, 37.05], [-7.9, 37.0], [-7.4, 37.25], [-6.8, 37.25], [-6.2, 36.6], [-5.6, 36.1],
  [-5.6, 35.85], [-5.95, 35.75], [-6.3, 34.7], [-7.6, 33.6], [-9.3, 32.5], [-20.0, 32.5],
],
    // Mediterranean, from the strait to Italy
    [
  [-5.65, 36.1], [-5.2, 36.45], [-4.4, 36.8], [-3.0, 36.85], [-2.2, 36.85], [-1.5, 37.5],
  [-0.8, 37.7], [-0.6, 38.4], [0.0, 38.8], [-0.4, 39.45], [-0.1, 40.0], [0.7, 40.75],
  [1.2, 41.2], [2.2, 41.45], [3.0, 41.9], [3.1, 42.45], [3.05, 42.9], [3.5, 43.27],
  [4.6, 43.4], [5.3, 43.3], [5.9, 43.08], [6.6, 43.15], [7.5, 43.8], [8.9, 44.4],
  [10.2, 43.9], [10.5, 42.9], [12.3, 41.7], [14.5, 40.5], [14.5, 37.5], [11.0, 37.0],
  [9.9, 37.3], [7.8, 37.0], [5.1, 36.75], [3.05, 36.8], [1.0, 36.5], [-0.65, 35.75],
  [-2.0, 35.1], [-2.95, 35.3], [-4.3, 35.2], [-5.3, 35.88],
],
  ],
  rivers: [
  // Ebro
  [[-3.8, 42.95], [-2.45, 42.45], [-1.6, 42.05], [-0.88, 41.65], [0.0, 41.3], [0.5, 41.0], [0.85, 40.7]],
  // Duero
  [[-2.9, 41.8], [-3.7, 41.65], [-4.75, 41.5], [-5.75, 41.5], [-6.2, 41.55]],
  // Tajo
  [[-1.9, 40.4], [-3.0, 40.1], [-4.0, 39.86], [-5.2, 39.85], [-6.4, 39.75], [-7.5, 39.65]],
  // Guadiana
  [[-3.6, 39.1], [-4.6, 39.1], [-5.8, 38.95], [-6.97, 38.88], [-7.25, 38.6]],
  // Guadalquivir
  [[-3.1, 38.0], [-4.0, 38.05], [-4.8, 37.88], [-5.95, 37.4], [-6.2, 36.9], [-6.35, 36.75]],
],
  /* Lines go around them: along the north coast, west and east of the
   * Scheidegebirge, and on both sides of the Iberisches Gebirge. */
  mountains: [
    { name: "Kantabrisches Gebirge", poly: [[-6.7, 43.08], [-5.6, 43.14], [-4.6, 43.14], [-4.05, 43.08],
      [-4.1, 42.92], [-5.0, 42.9], [-6.0, 42.88], [-6.65, 42.85]] },
    { name: "Pyrenäen", poly: [[-1.05, 42.92], [-0.5, 42.78], [0.6, 42.7], [1.4, 42.5], [2.2, 42.36],
      [2.2, 42.2], [1.2, 42.22], [0.4, 42.32], [-0.5, 42.5], [-1.0, 42.68]] },
    { name: "Kastilisches Scheidegebirge", poly: [[-6.0, 40.38], [-5.2, 40.47], [-4.75, 40.75], [-4.4, 40.9],
      [-4.3, 40.7], [-4.6, 40.42], [-5.1, 40.22], [-5.9, 40.18]] },
    { name: "Iberisches Gebirge", ellipse: [-1.35, 40.5, 0.5, 0.35] },
    { name: "Sierra Nevada", poly: [[-3.8, 37.02], [-3.3, 37.25], [-2.6, 37.33], [-2.5, 37.12], [-3.2, 36.92]] },
  ],
  zones: [
    { name: "Galicien", kind: Kind.WIND, lon: -7.35, lat: 42.7, radius: 30.0, factor: 1.4 },
    { name: "Ebrotal", kind: Kind.WIND, lon: -2.2, lat: 41.95, radius: 30.0, factor: 1.4 },
    // The strait's Levante wind.
    { name: "Tarifa", kind: Kind.WIND, lon: -5.75, lat: 36.55, radius: 24.0, factor: 1.5 },
    // Spain's planned floating wind farms off Cap de Creus.
    { name: "Costa Brava offshore", kind: Kind.WIND, lon: 3.95, lat: 41.95, radius: 32.0, factor: 1.5, offshore: true },
    { name: "La Mancha", kind: Kind.SOLAR, lon: -3.3, lat: 39.0, radius: 40.0, factor: 1.5 },
    { name: "Extremadura", kind: Kind.SOLAR, lon: -5.75, lat: 38.65, radius: 28.0, factor: 1.5 },
    { name: "Almería", kind: Kind.SOLAR, lon: -2.3, lat: 37.7, radius: 22.0, factor: 1.55 },
  ],
  /* Places. tier 0 = start, higher tiers appear later. demand in GW.
   * At least 46 px apart: Badajoz, Granada and Vigo sit a little off. */
  places: [
  { name: "Aboño", kind: Kind.COAL, lon: -5.75, lat: 43.47, tier: 0, label: "left" },
  { name: "La Robla", kind: Kind.COAL, lon: -5.6, lat: 42.6, tier: 0, label: "left" },
  { name: "Almaraz", kind: Kind.NUCLEAR, lon: -5.7, lat: 39.75, tier: 0, label: "left" },
  { name: "Ascó", kind: Kind.NUCLEAR, lon: 0.55, lat: 41.2, tier: 0, label: "left" },
  { name: "Madrid", kind: Kind.HOUSING, lon: -3.65, lat: 40.4, demand: 5.0, tier: 0, label: "right" },
  { name: "Barcelona", kind: Kind.HOUSING, lon: 2.1, lat: 41.48, demand: 4.0, tier: 0, label: "right" },
  // Steel and the port.
  { name: "Bilbao", kind: Kind.INDUSTRY, lon: -2.95, lat: 43.2, demand: 3.0, tier: 0 },
  { name: "Valencia", kind: Kind.HOUSING, lon: -0.5, lat: 39.5, demand: 2.5, tier: 1, label: "left" },
  { name: "Sevilla", kind: Kind.HOUSING, lon: -5.95, lat: 37.45, demand: 2.5, tier: 1, label: "left" },
  { name: "Zaragoza", kind: Kind.INDUSTRY, lon: -0.9, lat: 41.62, demand: 2.5, tier: 1 },
  // Cars and the port.
  { name: "Vigo", kind: Kind.INDUSTRY, lon: -8.5, lat: 42.25, demand: 2.5, tier: 1, label: "right" },
  { name: "Valladolid", kind: Kind.INDUSTRY, lon: -4.7, lat: 41.65, demand: 2.0, tier: 1 },
  { name: "Málaga", kind: Kind.HOUSING, lon: -4.5, lat: 36.9, demand: 2.0, tier: 2 },
  { name: "Murcia", kind: Kind.INDUSTRY, lon: -1.1, lat: 37.9, demand: 2.5, tier: 2 },
  { name: "Albacete", kind: Kind.HOUSING, lon: -1.85, lat: 39.0, demand: 1.5, tier: 2 },
  { name: "Pamplona", kind: Kind.INDUSTRY, lon: -1.6, lat: 42.7, demand: 2.0, tier: 2 },
  // Days 6 and 7: the two towns that need a subsea cable.
  { name: "Palma", kind: Kind.HOUSING, lon: 2.9, lat: 39.6, demand: 2.5, tier: 2, fromDay: 6 },
  { name: "Ibiza", kind: Kind.HOUSING, lon: 1.42, lat: 38.97, demand: 1.5, tier: 2, fromDay: 7 },
  { name: "Granada", kind: Kind.HOUSING, lon: -3.55, lat: 37.65, demand: 1.5, tier: 3 },
  { name: "Córdoba", kind: Kind.HOUSING, lon: -4.75, lat: 38.0, demand: 1.5, tier: 3 },
  { name: "Badajoz", kind: Kind.HOUSING, lon: -6.75, lat: 38.85, demand: 1.5, tier: 3 },
  { name: "A Coruña", kind: Kind.HOUSING, lon: -8.35, lat: 43.2, demand: 1.5, tier: 3 },
],
  borders: [
  { name: "Import Frankreich", lon: -1.85, lat: 43.42, label: "right" },
  { name: "Import Portugal", lon: -6.75, lat: 40.7, label: "left" },
  { name: "Import Marokko", lon: -5.5, lat: 36.05, label: "right" },
],
  startLines: [
  ["Aboño", "Bilbao", LineSize.BIG],
  ["La Robla", "Madrid", LineSize.BIG],
  ["Almaraz", "Madrid", LineSize.BIG],
  ["Ascó", "Barcelona", LineSize.BIG],
],
  regions: { northFromLat: 41.6, southBelowLat: 39.1 },
  climate: { northLat: 43.8, southLat: 36.0, windSouth: 0.6, windNorth: 0.95, sunSouth: 1.35, sunNorth: 0.8 },
  /* Measured 2026-12-21 (24 games x 4 ways of playing, Ibiza included): safe
   * play wins 64 %, Sven's style 48 %, the hunt for 100 points 68 %, newcomers
   * 14 %; no game was lost by every style. At a full green share of 96 % nobody
   * reached 100. */
  // Bigger lines (0.8): 69 % of the games that hunt for 100 came to 95+ in the
  // finale; one wind and one solar farm less, full green points from 94 % (was 95, nobody
  // reached 100 then).
  balance: { greenFull: 0.94, newRulesInventory: { wind: -1, solar: -1 } },
};

// English names for the German zone, region and place names on the map.
addPlaceNames({
  "Galicien": "Galicia",
  "Ebrotal": "Ebro valley",
  "Kantabrisches Gebirge": "Cantabrian Mountains",
  "Kastilisches Scheidegebirge": "Central System",
  "Iberisches Gebirge": "Iberian System",
  "Sevilla": "Seville",
  "Import Marokko": "Import Morocco",
});
