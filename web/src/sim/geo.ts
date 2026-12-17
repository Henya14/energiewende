// Port of scripts/geo.gd, now for several countries (countries/*.ts).
// The active country's map: outline, seas, mountains, places and potential
// zones. Pure data and geometry, no nodes, so tests can use it.
//
// Positions are Vector2 in Godot, so float32: project() builds the Vec2 from
// doubles like Vector2(x, y) does, and every distance is a float32 value.
//
// The active country is module state: set only by Sim.start and when a game
// is loaded (Game._useSim), never by previews. One game runs per page, so
// map, camera and sim always read the same country.
import { Kind, ROUTE_NODE_CLEARANCE } from "./config";
import { COUNTRIES, countryById } from "./countries";
import { DE } from "./countries/de";
import type { BorderPoint, Country, CountryPlace } from "./countries/types";
import { TAU, absf, clampf, lerpf, maxf, minf, signf, smoothstep } from "./gdmath";
import { Geometry2D, Vec2 } from "./vec2";

export type Place = CountryPlace;
export type ImportPoint = BorderPoint;

let _active: Country = DE;
let _origin = new Vec2(DE.proj.originX, DE.proj.originY);

/** Places, border points and start lines of the active country (live bindings). */
export let PLACES: readonly Place[] = DE.places;
export let IMPORTS: readonly ImportPoint[] = DE.borders;
export let START_LINES: readonly (readonly [string, string, number])[] = DE.startLines;

export function country(): Country {
  return _active;
}

export function countryId(): string {
  return _active.id;
}

/** Makes `id` the active country. False (nothing changed) for an unknown id. */
export function setCountry(id: string): boolean {
  const c = countryById(id);
  if (c === null) return false;
  if (c === _active) return true;
  _active = c;
  _origin = new Vec2(c.proj.originX, c.proj.originY);
  PLACES = c.places;
  IMPORTS = c.borders;
  START_LINES = c.startLines;
  _outlineCache = [];
  _islandCache = [];
  _mountainCache = [];
  _zoneCache = [];
  return true;
}

export { COUNTRIES };

/** Runs fn with `id` active and restores the country before, also when fn
 * throws. For work on a sim of another country that must not switch the map
 * (reading a save on the start screen while a game runs). Synchronous, so no
 * other code sees the borrowed country. Unknown id: null, fn does not run. */
export function withCountry<T>(id: string, fn: () => T): T | null {
  const before = _active.id;
  if (!setCountry(id)) return null;
  try {
    return fn();
  } finally {
    setCountry(before);
  }
}

