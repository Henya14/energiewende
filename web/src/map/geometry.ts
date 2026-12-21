// Port of the geometry parts of scripts/world_view.gd: piece sizes, simple
// shapes, clipping to the board, path helpers and the line-path computation
// (bundles side by side, fans into the nodes). Pure: no DOM, runs in Node.
//
// Vectors that decide where a line is drawn use Vec2 (float32 like Godot's
// Vector2), so the bundle order and the offsets come out exactly as in Godot.
// Rects are doubles (labels and hit tests only).
import * as Config from "../sim/config";
import { Kind as K, LineSize } from "../sim/config";
import { CMP_EPSILON, PI, TAU, fround, maxf, minf, signf, sortCustom } from "../sim/gdmath";
import * as Geo from "../sim/geo";
import type { PowerNode } from "../sim/power_node";
import type { Sim } from "../sim/sim";
import { Vec2 } from "../sim/vec2";

export const FULL_LOAD = 0.97;
export const W_SMALL = 5.5;
export const W_BIG = 9.0;
/** Play-test 4: the middle line, between the two. */
export const W_MEDIUM = 7.2;
export const LINE_GAP = 11.0;
/** Play-test 3 ("manchmal überschneiden sie sich"): parallel lines closer than
 * this side by side are one bundle too. Two routes between nearby places often
 * run 6-15 px apart; slotted in separate bundles they were pushed onto each
 * other. Together they get slots LINE_GAP apart around their common middle.
 * Wider (2 x LINE_GAP) chains far-apart lines into one bundle and drags them
 * across; test/line_order.test.ts measures both. */
export const BUNDLE_SIDE = 1.5 * LINE_GAP;

/** Gap between two lines on the same connection (they are drawn as one bundle). */
export const TWIN_GAP = 1.5;

/** Lines a-b and c-d join the same two points. */
export function sameEnds(a: number, b: number, c: number, d: number): boolean {
  return (a === c && b === d) || (a === d && b === c);
}

/** Drawn width of a line of this size. */
export function lineWidth(size: number): number {
  return size === LineSize.BIG ? W_BIG : size === LineSize.MEDIUM ? W_MEDIUM : W_SMALL;
}

// --- Piece sizes (world_view.gd 199-225) -----------------------------------------

export function nodeRadius(n: PowerNode): number {
  switch (n.kind) {
    case K.INDUSTRY:
      return 9.0 + n.baseDemand * 1.1;
    case K.HOUSING:
      return 8.0 + n.baseDemand * 1.3;
    case K.COAL:
    case K.NUCLEAR:
      return 12.0;
    case K.GAS:
      return 10.0;
    case K.HUB:
      // Play-test 4: "rework how substations look": a bigger plate the lines
      // run into (was a 6 px ring the lines crossed).
      return 8.0;
    case K.BATTERY:
      return 9.0;
  }
  return 10.0;
}

/** Radius of the ring of supply pips around consumers and coal plants. */
export function ringRadius(n: PowerNode): number {
  return nodeRadius(n) + 7.0;
}

/** Light disc behind the pips. 0 for pieces without a ring. */
export function haloRadius(n: PowerNode): number {
  if (n.isConsumer() || n.kind === K.COAL || n.kind === K.NUCLEAR || n.kind === K.GAS) return ringRadius(n) + 4.0;
  return 0.0;
}

/** Everything a node draws (rings, timer, piece depth). Labels keep out of it. */
export function nodeExtent(n: PowerNode): number {
  if (n.isConsumer()) return haloRadius(n) + 1.0 + (n.pressure > 0.005 ? 9.0 : 0.0);
  switch (n.kind) {
    case K.COAL:
    case K.NUCLEAR:
    case K.GAS:
      return haloRadius(n) + 2.0;
    case K.HUB:
      return 11.0;
  }
  return nodeRadius(n) + 7.0;
}

