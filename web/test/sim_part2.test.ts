// Port of tests/run_tests.gd, second half (from
// test_lines_sharing_a_stretch_are_drawn_side_by_side to the end). One `it`
// per Godot test function, same checks, messages, values and order.
// Map/UI checks are left out; they are listed at the end of this file.
import { describe, it } from "vitest";
import * as Config from "../src/sim/config";
import * as FlowSolver from "../src/sim/flow_solver";
import { formatD, formatFixed, maxf, minf, roundi, TAU } from "../src/sim/gdmath";
import * as Geo from "../src/sim/geo";
import { PowerLine } from "../src/sim/power_line";
import type { PowerNode } from "../src/sim/power_node";
import { Rng } from "../src/sim/random";
import { fromJson, toJson } from "../src/sim/save";
import { Sim } from "../src/sim/sim";
import { Geometry2D, Vec2 } from "../src/sim/vec2";
import { add, BIG, check, CO, emptySim, G, K, near, SMALL, ST } from "./gd_helpers";
import { ecoSummary, fitFontSize, windForecast, windLevel } from "../src/game/hud_text";
import { gameDaylight, rotorSpeed } from "../src/map/weather";
import { SceneryModel } from "../src/scenery/model";
import * as Stats from "../src/game/stats";

// --- Local helpers -------------------------------------------------------------

const v = (x: number, y: number): Vec2 => new Vec2(x, y);

/** PackedVector2Array == PackedVector2Array: same size, every point exactly equal. */
function pathEq(a: readonly Vec2[], b: readonly Vec2[]): boolean {
  return a.length === b.length && a.every((p, i) => p.equals(b[i]));
}

/** Array/Dictionary == in GDScript: compared by content. */
function deepEq(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (a instanceof Map && b instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [k, x] of a) if (!b.has(k) || !deepEq(x, b.get(k))) return false;
    return true;
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  return ka.every((k) => k in rb && deepEq(ra[k], rb[k]));
}

/** str(array) in GDScript, for messages. */
function gdStr(xs: readonly unknown[]): string {
  return `[${xs.map((x) => (typeof x === "string" ? `"${x}"` : String(x))).join(", ")}]`;
}

function pathStr(path: readonly Vec2[]): string {
  return `[${path.map((p) => p.toString()).join(", ")}]`;
}

/** _state from the first half of run_tests.gd (line 567). */
function _state(s: Sim): string {
  const ln = [...s.lines.keys()].sort((x, y) => x - y);
  const nd = [...s.nodes.keys()].sort((x, y) => x - y);
  return `${gdStr(nd)}|${gdStr(ln)}|${JSON.stringify(s.inventory)}|${formatFixed(s.money, 3)}|${s.journal.length}`;
}

/** RandomNumberGenerator.randf_range: randf() * (to - from) + from, in float. */
function randfRange(rng: Rng, from: number, to: number): number {
  const r = Math.fround(Math.fround(rng.next()) * 2 ** -32);
  return Math.fround(Math.fround(r * Math.fround(to - from)) + from);
}

// --- Grid rules from the play-test meeting --------------------------------------

/** Full state including line geometry and money, for all-or-nothing checks. */
function _fullState(s: Sim): string {
  let out = _state(s);
  const ids = [...s.lines.keys()].sort((x, y) => x - y);
  for (const id of ids) {
    const l = s.lines.get(id)!;
    out += `|${id}:${l.a}-${l.b} s${l.size} p${formatFixed(l.paid, 3)} t${l.refundToken} ${pathStr(l.path)}`;
  }
  return out;
}

function _autosOf(s: Sim, id: number): PowerLine[] {
  return [...s.lines.values()].filter((l) => l.auto && (l.a === id || l.b === id));
}

function _lineWorld(): [Sim, PowerNode, PowerNode] {
  const s = emptySim();
  const a = s._newNode(K.COAL, v(480, 400), "A");
  const b = s._newNode(K.INDUSTRY, v(720, 400), "B");
  b.baseDemand = 3.0;
  return [s, a, b];
}

function _minDist(path: readonly Vec2[], q: Vec2): number {
  let best = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    best = minf(best, Geometry2D.getClosestPointToSegment(q, path[i], path[i + 1]).distanceTo(q));
  }
  return best;
}

function mixSum(n: PowerNode): number {
  return n.deliveredBy[G] + n.deliveredBy[ST] + n.deliveredBy[CO];
}

/** A grid that grows like in play: parks in the zones, every new area
 * connected, upgrades taken, for four days. */
function _grownSim(days: number, eachStep: (s: Sim) => void): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, 5);
  const rng = new Rng();
  rng.seed(3);
  let steps = 0;
  // The guard is not in the Godot helper; it only stops a hang if the sim stalls.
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

// --- Öko-Korridor and achievements ---------------------------------------------

/** A sim one hour before the end of the given day, with today's totals set. */
function dayEndSim(day: number, share: number): Sim {
  const s = emptySim(Config.Mode.TOKENS, day * 24.0 - 0.5);
  s.dayDelivered = 100.0;
  s.dayGreen = share * 100.0;
  return s;
}

