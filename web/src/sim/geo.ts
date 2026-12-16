// Port of scripts/geo.gd.
// Stylized map of Germany: outline, seas, mountains, places and
// potential zones. Pure data and geometry, no nodes, so tests can use it.
//
// Positions are Vector2 in Godot, so float32: project() builds the Vec2 from
// doubles like Vector2(x, y) does, and every distance is a float32 value.
import { Kind, LineSize, ROUTE_NODE_CLEARANCE } from "./config";
import { TAU, absf, clampf, lerpf, maxf, minf, signf, smoothstep } from "./gdmath";
import { Geometry2D, Vec2 } from "./vec2";

export const LON0 = 5.2;
export const LAT0 = 55.55;
export const K = 80.0;
export const COS_LAT = 0.63;
export const ORIGIN = new Vec2(392, 40);

export function project(lon: number, lat: number): Vec2 {
  return ORIGIN.add(new Vec2((lon - LON0) * K * COS_LAT, (LAT0 - lat) * K));
}

function _poly(points: readonly (readonly number[])[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p of points) out.push(project(p[0], p[1]));
  return out;
}

function _ellipse(lon: number, lat: number, rx: number, ry: number, n = 14): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = (TAU * i) / n;
    out.push(project(lon + Math.cos(a) * rx, lat + Math.sin(a) * ry));
  }
  return out;
}

// Rough outline, clockwise from the Ems estuary.
export const OUTLINE_LONLAT: readonly (readonly [number, number])[] = [
  [7.2, 53.25], [6.95, 53.5], [7.5, 53.72], [8.05, 53.6], [8.55, 53.88], [8.95, 54.05],
  [8.62, 54.45], [8.7, 54.9], [9.45, 54.82], [10.0, 54.6], [10.85, 54.42], [10.9, 53.98],
  [11.5, 54.05], [12.1, 54.2], [13.0, 54.45], [13.45, 54.65], [14.2, 53.95], [14.4, 53.3],
  [14.6, 52.6], [14.7, 52.0], [15.0, 51.3], [14.8, 50.85], [14.3, 50.9], [13.9, 50.75],
  [12.95, 50.4], [12.2, 50.3], [12.5, 49.8], [12.9, 49.35], [13.8, 48.8], [13.0, 48.3],
  [13.0, 47.5], [12.2, 47.7], [11.0, 47.4], [10.2, 47.3], [9.6, 47.55], [8.6, 47.7],
  [7.6, 47.6], [7.55, 48.1], [8.2, 48.95], [7.0, 49.15], [6.4, 49.5], [6.1, 50.1],
  [6.3, 50.5], [6.0, 50.75], [6.1, 51.2], [5.95, 51.8], [6.8, 52.1], [7.05, 52.6],
];

export const NORTH_SEA_LONLAT: readonly (readonly [number, number])[] = [
  [3.5, 56.2], [8.25, 56.2], [8.3, 54.9], [8.55, 54.5], [8.75, 53.95], [8.2, 53.45],
  [7.2, 53.2], [6.2, 53.3], [3.5, 53.3],
];
export const BALTIC_LONLAT: readonly (readonly [number, number])[] = [
  [10.6, 56.2], [16.5, 56.2], [16.5, 54.1], [14.25, 53.85], [13.3, 54.1], [12.0, 54.05],
  [11.0, 53.85], [10.7, 54.0], [10.15, 54.35], [9.95, 54.75], [10.7, 55.2], [10.4, 56.2],
];

let _outlineCache: Vec2[] = [];
let _mountainCache: Mountain[] = [];
let _zoneCache: Zone[] = [];