// --- Rects (Godot Rect2 semantics, in doubles) -------------------------------------

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function rect(x: number, y: number, w: number, h: number): Rect {
  return { x, y, w, h };
}

export function grow(r: Rect, by: number): Rect {
  return { x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 };
}

/** Rect2.intersects(b, include_borders). */
export function intersects(a: Rect, b: Rect, includeBorders = false): boolean {
  if (includeBorders) {
    if (a.x > b.x + b.w) return false;
    if (a.x + a.w < b.x) return false;
    if (a.y > b.y + b.h) return false;
    if (a.y + a.h < b.y) return false;
  } else {
    if (a.x >= b.x + b.w) return false;
    if (a.x + a.w <= b.x) return false;
    if (a.y >= b.y + b.h) return false;
    if (a.y + a.h <= b.y) return false;
  }
  return true;
}

/** Rect2.encloses(b): b lies completely inside a. */
export function encloses(a: Rect, b: Rect): boolean {
  return b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
}

/** Rect2.has_point(p): the far edges are outside. */
export function hasPoint(r: Rect, px: number, py: number): boolean {
  if (px < r.x || py < r.y) return false;
  if (px >= r.x + r.w || py >= r.y + r.h) return false;
  return true;
}

/** Rect2.expand(p). */
export function expand(r: Rect, px: number, py: number): Rect {
  const x0 = Math.min(r.x, px);
  const y0 = Math.min(r.y, py);
  const x1 = Math.max(r.x + r.w, px);
  const y1 = Math.max(r.y + r.h, py);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Rect2(a, ZERO).expand(b): the box of one segment. */
export function segBox(a: Vec2, b: Vec2): Rect {
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  return { x: x0, y: y0, w: Math.max(a.x, b.x) - x0, h: Math.max(a.y, b.y) - y0 };
}

export const BOARD: Rect = { ...Config.BOARD };
export const BALANCE: Rect = { ...Config.BALANCE };

// --- Shapes (world_view.gd 229-263) -------------------------------------------------

export function roundedRect(r: Rect, radius: number): Vec2[] {
  const out: Vec2[] = [];
  const corners: [number, number, number][] = [
    [r.x + r.w - radius, r.y + radius, -PI / 2],
    [r.x + r.w - radius, r.y + r.h - radius, 0.0],
    [r.x + radius, r.y + r.h - radius, PI / 2],
    [r.x + radius, r.y + radius, PI],
  ];
  for (const [cx, cy, a0] of corners) {
    for (let k = 0; k < 7; k++) {
      const a = a0 + (k * (PI / 2)) / 6.0;
      out.push(new Vec2(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius));
    }
  }
  return out;
}

export function circle(cx: number, cy: number, r: number, n = 28): Vec2[] {
  const out: Vec2[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k * TAU) / n;
    out.push(new Vec2(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
  }
  return out;
}

export function centroid(poly: readonly Vec2[]): Vec2 {
  let x = 0;
  let y = 0;
  for (const p of poly) {
    x += p.x;
    y += p.y;
  }
  const n = Math.max(1, poly.length);
  return new Vec2(x / n, y / n);
}

/**
 * The part of `poly` inside the convex polygon `clip` (Sutherland-Hodgman).
 * Godot uses Geometry2D.intersect_polygons (Clipper), which can return several
 * pieces; this returns one polygon whose pieces may be joined by zero-width
 * seams along the clip edge. Filled, both look the same. Empty: [].
 */
export function clipToConvex(poly: readonly Vec2[], clip: readonly Vec2[]): Vec2[][] {
  // Orientation of the clip polygon, so "inside" works for either winding.
  let area = 0;
  for (let i = 0; i < clip.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    area += a.x * b.y - b.x * a.y;
  }
  const sgn = area >= 0 ? 1 : -1;
  let out: { x: number; y: number }[] = poly.map((p) => ({ x: p.x, y: p.y }));
  for (let i = 0; i < clip.length && out.length > 0; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const side = (p: { x: number; y: number }): number => sgn * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j++) {
      const cur = input[j];
      const prev = input[(j + input.length - 1) % input.length];
      const sc = side(cur);
      const sp = side(prev);
      if (sc >= 0) {
        if (sp < 0) out.push(cut(prev, cur, sp, sc));
        out.push(cur);
      } else if (sp >= 0) {
        out.push(cut(prev, cur, sp, sc));
      }
    }
  }
  if (out.length < 3) return [];
  return [out.map((p) => new Vec2(p.x, p.y))];
}

function cut(p: { x: number; y: number }, q: { x: number; y: number }, sp: number, sq: number): { x: number; y: number } {
  const t = sp / (sp - sq);
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
}

// --- Path helpers (world_view.gd 265-277, 747) ----------------------------------------

export function segLens(path: readonly Vec2[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < path.length - 1; i++) out.push(path[i].distanceTo(path[i + 1]));
  return out;
}

export function pointAlong(path: readonly Vec2[], lens: readonly number[], dist: number): Vec2 {
  for (let i = 0; i < lens.length; i++) {
    if (dist <= lens[i] || i === lens.length - 1) {
      const t = Math.min(Math.max(dist / Math.max(lens[i], 0.001), 0.0), 1.0);
      return path[i].lerp(path[i + 1], t);
    }
    dist -= lens[i];
  }
  return path[path.length - 1];
}

export function shifted(path: readonly Vec2[], dx: number, dy: number): Vec2[] {
  const d = new Vec2(dx, dy);
  return path.map((p) => p.add(d));
}

/** Vector2.orthogonal(): (y, -x). */
export function orthogonal(v: Vec2): Vec2 {
  return new Vec2(v.y, -v.x);
}

/** Geometry2D.line_intersects_line in float32 (core/math/geometry_2d.h). */
export function lineIntersectsLine(fromA: Vec2, dirA: Vec2, fromB: Vec2, dirB: Vec2): Vec2 | null {
  const f = fround;
  const denom = f(f(dirB.y * dirA.x) - f(dirB.x * dirA.y));
  if (Math.abs(denom) < CMP_EPSILON) return null; // parallel
  const v = fromA.sub(fromB);
  const t = f(f(f(dirB.x * v.y) - f(dirB.y * v.x)) / denom);
  return fromA.add(dirA.mul(t));
}

// --- Line paths (world_view.gd 489-691) -----------------------------------------------

/** A segment of a cleaned line path: [line id, index in the clean path, a, b]. */
interface Seg {
  id: number;
  i: number;
  a: Vec2;
  b: Vec2;
}

let _nextSimId = 1;
const _simIds = new WeakMap<object, number>();

/** Stand-in for Object.get_instance_id(): a stable number per sim object. */
export function instanceId(o: object): number {
  let id = _simIds.get(o);
  if (id === undefined) {
    id = _nextSimId++;
    _simIds.set(o, id);
  }
  return id;
}

const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);

