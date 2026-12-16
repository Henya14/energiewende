// Port of tests/run_tests.gd, first half: test_capacity_limits_delivery up to
// test_week_demand_stays_below_buildable_supply. One `it` per Godot test, the
// checks in the same order with the same messages and values.
import { describe, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { formatFixed, maxf } from "../src/sim/gdmath";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";
import { add, BIG, check, emptySim, K, near, SMALL } from "./gd_helpers";

function _zone(name: string): Geo.Zone | null {
  for (const z of Geo.zones()) {
    if (z.name === name) return z;
  }
  return null;
}

function _sortedKeys<T>(m: Map<number, T>): number[] {
  return [...m.keys()].sort((a, b) => a - b);
}

function _state(s: Sim): string {
  const ln = _sortedKeys(s.lines);
  const nd = _sortedKeys(s.nodes);
  return `${JSON.stringify(nd)}|${JSON.stringify(ln)}|${JSON.stringify(s.inventory)}|${formatFixed(s.money, 3)}|${s.journal.length}`;
}

/** GDScript Dictionary == : same keys, same values, order does not matter. */
function _sameDict(a: Record<string, number>, b: Record<string, number>): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => k in b && a[k] === b[k]);
}

function _zeroInventory(s: Sim): void {
  for (const key in s.inventory) s.inventory[key] = 0;
}

