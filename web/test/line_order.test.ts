// Play-test 3: "die Trassen sollen gut geordnet sein, manchmal überschneiden sie
// einander". 40 random grids built like a player does (lines to one of the
// nearest places): no two lines may run on top of each other.
// Before BUNDLE_SIDE: 24 such overlaps and 58 crossings in these grids.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";
import { LinePaths, lineWidth, nodeRadius, ringRadius } from "../src/map/geometry";
import { Vec2 } from "../src/sim/vec2";
import { Rng } from "../src/sim/random";

function distSeg(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = b.sub(a); const l = ab.dot(ab);
  const t = l < 1e-9 ? 0 : Math.max(0, Math.min(1, p.sub(a).dot(ab) / l));
  return p.distanceTo(a.add(ab.mul(t)));
}
function distPath(p: Vec2, path: Vec2[]): number {
  let d = Infinity;
  for (let i = 0; i < path.length - 1; i++) d = Math.min(d, distSeg(p, path[i], path[i + 1]));
  return d;
}
function parallelAt(p: Vec2, d: Vec2, path: Vec2[]): boolean {
  let best = Infinity, bi = 0;
  for (let i = 0; i < path.length - 1; i++) { const x = distSeg(p, path[i], path[i + 1]); if (x < best) { best = x; bi = i; } }
  const e = path[bi + 1].sub(path[bi]);
  if (d.length() < 1e-6 || e.length() < 1e-6) return false;
  return Math.abs(d.normalized().cross(e.normalized())) < 0.17; // under ~10 degrees
}
function measure(sim: Sim, lp: LinePaths) {
  const res: { a: number; b: number; at: string; len: number; kind: string }[] = [];
  const lines = [...sim.lines.values()];
  for (const la of lines) {
    const pa = lp.drawnPaths.get(la.id)!;
    for (const lb of lines) {
      if (lb.id <= la.id) continue;
      const pb = lp.drawnPaths.get(lb.id)!;
      const near = (la.size === lb.size ? lineWidth(la.size) : (lineWidth(la.size) + lineWidth(lb.size)) / 2) - 0.5;
      let run = 0; let first: Vec2 | null = null; let total = 0;
      for (let i = 0; i < pa.length - 1; i++) {
        const segLen = pa[i].distanceTo(pa[i + 1]);
        for (let s = 0; s <= segLen; s += 2) {
          const p = pa[i].add(pa[i + 1].sub(pa[i]).mul(segLen < 1e-6 ? 0 : s / segLen));
          let skip = false;
          for (const nid of [la.a, la.b, lb.a, lb.b]) {
            const n = sim.nodes.get(nid)!;
            if (p.distanceTo(n.pos) < nodeRadius(n) + 18) skip = true;
          }
          if (!skip && distPath(p, pb) < near && parallelAt(p, pa[i + 1].sub(pa[i]), pb)) { total += 2; if (!first) first = p; }
        }
      }
      if (total >= 6) {
        const shared = [la.a, la.b].some((x) => x === lb.a || x === lb.b);
        res.push({ a: la.id, b: lb.id, at: `${first!.x.toFixed(0)},${first!.y.toFixed(0)}`, len: total, kind: shared ? "shared-node" : "other" });
      }
    }
  }
  return res;
}

function randomGrid(seed: number, extra: number): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed);
  s.inventory = { line_small: 99, line_big: 99, wind: 99, solar: 99, battery: 99, hub: 99, buerger_pv: 0 };
  const rng = new Rng(); rng.seed(seed * 7 + 1);
  // spawn more places
  for (let i = 0; i < 6; i++) { try { s._spawnNext(); } catch { break; } }
  const ids = () => [...s.nodes.keys()];
  // nearest-neighbour style lines like a player
  for (let k = 0; k < extra; k++) {
    const all = ids();
    const a = all[Math.floor((rng.randiRange(0, 9999) / 10000) * all.length)];
    const pa = s.nodes.get(a)!.pos;
    const others = all.filter((x) => x !== a).sort((x, y) => s.nodes.get(x)!.pos.distanceTo(pa) - s.nodes.get(y)!.pos.distanceTo(pa));
    const b = others[Math.floor((rng.randiRange(0, 9999) / 10000) * Math.min(4, others.length))];
    s.buildLine(a, b, (rng.randiRange(0, 9999) / 10000) < 0.3 ? Config.LineSize.BIG : Config.LineSize.SMALL);
  }
  return s;
}