function mix(h: number, x: number): number {
  h = Math.imul(h ^ x, 0x01000193);
  return h >>> 0;
}

/** Changes whenever the set of lines or one of their routes changes
 * (world_view.gd _lines_key: hash of instance id, line ids and paths). */
export function linesKey(sim: Sim): number {
  let h = mix(0x811c9dc5, instanceId(sim));
  for (const line of sim.lines.values()) {
    h = mix(h, line.id);
    h = mix(h, line.path.length);
    for (const p of line.path) {
      _f32[0] = p.x;
      h = mix(h, _u32[0]);
      _f32[0] = p.y;
      h = mix(h, _u32[0]);
    }
  }
  return h;
}

/** How long before a node a shifted line end bends into the node's centre. */
function fanLen(sim: Sim, nodeId: number): number {
  const n = sim.nodes.get(nodeId);
  return n === undefined ? 14.0 : nodeRadius(n) + 6.0;
}

function findRoot(parent: number[], i: number): number {
  while (parent[i] !== i) {
    parent[i] = parent[parent[i]];
    i = parent[i];
  }
  return i;
}

/**
 * Same direction (or opposite), on the same line, and sharing a stretch.
 * Inlined float32 arithmetic (no allocation): this runs for every pair of
 * segments, the same operations and roundings as the Vector2 code in Godot.
 */
