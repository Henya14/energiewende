// Port of the map checks of tests/run_tests.gd that test world_view.gd (they
// were deferred when the simulation tests were ported; see the lists at the
// end of sim_part1.test.ts and sim_part2.test.ts). Runs in Node without a
// canvas: text widths come from a deterministic fake measurer.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { formatFixed, maxf, minf } from "../src/sim/gdmath";
import * as Geo from "../src/sim/geo";
import { PowerNode } from "../src/sim/power_node";
import { Rng } from "../src/sim/random";
import { Sim } from "../src/sim/sim";
import { Geometry2D, Vec2 } from "../src/sim/vec2";
import { simHoursForFrame } from "../src/map/demo";
import { LINE_GAP, TWIN_GAP, W_BIG, W_SMALL, haloRadius, twinBands, intersects, encloses, nodeExtent, BOARD, BALANCE } from "../src/map/geometry";
import type { FontSpec } from "../src/map/layout";
import { LAYOUT_MIN_FRAMES, LabelLayout } from "../src/map/layout";
import { MapView, loadColor } from "../src/map/map_view";
import { hex } from "../src/map/draw";
import { gameDaylight, rotorSpeed } from "../src/map/weather";
import { add, BIG, check, emptySim, K, near, SMALL } from "./gd_helpers";

const v = (x: number, y: number): Vec2 => new Vec2(x, y);

/** Deterministic text measurer: width = chars * size * 0.55, height = size * 1.3. */
function measure(s: string, f: FontSpec): { w: number; h: number } {
  return { w: [...s].length * f.size * 0.55, h: f.size * 1.3 };
}

function newView(): MapView {
  return new MapView(measure);
}

/** run_tests.gd _y_at_x: y of the first horizontal piece that spans x, else INF. */
function _yAtX(path: readonly Vec2[], x: number): number {
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    if (Math.abs(a.y - b.y) < 0.01 && x >= minf(a.x, b.x) && x <= maxf(a.x, b.x)) return a.y;
  }
  return Infinity;
}

/** run_tests.gd _paths_cross: the paths intersect anywhere but at `ignore`. */
function _pathsCross(p1: readonly Vec2[], p2: readonly Vec2[], ignore: Vec2): boolean {
  for (let i = 0; i < p1.length - 1; i++) {
    for (let j = 0; j < p2.length - 1; j++) {
      const hit = Geometry2D.segmentIntersectsSegment(p1[i], p1[i + 1], p2[j], p2[j + 1]);
      if (hit !== null && hit.distanceTo(ignore) > 1.0) return true;
    }
  }
  return false;
}

function pathEq(a: readonly Vec2[], b: readonly Vec2[]): boolean {
  return a.length === b.length && a.every((p, i) => p.equals(b[i]));
}

/** RandomNumberGenerator.randf_range: randf() * (to - from) + from, in float. */
function randfRange(rng: Rng, from: number, to: number): number {
  const r = Math.fround(Math.fround(rng.next()) * 2 ** -32);
  return Math.fround(Math.fround(r * Math.fround(to - from)) + from);
}

/** run_tests.gd _grown_sim (same as in sim_part2.test.ts): a grid that grows
 * like in play, parks in the zones, every new area connected, upgrades taken. */
function _grownSim(days: number, eachStep: (s: Sim) => void): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, 5);
  const rng = new Rng();
  rng.seed(3);
  let steps = 0;
  while (s.day() <= days && s.state !== "won" && steps < 20000) {
    if (s.state === "upgrade") s.chooseUpgrade(0);
    s.advance(0.25);
    steps += 1;
    for (const n of s.nodes.values()) n.pressure = 0.0;
    s.co2Used = 0.0;
    if (steps % 8 === 0) {
      const zones = Geo.zones();
      const z = zones[rng.randiRange(0, zones.length - 1)];
      s.inventory[Sim.BUILD_KEYS[z.kind]] = 1;
      const dx = randfRange(rng, -1, 1);
      const dy = randfRange(rng, -1, 1);
      const r = s.place(z.kind, z.center.add(v(dx, dy).mul(z.radius).mul(0.8)));
      if (r.ok) {
        const p = s.nodes.get(r.nodeId!)!.pos;
        let best = -1;
        for (const n of s.nodes.values()) {
          if (n.isConsumer() && (best === -1 || n.pos.distanceTo(p) < s.nodes.get(best)!.pos.distanceTo(p))) best = n.id;
        }
        s.inventory.line_big = 1;
        s.buildLine(r.nodeId!, best, BIG);
      }
    }
    for (const n of [...s.nodes.values()]) {
      if (n.isConsumer()) {
        let linked = false;
        for (const l of s.lines.values()) {
          if (l.a === n.id || l.b === n.id) {
            linked = true;
            break;
          }
        }
        if (!linked) {
          for (const m of [...s.nodes.values()]) {
            s.inventory.line_small = 1;
            if (m.id !== n.id && s.buildLine(n.id, m.id, SMALL).ok) break;
          }
        }
      }
    }
    eachStep(s);
  }
  return s;
}