export function project(lon: number, lat: number): Vec2 {
  const p = _active.proj;
  return _origin.add(new Vec2((lon - p.lon0) * p.k * p.cosLat, (p.lat0 - lat) * p.k));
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

let _outlineCache: Vec2[] = [];
let _islandCache: Vec2[][] = [];
let _mountainCache: Mountain[] = [];
let _zoneCache: Zone[] = [];

export function rivers(): Vec2[][] {
  const out: Vec2[][] = [];
  for (const r of _active.rivers) out.push(_poly(r));
  return out;
}

/** The main land part. */
export function outline(): Vec2[] {
  if (_outlineCache.length === 0) _outlineCache = _poly(_active.outline);
  return _outlineCache;
}

/** Every land part: the main outline first, then islands. */
export function landParts(): Vec2[][] {
  if (_islandCache.length === 0) _islandCache = (_active.islands ?? []).map((i) => _poly(i));
  return [outline(), ..._islandCache];
}

export function seas(): Vec2[][] {
  return _active.seas.map((s) => _poly(s));
}

export interface Mountain {
  name: string;
  poly: Vec2[];
}

export function mountains(): Mountain[] {
  if (_mountainCache.length === 0) {
    _mountainCache = _active.mountains.map((m) => ({
      name: m.name,
      poly: m.poly !== undefined ? _poly(m.poly) : _ellipse(m.ellipse![0], m.ellipse![1], m.ellipse![2], m.ellipse![3]),
    }));
  }
  return _mountainCache;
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
  if (_zoneCache.length === 0) {
    _zoneCache = _active.zones.map((z) => {
      const out: Zone = { name: z.name, kind: z.kind, center: project(z.lon, z.lat), radius: z.radius, factor: z.factor };
      if (z.offshore) out.offshore = true;
      return out;
    });
  }
  return _zoneCache;
}

/** Region of a place for the spawn order: "north", "middle" or "south". */
export function region(place: { lat: number }): string {
  if (place.lat >= _active.regions.northFromLat) return "north";
  if (place.lat < _active.regions.southBelowLat) return "south";
  return "middle";
}

// --- Queries ---------------------------------------------------------------

export function isLand(p: Vec2): boolean {
  for (const part of landParts()) {
    if (Geometry2D.isPointInPolygon(p, part)) return true;
  }
  return false;
}

/** Length of the path (board px) that runs outside every land part, sampled
 * every 3 px. For the Seekabel rule (rules.ts). */
export function waterLength(path: readonly Vec2[]): number {
  let water = 0.0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const len = a.distanceTo(b);
    const steps = Math.max(1, Math.ceil(len / 3.0));
    for (let k = 0; k < steps; k++) {
      const p = a.lerp(b, (k + 0.5) / steps);
      if (!isLand(p)) water += len / steps;
    }
  }
  return water;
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

/** Base yield by latitude (Country.climate): 0 at southLat, 1 at northLat. */
function _northShare(p: Vec2): number {
  const top = project(0, _active.climate.northLat).y;
  const bottom = project(0, _active.climate.southLat).y;
  return clampf((bottom - p.y) / (bottom - top), 0.0, 1.0);
}

/** Yield factor of a wind or solar park at p (1.0 = average site). */
export function siteFactor(kind: number, p: Vec2): number {
  const north = _northShare(p);
  let base = 1.0;
  const cl = _active.climate;
  if (kind === Kind.WIND) {
    base = lerpf(cl.windSouth, cl.windNorth, north);
  } else if (kind === Kind.SOLAR) {
    base = lerpf(cl.sunSouth, cl.sunNorth, north);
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

/** Where a path that starts inside a mountain first leaves it: the rest of the
 * path from that point. A Pumpspeicher stands in the mountains (Österreich),
 * so its line has to cross the slope it stands on, once. blockedBy is the
 * mountain's name if the path never leaves it (a line along the ridge). */
function _leaveOwnMountain(path: readonly Vec2[]): { path: Vec2[]; blockedBy: string } {
  const own = mountains().find((m) => Geometry2D.isPointInPolygon(path[0], m.poly));
  if (own === undefined) return { path: [...path], blockedBy: "" };
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const steps = Math.max(1, Math.ceil(a.distanceTo(b)));
    for (let k = 1; k <= steps; k++) {
      const p = a.lerp(b, k / steps);
      if (!Geometry2D.isPointInPolygon(p, own.poly)) return { path: [p, ...path.slice(i + 1)], blockedBy: "" };
    }
  }
  return { path: [], blockedBy: own.name };
}

/** pathBlockedBy for a line between two places: an end inside a mountain may
 * leave that mountain; everything after that must not touch any mountain,
 * the same one included (no running back across it). */
export function routeBlockedBy(path: readonly Vec2[]): string {
  const fromStart = _leaveOwnMountain(path);
  if (fromStart.blockedBy !== "") return fromStart.blockedBy;
  const fromEnd = _leaveOwnMountain([...fromStart.path].reverse());
  if (fromEnd.blockedBy !== "") return fromEnd.blockedBy;
  return pathBlockedBy(fromEnd.path);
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

/** How far a detour steps aside (px), nearest first. */
const DETOUR_STEPS = [24.0, 36.0, 48.0];

/** Whether a path runs along one of `lines` (within `near` px for at least
 * `minRun` px), not counting the ends, where lines meet at their node anyway.
 * Henrik, 2026-12-17 (Roskilde): a new line laid on top of an old one was
 * drawn with a kink and looked like a mess. */
export function runsAlong(path: readonly Vec2[], lines: readonly (readonly Vec2[])[], near = 4.0, minRun = 8.0, skipEnds = 12.0): boolean {
  if (lines.length === 0 || path.length < 2) return false;
  const a = path[0];
  const b = path[path.length - 1];
  const step = 2.0;
  let run = 0.0;
  for (let i = 0; i < path.length - 1; i++) {
    const p = path[i];
    const q = path[i + 1];
    const len = p.distanceTo(q);
    for (let t = 0.0; t < len; t += step) {
      const x = p.lerp(q, t / len);
      if (x.distanceTo(a) < skipEnds || x.distanceTo(b) < skipEnds) continue;
      let close = false;
      for (const l of lines) {
        for (let k = 0; k < l.length - 1 && !close; k++) {
          if (Geometry2D.getClosestPointToSegment(x, l[k], l[k + 1]).distanceTo(x) < near) close = true;
        }
        if (close) break;
      }
      if (close) {
        run += step;
        if (run >= minRun) return true;
      }
    }
  }
  return false;
}

/** Which of a route's two bends comes first: 0 the usual one (diagonal
 * first), 1 the other (straight first). */
export type Bend = 0 | 1;

/** The two corners an octilinear route from a to b can bend at: [diagonal
 * first, straight first]. The same point twice when a to b is straight or
 * pure diagonal. */
export function bendCorners(a: Vec2, b: Vec2): [Vec2, Vec2] {
  const d = b.sub(a);
  const diag = minf(absf(d.x), absf(d.y));
  const diagVec = new Vec2(signf(d.x) * diag, signf(d.y) * diag);
  return [a.add(diagVec), b.sub(diagVec)];
}

/** The bend a drag asks for: the corner the pointer came closer to on its
 * way (by more than `margin` px). A straight drag is equally far from both,
 * so the usual bend stays. */
export function bendFromTrail(a: Vec2, b: Vec2, trail: readonly Vec2[], margin = 6.0): Bend {
  const [c0, c1] = bendCorners(a, b);
  if (c0.distanceTo(c1) < 1.0 || trail.length === 0) return 0;
  let d0 = Infinity;
  let d1 = Infinity;
  for (const p of trail) {
    d0 = minf(d0, p.distanceTo(c0));
    d1 = minf(d1, p.distanceTo(c1));
  }
  const need = maxf(margin, c0.distanceTo(c1) * 0.2); // a wobbly drag keeps the usual bend
  return d1 + need < d0 ? 1 : 0;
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
export function route(
  a: Vec2,
  b: Vec2,
  obstacles: readonly Vec2[] = [],
  clearance: number = ROUTE_NODE_CLEARANCE,
  bend: Bend = 0,
  /** Lines the route should not run on top of (runsAlong); [] in classic games. */
  avoid: readonly (readonly Vec2[])[] = [],
): Route {
  const d = b.sub(a);
  const diag = minf(absf(d.x), absf(d.y));
  const diagVec = new Vec2(signf(d.x) * diag, signf(d.y) * diag);
  const straightVec = d.sub(diagVec);
  const [c0, c1] = bendCorners(a, b);
  // Play-test 5: "set the bend left or right". bend 1 tries the other
  // corner first; a blocked first choice still falls back to the other.
  const corners = bend === 1 ? [c1, c0] : [c0, c1];
  const candidates = [
    [a, corners[0], b],
    [a, corners[1], b],
    [a, b],
  ];
  const extra = [
    [a, a.add(straightVec.mul(0.5)), b.sub(straightVec.mul(0.5)), b],
    [a, a.add(diagVec.mul(0.5)), b.sub(diagVec.mul(0.5)), b],
  ];
  if (avoid.length > 0) {
    // First choice: clear of places and not on top of another line. New
    // rules only (avoid is [] in classic games): when no usual shape fits,
    // a detour steps aside at 45°, runs parallel and steps back, so a line
    // can go around a town that came up on its way (Henrik, Roskilde).
    const len = a.distanceTo(b);
    const detours: Vec2[][] = [];
    if (len > 1.0) {
      const dir = d.mul(1.0 / len);
      const perp = new Vec2(-dir.y, dir.x);
      for (const h of DETOUR_STEPS) {
        if (len <= 2.0 * h + 4.0) continue;
        for (const side of [1, -1]) {
          const off = perp.mul(side * h);
          detours.push([a, a.add(dir.mul(h)).add(off), b.sub(dir.mul(h)).add(off), b]);
        }
      }
    }
    for (const c of [candidates[0], candidates[1], extra[0], extra[1], candidates[2], ...detours]) {
      if (routeBlockedBy(c) === "" && !pathPassesPoint(c, obstacles, clearance) && !runsAlong(c, avoid)) {
        return { path: c, length: _length(c), blockedBy: "", passesNode: false };
      }
    }
  }
  if (obstacles.length > 0) {
    // Same order as without obstacles, but the octilinear extras before the direct line.
    for (const c of [candidates[0], candidates[1], extra[0], extra[1], candidates[2]]) {
      if (routeBlockedBy(c) === "" && !pathPassesPoint(c, obstacles, clearance)) {
        return { path: c, length: _length(c), blockedBy: "", passesNode: false };
      }
    }
  }
  let firstBlock = "";
  for (const c of candidates) {
    const blocked = routeBlockedBy(c);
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