export function segsOverlap(s1: Seg, s2: Seg, side = 2.5): boolean {
  const f = fround;
  const ax = s1.a.x;
  const ay = s1.a.y;
  const d1x = f(s1.b.x - ax);
  const d1y = f(s1.b.y - ay);
  const d2x = f(s2.b.x - s2.a.x);
  const d2y = f(s2.b.y - s2.a.y);
  const len1 = f(Math.sqrt(f(f(d1x * d1x) + f(d1y * d1y))));
  const l2sq = f(f(d2x * d2x) + f(d2y * d2y));
  const len2 = f(Math.sqrt(l2sq));
  if (len1 < 1.0 || len2 < 1.0) return false;
  const ux = f(d1x / len1);
  const uy = f(d1y / len1);
  // d2.normalized(): l != 0 here (len2 >= 1).
  const l = f(Math.sqrt(l2sq));
  const n2x = f(d2x / l);
  const n2y = f(d2y / l);
  if (Math.abs(f(f(ux * n2y) - f(uy * n2x))) > 0.02) return false;
  const wx = f(s2.a.x - ax);
  const wy = f(s2.a.y - ay);
  if (Math.abs(f(f(ux * wy) - f(uy * wx))) > side) return false;
  const t0 = f(f(ux * wx) + f(uy * wy));
  const vx = f(s2.b.x - ax);
  const vy = f(s2.b.y - ay);
  const t1 = f(f(ux * vx) + f(uy * vy));
  const overlap = minf(len1, maxf(t0, t1)) - maxf(0.0, minf(t0, t1));
  return overlap > 8.0;
}

/** Where a line leaves a bundle at vertex v: signed by the side it turns to. */
export function exitKey(path: readonly Vec2[], v: number, own: Set<number>, outward: Vec2, nrm: Vec2, depth: number): number {
  let q: Vec2 | null = null;
  if (v > 0 && !own.has(v - 1)) q = path[v - 1];
  else if (v < path.length - 1 && !own.has(v)) q = path[v + 1];
  if (q === null) return 0.0; // the line ends here
  const d = q.sub(path[v]).normalized();
  const turn = Math.atan2(d.dot(nrm), d.dot(outward));
  if (Math.abs(turn) < 0.05) return 0.0;
  // Depth in steps of 4 px outweighs the angle (at most PI < 4).
  return signf(turn) * (Math.floor(depth / 4.0) * 4.0 + Math.abs(turn));
}

/**
 * Sort key per line of one bundle: higher key = slot further toward the
 * +normal side (normal = ref_dir.orthogonal()). Each bundle end the line
 * leaves at adds the side it turns to, weighted by how far inside the bundle
 * it leaves (inner exits must sit outermost) and then by how sharply it turns.
 * A line that ends or runs straight on adds 0.
 */
function bundleKeys(members: number[], segs: Seg[], clean: Map<number, Vec2[]>, u: Vec2): Map<number, number> {
  const nrm = orthogonal(u);
  const o = segs[members[0]].a;
  let lo = Infinity;
  let hi = -Infinity;
  // id -> [lo_t, lo_vertex, hi_t, hi_vertex, own segment indices]
  const ends = new Map<number, { loT: number; loV: number; hiT: number; hiV: number; own: Set<number> }>();
  for (const m of members) {
    const s = segs[m];
    let e = ends.get(s.id);
    if (e === undefined) {
      e = { loT: Infinity, loV: -1, hiT: -Infinity, hiV: -1, own: new Set() };
      ends.set(s.id, e);
    }
    e.own.add(s.i);
    for (let k = 0; k < 2; k++) {
      const t = u.dot((k === 0 ? s.a : s.b).sub(o));
      lo = minf(lo, t);
      hi = maxf(hi, t);
      if (t < e.loT) {
        e.loT = t;
        e.loV = s.i + k;
      }
      if (t > e.hiT) {
        e.hiT = t;
        e.hiV = s.i + k;
      }
    }
  }
  const keys = new Map<number, number>();
  for (const [id, e] of ends) {
    const path = clean.get(id)!;
    keys.set(id, exitKey(path, e.loV, e.own, u.neg(), nrm, e.loT - lo) + exitKey(path, e.hiV, e.own, u, nrm, hi - e.hiT));
  }
  return keys;
}