/** Every label rect on the board, off the balance bar, not overlapping, not on a piece. */
function checkLayout(view: MapView, s: Sim, withBoard: boolean): void {
  const layout = view.makeLayout();
  check(layout.length >= Math.floor(s.nodes.size / 2), `most labels placed (${layout.length} of ${s.nodes.size} nodes)`);
  for (let i = 0; i < layout.length; i++) {
    const a = layout[i].rect;
    if (withBoard) {
      check(encloses(BOARD, a), `${layout[i].key} stays on the board`);
      check(!intersects(a, BALANCE), `${layout[i].key} keeps off the balance bar`);
    }
    for (let j = i + 1; j < layout.length; j++) {
      check(!intersects(a, layout[j].rect), `${layout[i].key} and ${layout[j].key} do not overlap`);
    }
    for (const n of s.nodes.values()) {
      const qx = Math.min(Math.max(n.pos.x, a.x), a.x + a.w);
      const qy = Math.min(Math.max(n.pos.y, a.y), a.y + a.h);
      check(v(qx, qy).distanceTo(n.pos) >= nodeExtent(n), `${layout[i].key} does not cover ${n.name}`);
    }
  }
}

describe("run_tests.gd map checks (world_view.gd)", () => {
  // run_tests.gd 450-466
  it("test places keep a minimum distance", () => {
    // places spread out: supply rings of neighbours never overlap.
    // The light disc behind each supply ring hides lines under it, so two
    // neighbours whose discs touch would hide the line between them.
    const pts: [string, Vec2, number][] = [];
    for (const place of Geo.PLACES) {
      const n = new PowerNode();
      n.kind = place.kind;
      n.baseDemand = place.demand ?? 0.0;
      pts.push([place.name, Geo.project(place.lon, place.lat), haloRadius(n)]);
    }
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const d = pts[i][1].distanceTo(pts[j][1]);
        const need = pts[i][2] + pts[j][2] + 4.0;
        check(d >= need, `${pts[i][0]} and ${pts[j][0]} are ${formatFixed(d, 0)} px apart, rings need ${formatFixed(need, 0)}`);
      }
    }
  });

  // run_tests.gd 469-491
  it("test labels never overlap in the dense numbers view", () => {
    // labels never overlap each other or a piece, even with all numbers on
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 5);
    s.advance(70.0); // many areas on the map
    const view = newView();
    view.sim = s;
    view.showAllNumbers = true;
    view.showZoneKind = K.WIND;
    view.paths.compute(s);
    checkLayout(view, s, true);
  });

  // run_tests.gd 772-800
  it("test lines sharing a stretch are drawn side by side", () => {
    // lines on a shared stretch side by side
    const s = emptySim();
    const a = add(s, K.HUB, 100);
    const b = add(s, K.HUB, 300);
    const c = s._newNode(K.HUB, v(400, 500), "c");
    const straight = [v(100, 400), v(300, 400)];
    const l1 = s._createLine(a.id, b.id, SMALL, { path: straight, length: 200.0 });
    const l2 = s._createLine(a.id, c.id, SMALL, { path: [v(100, 400), v(300, 400), v(400, 500)], length: 341.0 });
    const l3 = s._createLine(b.id, a.id, BIG, { path: [v(300, 400), v(100, 400)], length: 200.0 });
    const view = newView();
    view.sim = s;
    view.paths.compute(s);
    const ys: number[] = [];
    for (const l of [l1, l2, l3]) ys.push(_yAtX(view.drawnPaths.get(l.id)!, 200.0));
    ys.sort((x, y) => x - y);
    check(ys[2] !== Infinity, `every line has a straight piece at x=200 (${ys})`);
    // Distinct tracks that do not overlap (l1 and l3 join the same points:
    // play-test 4 bundles them edge to edge, see the next test).
    const minGap = W_SMALL + TWIN_GAP - 0.5;
    check(ys[1] - ys[0] >= minGap && ys[2] - ys[1] >= minGap, `three distinct tracks ${ys}`);
    const p2 = view.drawnPaths.get(l2.id)!;
    check(p2[p2.length - 1].distanceTo(v(400, 500)) < 0.5, "the part only l2 uses is not shifted");
    const lone = emptySim();
    const p = add(lone, K.HUB, 100);
    const q = add(lone, K.HUB, 300);
    const only = lone._createLine(p.id, q.id, SMALL, { path: straight, length: 200.0 });
    view.sim = lone;
    view.paths.compute(lone);
    check(pathEq(view.drawnPaths.get(only.id)!, straight), "a single line stays where it is");
  });

  // Play-test 4: "two lines on the same connection should be visibly bundled".
  it("two lines between the same points sit edge to edge, other lines keep LINE_GAP", () => {
    const s = emptySim();
    const a = add(s, K.HUB, 100);
    const b = add(s, K.HUB, 300);
    const straight = [v(100, 400), v(300, 400)];
    const t1 = s._createLine(a.id, b.id, SMALL, { path: straight, length: 200.0 });
    const t2 = s._createLine(b.id, a.id, BIG, { path: [...straight].reverse(), length: 200.0 });
    const view = newView();
    view.sim = s;
    view.paths.compute(s);
    const gap = Math.abs(_yAtX(view.drawnPaths.get(t1.id)!, 200.0) - _yAtX(view.drawnPaths.get(t2.id)!, 200.0));
    expect(gap).toBeCloseTo((W_SMALL + W_BIG) / 2 + TWIN_GAP, 6);
    expect(gap).toBeLessThan(LINE_GAP);
  });

  // Henrik's photo, 2026-12-18: two lines hub - Berlin, one bent up and one
  // bent down around a mountain, had one huge grey oval around both.
  it("the soft band is only around twin lines that run side by side", () => {
    const up = [v(100, 400), v(200, 300), v(400, 400)];
    const down = [v(100, 400), v(200, 500), v(400, 400)];
    const bandsOf = (routes: Vec2[][]) => {
      const s = emptySim();
      const a = add(s, K.HUB, 100);
      const b = add(s, K.HUB, 400);
      routes.forEach((r, i) => {
        // Every second line is built from the other end.
        if (i % 2 === 0) s._createLine(a.id, b.id, SMALL, { path: r, length: 320.0 });
        else s._createLine(b.id, a.id, BIG, { path: [...r].reverse(), length: 320.0 });
      });
      const view = newView();
      view.sim = s;
      view.paths.compute(s);
      return twinBands(s, view.drawnPaths);
    };
    expect(bandsOf([up, down])).toEqual([]);
    // Side by side around the same corner: one narrow band, as before.
    const same = bandsOf([up, up]);
    expect(same).toHaveLength(1);
    expect(same[0].width).toBeLessThan(30);
    // Two together and one on the other way round: a band for the two only.
    for (const routes of [[up, up, down], [up, down, up], [down, up, up]]) {
      const bands = bandsOf(routes);
      expect(bands).toHaveLength(1);
      expect(bands[0].width).toBeLessThan(30);
      for (const p of bands[0].path) expect(p.y).toBeLessThan(410);
    }
    // Two on each way: one band per way.
    expect(bandsOf([up, down, up, down])).toHaveLength(2);
  });

  // run_tests.gd 1228-1253
  it("test lines merging from opposite sides do not cross", () => {
    // lines merging into a bundle from opposite sides keep their side
    const fromNorth = [v(100, 250), v(250, 400), v(400, 400)];
    const fromSouth = [v(100, 550), v(250, 400), v(400, 400)];
    const pastCity = [v(100, 250), v(250, 400), v(700, 400)];
    for (const kase of [
      [fromNorth, fromSouth],
      [fromSouth, fromNorth],
      [pastCity, fromSouth],
      [fromSouth, pastCity],
    ]) {
      const s = emptySim();
      const city = add(s, K.HUB, 400);
      const lines = [];
      for (const path of kase) {
        const start = s._newNode(K.HUB, path[0], "s");
        let goal = city.id;
        if (path[path.length - 1].x > 400) goal = s._newNode(K.HUB, path[path.length - 1], "far").id;
        lines.push(s._createLine(start.id, goal, SMALL, { path, length: 400.0 }));
      }
      const view = newView();
      view.sim = s;
      view.paths.compute(s);
      const north = kase[0][0].y < 400 ? lines[0] : lines[1];
      const south = kase[0][0].y < 400 ? lines[1] : lines[0];
      const pn = view.drawnPaths.get(north.id)!;
      const ps = view.drawnPaths.get(south.id)!;
      const yn = _yAtX(pn, 325.0);
      const ys = _yAtX(ps, 325.0);
      check(yn < ys && ys - yn >= LINE_GAP - 0.5, `line from the north runs above (${formatFixed(yn, 1)} < ${formatFixed(ys, 1)}, ids ${north.id}/${south.id})`);
      check(!_pathsCross(pn, ps, city.pos), `the two lines do not cross (ids ${north.id}/${south.id})`);
      check(ps[ps.length - 1].distanceTo(city.pos) < 0.5, "the ending line fans into the city centre");
      view.paths.compute(s);
      check(_yAtX(view.drawnPaths.get(north.id)!, 325.0) === yn, "same order when drawn again");
    }
  });

  // run_tests.gd 1255-1282: the curves and the WorldView half (the Background
  // half is in sim_part2.test.ts, against src/scenery/model.ts).
  it("test board light follows the game clock smoothly", () => {
    // background and board light follow the game clock, eased
    near(gameDaylight(12.0), 1.0, "noon is day");
    near(gameDaylight(0.0), 0.0, "midnight is night");
    near(gameDaylight(23.0), 0.0, "late evening is night");
    near(gameDaylight(18.0), 0.5, "18:00 is dusk", 0.05);
    check(gameDaylight(7.0) > gameDaylight(6.0) && gameDaylight(6.0) > gameDaylight(5.0), "dawn brightens step by step");
    check(rotorSpeed(0.08) === 0.0, "rotors stand still in a calm");
    check(rotorSpeed(1.0) > rotorSpeed(0.5) && rotorSpeed(0.5) > 0.5, "more wind, faster rotors");
    const s = emptySim(Config.Mode.TOKENS, 12.0);
    const view = newView();
    view.sim = s;
    view.update(0.016);
    near(view.daylight(), 1.0, "MapView: a new game shows its own hour at once");
    s.hourTotal = 24.0; // midnight
    view.update(0.1);
    check(view.daylight() > 0.9, `MapView: no jump to night (${formatFixed(view.daylight(), 2)})`);
    for (let i = 0; i < 300; i++) view.update(1.0 / 30.0);
    check(view.daylight() < 0.05, `MapView: night after ten seconds (${formatFixed(view.daylight(), 2)})`);
  });

  // run_tests.gd 1347-1368, the view part (CountingView.computes).
  it("test long run does not redo line paths every frame", () => {
    // long run: line paths are rebuilt only when the lines change
    const view = newView();
    let frames = 0;
    let changes = 0;
    let lastKey = "";
    const s = _grownSim(4, (sim) => {
      view.sim = sim;
      for (let f = 0; f < 4; f++) {
        // a few frames per sim step
        view.paths.ensure(sim);
        frames += 1;
      }
      const key = String([...sim.lines.keys()]);
      if (key !== lastKey) {
        changes += 1;
        lastKey = key;
      }
      check(view.drawnPaths.size === sim.lines.size, "every line has a drawn path");
    });
    check(s.day() >= 4 && s.lines.size >= 15, `the grid grew (day ${s.day()}, ${s.lines.size} lines)`);
    check(view.paths.computes <= changes + 1, `paths rebuilt ${view.paths.computes} times for ${changes} changes in ${frames} frames`);
    // A line taken away is gone from the drawing in the next frame.
    const someId = [...s.lines.keys()].filter((id) => !s.lines.get(id)!.auto && !s.lines.get(id)!.prebuilt)[0];
    s.removeLine(someId);
    view.paths.ensure(s);
    check(!view.drawnPaths.has(someId), "a removed line is not drawn any more");
  }, 60000);

  // run_tests.gd 1370-1389
  it("test label layout only checks nearby pieces", () => {
    // label layout tests each spot against nearby pieces only
    const s = _grownSim(3, () => {});
    const view = newView();
    view.sim = s;
    view.showAllNumbers = true;
    view.paths.compute(s);
    const layout = view.makeLayout();
    check(layout.length >= Math.floor(s.nodes.size / 2), `most labels still placed (${layout.length} of ${s.nodes.size} nodes)`);
    const avg = view.labels.solidSeen / Math.max(1, view.labels.hardHits);
    check(avg < s.nodes.size / 3.0, `a spot is checked against ${formatFixed(avg, 1)} of ${s.nodes.size} pieces on average`);
    checkLayout(view, s, false);
  }, 60000);

  // run_tests.gd 1391-1418
  it("test slow frames neither skip game time nor layout every frame", () => {
    // slow frames: bounded game time per frame, labels not every frame.
    // A 60 s gap (browser tab in the background) at 2x used to be 19 game
    // hours in one frame: hundreds of flow solves at once and a skipped day.
    const h = simHoursForFrame(60.0, Config.SPEEDS[3]);
    check(h <= ((0.1 * 24.0) / Config.REAL_SECONDS_PER_DAY) * 2.0 + 0.0001, `60 s frame advances ${formatFixed(h, 3)} game hours`);
    near(simHoursForFrame(1.0 / 60.0, Config.SPEEDS[2]), 24.0 / Config.REAL_SECONDS_PER_DAY / 60.0, "a normal frame keeps the normal speed", 0.00001);
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 5);
    const hour = s.hourTotal;
    s.advance(simHoursForFrame(600.0, Config.SPEEDS[3]));
    check(s.state === "running" && s.hourTotal - hour < 0.2, `no day skipped after a long gap (${formatFixed(s.hourTotal - hour, 2)} h)`);
    // Frames of 0.5 s each: the layout waits a few frames instead of running every frame.
    const view = newView();
    view.sim = s;
    const sig = LabelLayout.signature(view);
    view.labels.layoutSig = sig;
    let runs = 0;
    for (let f = 0; f < 30; f++) {
      view.update(0.5);
      if (view.labels.layoutDue(sig)) {
        runs += 1;
        view.labels.layoutAge = 0.0;
        view.labels.layoutFrames = 0;
      }
    }
    check(runs <= Math.floor(30 / LAYOUT_MIN_FRAMES), `labels laid out ${runs} times in 30 slow frames`);
    view.labels.layoutSig = "other";
    check(view.labels.layoutDue(sig), "a visible change lays out at once");
  });

  // run_tests.gd 1654-1660
  it("test line colour follows load", () => {
    // play-test 2: line colour by load
    const eq = (a: readonly number[], b: readonly number[]): boolean => a.every((x, i) => Math.abs(x - b[i]) < 0.00001);
    check(eq(loadColor(0.2), hex(Config.C_GREEN)), "low load is green");
    check(eq(loadColor(0.8), hex(Config.C_AMBER)), "80 % is amber");
    check(eq(loadColor(1.0), hex(Config.C_DANGER)), "full is red");
    check(loadColor(0.9)[0] > loadColor(0.6)[0] - 0.01 && loadColor(0.9)[1] < loadColor(0.6)[1], "redder as it fills");
  });

  // run_tests.gd 1742-1764, the view part (net_signature).
  it("test map redraws when the grid changes", () => {
    // map layers: the grid redraws after every change
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3);
    const view = newView();
    view.sim = s;
    const sigs = [view.netSignature()];
    check(!sigs[0].includes("%"), "the signature is built (no failed format): " + sigs[0]);
    const keys = [...s.nodes.keys()];
    const a = keys[0];
    const b = keys[1];
    s.inventory["line_small"] = 5;
    check(s.buildLine(a, b, SMALL).ok, "a line is built");
    sigs.push(view.netSignature());
    s.undo();
    sigs.push(view.netSignature());
    view.hoverNode = a;
    sigs.push(view.netSignature());
    view.showAllNumbers = true;
    sigs.push(view.netSignature());
    view.hoverUpgrade = true;
    sigs.push(view.netSignature());
    for (let i = 1; i < sigs.length; i++) check(sigs[i] !== sigs[i - 1], `change ${i} gives a new signature`);
  });
});