describe("run_tests.gd part 1", () => {
  it("test capacity limits delivery", () => {
    const s = emptySim();
    const c = add(s, K.COAL, 400);
    const ind = add(s, K.INDUSTRY, 410, 5.0);
    const r = s.buildLine(c.id, ind.id, SMALL);
    check(r.ok, "line built");
    s.solve(0.0);
    const cap = s.lines.get(r.lineId!)!.capacity;
    near(ind.delivered, cap, "delivery equals line capacity");
    check(ind.delivered < 5.0, "industry not fully served");
  });

  it("test merit order green before coal", () => {
    const s = emptySim(Config.Mode.TOKENS, 12.0);
    const sol = add(s, K.SOLAR, 380, 0.0, 1.0);
    const c = add(s, K.COAL, 420);
    const ind = add(s, K.INDUSTRY, 400, 6.0);
    s.buildLine(sol.id, ind.id, BIG);
    s.buildLine(c.id, ind.id, BIG);
    s.solve(0.0);
    near(sol.produced, Config.RATED[K.SOLAR], "solar runs at full output");
    near(c.produced, 6.0 * s.growth() - Config.RATED[K.SOLAR], "coal only fills the gap");
    near(ind.delivered, ind.demand, "industry fully served");
  });

  it("test battery charges at noon and discharges at night", () => {
    const s = emptySim(Config.Mode.TOKENS, 11.0);
    const sol = add(s, K.SOLAR, 380, 0.0, 1.0);
    const bat = add(s, K.BATTERY, 400);
    const home = add(s, K.HOUSING, 420, 1.0);
    s.buildLine(sol.id, bat.id, BIG);
    s.buildLine(bat.id, home.id, BIG);
    s.advance(2.0);
    check(bat.stored > 1.0, `battery charged at noon (stored ${formatFixed(bat.stored, 2)})`);
    check(sol.curtailed < sol.available, "not everything curtailed");
    s.hourTotal = 22.0;
    const before = bat.stored;
    s.advance(1.0);
    check(bat.stored < before, "battery discharges at night");
    check(home.servedRatio() > 0.99, "housing served from storage at night");
    near(s.nowCoal, 0.0, "no coal used");
  });

  it("test unconnected wind is curtailed", () => {
    const s = emptySim();
    const w = add(s, K.WIND, 300, 0.0, 1.0);
    s.solve(0.0);
    check(w.available > 0.0, "wind blows");
    near(w.curtailed, w.available, "all wind curtailed without lines");
    near(s.nowCurtailed, w.available, "total curtailed");
  });

  it("test tokens mode uses and refunds tokens", () => {
    const s = emptySim();
    const a = add(s, K.COAL, 400);
    const b = add(s, K.HUB, 450);
    const r = s.buildLine(a.id, b.id, SMALL);
    check(r.ok && r.usesToken, "built with a token");
    check(s.inventory.line_small === 4, "one small token used");
    s.removeLine(r.lineId!);
    check(s.inventory.line_small === 5, "token refunded");
    check(s.lines.size === 0, "line removed");
  });

  it("test tokens mode refuses without token and changes nothing", () => {
    const s = emptySim();
    s.inventory.line_big = 0;
    s.inventory.wind = 0;
    const a = add(s, K.COAL, 400);
    const b = add(s, K.HUB, 450);
    const r = s.buildLine(a.id, b.id, BIG);
    check(!r.ok, "refused");
    check(s.lines.size === 0, "no line stored");
    check(s.inventory.line_big === 0, "inventory unchanged");
    const p = s.place(K.WIND, Geo.project(9.5, 53.0));
    check(!p.ok, "wind refused without token");
    check(s.nodes.size === 2, "no node stored");
  });

  it("test money mode pays and refuses without money", () => {
    const s = emptySim(Config.Mode.MONEY);
    _zeroInventory(s);
    s.money = 100.0;
    const pos = Geo.project(9.5, 53.0);
    const p = s.place(K.WIND, pos);
    check(p.ok && !p.usesToken, "wind bought with money");
    near(s.money, 100.0 - Config.PRICE.wind, "price paid");
    s.money = 5.0;
    const p2 = s.place(K.WIND, pos.add(new Vec2(60, 0)));
    check(!p2.ok, "refused when too poor");
    near(s.money, 5.0, "money unchanged after refusal");
    check(s.nodes.size === 1, "no extra node");
    s.removeNode(p.nodeId!);
    near(s.money, 5.0 + Config.PRICE.wind * Config.REFUND_SHARE, "half refunded");
  });

  it("test money mode uses free items first", () => {
    const s = emptySim(Config.Mode.MONEY);
    s.money = 50.0;
    s.inventory.solar = 1;
    const p = s.place(K.SOLAR, Geo.project(11.5, 48.6));
    check(p.ok && p.usesToken, "free solar used");
    near(s.money, 50.0, "money untouched");
    check(s.inventory.solar === 0, "free item consumed");
  });

  it("test mountain blocks line and building", () => {
    const west = Geo.project(9.9, 51.75);
    const east = Geo.project(11.4, 51.75);
    const r = Geo.route(west, east);
    check(r.blockedBy === "Harz", `Harz blocks a straight west-east line (got '${r.blockedBy}')`);
    const s = emptySim();
    const p = s.place(K.HUB, Geo.project(10.65, 51.75));
    check(!p.ok, "no building inside the Harz");
    const a = s._newNode(K.HUB, west);
    const b = s._newNode(K.HUB, east);
    const lp = s.linePreview(a.id, b.id, SMALL);
    check(!lp.ok && lp.reason.includes("Harz"), "line preview names the mountain");
  });

  it("test site factor offshore better than south", () => {
    const offshore = Geo.siteFactor(K.WIND, Geo.project(7.0, 54.35));
    const south = Geo.siteFactor(K.WIND, Geo.project(11.0, 48.0));
    check(offshore > 1.5, `offshore wind is strong (${formatFixed(offshore, 2)})`);
    check(south < 0.6, `southern wind is weak (${formatFixed(south, 2)})`);
    const solSouth = Geo.siteFactor(K.SOLAR, Geo.project(11.7, 48.55));
    const solNorth = Geo.siteFactor(K.SOLAR, Geo.project(9.5, 54.3));
    check(solSouth > solNorth + 0.4, "solar better in the south");
    const s = emptySim();
    check(s.placePreview(K.WIND, Geo.project(7.0, 54.35)).ok, "wind allowed offshore");
    check(!s.placePreview(K.SOLAR, Geo.project(7.0, 54.35)).ok, "solar not allowed at sea");
  });

  it("test parallel line limit", () => {
    const s = emptySim();
    const a = add(s, K.COAL, 400);
    const b = add(s, K.HUB, 450);
    for (let i = 0; i < Config.MAX_PARALLEL; i++) {
      check(s.buildLine(a.id, b.id, SMALL).ok, `parallel line ${i}`);
    }
    check(!s.buildLine(a.id, b.id, SMALL).ok, "one too many refused");
    check(s.lines.size === Config.MAX_PARALLEL, "line count");
  });

  it("test long lines lose capacity big lines lose less", () => {
    const s = emptySim();
    const shortEff = s.lineEfficiency(SMALL, 20.0);
    const longSmall = s.lineEfficiency(SMALL, 400.0);
    const longBig = s.lineEfficiency(BIG, 400.0);
    check(shortEff > 0.95, "short line almost lossless");
    check(longSmall < 0.7, `long small line loses a lot (${formatFixed(longSmall, 2)})`);
    check(longBig > longSmall + 0.15, `HGUE loses less (${formatFixed(longBig, 2)})`);
  });

  it("test day end offers upgrades and applies choice", () => {
    const s = emptySim(Config.Mode.TOKENS, 23.5);
    s.advance(1.0);
    check(s.state === "upgrade", `upgrade screen after midnight (state ${s.state})`);
    check(s.upgradeChoices.length === 3, "three choices");
    for (const u of s.upgradeChoices) {
      check(!(u.moneyOnly ?? false), "no money cards in token mode");
    }
    check(s.supplyChoices.length === Config.DAILY_SUPPLY.length, `all supply picks offered (${s.supplyChoices.length})`);
    const chosen = s.upgradeChoices[0];
    const sup = s.supplyChoices[2];
    const before: Config.Inventory = { ...s.inventory };
    s.chooseUpgrade(0, 9);
    check(s.state === "upgrade" && _sameDict(s.inventory, before), "invalid supply pick changes nothing");
    s.chooseUpgrade(0, 2);
    check(s.state === "running", "running again");
    const want: Record<string, number> = {};
    for (const g of [chosen.give ?? {}, sup.give]) {
      for (const key in g) want[key] = (want[key] ?? 0) + g[key];
    }
    for (const key in want) {
      check(s.inventory[key] === (before[key] ?? 0) + want[key], "gave " + key);
    }
    const hourBefore = s.hourTotal;
    s.advance(0.5);
    check(s.hourTotal > hourBefore, "time moves on after choosing");
  });

  it("test unserved consumer causes blackout", () => {
    const s = emptySim();
    const ind = add(s, K.INDUSTRY, 400, 2.0);
    s.advance(Config.FAIL_HOURS * 0.5);
    check(s.state === "running", "still running at half time");
    check(ind.pressure > 0.4 && ind.pressure < 0.6, `pressure half full (${formatFixed(ind.pressure, 2)})`);
    s.advance(Config.FAIL_HOURS * 0.6);
    check(s.state === "lost", "lost after FAIL_HOURS");
    check(s.endReason.includes(ind.name), "reason names the area");
  });

  it("test co2 budget exceeded loses", () => {
    const s = emptySim();
    const c = add(s, K.COAL, 400);
    const ind = add(s, K.INDUSTRY, 410, 2.0);
    s.buildLine(c.id, ind.id, BIG);
    s.co2Used = Config.CO2_BUDGET_GWH - 1.0;
    s.advance(1.0);
    check(s.state === "lost", "lost when budget is used up");
    check(s.endReason.includes("CO₂"), "reason mentions CO2");
  });

  it("test coal shutdown gives reward and stops co2", () => {
    const s = emptySim(Config.Mode.MONEY);
    s.money = 0.0;
    const c = add(s, K.COAL, 400);
    const ind = add(s, K.INDUSTRY, 410, 2.0);
    s.inventory.line_small = 1;
    s.buildLine(c.id, ind.id, SMALL);
    const smallBefore = s.inventory.line_small;
    check(s.shutdownCoal(c.id), "shut down");
    check(!s.nodes.has(c.id), "plant removed");
    check(s.lines.size === 0, "its lines removed");
    check(s.inventory.line_small === smallBefore + 1 + Config.COAL_SHUTDOWN_REWARD.line_small, "line refunded and reward");
    near(s.money, Config.COAL_SHUTDOWN_MONEY, "money mode grant");
    near(s.nowCoal, 0.0, "no coal power any more");
  });

  it("test buerger pv lowers daytime demand", () => {
    const s = emptySim(Config.Mode.TOKENS, 12.0);
    const home = add(s, K.HOUSING, 400, 2.0);
    s.solve(0.0);
    const before = home.demand;
    check(!s.applyBuergerPv(home.id).ok, "refused without inventory");
    s.inventory.buerger_pv = 1;
    check(s.applyBuergerPv(home.id).ok, "applied");
    check(home.demand < before, "demand lower at noon");
    s.hourTotal = 22.0;
    s.solve(0.0);
    near(home.demand, 2.0 * s.growth() * Sim.housingCurve(22.0), "no effect at night");
  });

  it("test start network serves start areas", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 7);
    check(s.lines.size === 2, "two prebuilt lines");
    s.advance(3.0);
    for (const n of s.nodes.values()) {
      if (n.isConsumer()) {
        check(n.servedRatio() > 0.99, `${n.name} served at start (${formatFixed(n.servedRatio(), 2)})`);
      }
    }
  });

  it("test week with spawns runs and ends", () => {
    const s = new Sim();
    s.start(Config.Mode.MONEY, 11);
    let guard = 0;
    while ((s.state === "running" || s.state === "upgrade") && guard < 20000) {
      if (s.state === "upgrade") s.chooseUpgrade(0);
      s.advance(0.5);
      guard += 1;
    }
    check(s.state === "lost", `idle player loses (state ${s.state})`);
    check(s.day() >= 1, "time progressed");
  });

  it("test spawns start every 12 hours and speed up", () => {
    near(Sim.spawnInterval(0.0), Config.SPAWN_INTERVAL_START, "quick at the start");
    near(Sim.spawnInterval(1.0), Config.SPAWN_INTERVAL_END, "slower at the end");
    check(Sim.spawnInterval(0.5) > Sim.spawnInterval(0.2), "gets slower over the week (play-test 2: load exploded from day 4)");
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3);
    const startNodes = s.nodes.size;
    const small = s.inventory.line_small;
    s.advance(Config.SPAWN_INTERVAL_START - 0.5);
    check(s.nodes.size === startNodes, "nothing new before the first interval");
    s.advance(1.0);
    check(s.nodes.size === startNodes + 1, "first new area after the first interval");
    check(s.inventory.line_small === small + 1, "a new area brings one small line");
  });

  it("test new area is announced before it appears", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 4);
    check(s.upcoming() === null, "no warning right at the start");
    const nextName = s.spawnPool[0].name;
    s.advance(Config.SPAWN_INTERVAL_START - Config.SPAWN_WARNING_HOURS + 0.5);
    const soon = s.upcoming();
    check(soon !== null && soon.name === nextName, "warning names the next area");
    check((soon?.hours ?? 0.0) <= Config.SPAWN_WARNING_HOURS, "hours left within the warning time");
    let announced = false;
    for (const e of s.events) {
      if (e.text.includes(nextName)) announced = true;
    }
    check(announced, "a toast announces it once");
    s.events.length = 0;
    s.advance(Config.SPAWN_WARNING_HOURS);
    let appeared = false;
    for (const n of s.nodes.values()) {
      if (n.name === nextName) appeared = true;
    }
    check(appeared, "the announced area appears");
    let again = 0;
    for (const e of s.events) {
      if (e.text.startsWith("Bald: " + nextName)) again += 1;
    }
    check(again === 0, "not announced twice");
  });

  it("test coal reserve is unused coal capacity", () => {
    const s = emptySim();
    const c = add(s, K.COAL, 400);
    const ind = add(s, K.INDUSTRY, 410, 2.0);
    s.buildLine(c.id, ind.id, BIG);
    s.solve(0.0);
    near(s.nowCoalReserve, Config.RATED[K.COAL] - 2.0, "reserve = capacity minus output");
    near(c.produced, 2.0, "plant output");
  });

  // Entirely WorldView (halo_radius): see the deferred list at the end.
  it.todo("test places keep a minimum distance");

  // Entirely WorldView (label layout): see the deferred list at the end.
  it.todo("test labels never overlap in the dense numbers view");

  // Entirely Selection (ui/selection.gd): see the deferred list at the end.
  it.todo("test select mode picks and clears");
  it.todo("test choosing a tool shows the tool not the old pick");
  it.todo("test same tool again or escape goes back to select");

  it("test a zone holds at most four parks", () => {
    const s = emptySim();
    const z = _zone("Bayern Süd")!;
    const c = z.center;
    for (let i = 0; i < 4; i++) {
      const r = s.place(K.SOLAR, c.add(new Vec2(-36 + i * 24, 0)));
      check(r.ok, `park ${i + 1} fits (${r.reason})`);
    }
    const full = s.placePreview(K.SOLAR, c.add(new Vec2(0, 30)));
    check(!full.ok, "fifth park refused");
    check(full.reason.includes("4/4"), "reason names the slots: " + full.reason);
    near(s.zoneSlots(K.SOLAR, c).used, 4, "4 used");
    check(s.placePreview(K.WIND, c.add(new Vec2(0, 30))).ok, "wind is not counted in a solar zone");
    s.removeNode(s.nodeAt(c.add(new Vec2(-36, 0))));
    check(s.placePreview(K.SOLAR, c.add(new Vec2(0, 30))).ok, "demolishing frees a slot");
  });

  it("test close parks connect by themselves", () => {
    const s = emptySim();
    const c = _zone("Bayern Süd")!.center;
    const a = s.place(K.SOLAR, c).nodeId!;
    const b = s.place(K.SOLAR, c.add(new Vec2(30, 0))).nodeId!;
    const far = s.place(K.SOLAR, c.add(new Vec2(-80, 0))).nodeId!;
    const autos = [...s.lines.values()].filter((l) => l.auto);
    check(autos.length === 1, `one automatic link (got ${autos.length})`);
    check(s.parallelCount(a, b) === 1, "close parks linked");
    check(s.parallelCount(a, far) === 0, "far park not linked");
    near(s.inventory.line_small, 5, "auto link costs no line");
    check(autos[0].capacity >= Config.LINE_CAPACITY[BIG] * 0.95, "auto link is not a bottleneck");
    s.removeLine(autos[0].id);
    check(s.parallelCount(a, b) === 1, "auto link cannot be demolished by itself");
    s.removeNode(b);
    check(s.lines.size === 0, "auto link goes with its park");
    near(s.inventory.line_small, 5, "no line refunded");
  });

  it("test built coal plant is smaller and has no shutdown reward", () => {
    const s = emptySim();
    s.inventory["coal"] = 1;
    const old = add(s, K.COAL, 200);
    const p = s.place(K.COAL, Geo.project(10.0, 52.0));
    check(p.ok && p.usesToken, "coal built from the token");
    const c = s.nodes.get(p.nodeId!)!;
    check(c.built && !old.built, "marked as built");
    s.solve(0.0);
    near(c.available, Config.NEW_COAL_RATED, "new plant has its own power");
    near(old.available, Config.RATED[K.COAL], "old plant keeps 9 GW");
    const windBefore = s.inventory.wind;
    check(!s.shutdownCoal(c.id), "no Strukturhilfe for a self-built plant");
    check(s.nodes.has(c.id) && s.inventory.wind === windBefore, "nothing changed by the refused shutdown");
    check(s.canRemoveNode(c.id), "can be demolished");
    s.removeNode(c.id);
    check(s.inventory.coal === 1 && s.inventory.wind === windBefore, "token back, no reward");
  });

  it("test undo build line gives the token back", () => {
    const s = emptySim();
    const a = add(s, K.COAL, 400);
    const b = add(s, K.HUB, 450);
    s.buildLine(a.id, b.id, SMALL);
    check(s.undoLabel() === "Kleine Trasse bauen", "label names the action");
    check(s.undo().ok, "undone");
    check(s.lines.size === 0 && s.inventory.line_small === 5, "line gone, token back");
    check(s.journal.length === 0, "journal empty");
    check(!s.undo().ok, "a second undo has nothing left");
    check(s.inventory.line_small === 5, "and changes nothing");
  });

  it("test undo place removes park and its auto links full refund", () => {
    const s = emptySim(Config.Mode.MONEY);
    _zeroInventory(s);
    s.money = 100.0;
    const pos = Geo.project(9.5, 53.0);
    const p1 = s.place(K.WIND, pos);
    const p2 = s.place(K.WIND, pos.add(new Vec2(30, 0)));
    check(s.lines.size === 1, "auto link between the parks");
    near(s.money, 100.0 - 2 * Config.PRICE.wind, "two parks paid");
    check(s.undo().ok, "undone");
    check(!s.nodes.has(p2.nodeId!) && s.nodes.has(p1.nodeId!), "only the newest park gone");
    check(s.lines.size === 0, "its auto link gone");
    near(s.money, 100.0 - Config.PRICE.wind, "full price back, not half");
  });

  it("test undo demolish restores park and lines", () => {
    const s = emptySim();
    const hub = add(s, K.HUB, 300);
    const p = s.place(K.WIND, Geo.project(9.5, 53.0));
    const r = s.buildLine(p.nodeId!, hub.id, BIG);
    const before = _state(s);
    s.removeNode(p.nodeId!);
    check(!s.nodes.has(p.nodeId!) && s.lines.size === 0, "demolished");
    check(s.undo().ok, "undone");
    check(s.nodes.has(p.nodeId!) && s.lines.has(r.lineId!), "park and line back with the same ids");
    check(_state(s).split("|")[0] === before.split("|")[0], "same nodes");
    check(s.inventory.wind === 4 && s.inventory.line_big === 4, "refunded tokens taken back");
    s.removeLine(r.lineId!);
    check(s.undo().ok && s.lines.has(r.lineId!), "demolished line comes back");
  });

  it("test refused undo changes nothing", () => {
    // undo: refused when the refund is spent
    const s = emptySim(Config.Mode.MONEY);
    _zeroInventory(s);
    s.money = 100.0;
    const p = s.place(K.WIND, Geo.project(9.5, 53.0));
    s.removeNode(p.nodeId!);
    s.money = 1.0; // the refund was spent on something else
    const before = _state(s);
    const r = s.undo();
    check(!r.ok && r.reason.includes("Geld"), "refused with the reason");
    check(_state(s) === before, "state and journal unchanged");
    s.money = 50.0;
    check(s.undo().ok && s.nodes.has(p.nodeId!), "works once the money is there");
    near(s.money, 50.0 - Config.PRICE.wind * Config.REFUND_SHARE, "exactly the refund taken back");
    // undo: refused when the token is used
    const t = emptySim();
    const a = add(t, K.COAL, 400);
    const b = add(t, K.HUB, 450);
    const l = t.buildLine(a.id, b.id, SMALL);
    t.removeLine(l.lineId!);
    t.inventory.line_small = 0;
    const beforeT = _state(t);
    check(!t.undo().ok, "refused without the token");
    check(_state(t) === beforeT, "nothing changed");
  });

  it("test undo is newest first and twice undoes two", () => {
    const s = emptySim();
    const a = add(s, K.COAL, 400);
    const b = add(s, K.HUB, 450);
    const c = add(s, K.HUB, 500);
    const l1 = s.buildLine(a.id, b.id, SMALL);
    const l2 = s.buildLine(b.id, c.id, BIG);
    s.undo();
    check(s.lines.has(l1.lineId!) && !s.lines.has(l2.lineId!), "newest gone first");
    s.undo();
    check(s.lines.size === 0 && s.inventory.line_small === 5 && s.inventory.line_big === 5, "both gone, all tokens back");
  });

  it("test undo expires and is cleared by shutdown", () => {
    const s = emptySim();
    const a = add(s, K.COAL, 400);
    const b = add(s, K.HUB, 450);
    s.buildLine(a.id, b.id, SMALL);
    s.hourTotal += Config.UNDO_HOURS + 0.1;
    check(s.undoLabel() === "", "too old to undo");
    check(!s.undo().ok && s.lines.size === 1, "line stays");
    s.buildLine(a.id, b.id, SMALL);
    check(s.undoLabel() !== "", "fresh action undoable");
    s.shutdownCoal(a.id);
    check(s.undoLabel() === "", "shutdown clears the journal");
  });

  it("test upgrade small line to big and undo", () => {
    // line upgrade: small -> big
    const s = emptySim();
    const a = add(s, K.COAL, 400);
    const b = add(s, K.HUB, 450);
    const r = s.buildLine(a.id, b.id, SMALL);
    check(s.inventory.line_small === 4, "small used");
    const u = s.upgradeLine(r.lineId!);
    check(u.ok, "upgraded");
    check(s.lines.get(r.lineId!)!.size === BIG, "same line is big now");
    near(s.lines.get(r.lineId!)!.baseCapacity, Config.LINE_CAPACITY[BIG], "big capacity");
    check(s.inventory.line_small === 5 && s.inventory.line_big === 4, "small back, big used");
    check(!s.upgradeLine(r.lineId!).ok, "a big line cannot be upgraded again");
    check(s.undo().ok, "undo upgrade");
    check(
      s.lines.get(r.lineId!)!.size === SMALL && s.inventory.line_small === 4 && s.inventory.line_big === 5,
      "small again, tokens as before",
    );
    // line upgrade: money mode
    const m = emptySim(Config.Mode.MONEY);
    _zeroInventory(m);
    m.money = 100.0;
    const c = add(m, K.COAL, 400);
    const d = add(m, K.HUB, 450);
    const rm = m.buildLine(c.id, d.id, SMALL);
    const afterBuild = m.money;
    const um = m.upgradeLine(rm.lineId!);
    check(um.ok, "bought the upgrade");
    near(m.money, afterBuild + rm.cost - um.cost, "small price back in full, big price paid");
    check(m.undo().ok, "undo");
    near(m.money, afterBuild, "money as before the upgrade");
  });

  it("test upgrade refused changes nothing", () => {
    const s = emptySim();
    s.inventory.line_big = 0;
    const a = add(s, K.COAL, 400);
    const b = add(s, K.HUB, 450);
    const r = s.buildLine(a.id, b.id, SMALL);
    const before = _state(s);
    const u = s.upgradeLine(r.lineId!);
    check(!u.ok && u.reason !== "", "refused without a big line");
    check(_state(s) === before && s.lines.get(r.lineId!)!.size === SMALL, "nothing changed");
  });

  // The balance promise from play-testing: peak demand never outgrows what the
  // player can have built by then (start stock + daily picks + area gifts),
  // estimated with an average evening output per item.
  it("test week demand stays below buildable supply", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 5);
    const evening: Record<string, number> = { wind: 2.5, coal: Config.NEW_COAL_RATED, battery: Config.RATED[K.BATTERY] };
    let supply = Config.RATED[K.COAL] * 2.0; // the two old plants
    for (const key in evening) {
      supply += evening[key] * (Config.START_INVENTORY_TOKENS[key] ?? 0);
    }
    let peak = 0.0;
    let day = 1;
    while (s.day() <= Config.DAYS_TO_WIN && s.state !== "won") {
      if (s.state === "upgrade") {
        s.state = "running";
        supply += 2.5 * 2; // e.g. +1 wind park and an upgrade worth about one park
      }
      for (const n of s.nodes.values()) n.pressure = 0.0;
      s.co2Used = 0.0;
      s._step(0.25);
      peak = maxf(peak, s.nowDemand);
      if (s.day() !== day) {
        check(peak <= supply, `day ${day}: peak ${formatFixed(peak, 1)} GW <= buildable ${formatFixed(supply, 1)} GW`);
        peak = 0.0;
        day = s.day();
      }
    }
  });
});