/**
 * Schweizer Netzplan (Henrik, 2026-12-21): "would be cooler if they go to the
 * centre of the circle". A route's last bend can lie under the station's ring:
 * then only the slanted piece shows, and it points past the middle. Such a
 * bend is left out, so the line runs straight to the centre. `ra`, `rb`: how
 * far around the first and last point a bend counts as hidden.
 */
export function aimAtCentres(path: readonly Vec2[], ra: number, rb: number): Vec2[] {
  const out = path.slice();
  if (out.length > 2 && out[1].distanceTo(out[0]) <= ra) out.splice(1, 1);
  if (out.length > 2 && out[out.length - 2].distanceTo(out[out.length - 1]) <= rb) out.splice(-2, 1);
  // Never drawn across a mountain the route goes around.
  return out.length < path.length && Geo.pathBlockedBy(out) !== "" && Geo.pathBlockedBy(path) === "" ? path.slice() : out;
}

/** aimAtCentres with the ring sizes of the two places a line joins. */
export function aimedPath(path: readonly Vec2[], a: PowerNode | undefined, b: PowerNode | undefined): Vec2[] {
  const hidden = (n: PowerNode | undefined): number => (n === undefined ? 0 : ringRadius(n) + 4.0);
  return aimAtCentres(path, hidden(a), hidden(b));
}

/**
 * Shifts each segment sideways by its own offset and joins neighbours at the
 * crossing of their shifted lines, so bends stay clean. A shifted end bends
 * into the node centre over the last fanA / fanB pixels, so bundles fan into
 * a city instead of stopping beside it.
 */
export function offsetSegments(path: readonly Vec2[], offs: readonly number[], fanA = 0.0, fanB = 0.0): Vec2[] {
  if (path.length < 2) return path.slice();
  const out: Vec2[] = [];
  const last = path.length - 1;
  for (let i = 0; i < path.length; i++) {
    if (i === 0 || i === last) {
      const k = i === 0 ? 0 : i - 1;
      const off = offs[k];
      const seg = path[k + 1].sub(path[k]);
      const sh = path[i].add(orthogonal(seg.normalized()).mul(off));
      const fan = minf(i === 0 ? fanA : fanB, seg.length() * 0.4);
      if (Math.abs(off) < 0.5 || fan < 1.0) {
        out.push(sh);
        continue;
      }
      const inward = seg.normalized().mul(i === 0 ? fan : -fan);
      if (i === 0) {
        out.push(path[i]);
        out.push(sh.add(inward));
      } else {
        out.push(sh.add(inward));
        out.push(path[i]);
      }
      continue;
    }
    const n1 = orthogonal(path[i].sub(path[i - 1]).normalized());
    const n2 = orthogonal(path[i + 1].sub(path[i]).normalized());
    const o1 = offs[i - 1];
    const o2 = offs[i];
    const p1 = path[i - 1].add(n1.mul(o1));
    const p2 = path[i].add(n2.mul(o2));
    let hit = lineIntersectsLine(p1, path[i].sub(path[i - 1]), p2, path[i + 1].sub(path[i]));
    // Nearly straight joins put the crossing far away: use the midpoint then.
    if (hit === null || hit.distanceTo(path[i]) > maxf(Math.abs(o1), Math.abs(o2)) * 4.0 + 1.0) {
      hit = path[i].add(n1.mul(o1).add(n2.mul(o2)).div(2.0));
    }
    out.push(hit);
  }
  return out;
}