describe("names of the wind and solar zones", () => {
  it("Parndorfer Platte keeps its name next to Wien, the border point and a storage", () => {
    try {
      const s = new Sim();
      s.start(Config.Mode.TOKENS, 3, "at");
      const i = Geo.zones().findIndex((z) => z.name === "Parndorfer Platte");
      s._newNode(K.BATTERY, Geo.zones()[i].center.add(v(-93, 20)), "Speicher");
      const view = newView();
      view.sim = s;
      view.showZoneKind = K.WIND;
      view.paths.compute(s);
      const label = view.makeLayout().find((g) => g.key === `z${i}`);
      expect(label?.rows.map((r) => r.text)).toEqual(["Parndorfer Platte", "160 %"]);
    } finally {
      Geo.setCountry("de");
    }
  });

  // Henrik, 2026-12-18 (screenshot): the second wind zone in Austria had none.
  for (const country of ["de", "at", "dk", "fr", "gb", "it", "pl"]) {
    it(`${country}: every zone has its name on the map at the start`, () => {
      try {
        for (const kind of [K.WIND, K.SOLAR]) {
          const s = new Sim();
          s.start(Config.Mode.TOKENS, 1, country);
          const view = newView();
          view.sim = s;
          view.showZoneKind = kind;
          view.paths.compute(s);
          const shown = view.makeLayout().map((g) => g.key);
          Geo.zones().forEach((z, i) => {
            if (z.kind === kind) expect(shown, z.name).toContain(`z${i}`);
          });
        }
      } finally {
        Geo.setCountry("de");
      }
    });
  }
});