// Deferred to the map/UI milestone:
// - test_places_keep_a_minimum_distance (run_tests.gd 450-466, whole test): for
//   every pair of Geo.PLACES, distance >= WorldView.halo_radius(a) +
//   halo_radius(b) + 4 px, so the supply rings of neighbours never overlap
//   (line 465).
// - test_labels_never_overlap_in_the_dense_numbers_view (469-491, whole test):
//   WorldView._make_layout with show_all_numbers on and the wind zones shown
//   after 70 h of seed 5: most labels placed (481), each label on the BOARD
//   (484), off the BALANCE bar (485), no two labels overlap (487), no label
//   covers a piece within node_extent (490).
// - test_select_mode_picks_and_clears (493-506, whole test, ui/selection.gd):
//   starts in select mode (496), card explains select mode (497), clicked node
//   on the card (499), clicked line replaces the node (501), empty map clears
//   the pick (503), demolished node is dropped by forget_missing (506).
// - test_choosing_a_tool_shows_the_tool_not_the_old_pick (508-515, whole test):
//   choose_tool("wind") returns "wind" (512), card shows the wind tool, not the
//   old node (513), clicks while building do not pick (515).
// - test_same_tool_again_or_escape_goes_back_to_select (517-524, whole test):
//   the same tool again returns to select mode (521), Esc gives select mode
//   with nothing picked (524).