/**
 * The drawn line paths and their bounding boxes, rebuilt only when the set of
 * lines or a route changes (world_view.gd _paths_key / _ensure_paths).
 *
 * Lines whose routes run along the same stretch (also lines between different
 * places) are drawn side by side like metro lines. Slot order inside a bundle:
 * a line that leaves the bundle toward the +normal side gets a +normal slot;
 * lines that leave further inside the bundle sit further out, so they never
 * cut across a line that goes on. The order only depends on the geometry and
 * the line ids, so it is the same every time.
 */
export class LinePaths {
  /** line id -> path with the parallel offset applied (also used for hit tests) */
  drawnPaths = new Map<number, Vec2[]>();
  /** line id -> bounding box of its drawn path */
  pathBoxes = new Map<number, Rect>();
  /** Which lines drawnPaths was built for. */
  key = 0;
  /** How often compute() ran (tests check it is not every frame). */
  computes = 0;
  private _toCentres = false;

  /** Lines point at the middle of their stations (aimAtCentres). */
  setToCentres(on: boolean): void {
    if (this._toCentres === on) return;
    this._toCentres = on;
    this.key = 0; // rebuild with the next ensure()
  }

  /** Rebuilds drawnPaths only if a line was added, removed or rerouted. */
  ensure(sim: Sim): void {
    if (linesKey(sim) !== this.key || this.drawnPaths.size !== sim.lines.size) this.compute(sim);
  }