export const RIVERS_LONLAT: readonly (readonly (readonly [number, number])[])[] = [
  [[7.6, 47.58], [7.55, 48.1], [8.2, 48.95], [8.45, 49.5], [8.27, 50.0], [7.6, 50.36], [7.0, 50.94], [6.75, 51.4], [6.15, 51.85], [5.6, 51.95]],
  [[14.25, 50.85], [13.74, 51.05], [12.65, 51.87], [11.85, 52.05], [11.65, 52.85], [10.95, 53.35], [10.0, 53.55], [9.0, 53.85], [8.7, 53.95]],
  [[8.5, 47.95], [9.4, 48.15], [10.0, 48.45], [11.4, 48.75], [12.1, 49.02], [13.0, 48.85], [13.45, 48.57], [14.2, 48.3]],
  [[8.27, 50.0], [8.9, 50.1], [9.9, 49.8], [10.6, 50.0], [11.4, 50.1]],
];

export function rivers(): Vec2[][] {
  const out: Vec2[][] = [];
  for (const r of RIVERS_LONLAT) out.push(_poly(r));
  return out;
}

export function outline(): Vec2[] {
  if (_outlineCache.length === 0) _outlineCache = _poly(OUTLINE_LONLAT);
  return _outlineCache;
}

export function seas(): Vec2[][] {
  return [_poly(NORTH_SEA_LONLAT), _poly(BALTIC_LONLAT)];
}

export interface Mountain {
  name: string;
  poly: Vec2[];
}

export function mountains(): Mountain[] {
  if (_mountainCache.length === 0) _mountainCache = _buildMountains();
  return _mountainCache;
}

function _buildMountains(): Mountain[] {
  return [
    { name: "Alpen", poly: _poly([[9.8, 47.7], [10.6, 47.66], [11.3, 47.66], [12.0, 47.8],
      [12.8, 47.8], [13.1, 47.55], [12.9, 47.2], [11.0, 47.1], [10.0, 47.1], [9.7, 47.45]]) },
    { name: "Schwarzwald", poly: _ellipse(8.15, 48.3, 0.22, 0.5) },
    { name: "Harz", poly: _ellipse(10.65, 51.75, 0.42, 0.14) },
    { name: "Thüringer Wald", poly: _ellipse(10.75, 50.65, 0.45, 0.12) },
    { name: "Erzgebirge", poly: _ellipse(13.0, 50.62, 0.7, 0.11) },
    { name: "Bayerischer Wald", poly: _ellipse(13.15, 49.05, 0.4, 0.2) },
  ];
}

export interface Zone {
  name: string;
  kind: number;
  center: Vec2;
  radius: number;
  factor: number;
  offshore?: boolean;
}

/** Potential zones: inside, the given kind yields `factor` (soft edge). */
export function zones(): Zone[] {
  if (_zoneCache.length === 0) _zoneCache = _buildZones();
  return _zoneCache;
}

function _buildZones(): Zone[] {
  return [
    { name: "Nordsee offshore", kind: Kind.WIND, center: project(7.0, 54.35), radius: 58.0, factor: 1.7, offshore: true },
    // Play-test 3: "Ostsee Offshore Gebiet etwas größer". A bit north so it
    // does not swallow Rügen.
    { name: "Ostsee offshore", kind: Kind.WIND, center: project(13.3, 54.95), radius: 44.0, factor: 1.5, offshore: true },
    { name: "Küste Schleswig-Holstein", kind: Kind.WIND, center: project(9.3, 54.25), radius: 50.0, factor: 1.35 },
    { name: "Küste Niedersachsen", kind: Kind.WIND, center: project(7.9, 53.25), radius: 46.0, factor: 1.3 },
    { name: "Uckermark", kind: Kind.WIND, center: project(13.0, 53.35), radius: 50.0, factor: 1.15 },
    { name: "Bayern Süd", kind: Kind.SOLAR, center: project(11.7, 48.55), radius: 70.0, factor: 1.35 },
    // Play-test 2: the first zone covered Stuttgart, the second sat on the
    // Schwarzwald where nothing can be built. West of the Schwarzwald the
    // map ends at the Rhine, so the zone is the Rhine plain at Karlsruhe.
    { name: "Oberrhein", kind: Kind.SOLAR, center: project(8.3, 49.0), radius: 20.0, factor: 1.3 },
    { name: "Brandenburg", kind: Kind.SOLAR, center: project(13.6, 52.0), radius: 44.0, factor: 1.15 },
  ];
}