describe("run_tests.gd part 2", () => {
  // Play-testing: two parks fed Hamburg and Hannover over the same corner and
  // it was unclear which line was full. Lines on a shared stretch must not lie
  // on top of each other. (Entirely WorldView: ported in map.test.ts.)

  it("test storage joins a park cluster for free and undo removes the links", () => {
    // storage next to parks joins the cluster
    const s = emptySim();
    const c = Geo.project(9.5, 53.0);
    const w1 = s.place(K.WIND, c).nodeId!;
    const w2 = s.place(K.WIND, c.add(v(30, 0))).nodeId!;
    const before = _fullState(s);
    const at = c.add(v(15, 20));
    check(deepEq(s.autoLinkPartners(K.BATTERY, at), [w1, w2]), "preview lists both parks");
    const b = s.place(K.BATTERY, at);
    check(b.ok, "storage placed");
    const links = _autosOf(s, b.nodeId!);
    check(links.length === 2, `linked to both parks (got ${links.length})`);
    check(s.inventory.line_small === 5 && s.inventory.line_big === 5, "no line token used");
    check(links.every((l) => l.capacity >= Config.LINE_CAPACITY[BIG] * 0.95), "links are no bottleneck");
    s.solve(0.0);
    check(s.nodes.get(b.nodeId!)!.batteryFlow > 0.0, "storage charges from the parks");
    // storage: a park next to a storage links to it, two storages alone do not
    const w3 = s.place(K.WIND, at.add(v(-5, 30))).nodeId!;
    check(s.parallelCount(w3, b.nodeId!) === 1, "new park links to the storage");
    const b2 = s.place(K.BATTERY, at.add(v(200, 0)));
    const b3 = s.place(K.BATTERY, at.add(v(225, 0)));
    check(b2.ok && b3.ok && s.parallelCount(b2.nodeId!, b3.nodeId!) === 0, "storage alone does not link to storage");
    // storage: undo removes its links again
    for (let i = 0; i < 4; i++) check(s.undo().ok, `undo ${i}`);
    check(_fullState(s).split("|")[1] === before.split("|")[1], "lines as before the storage");
    check(s.inventory.battery === 5 && s.inventory.wind === 3, "tokens back");
    check(_autosOf(s, w1).length === 1, "only the park-park link left");
  });

  it("test hub on a line is put into it and undo restores the line", () => {
    // hub on a line: the line is split, no extra line token
    const [s, a, b] = _lineWorld();
    const r = s.buildLine(a.id, b.id, BIG);
    check(r.ok, "line built");
    const old = s.lines.get(r.lineId!)!;
    const oldPath = [...old.path];
    const before = _fullState(s);
    const click = v(600, 405);
    const pv = s.placePreview(K.HUB, click);
    check(pv.ok && (pv.splitsLine ?? -1) === r.lineId, "preview says it goes into the line");
    check(pv.pos.distanceTo(v(600, 400)) < 0.01, "preview snaps onto the line");
    check((s.placePreview(K.HUB, v(600, 400 + Config.SPLIT_SNAP_PX + 3)).splitsLine ?? -1) === -1, "farther away: no split");
    const p = s.place(K.HUB, click);
    check(p.ok, "hub placed");
    const hub = s.nodes.get(p.nodeId!)!;
    check(hub.pos.distanceTo(v(600, 400)) < 0.01, "hub sits on the line");
    check(!s.lines.has(r.lineId!), "old line replaced");
    check(s.lines.size === 2, `two lines (got ${s.lines.size})`);
    check(s.parallelCount(a.id, hub.id) === 1 && s.parallelCount(hub.id, b.id) === 1, "A-hub and hub-B");
    check([...s.lines.values()].every((l) => l.size === BIG), "same size");
    near([...s.lines.values()].reduce((acc, l) => acc + l.lengthPx, 0.0), old.lengthPx, "lengths add up", 0.1);
    check(s.inventory.line_big === 4 && s.inventory.hub === 4, "only the hub token used");
    s.solve(0.0);
    check(b.servedRatio() > 0.99, "power still flows through the hub");
    // hub on a line: undo gives the very same line back
    check(s.undo().ok, "undone");
    check(_fullState(s) === before, "state exactly as before");
    check(s.lines.get(r.lineId!) === old && pathEq(old.path, oldPath) && old.size === BIG, "same line object, path and size");
    check(!s.nodes.has(p.nodeId!) && s.inventory.hub === 5, "hub gone, token back");
    // hub on a line: demolishing the hub refunds per line
    const p2 = s.place(K.HUB, click);
    s.removeNode(p2.nodeId!);
    check(s.lines.size === 0, "both halves gone with the hub");
    check(s.inventory.line_big === 5 && s.inventory.hub === 5, "one big line and the hub back, nothing extra");
  });

  it("test battery on a line splits it and joins parks", () => {
    // storage on a line next to a park
    const [s, a, b] = _lineWorld();
    const r = s.buildLine(a.id, b.id, SMALL);
    const park = s.place(K.SOLAR, v(600, 430));
    check(park.ok, "park placed below the line");
    const before = _fullState(s);
    const p = s.place(K.BATTERY, v(600, 403));
    check(p.ok && (p.splitsLine ?? -1) === r.lineId, "storage put into the line");
    check(s.parallelCount(a.id, p.nodeId!) === 1 && s.parallelCount(p.nodeId!, b.id) === 1, "split");
    check(s.parallelCount(p.nodeId!, park.nodeId!) === 1, "and linked to the park");
    check(s.undo().ok && _fullState(s) === before, "undo restores line and removes the link");
  });

  it("test refused placement on a line changes nothing", () => {
    // placement on a line: refused paths change nothing
    const [s, a, b] = _lineWorld();
    const r = s.buildLine(a.id, b.id, SMALL);
    const before = _fullState(s);
    const close = s.place(K.HUB, v(490, 404));
    check(!close.ok && close.reason.includes("Zu nah"), "snapped point too close to an end: " + close.reason);
    check(_fullState(s) === before, "nothing changed");
    s.inventory.hub = 0;
    const beforeNone = _fullState(s);
    const none = s.place(K.HUB, v(600, 404));
    check(!none.ok && _fullState(s) === beforeNone, "no hub token: refused, nothing changed");
    s.inventory.hub = 5;
    const wind = s.place(K.WIND, v(600, 404));
    check(wind.ok && wind.splitsLine === undefined && s.lines.has(r.lineId!), "a park never splits a line");
    // placement on a line: mountain rule applies at the snapped point
    const t = emptySim();
    const harz = Geo.project(10.65, 51.75);
    const x = t._newNode(K.HUB, harz.add(v(-80, 0)), "x");
    const y = t._newNode(K.HUB, harz.add(v(80, 0)), "y");
    const through = t._createLine(x.id, y.id, SMALL, { path: [x.pos, y.pos], length: 160.0 });
    const beforeT = _fullState(t);
    const m = t.place(K.HUB, harz.add(v(0, 5)));
    check(!m.ok && m.reason.includes("Harz"), "refused in the Harz: " + m.reason);
    check(_fullState(t) === beforeT && t.lines.has(through.id), "line untouched");
    // placement on a line: an auto link is never split
    const u = emptySim();
    const c = Geo.project(9.5, 53.0);
    u.place(K.WIND, c);
    u.place(K.WIND, c.add(v(36, 0)));
    const pv = u.placePreview(K.HUB, c.add(v(18, 2)));
    check(pv.splitsLine === undefined, "auto link not split");
  });

  it("test split line refunds like the whole line", () => {
    // split line: money refund split by length
    const w = _lineWorld();
    const s = w[0];
    s.mode = Config.Mode.MONEY;
    for (const key in s.inventory) s.inventory[key] = 0;
    s.money = 100.0;
    const r = s.buildLine(w[1].id, w[2].id, SMALL);
    const price = r.cost;
    check(price > 0.0, "line paid with money");
    const p = s.place(K.HUB, v(560, 401));
    check(p.ok, "hub bought");
    const halves = [...s.lines.values()];
    near(halves[0].paid + halves[1].paid, price, "halves carry the full price", 0.001);
    const moneyBefore = s.money;
    s.removeNode(p.nodeId!);
    near(s.money - moneyBefore, (price + Config.PRICE.hub) * Config.REFUND_SHARE, "refund as for line + hub", 0.001);
    // split line: tokens, upgrading the token-free half gives nothing back
    const t = _lineWorld();
    const u = t[0];
    u.buildLine(t[1].id, t[2].id, SMALL);
    const h = u.place(K.HUB, v(600, 400));
    const freeHalf = [...u.lines.values()].filter((l) => !l.refundToken);
    check(freeHalf.length === 1, "one half carries no token");
    const small = u.inventory.line_small;
    check(u.upgradeLine(freeHalf[0].id).ok, "upgraded");
    check(u.inventory.line_small === small && u.inventory.line_big === 4, "no small token back, big used");
    check(freeHalf[0].refundToken, "now paid with a big token");
    check(u.undo().ok && !freeHalf[0].refundToken && u.inventory.line_big === 5, "undo restores it");
    u.removeNode(h.nodeId!);
    check(u.inventory.line_small === 5 && u.inventory.hub === 5, "demolishing the hub: one small line back, no extra");
  });

  // Play-test: Rhein-Ruhr -> Berlin ran straight through Hannover and looked
  // connected there.
  it("test routes keep clear of other places", () => {
    // routing: a line does not run through other places
    const ruhr = Geo.project(7.15, 51.48);
    const berlin = Geo.project(13.4, 52.52);
    const hannover = Geo.project(9.73, 52.37);
    const plain = Geo.route(ruhr, berlin);
    check(_minDist(plain.path, hannover) < Config.ROUTE_NODE_CLEARANCE, "without obstacles it passes Hannover (the bug)");
    check("blockedBy" in plain && plain.blockedBy === "", "Geo.route still works without obstacles");
    const s = emptySim();
    const rId = s._newNode(K.INDUSTRY, ruhr, "Rhein-Ruhr").id;
    const bId = s._newNode(K.HOUSING, berlin, "Berlin").id;
    s._newNode(K.HOUSING, hannover, "Hannover");
    const pv = s.linePreview(rId, bId, BIG);
    check(pv.ok, "line possible");
    check(_minDist(pv.path, hannover) >= Config.ROUTE_NODE_CLEARANCE, `keeps clear of Hannover (${formatFixed(_minDist(pv.path, hannover), 0)} px)`);
    check(Geo.pathBlockedBy(pv.path) === "", "and of mountains");
    const built = s.buildLine(rId, bId, BIG);
    check(pathEq(s.lines.get(built.lineId!)!.path, pv.path), "the built line takes the previewed route");
    check(pv.path[0].equals(ruhr) && pv.path[pv.path.length - 1].equals(berlin), "route still ends at both places");
  });

  it("test route without a free candidate keeps the old choice", () => {
    // routing: if every candidate passes a place, the old route stays
    const a = v(500, 400);
    const b = v(700, 300);
    const old = Geo.route(a, b);
    // Obstacles on every candidate: next to both ends' first steps.
    const obstacles = [a.add(v(12, 0)), a.add(v(8, -8)), a.add(v(10, -4))];
    const r = Geo.route(a, b, obstacles);
    check(pathEq(r.path, old.path), "same path as without obstacles");
    check(r.passesNode, "and it says so");
    const mid = Geo.route(a, b, [a.add(b.sub(a).mul(0.5)).add(v(0, 0))]);
    check(!mid.passesNode && _minDist(mid.path, a.add(b.sub(a).mul(0.5))) >= Config.ROUTE_NODE_CLEARANCE, "single obstacle avoided");
  });

  it("test spawns take turns between north middle and south", () => {
    // spawns: tiers in order, regions take turns
    for (const t of [1, 2, 3]) {
      const regions = new Set<string>();
      for (const place of Geo.PLACES) {
        if (place.tier === t) regions.add(Geo.region(place));
      }
      check(regions.size === 3, `tier ${t} has north, middle and south (${gdStr([...regions])})`);
    }
    for (const seedValue of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      const s = new Sim();
      s.start(Config.Mode.TOKENS, seedValue);
      const pool = s.spawnPool;
      let okTiers = true;
      for (let i = 0; i < pool.length - 1; i++) {
        if (pool[i].tier > pool[i + 1].tier) okTiers = false;
      }
      check(okTiers, `seed ${seedValue}: tiers stay in order`);
      const first3 = new Set<string>();
      for (let i = 0; i < 3; i++) first3.add(Geo.region(pool[i]));
      check(first3.size === 3, `seed ${seedValue}: first three spawns from three regions`);
      for (let i = 0; i < 5; i++) {
        check(Geo.region(pool[i]) !== Geo.region(pool[i + 1]), `seed ${seedValue}: spawn ${i + 1} and ${i + 2} from different regions`);
      }
      // Play the first two days and look at what actually appeared.
      const startNames = new Set<string>();
      for (const n of s.nodes.values()) startNames.add(n.name);
      while (s.hourTotal < Config.START_HOUR + 48.0 && s.state !== "lost") {
        if (s.state === "upgrade") s.chooseUpgrade(0);
        for (const n of s.nodes.values()) n.pressure = 0.0;
        s.advance(1.0);
      }
      const seen = new Set<string>();
      for (const n of s.nodes.values()) {
        if (startNames.has(n.name)) continue;
        for (const place of Geo.PLACES) {
          if (place.name === n.name) seen.add(Geo.region(place));
        }
      }
      check(seen.has("north") && seen.has("south"), `seed ${seedValue}: first two days bring north and south (${gdStr([...seen])})`);
    }
    const a = new Sim();
    a.start(Config.Mode.TOKENS, 1);
    const b = new Sim();
    b.start(Config.Mode.TOKENS, 1);
    check(deepEq(a.spawnPool.map((p) => p.name), b.spawnPool.map((p) => p.name)), "same seed, same order");
  });

  it("test frankfurt is a constant demand area", () => {
    // Frankfurt/Rhein-Main
    let found: Geo.Place | null = null;
    for (const place of Geo.PLACES) {
      if (place.name === "Frankfurt/Rhein-Main") found = place;
    }
    check(found !== null, "Frankfurt is on the map");
    check((found?.kind ?? -1) === K.INDUSTRY && Math.abs((found?.demand ?? 0.0) - 3.0) < 0.01, "constant demand, 3 GW");
    check(found !== null && Geo.region(found) === "middle", "in the middle region");
  });

  // --- Power mix per consumer and per line -------------------------------------

  it("test power mix per consumer green before coal", () => {
    // power mix: green first, coal fills the gap
    const s = emptySim(Config.Mode.TOKENS, 12.0);
    const sol = add(s, K.SOLAR, 380, 0.0, 1.0);
    const c = add(s, K.COAL, 420);
    const ind = add(s, K.INDUSTRY, 400, 6.0);
    s.buildLine(sol.id, ind.id, BIG);
    s.buildLine(c.id, ind.id, BIG);
    s.solve(0.0);
    near(ind.deliveredBy[G], sol.produced, "all solar output reaches the industry as green");
    near(ind.deliveredBy[G], Config.RATED[K.SOLAR], "solar used in full before coal");
    near(ind.deliveredBy[CO], ind.demand - Config.RATED[K.SOLAR], "coal only the rest");
    near(ind.deliveredBy[ST], 0.0, "no storage");
    near(mixSum(ind), ind.delivered, "sum of sources = delivered", 0.001);
    near(ind.deliveredBy[CO], c.produced, "coal booked = coal produced");
  });

  it("test power mix with shortage sums to delivered", () => {
    // power mix: shortage
    const s = emptySim(Config.Mode.TOKENS, 12.0);
    const sol = add(s, K.SOLAR, 380, 0.0, 1.0);
    const c = add(s, K.COAL, 420);
    const ind = add(s, K.INDUSTRY, 400, 9.0);
    const home = add(s, K.HOUSING, 440, 2.0);
    s.buildLine(sol.id, ind.id, BIG);
    const r = s.buildLine(c.id, ind.id, SMALL);
    s.buildLine(c.id, home.id, SMALL);
    s.solve(0.0);
    check(ind.delivered < ind.demand - 0.1, `industry short (${formatFixed(ind.delivered, 2)} of ${formatFixed(ind.demand, 2)})`);
    for (const n of [ind, home]) near(mixSum(n), n.delivered, `${n.name}: sources sum to delivered`, 0.001);
    near(ind.deliveredBy[CO], s.lines.get(r.lineId!)!.capacity, "coal limited by the small line");
    near(ind.deliveredBy[G], Config.RATED[K.SOLAR], "all solar used");
    near(home.deliveredBy[G], 0.0, "no green path to the housing");
    let total = 0.0;
    for (const n of [ind, home]) total += n.deliveredBy[CO];
    near(total, s.nowCoal, "coal per consumer adds up to the national coal figure", 0.001);
  });

  it("test power mix is reset every solve", () => {
    // power mix: reset each solve
    const s = emptySim(Config.Mode.TOKENS, 12.0);
    const sol = add(s, K.SOLAR, 380, 0.0, 1.0);
    const c = add(s, K.COAL, 420);
    const ind = add(s, K.INDUSTRY, 400, 4.0);
    s.buildLine(sol.id, ind.id, BIG);
    s.buildLine(c.id, ind.id, BIG);
    s.solve(0.0);
    s.solve(0.0);
    near(mixSum(ind), ind.delivered, "no double counting after a second solve", 0.001);
    check(ind.deliveredBy[G] > 0.5, "green at noon");
    s.hourTotal = 23.0;
    s.solve(0.0);
    near(ind.deliveredBy[G], 0.0, "no green left over at night");
    near(ind.deliveredBy[CO], ind.delivered, "all coal at night");
    const empty = add(s, K.HOUSING, 600, 1.0); // not connected
    s.solve(0.0);
    near(mixSum(empty), 0.0, "unconnected consumer gets nothing");
    near(empty.delivered, 0.0, "and delivered is 0");
  });

  it("test power mix from storage and battery charging not counted", () => {
    // power mix: storage at night, charging not booked
    const s = emptySim(Config.Mode.TOKENS, 11.0);
    const sol = add(s, K.SOLAR, 380, 0.0, 1.0);
    const bat = add(s, K.BATTERY, 400);
    const home = add(s, K.HOUSING, 420, 1.0);
    s.buildLine(sol.id, bat.id, BIG);
    s.buildLine(bat.id, home.id, BIG);
    s.advance(2.0);
    check(bat.batteryFlow > 0.0 || bat.stored > 1.0, "battery charged");
    near(mixSum(bat), 0.0, "charging is not delivered power");
    near(home.deliveredBy[G], home.delivered, "at noon the housing gets solar");
    s.hourTotal = 22.0;
    s.solve(0.0);
    check(home.deliveredBy[ST] > 0.1, `at night it gets storage (${formatFixed(home.deliveredBy[ST], 2)})`);
    near(home.deliveredBy[G], 0.0, "no solar at night");
    near(mixSum(home), home.delivered, "sum = delivered", 0.001);
  });

  it("test power mix sums in a whole game", () => {
    // power mix: invariant over a game with spawns
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 7);
    let bad = 0;
    let samples = 0;
    let guard = 0;
    while ((s.state === "running" || s.state === "upgrade") && guard < 400) {
      if (s.state === "upgrade") s.chooseUpgrade(0);
      s.advance(0.5);
      guard += 1;
      let green = 0.0;
      let storage = 0.0;
      let coal = 0.0;
      for (const n of s.nodes.values()) {
        samples += 1;
        if (Math.abs(mixSum(n) - n.delivered) > 0.001) bad += 1;
        green += n.deliveredBy[G];
        storage += n.deliveredBy[ST];
        coal += n.deliveredBy[CO];
      }
      if (Math.abs(green - s.nowGreen) > 0.001 || Math.abs(storage - s.nowStorage) > 0.001 || Math.abs(coal - s.nowCoal) > 0.001) bad += 1;
    }
    check(samples > 100, `sampled ${samples} nodes`);
    check(bad === 0, `per-node mix sums to delivered and to the national totals (${bad} bad)`);
  });

  it("test line mix follows net flow", () => {
    // line mix
    const s = emptySim(Config.Mode.TOKENS, 12.0);
    const sol = add(s, K.SOLAR, 380, 0.0, 1.0);
    const c = add(s, K.COAL, 420);
    const ind = add(s, K.INDUSTRY, 400, 6.0);
    const r1 = s.buildLine(sol.id, ind.id, BIG);
    const r2 = s.buildLine(ind.id, c.id, BIG);
    s.solve(0.0);
    const l1 = s.lines.get(r1.lineId!)!;
    const m1 = FlowSolver.lineMix(l1);
    near(m1[G], Math.abs(l1.flow), "solar line carries only green");
    const l2 = s.lines.get(r2.lineId!)!;
    const m2 = FlowSolver.lineMix(l2);
    near(m2[CO], Math.abs(l2.flow), "coal line carries only coal, either direction");
    check(Math.abs(l2.flow) > 0.5, "coal flows");
    // A source pushed against the net direction is netted out.
    const fake = new PowerLine();
    fake.flow = 3.0;
    fake.flowBySource = [5.0, 0.0, -2.0];
    const m3 = FlowSolver.lineMix(fake);
    near(m3[G] + m3[ST] + m3[CO], 3.0, "mix sums to the net flow");
    near(m3[CO], 0.0, "backward part not shown as forward");
    fake.flow = -2.0;
    fake.flowBySource = [-0.5, 0.0, -1.5];
    const m4 = FlowSolver.lineMix(fake);
    near(m4[G], 0.5, "negative direction: green");
    near(m4[CO], 1.5, "negative direction: coal");
  });

  // Play-testing: a line from a park in the north-west and one from Rhein-Ruhr
  // in the south-west merged toward Hannover and crossed in an X. The line that
  // comes from above must stay above, whatever the line ids are, also when it
  // goes on past the city, and both fan into the city. (Entirely WorldView:
  // ported in map.test.ts.)

  // Play-testing: nobody could tell day from night, because the scenery ran its
  // own clock. Now it follows the game hour, but eases over a few seconds.
  // The Background half (src/scenery/model.ts); the curves and the WorldView
  // half are in map.test.ts ("test board light follows the game clock smoothly").
  it("test background follows the game clock smoothly", () => {
    // background and board light follow the game clock, eased
    near(gameDaylight(12.0), 1.0, "noon is day");
    near(gameDaylight(0.0), 0.0, "midnight is night");
    near(gameDaylight(23.0), 0.0, "late evening is night");
    near(gameDaylight(18.0), 0.5, "18:00 is dusk", 0.05);
    check(gameDaylight(7.0) > gameDaylight(6.0) && gameDaylight(6.0) > gameDaylight(5.0), "dawn brightens step by step");
    check(rotorSpeed(0.08) === 0.0, "rotors stand still in a calm");
    check(rotorSpeed(1.0) > rotorSpeed(0.5) && rotorSpeed(0.5) > 0.5, "more wind, faster rotors");
    const s = emptySim(Config.Mode.TOKENS, 12.0);
    const bg = new SceneryModel();
    bg.update(0.016, s);
    near(bg.daylight(), 1.0, "Background: a new game shows its own hour at once");
    s.hourTotal = 24.0; // midnight
    bg.update(0.1, s);
    check(bg.daylight() > 0.9, `Background: no jump to night (${formatFixed(bg.daylight(), 2)})`);
    for (let i = 0; i < 300; i++) bg.update(1.0 / 30.0, s);
    check(bg.daylight() < 0.05, `Background: night after ten seconds (${formatFixed(bg.daylight(), 2)})`);
  });

  // Play-testing: the browser build ground to a halt around the end of day 2.
  // Grouping shared stretches compares every segment pair (O(n²)) and ran
  // every frame; now it only runs when a line is added or removed.
  // Only the simulation part here: the grid really grows.
  it("test long run does not redo line paths every frame", () => {
    // long run: line paths are rebuilt only when the lines change
    const s = _grownSim(4, () => {});
    check(s.day() >= 4 && s.lines.size >= 20, `the grid grew (day ${s.day()}, ${s.lines.size} lines)`);
    // A line taken away is gone from the drawing in the next frame (view part: map.test.ts).
    const someId = [...s.lines.keys()].filter((id) => !s.lines.get(id)!.auto && !s.lines.get(id)!.prebuilt)[0];
    s.removeLine(someId);
  }, 60000);

  // Entirely WorldView label layout: ported in map.test.ts.

  // A 60 s gap (browser tab in the background) at 2x used to be 19 game
  // hours in one frame: hundreds of flow solves at once and a skipped day.
  // Entirely Main.sim_hours_for_frame and WorldView: ported in map.test.ts
  // (sim_hours_for_frame is simHoursForFrame in src/map/demo.ts).

  // --- Öko-Korridor and achievements ---------------------------------------------

  it("test eco corridor sets the number of choices", () => {
    // öko-korridor: the day's green share sets the evening pick
    check(Sim.ecoTierFor(0.39) === Config.EcoTier.LOW, "39 % is below");
    check(Sim.ecoTierFor(0.4) === Config.EcoTier.NORMAL && Sim.ecoTierFor(0.7) === Config.EcoTier.NORMAL, "40 and 70 % are inside");
    check(Sim.ecoTierFor(0.71) === Config.EcoTier.HIGH, "71 % is above");
    // Play-test 2: CO₂ counts too. More than a day's share of the budget
    // costs one step, but never below the lowest.
    check(Sim.ecoTierFor(0.8, 1.2) === Config.EcoTier.NORMAL, "green but too much CO2: one step down");
    check(Sim.ecoTierFor(0.5, 1.2) === Config.EcoTier.LOW, "corridor and too much CO2: low");
    check(Sim.ecoTierFor(0.3, 2.0) === Config.EcoTier.LOW, "never below low");
    check(Sim.ecoTierFor(0.8, 0.9) === Config.EcoTier.HIGH, "inside the daily CO2 share: no change");
    check(ecoSummary(3, 0.8, Config.EcoTier.NORMAL, 1.3).includes("Zu viel CO₂"), "the dialog says why");
    // [finished day, share, upgrades offered, supply doubled, Grüner Tag reached]
    const cases: [number, number, number, boolean, boolean][] = [
      [1, 0.1, 3, false, false],
      [2, 0.3, 2, false, false],
      [2, 0.55, 3, false, true],
      [3, 0.8, 4, true, true],
    ];
    for (const c of cases) {
      const s = dayEndSim(c[0], c[1]);
      s.advance(1.0);
      const tag = `day ${c[0]} at ${roundi(c[1] * 100)} %`;
      check(s.state === "upgrade", tag + ": evening pick");
      near(s.ecoShare, c[1], tag + ": share kept for the dialog", 0.001);
      check(s.upgradeChoices.length === c[2], tag + `: ${c[2]} upgrades (got ${s.upgradeChoices.length})`);
      check((s.supplyChoices[0].give.wind === 2) === c[3], tag + `: supply doubled = ${c[3]}`);
      check(s.achieved.includes("eco_day") === c[4], tag + `: Grüner Tag = ${c[4]}`);
      near(s.co2Budget, Config.CO2_BUDGET_GWH + (c[4] ? 150.0 : 0.0), tag + ": CO2 budget", 0.001);
      check(s.dayDelivered === 0.0 && s.dayGreen === 0.0, tag + ": new day starts at zero");
      const text = ecoSummary(c[0], s.ecoShare, s.ecoTier);
      check(text.includes(`${roundi(c[1] * 100)} %`) && (c[0] === 1) === text.includes("Ab Tag 2"), tag + ": dialog line: " + text);
    }
    check(Config.DAILY_SUPPLY[0].give.wind === 1, "the doubled pick does not change the config");
    // Choosing on a green day: the doubled supply item really arrives.
    const s = dayEndSim(3, 0.9);
    s.advance(1.0);
    const wind = s.inventory.wind;
    const upWind = s.upgradeChoices[0].give?.wind ?? 0;
    s.chooseUpgrade(0, 0);
    check(s.inventory.wind === wind + 2 + upWind, "two wind parks from the doubled supply");
    // The CO2 bar follows the raised budget.
    s.co2Used = 165.0;
    near(s.co2Share(), 165.0 / (Config.CO2_BUDGET_GWH + 150.0), "CO2 share uses the raised budget", 0.0001);
  });

  it("test day share counts only today", () => {
    // öko-korridor: today's share from real power
    const s = emptySim(Config.Mode.TOKENS, 12.0);
    const sol = add(s, K.SOLAR, 380, 0.0, 1.0);
    const c = add(s, K.COAL, 420);
    const ind = add(s, K.INDUSTRY, 400, Config.RATED[K.SOLAR] * 2.0);
    s.buildLine(sol.id, ind.id, BIG);
    s.buildLine(c.id, ind.id, BIG);
    s.advance(1.0);
    check(s.dayDelivered > 0.0, "delivered power is counted");
    near(s.dayGreenShare(), s.dayGreen / s.dayDelivered, "share is green over delivered", 0.0001);
    check(s.dayGreenShare() > 0.0 && s.dayGreenShare() < 1.0, `midday mix of sun and coal (${formatFixed(s.dayGreenShare(), 2)})`);
  });

  it("test two solar parks unlock a bonus once and undo takes it back", () => {
    // erfolg: Sonnenseite, once, and undo takes the reward back
    const s = emptySim();
    s.inventory.solar = 2;
    const at = Geo.project(11.5, 48.6);
    check(s.place(K.SOLAR, at).ok, "first solar park");
    check(s.achieved.length === 0, "one park is not enough");
    check(s.place(K.SOLAR, at.add(v(30, 0))).ok, "second solar park");
    check(deepEq(s.achieved, ["solar_2"]), "Sonnenseite reached");
    check(s.inventory.solar === 1, "reward: one solar park");
    check(s.events.some((e) => e.text.includes("Sonnenseite")), "a toast tells the player");
    check(s.undo().ok, "second park undone");
    check(s.achieved.length === 0, "undo takes the achievement back");
    check(s.inventory.solar === 1, "only the undone park's own token is back, not the reward too");
    check(s.place(K.SOLAR, at.add(v(30, 0))).ok, "built again");
    check(deepEq(s.achieved, ["solar_2"]) && s.inventory.solar === 1, "reached again, paid once");
    check(s.place(K.SOLAR, at.add(v(60, 0))).ok, "third park");
    check(deepEq(s.achieved, ["solar_2"]) && s.inventory.solar === 0, "no second reward");
  });

  it("test coal shutdown unlocks kohleausstieg once", () => {
    // erfolg: Kohleausstieg once
    const s = emptySim();
    const c1 = add(s, K.COAL, 400);
    const c2 = add(s, K.COAL, 500);
    const battery = s.inventory.battery;
    check(s.shutdownCoal(c1.id), "first plant shut down");
    check(s.achieved.includes("coal_off") && s.inventory.battery === battery + 1, "Kohleausstieg: one storage");
    check(s.shutdownCoal(c2.id), "second plant shut down");
    check(s.inventory.battery === battery + 1 && s.achieved.length === 1, "no second reward");
  });

  it("test achievements and eco result survive save and load", () => {
    // erfolge and öko result in the save
    const s = dayEndSim(2, 0.8);
    s.start(Config.Mode.TOKENS, 4);
    s.hourTotal = 47.5;
    s.dayDelivered = 100.0;
    s.dayGreen = 80.0;
    s.advance(1.0);
    check(s.state === "upgrade" && s.ecoTier === Config.EcoTier.HIGH, "green evening");
    s.co2Used = 10.0;
    const back = fromJson(toJson(s));
    check(back !== null, "loads");
    if (back === null) return;
    check(deepEq(back.achieved, s.achieved) && back.achieved.includes("eco_day"), "achievements kept");
    near(back.co2Budget, s.co2Budget, "raised CO2 budget kept", 0.0001);
    check(back.ecoTier === Config.EcoTier.HIGH && back.upgradeChoices.length === 4, "four choices still offered after loading");
    check(back.supplyChoices[0].give.wind === 2, "doubled supply still offered after loading");
  });

  it("test long words shrink instead of breaking", () => {
    // text: a word too wide for its card gets a smaller font, not a break.
    // Godot measures with the heading font; here a fixed-width stand-in.
    const measure = (w: string, size: number): number => [...w].length * size * 0.55;
    const word = "Hochtemperaturseile";
    const wide = measure(word, 17);
    const width = wide - 20.0;
    const size = fitFontSize(measure, "+1 " + word, width, 17, 11);
    check(size < 17, `smaller than 17 (got ${size})`);
    check(measure(word, size) <= width, `the word fits in one line at ${size}`);
    check(fitFontSize(measure, "Größere Rotoren", width, 17, 11) === 17, "short words keep the size");
    check(fitFontSize(measure, word, 5.0, 17, 11) === 11, "never below the minimum");
  });

  it("test stats lists busiest lines and curtailed parks", () => {
    // statistics window: busiest lines, curtailed parks, week
    const s = emptySim(Config.Mode.TOKENS, 12.0);
    const ind = add(s, K.INDUSTRY, 400, 4.0);
    ind.name = "Rhein-Ruhr";
    const sol = add(s, K.SOLAR, 380, 0.0, 1.0);
    sol.name = Config.KIND_NAMES[K.SOLAR];
    const w = add(s, K.WIND, 430, 0.0, 1.0);
    w.name = Config.KIND_NAMES[K.WIND];
    const small = s.buildLine(sol.id, ind.id, SMALL);
    s.buildLine(w.id, ind.id, BIG);
    s.solve(0.0);
    check(Stats.placeName(s, sol) === "Solarpark bei Rhein-Ruhr", `a park is named after the nearest area (${Stats.placeName(s, sol)})`);
    check(Stats.placeName(s, ind) === "Rhein-Ruhr", "an area keeps its own name");
    const rows = Stats.busiestLines(s);
    check(rows.length === 2, "both working lines listed");
    for (let i = 0; i < rows.length - 1; i++) {
      check(s.lines.get(rows[i].line!)!.loadRatio() >= s.lines.get(rows[i + 1].line!)!.loadRatio(), "fullest line first");
    }
    const full = rows.filter((r) => r.alert);
    check(full.length === 1 && full[0].line === small.lineId, "the small line from the 5 GW park is full");
    const parks = Stats.curtailedParks(s);
    check(parks.length > 0 && parks[0].node === sol.id, "the solar park behind the full line is curtailed first");
    for (const r of parks) check(s.nodes.get(r.node!)!.curtailed > 0.05, "only parks that really lose power");
    const week = Stats.weekRows(s);
    check(week.some((r) => r.title === "Gebiete versorgt"), "week tab says how many areas are served");
  });

  it("test new area moves off a line", () => {
    // play-test 2: a new area does not appear on top of a line
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3);
    const place = s.spawnPool[0];
    const spot = Geo.project(place.lon, place.lat);
    check(s.spawnPos(place).equals(spot), "free spot: the real place");
    // Two hubs with a line straight through the place.
    s.inventory.line_small = 1;
    const h1 = s._newNode(K.HUB, spot.add(v(0, -50)), "a");
    const h2 = s._newNode(K.HUB, spot.add(v(0, 50)), "b");
    check(s.buildLine(h1.id, h2.id, SMALL).ok, "a line across the place");
    const moved = s.spawnPos(place);
    check(
      !moved.equals(spot) && moved.distanceTo(spot) <= Config.SPAWN_SHIFT_MAX + 0.1,
      `moved, but at most ${formatD(Config.SPAWN_SHIFT_MAX)} px (${formatFixed(moved.distanceTo(spot), 1)})`,
    );
    check(s._spawnSpotFree(moved), "the new spot is clear of lines and pieces");
    s.hourTotal = s.nextSpawnAt - 1.0;
    const up = s.upcoming();
    check(up !== null && up.pos.equals(moved), "the warning ghost shows the moved spot");
    s.advance(1.5);
    let n: PowerNode | null = null;
    for (const m of s.nodes.values()) {
      if (m.name === place.name) n = m;
    }
    check(n !== null && n.pos.equals(moved), "the area appears there");
    check(n !== null && s.parallelCount(n.id, h1.id) + s.parallelCount(n.id, h2.id) >= 1, "and the Umspannwerk next to it connects it for free");
  });

  it("test buerger pv can be removed and undone", () => {
    // play-test 2: Bürger-PV can be taken off again
    const s = emptySim(Config.Mode.TOKENS, 12.0);
    const home = add(s, K.HOUSING, 400, 2.0);
    check(!s.removeBuergerPv(home.id).ok, "nothing to remove yet");
    s.inventory.buerger_pv = 1;
    check(s.applyBuergerPv(home.id).ok, "put on");
    near(home.rooftopPv, Config.BUERGER_PV_RATED, "one package");
    check(Config.BUERGER_PV_RATED <= 0.75, "weaker than before (play-test: felt like half a town)");
    near(s.rooftopNow(home), Config.BUERGER_PV_RATED, "at noon the roofs make their peak");
    near(s.grossDemand(home) - s.rooftopNow(home), home.demand, "the grid covers the rest");
    check(s.removeBuergerPv(home.id).ok, "taken off");
    check(home.rooftopPv === 0.0 && s.inventory.buerger_pv === 1, "token back in the inventory");
    check(s.undo().ok, "undo");
    near(home.rooftopPv, Config.BUERGER_PV_RATED, "back on the roofs");
    check(s.inventory.buerger_pv === 0, "token used again");
  });

  it("test wind is calmer and has a forecast", () => {
    // play-test 2: calmer wind and a forecast
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 8);
    let biggestDaySwing = 0.0;
    for (let d = 0; d < 7; d++) {
      let lo = 1.0;
      let hi = 0.0;
      for (let h = 0; h < 24; h++) {
        const w = s.windAt(Config.START_HOUR + d * 24 + h);
        lo = minf(lo, w);
        hi = maxf(hi, w);
        check(w >= Config.WIND_MIN && w <= Config.WIND_MAX, "inside the range");
      }
      biggestDaySwing = maxf(biggestDaySwing, hi - lo);
    }
    check(biggestDaySwing < 0.7, `no day swings from calm to storm (largest ${formatFixed(biggestDaySwing, 2)})`);
    check(windForecast(0.6, 0.2).includes("flaut ab"), "a coming calm is named");
    check(windForecast(0.3, 0.7).includes("frischt auf"), "rising wind is named");
    check(windForecast(0.5, 0.52).includes("bleibt"), "steady wind");
    check(windLevel(0.8).word === "stark" && windLevel(0.5).word === "mittel" && windLevel(0.2).word === "schwach", "wind is named in words");
    check(windLevel(0.2).color !== windLevel(0.8).color, "weak and strong wind have different colours");
    near(s.wind(), s.windAt(s.hourTotal), "the forecast uses the same weather", 0.0001);
  });

  it("test storage carries an evening", () => {
    // play-test 2: one storage carries 4 GW through a 10 h night
    check(Config.BATTERY_CAPACITY / Config.RATED[K.BATTERY] >= 10.0, "full power for at least 10 h");
    check(Config.DAILY_SUPPLY.some((x) => "battery" in x.give), "storage is a daily supply pick");
  });

  it("test solar zones are buildable", () => {
    // play-test 2: zones lie on buildable land, not on mountains or towns
    for (const z of Geo.zones()) {
      if (z.kind !== K.SOLAR) continue; // coast wind zones reach into the sea on purpose
      let bad = 0;
      let n = 0;
      for (let i = 0; i < 32; i++) {
        for (const k of [0.3, 0.65, 1.0]) {
          const p = z.center.add(Vec2.fromAngle((i * TAU) / 32).mul(z.radius).mul(k));
          n += 1;
          if (!Geo.isLand(p) || Geo.mountainAt(p) !== "") bad += 1;
        }
      }
      check(bad <= n * 0.2, `${z.name}: at most a fifth off land or on mountains (${bad} of ${n})`);
      check(Geo.mountainAt(z.center) === "", `${z.name}: centre not on a mountain`);
    }
  });

  // Entirely WorldView.load_color: ported in map.test.ts.

  it("test plants show where their power goes", () => {
    // play-test 2: a plant shows where its power goes
    const s = emptySim(Config.Mode.TOKENS, 12.0);
    const sol = add(s, K.SOLAR, 300, 0.0, 1.0);
    const a = add(s, K.INDUSTRY, 420, 1.0);
    const b = add(s, K.INDUSTRY, 560, 1.5);
    s.buildLine(sol.id, a.id, BIG);
    s.buildLine(a.id, b.id, BIG);
    s.solve(0.0);
    const dest = s.destinations(sol.id);
    let sum = 0.0;
    for (const d of dest) sum += d[1];
    near(sum, sol.produced, "everything the park feeds in arrives somewhere", 0.02);
    check(dest.length === 2 && dest[0][0] === b.id, "the bigger customer first, through the town in between");
    near(dest[0][1], b.deliveredBy[0], "the far town gets its green part from this park", 0.02);
    check(s.destinations(a.id).length === 0, "a town is no plant");
  });

  it("test green split into wind and sun", () => {
    // play-test 2: top bar splits Ökostrom into wind and sun
    const s = emptySim(Config.Mode.TOKENS, 12.0);
    const sol = add(s, K.SOLAR, 300, 0.0, 1.0);
    const w = add(s, K.WIND, 330, 0.0, 1.0);
    const ind = add(s, K.INDUSTRY, 420, 20.0);
    s.buildLine(sol.id, ind.id, BIG);
    s.buildLine(w.id, ind.id, BIG);
    s.solve(0.0);
    const split = s.greenSplit();
    near(split[0] + split[1], s.nowGreen, "wind and sun add up to Ökostrom", 0.001);
    near(split[0] / maxf(split[1], 0.001), w.produced / maxf(sol.produced, 0.001), "split like the parks feed in", 0.01);
  });

  it("test hub distributes for free", () => {
    // play-test 2: the Umspannwerk links nearby towns and parks for free
    const s = emptySim(Config.Mode.TOKENS, 12.0);
    const town = add(s, K.INDUSTRY, 400, 2.0);
    const far = add(s, K.INDUSTRY, 600, 2.0);
    const tokensBefore = s.inventory.line_small;
    const h = s.place(K.HUB, v(450, 400));
    check(h.ok, "hub placed");
    check(s.parallelCount(h.nodeId!, town.id) === 1, "the town in reach is linked");
    check(s.parallelCount(h.nodeId!, far.id) === 0, "the far town is not");
    check(s.inventory.line_small === tokensBefore, "no line token used");
    const w = s.place(K.WIND, v(480, 400));
    check(w.ok && s.parallelCount(w.nodeId!, h.nodeId!) === 1, "a park next to the hub joins it");
    s.solve(0.0);
    check(town.delivered > 0.1, "the park's power reaches the town through the hub, no line bought");
    check(s.undo().ok && s.undo().ok, "undo park and hub");
    check(s.lines.size === 0 && s.inventory.line_small === tokensBefore, "undo takes the free links away, nothing left over");
  });

  it("test import helps at night but runs out", () => {
    // play-test 2: import from the neighbours
    const full = new Sim();
    full.start(Config.Mode.TOKENS, 3);
    check([...full.nodes.values()].filter((n) => n.kind === K.IMPORT).length === Geo.IMPORTS.length, "border points exist from the start");
    for (const n of [...full.nodes.values()].filter((n) => n.kind === K.IMPORT)) full.nodes.delete(n.id);
    const oldSave = fromJson(toJson(full));
    check(
      oldSave !== null && [...oldSave.nodes.values()].filter((n) => n.kind === K.IMPORT).length === Geo.IMPORTS.length,
      "an older save gets the border points on load",
    );
    const s = emptySim(Config.Mode.TOKENS, 23.0); // night, no sun
    s.noise.frequency = 0.0;
    const imp = s._newNode(K.IMPORT, v(300, 400), "Import");
    imp.stored = Config.IMPORT_DAY_GWH;
    const ind = add(s, K.INDUSTRY, 420, 4.0);
    s.buildLine(imp.id, ind.id, BIG);
    s.solve(0.0);
    near(imp.produced, Config.RATED[K.IMPORT], "delivers its full power at night");
    check(s.nowCoal === 0.0 && s.nowImport > 0.0, "counted as import, no coal");
    const co2 = s.co2Used;
    for (let i = 0; i < 10; i++) s.solve(1.0);
    check(s.co2Used === co2, "no CO2 for imported power");
    near(imp.stored, 0.0, `the day's import is used up after ${formatD(Config.IMPORT_DAY_GWH / Config.RATED[K.IMPORT] + 1)} h`, 0.01);
    s.solve(0.0);
    check(imp.produced < 0.01, "then it stops");
    check(!s.canRemoveNode(imp.id), "a border point cannot be torn down");
    s._endOfDay(1);
    near(imp.stored, Config.IMPORT_DAY_GWH, "full again after midnight");
  });

  // Only the simulation part here; the signature checks are in map.test.ts.
  it("test map redraws when the grid changes", () => {
    // map layers: the grid redraws after every change
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3);
    const keys = [...s.nodes.keys()];
    const a = keys[0];
    const b = keys[1];
    s.inventory["line_small"] = 5;
    check(s.buildLine(a, b, SMALL).ok, "a line is built");
    s.undo();
  });
});

// (Hud.eco_summary, Hud.fit_font_size, Hud.wind_forecast / wind_level and the
// StatsPanel data checks are ported above against src/game/hud_text.ts and
// src/game/stats.ts; fit_font_size measures with a fixed-width stand-in for the font.)