  compute(sim: Sim): void {
    this.computes += 1;
    this.drawnPaths.clear();
    this.pathBoxes.clear();
    this.key = linesKey(sim);
    // 1) All non-empty segments: [line_id, index in clean path, a, b].
    const clean = new Map<number, Vec2[]>();
    const segs: Seg[] = [];
    for (const line of sim.lines.values()) {
      const path: Vec2[] = [];
      for (const p of line.path) {
        if (path.length === 0 || path[path.length - 1].distanceTo(p) > 0.5) path.push(p);
      }
      clean.set(line.id, path);
    }
    if (this._toCentres) aimAll(sim, clean);
    for (const [id, path] of clean) {
      for (let i = 0; i < path.length - 1; i++) segs.push({ id, i, a: path[i], b: path[i + 1] });
    }
    // 2) Group overlapping collinear segments of different lines (union-find).
    const parent: number[] = [];
    for (let i = 0; i < segs.length; i++) parent.push(i);
    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) {
        if (segs[i].id !== segs[j].id && segsOverlap(segs[i], segs[j], BUNDLE_SIDE)) {
          const ri = findRoot(parent, i);
          const rj = findRoot(parent, j);
          if (ri !== rj) parent[rj] = ri;
        }
      }
    }
    const groups = new Map<number, number[]>();
    for (let i = 0; i < segs.length; i++) {
      const r = findRoot(parent, i);
      let g = groups.get(r);
      if (g === undefined) {
        g = [];
        groups.set(r, g);
      }
      g.push(i);
    }
    // 3) Slots inside each group, measured along one shared normal.
    const offsets = new Map<number, number[]>();
    for (const [id, path] of clean) offsets.set(id, new Array<number>(Math.max(0, path.length - 1)).fill(0.0));
    for (const members of groups.values()) {
      if (members.length < 2) continue;
      const m0 = segs[members[0]];
      const refDir = m0.b.sub(m0.a).normalized();
      const keys = bundleKeys(members, segs, clean, refDir);
      const ids = [...keys.keys()];
      // Where each line runs across the bundle now (along the shared normal):
      // routes of nearby places are not exactly on one line.
      const nrm = orthogonal(refDir);
      const across = new Map<number, number>();
      for (const m of members) {
        const s = segs[m];
        if (!across.has(s.id)) across.set(s.id, nrm.dot(s.a.add(s.b).div(2.0).sub(m0.a)));
      }
      // Same exit key: the line already further toward +normal keeps that side,
      // so lines that were side by side are not swapped (that made them cross).
      const key = (x: number): number => keys.get(x)!;
      const at = (x: number): number => across.get(x)!;
      sortCustom(ids, (x, y) => key(x) < key(y) || (key(x) === key(y) && (at(x) < at(y) - 0.5 || (Math.abs(at(x) - at(y)) <= 0.5 && x < y))));
      let lo = Infinity;
      let hi = -Infinity;
      for (const id of ids) {
        lo = minf(lo, at(id));
        hi = maxf(hi, at(id));
      }
      const mid = (lo + hi) / 2.0;
      // Slot positions across the bundle. Play-test 4: "two lines on the same
      // connection should be bundled, close together": neighbours that join the
      // same two points sit edge to edge (TWIN_GAP between them), others
      // LINE_GAP apart as before.
      const pos: number[] = [0.0];
      for (let k = 1; k < ids.length; k++) {
        const la = sim.lines.get(ids[k - 1])!;
        const lb = sim.lines.get(ids[k])!;
        const twins = sameEnds(la.a, la.b, lb.a, lb.b);
        pos.push(pos[k - 1] + (twins ? (lineWidth(la.size) + lineWidth(lb.size)) / 2.0 + TWIN_GAP : LINE_GAP));
      }
      const centre = pos[pos.length - 1] / 2.0;
      for (const m of members) {
        const s = segs[m];
        const dir = s.b.sub(s.a).normalized();
        const flip = dir.dot(refDir) > 0.0 ? 1.0 : -1.0;
        const slot = ids.indexOf(s.id);
        // Target track across the bundle, minus where this segment already is.
        const target = mid + pos[slot] - centre;
        const here = nrm.dot(s.a.add(s.b).div(2.0).sub(m0.a));
        offsets.get(s.id)![s.i] = (target - here) * flip;
      }
    }
    for (const [id, path] of clean) {
      const line = sim.lines.get(id)!;
      const drawn = offsetSegments(path, offsets.get(id)!, fanLen(sim, line.a), fanLen(sim, line.b));
      this.drawnPaths.set(id, drawn);
      let box: Rect = drawn.length > 0 ? { x: drawn[0].x, y: drawn[0].y, w: 0, h: 0 } : { x: 0, y: 0, w: 0, h: 0 };
      for (const p of drawn) box = expand(box, p.x, p.y);
      this.pathBoxes.set(id, box);
    }
  }
}

/** aimedPath for every line that runs alone (or only beside lines between the
 * same two places). One that shares a stretch with other lines keeps its
 * route, or it would leave the bundle at a slant and cut across it. */
function aimAll(sim: Sim, clean: Map<number, Vec2[]>): void {
  const shares = (p: readonly Vec2[], q: readonly Vec2[]): boolean => {
    for (let i = 0; i < p.length - 1; i++) {
      for (let j = 0; j < q.length - 1; j++) if (segsOverlap({ id: 0, i, a: p[i], b: p[i + 1] }, { id: 1, i: j, a: q[j], b: q[j + 1] }, BUNDLE_SIDE)) return true;
    }
    return false;
  };
  const aimed = new Map<number, Vec2[]>();
  for (const [id, path] of clean) {
    const l = sim.lines.get(id)!;
    const straight = aimedPath(path, sim.nodes.get(l.a), sim.nodes.get(l.b));
    if (straight.length === path.length) continue;
    const alone = [...clean].every(([other, q]) => {
      const o = sim.lines.get(other)!;
      return other === id || sameEnds(l.a, l.b, o.a, o.b) || (!shares(path, q) && !shares(straight, q));
    });
    if (alone) aimed.set(id, straight);
  }
  for (const [id, path] of aimed) clean.set(id, path);
}