export interface Place {
  name: string;
  kind: number;
  lon: number;
  lat: number;
  demand?: number;
  tier: number;
  label?: string;
}

/** Places. tier 0 = start, higher tiers appear later. demand in GW.
 * Regions instead of single cities (Rhein-Ruhr covers Köln, Essen, Duisburg, ...)
 * and at least ~48 px between places, so the map stays readable.
 * Every tier has places in the north, the middle and the south (see region()),
 * so the spawns can alternate regions (play-test: early games were all north). */
export const PLACES: readonly Place[] = [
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
];

/** Region of a place for the spawn order: "north", "middle" or "south". */
export const NORTH_FROM_LAT = 52.0;
export const SOUTH_BELOW_LAT = 50.0;

export function region(place: { lat: number }): string {
  if (place.lat >= NORTH_FROM_LAT) return "north";
  if (place.lat < SOUTH_BELOW_LAT) return "south";
  return "middle";
}

export interface ImportPoint {
  name: string;
  lon: number;
  lat: number;
  label?: string;
}

/** Border points for imports (see Config.IMPORT_DAY_GWH). They exist from
 * the start and need a line from the player. */
export const IMPORTS: readonly ImportPoint[] = [
  { name: "Import Skandinavien", lon: 9.3, lat: 54.75, label: "right" },
  { name: "Import Alpen", lon: 13.3, lat: 48.7, label: "left" },
];

/** Lines that exist at the start: [from, to, size]. */
export const START_LINES: readonly (readonly [string, string, number])[] = [
  ["Rheinisches Revier", "Rhein-Ruhr", LineSize.BIG],
  ["Lausitz", "Berlin", LineSize.BIG],
];

// --- Queries ---------------------------------------------------------------

export function isLand(p: Vec2): boolean {
  return Geometry2D.isPointInPolygon(p, outline());
}

/** In the North Sea or the Baltic (the drawn water, offshore zones included). */
export function isSea(p: Vec2): boolean {
  for (const sea of seas()) {
    if (Geometry2D.isPointInPolygon(p, sea)) return true;
  }
  return false;
}

export function mountainAt(p: Vec2): string {
  for (const m of mountains()) {
    if (Geometry2D.isPointInPolygon(p, m.poly)) return m.name;
  }
  return "";
}

export function inOffshoreZone(p: Vec2): boolean {
  for (const z of zones()) {
    if ((z.offshore ?? false) && p.distanceTo(z.center) <= z.radius) return true;
  }
  return false;
}

/** Base yield by latitude: wind is better in the north, sun in the south. */
function _northShare(p: Vec2): number {
  const top = project(0, 54.9).y;
  const bottom = project(0, 47.4).y;
  return clampf((bottom - p.y) / (bottom - top), 0.0, 1.0);
}

/** Yield factor of a wind or solar park at p (1.0 = average site). */
export function siteFactor(kind: number, p: Vec2): number {
  const north = _northShare(p);
  let base = 1.0;
  if (kind === Kind.WIND) {
    base = lerpf(0.45, 1.0, north);
  } else if (kind === Kind.SOLAR) {
    base = lerpf(1.05, 0.7, north);
  } else {
    return 1.0;
  }
  let best = base;
  for (const z of zones()) {
    if (z.kind !== kind) continue;
    const d = p.distanceTo(z.center);
    const w = 1.0 - smoothstep(z.radius * 0.55, z.radius, d);
    best = maxf(best, lerpf(base, z.factor, w));
  }
  return best;
}

// --- Line routing ------------------------------------------------------------