function crossings(sim: Sim, lp: LinePaths): number {
  let n = 0;
  const lines = [...sim.lines.values()];
  for (const la of lines) for (const lb of lines) {
    if (lb.id <= la.id) continue;
    const pa = lp.drawnPaths.get(la.id)!, pb = lp.drawnPaths.get(lb.id)!;
    for (let i = 0; i < pa.length - 1; i++) for (let j = 0; j < pb.length - 1; j++) {
      const a = pa[i], b = pa[i + 1], c = pb[j], d = pb[j + 1];
      const r = b.sub(a), q = d.sub(c), den = r.cross(q);
      if (Math.abs(den) < 1e-6) continue;
      const t = c.sub(a).cross(q) / den, u = c.sub(a).cross(r) / den;
      if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
      const p = a.add(r.mul(t));
      let skip = false;
      for (const nid of [la.a, la.b, lb.a, lb.b]) { const nn = sim.nodes.get(nid)!; if (p.distanceTo(nn.pos) < nodeRadius(nn) + 18) skip = true; }
      if (!skip) n++;
    }
  }
  return n;
}

describe("line order on the map", () => {
  it("parallel lines never run on top of each other, and cross less than before", () => {
    let overlaps = 0;
    let cross = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = randomGrid(seed, 18);
      const lp = new LinePaths();
      lp.compute(s);
      overlaps += measure(s, lp).length;
      cross += crossings(s, lp);
    }
    expect(overlaps).toBe(0);
    expect(cross).toBeLessThanOrEqual(39);
  });
});

// Henrik, 2026-12-21, Schweizer Netzplan: lines point at the centre of the circle.
describe("lines aimed at the station centres", () => {
  const swiss = (s: Sim): LinePaths => {
    const lp = new LinePaths();
    lp.setToCentres(true);
    lp.compute(s);
    return lp;
  };

  it("Civitavecchia to Rom runs straight to both centres; other styles keep the route", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 5, "it");
    const l = [...s.lines.values()].find((x) => [x.a, x.b].some((id) => s.nodes.get(id)!.name === "Rom"))!;
    const route = l.path.map((p) => [p.x, p.y]);
    const plain = new LinePaths();
    plain.compute(s);
    expect(plain.drawnPaths.get(l.id)!.length).toBe(3);
    const aimed = swiss(s).drawnPaths.get(l.id)!;
    expect(aimed.map((p) => [p.x, p.y])).toEqual([route[0], route[route.length - 1]]);
    expect(l.path.map((p) => [p.x, p.y])).toEqual(route); // only the drawing changes
    Geo.setCountry("de");
  });

  it("switching the style rebuilds the drawn paths", () => {
    const s = randomGrid(3, 18);
    const lp = new LinePaths();
    lp.ensure(s);
    lp.ensure(s);
    expect(lp.computes).toBe(1);
    lp.setToCentres(true);
    lp.ensure(s);
    expect(lp.computes).toBe(2);
  });

  it("in 40 grids: no overlaps, hardly more crossings, a good part of the hidden bends gone", () => {
    const sum = { overlaps: [0, 0], cross: [0, 0], hidden: [0, 0] };
    for (let seed = 1; seed <= 40; seed++) {
      const s = randomGrid(seed, 18);
      const plain = new LinePaths();
      plain.compute(s);
      [plain, swiss(s)].forEach((lp, k) => {
        sum.overlaps[k] += measure(s, lp).length;
        sum.cross[k] += crossings(s, lp);
        for (const l of s.lines.values()) {
          // The route's own hidden bends (a fan into the centre is no bend).
          const r = l.path;
          const hidden = r.length > 2 && r[r.length - 2].distanceTo(r[r.length - 1]) <= ringRadius(s.nodes.get(l.b)!) + 4;
          if (hidden && lp.drawnPaths.get(l.id)!.length >= plain.drawnPaths.get(l.id)!.length) sum.hidden[k] += 1;
        }
      });
    }
    expect(sum.overlaps[1]).toBe(0);
    expect(sum.cross[1]).toBeLessThanOrEqual(sum.cross[0] + 1); // 23 instead of 22
    // The rest runs in bundles with other lines and keeps its route (69 of 122).
    expect(sum.hidden[1]).toBeLessThan(sum.hidden[0] * 0.6);
  });
});