/** Two drawn paths run side by side from end to end. */
function sideBySide(p: readonly Vec2[], q: readonly Vec2[]): boolean {
  return p.length === q.length && p.every((v, i) => v.distanceTo(q[i]) <= BUNDLE_SIDE);
}

/** The soft casings around built lines between the same two points: a middle
 * path and a width per bundle. Only lines that really run side by side share
 * one: the player picks the bend, so two lines between the same points can go
 * around a mountain on different sides (one band around both was a huge oval). */
export function twinBands(sim: Sim, drawnPaths: ReadonlyMap<number, Vec2[]>): { path: Vec2[]; width: number }[] {
  const connections = new Map<string, { path: Vec2[]; w: number }[][]>();
  for (const l of sim.lines.values()) {
    const drawn = drawnPaths.get(l.id);
    if (l.auto || drawn === undefined || drawn.length < 2) continue;
    const key = l.a < l.b ? `${l.a}-${l.b}` : `${l.b}-${l.a}`;
    // Lines run a->b or b->a: all from the lower id to the higher one.
    const member = { path: l.a < l.b ? drawn : [...drawn].reverse(), w: lineWidth(l.size) };
    // Joins every bundle it touches: a middle line connects its neighbours.
    const bundles = connections.get(key) ?? [];
    const touches = (b: { path: Vec2[] }[]): boolean => b.some((m) => sideBySide(m.path, member.path));
    connections.set(key, [...bundles.filter((b) => !touches(b)), [...bundles.filter(touches).flat(), member]]);
  }
  const bands: { path: Vec2[]; width: number }[] = [];
  for (const bundle of [...connections.values()].flat()) {
    if (bundle.length < 2) continue;
    const n = bundle[0].path.length;
    const mid: Vec2[] = [];
    for (let i = 0; i < n; i++) {
      let x = 0;
      let y = 0;
      for (const m of bundle) {
        x += m.path[i].x;
        y += m.path[i].y;
      }
      mid.push(new Vec2(x / bundle.length, y / bundle.length));
    }
    let spread = 0;
    for (const m of bundle) spread = Math.max(spread, m.path[Math.floor(n / 2)].distanceTo(mid[Math.floor(n / 2)]));
    // Only the side-by-side stretch: the first and last pieces fan out into
    // the nodes, a casing there would stick out past them.
    bands.push({ path: n >= 4 ? mid.slice(1, n - 1) : mid, width: 2.0 * spread + Math.max(...bundle.map((m) => m.w)) + 4.0 });
  }
  return bands;
}

// --- Hit tests (world_view.gd 1480-1501) -------------------------------------------------

export function nodeAt(sim: Sim, p: Vec2, touchPad = 0.0): number {
  let best = -1;
  let bestD = Infinity;
  for (const n of sim.nodes.values()) {
    const d = n.pos.distanceTo(p);
    if (d <= nodeRadius(n) + 7.0 + touchPad && d < bestD) {
      bestD = d;
      best = n.id;
    }
  }
  return best;
}

export function lineAt(drawnPaths: Map<number, Vec2[]>, p: Vec2, touchPad = 0.0): number {
  let best = -1;
  let bestD = 7.0 + touchPad;
  for (const [id, path] of drawnPaths) {
    for (let i = 0; i < path.length - 1; i++) {
      const c = closestPointToSegment(p, path[i], path[i + 1]);
      const d = Math.hypot(c[0] - p.x, c[1] - p.y);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
  }
  return best;
}

/** Closest point on segment a-b (doubles; hover only). */
function closestPointToSegment(p: Vec2, a: Vec2, b: Vec2): [number, number] {
  const nx = b.x - a.x;
  const ny = b.y - a.y;
  const l2 = nx * nx + ny * ny;
  if (l2 < 1e-20) return [a.x, a.y];
  const d = (nx * (p.x - a.x) + ny * (p.y - a.y)) / l2;
  if (d <= 0.0) return [a.x, a.y];
  if (d >= 1.0) return [b.x, b.y];
  return [a.x + nx * d, a.y + ny * d];
}