function _segmentHitsPoly(a: Vec2, b: Vec2, poly: readonly Vec2[]): boolean {
  if (Geometry2D.isPointInPolygon(a, poly) || Geometry2D.isPointInPolygon(b, poly)) return true;
  for (let i = 0; i < poly.length; i++) {
    const c = poly[i];
    const d = poly[(i + 1) % poly.length];
    if (Geometry2D.segmentIntersectsSegment(a, b, c, d) !== null) return true;
  }
  return false;
}

export function pathBlockedBy(path: readonly Vec2[]): string {
  for (const m of mountains()) {
    for (let i = 0; i < path.length - 1; i++) {
      if (_segmentHitsPoly(path[i], path[i + 1], m.poly)) return m.name;
    }
  }
  return "";
}

/** True if any obstacle point lies closer than `clearance` to the path. The
 * caller leaves the two ends of the line out of `obstacles`. */
export function pathPassesPoint(path: readonly Vec2[], obstacles: readonly Vec2[], clearance: number): boolean {
  for (const o of obstacles) {
    for (let i = 0; i < path.length - 1; i++) {
      if (Geometry2D.getClosestPointToSegment(o, path[i], path[i + 1]).distanceTo(o) < clearance) return true;
    }
  }
  return false;
}

export interface Route {
  path: Vec2[];
  length: number;
  blockedBy: string;
  passesNode: boolean;
}

/** Mini-Metro-style route: one diagonal and one straight piece. Tries both
 * orders, then a direct line. Returns {path, length, blocked_by, passes_node}.
 * `obstacles` are other places the route should not visually run through
 * (play-test: Rhein-Ruhr -> Berlin ran straight through Hannover and looked
 * connected there). The first candidate that avoids mountains and obstacles
 * wins; two extra octilinear shapes (diagonal in the middle, straight in the
 * middle) give more ways around a place. If every candidate passes a place,
 * the old choice stays: the first one without a mountain. */
export function route(a: Vec2, b: Vec2, obstacles: readonly Vec2[] = [], clearance: number = ROUTE_NODE_CLEARANCE): Route {
  const d = b.sub(a);
  const diag = minf(absf(d.x), absf(d.y));
  const diagVec = new Vec2(signf(d.x) * diag, signf(d.y) * diag);
  const straightVec = d.sub(diagVec);
  const candidates = [
    [a, a.add(diagVec), b],
    [a, b.sub(diagVec), b],
    [a, b],
  ];
  const extra = [
    [a, a.add(straightVec.mul(0.5)), b.sub(straightVec.mul(0.5)), b],
    [a, a.add(diagVec.mul(0.5)), b.sub(diagVec.mul(0.5)), b],
  ];
  if (obstacles.length > 0) {
    // Same order as without obstacles, but the octilinear extras before the direct line.
    for (const c of [candidates[0], candidates[1], extra[0], extra[1], candidates[2]]) {
      if (pathBlockedBy(c) === "" && !pathPassesPoint(c, obstacles, clearance)) {
        return { path: c, length: _length(c), blockedBy: "", passesNode: false };
      }
    }
  }
  let firstBlock = "";
  for (const c of candidates) {
    const blocked = pathBlockedBy(c);
    if (blocked === "") {
      return { path: c, length: _length(c), blockedBy: "", passesNode: pathPassesPoint(c, obstacles, clearance) };
    }
    if (firstBlock === "") firstBlock = blocked;
  }
  return { path: candidates[0], length: _length(candidates[0]), blockedBy: firstBlock, passesNode: pathPassesPoint(candidates[0], obstacles, clearance) };
}

/** Sum of the float32 segment lengths, added up in double (GDScript float). */
export function _length(path: readonly Vec2[]): number {
  let total = 0.0;
  for (let i = 0; i < path.length - 1; i++) total += path[i].distanceTo(path[i + 1]);
  return total;
}
