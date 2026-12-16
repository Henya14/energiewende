// Play-test 4: "Das Bewegen von Bauwerken erlauben, ohne sie immer erst Löschen
// und dann neuplatzieren zu müssen." A built node moves, its lines follow;
// a line that no longer fits goes back to the inventory. One undo takes it back.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Game } from "../src/game/game";
import { MapView } from "../src/map/map_view";
import { FakeStorage, seeded } from "./fakes";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";
import { K, SMALL } from "./gd_helpers";

afterAll(() => Geo.setCountry("de"));

function game(country = "de", seed = 5): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed, country);
  s.inventory = { ...s.inventory, battery: 5, wind: 5, solar: 5, hub: 5, line_small: 5, line_big: 5 };
  return s;
}

/** Flat land in Lower Saxony, far from mountains and the border. */
const FLAT = () => Geo.project(9.8, 52.8);
const at = (dx: number, dy: number) => FLAT().add(new Vec2(dx, dy));

/** A solar park on flat land with a small line to the nearest town. */
function parkWithLine(s: Sim) {
  const pv = s.place(K.SOLAR, at(0, 0));
  expect(pv.ok, pv.reason).toBe(true);
  const park = s.nodes.get(pv.nodeId!)!;
  const town = [...s.nodes.values()].filter((n) => n.isConsumer()).sort((a, b) => a.pos.distanceTo(park.pos) - b.pos.distanceTo(park.pos))[0];
  const l = s.buildLine(park.id, town.id, SMALL);
  expect(l.ok, l.reason).toBe(true);
  return { park, town, line: s.lines.get(l.lineId!)! };
}

describe("moving a built node", () => {
  it("the park moves and its line follows (same line, new path), nothing is used up", () => {
    const s = game();
    const { park, line } = parkWithLine(s);
    const inv = JSON.stringify(s.inventory);
    const to = at(40, 30);
    const r = s.moveNode(park.id, to);
    expect(r.ok, r.reason).toBe(true);
    expect(park.pos.distanceTo(to)).toBeLessThan(0.01);
    const moved = s.lines.get(line.id)!;
    expect(moved).toBeDefined();
    expect(moved.a === park.id ? moved.path[0] : moved.path[moved.path.length - 1]).toEqual(to);
    expect(moved.lengthPx).not.toBeCloseTo(line.lengthPx, 3);
    expect(JSON.stringify(s.inventory)).toBe(inv);
    expect(s.undoLabel()).toBe(`${park.name} verschieben`);
  });

  it("undo puts node, line and inventory back exactly", () => {
    const s = game();
    const { park, line } = parkWithLine(s);
    const from = park.pos;
    const inv = JSON.stringify(s.inventory);
    expect(s.moveNode(park.id, at(40, 30)).ok).toBe(true);
    expect(s.undo().ok).toBe(true);
    expect(park.pos).toEqual(from);
    expect(s.lines.get(line.id)).toBe(line); // the very same object, old path
    expect(JSON.stringify(s.inventory)).toBe(inv);
  });

  it("a refused spot changes nothing and records nothing", () => {
    const s = game();
    const { park, town, line } = parkWithLine(s);
    const pos = park.pos;
    const journal = s.journal.length;
    const path = JSON.stringify(line.path);
    for (const bad of [town.pos.add(new Vec2(5, 0)), Geo.project(4.0, 54.5) /* North Sea, not offshore zone for solar */, park.pos]) {
      const r = s.moveNode(park.id, bad);
      expect(r.ok).toBe(false);
      expect(r.reason).not.toBe("");
    }
    expect(park.pos).toEqual(pos);
    expect(JSON.stringify(s.lines.get(line.id)!.path)).toBe(path);
    expect(s.journal.length).toBe(journal);
  });

  it("towns, imports and the old coal stay where they are", () => {
    const s = game();
    for (const n of s.nodes.values()) {
      if (!n.built) expect(s.canMoveNode(n.id), n.name).toBe(false);
    }
    const coal = [...s.nodes.values()].find((n) => n.kind === K.COAL)!;
    expect(s.movePreview(coal.id, at(0, 0)).reason).toBe("Verschieben geht nur bei eigenen Bauwerken");
  });

  it("a full zone does not block its own park moving inside it", () => {
    const s = game();
    s.inventory.wind = Config.ZONE_SLOTS;
    // Fill an inland wind zone: spots on a grid inside it, wherever building works.
    const z = Geo.zones().find((x) => x.kind === K.WIND && !x.offshore && Geo.isLand(x.center))!;
    const ids: number[] = [];
    const free: Vec2[] = [];
    for (let dx = -z.radius + 8; dx < z.radius; dx += 24) {
      for (let dy = -z.radius + 8; dy < z.radius; dy += 24) {
        const p = z.center.add(new Vec2(dx, dy));
        if (s.zoneSlots(K.WIND, p).name !== z.name) continue;
        if (ids.length < Config.ZONE_SLOTS) {
          const r = s.place(K.WIND, p);
          if (r.ok) ids.push(r.nodeId!);
        } else if (s.nodeAt(p, 20.0) === -1 && Geo.isLand(p)) free.push(p);
      }
    }
    expect(ids.length).toBe(Config.ZONE_SLOTS);
    expect(s.placePreview(K.WIND, free[0]).reason).toContain("voll");
    const r = s.moveNode(ids[0], free[0]);
    expect(r.ok, r.reason).toBe(true);
  });
});

describe("a line that no longer fits goes back to the inventory", () => {
  function dkMove() {
    // Dänemark: over water only HGÜ. A park on land with a small line, moved out to sea.
    const s = game("dk");
    const sea = Geo.zones().find((z) => z.offshore)!;
    const town = [...s.nodes.values()].filter((n) => n.isConsumer()).sort((a, b) => a.pos.distanceTo(sea.center) - b.pos.distanceTo(sea.center))[0];
    // A spot on land next to that town.
    let land: Vec2 | null = null;
    for (let d = 30; d < 120 && land === null; d += 6) {
      for (let k = 0; k < 16 && land === null; k++) {
        const q = town.pos.add(new Vec2(Math.cos(k * 0.39) * d, Math.sin(k * 0.39) * d));
        if (s.placePreview(K.WIND, q).ok && !Geo.inOffshoreZone(q)) land = q;
      }
    }
    const park = s.nodes.get(s.place(K.WIND, land!).nodeId!)!;
    const line = s.lines.get(s.buildLine(park.id, town.id, SMALL).lineId!)!;
    expect(line).toBeDefined();
    return { s, park, line, sea };
  }

  it("moved out to sea, the small line is dropped and its token comes back; undo takes it again", () => {
    const { s, park, line, sea } = dkMove();
    const small = s.inventory.line_small;
    const pv = s.movePreview(park.id, sea.center);
    expect(pv.ok, pv.reason).toBe(true);
    expect(pv.drop).toEqual([line.id]);
    expect(s.moveNode(park.id, sea.center).ok).toBe(true);
    expect(s.lines.has(line.id)).toBe(false);
    expect(s.inventory.line_small).toBe(small + 1);
    expect(s.undo().ok).toBe(true);
    expect(s.lines.get(line.id)).toBe(line);
    expect(s.inventory.line_small).toBe(small);
  });

  it("undo is refused once that token is spent, and then changes nothing", () => {
    const { s, park, sea } = dkMove();
    expect(s.moveNode(park.id, sea.center).ok).toBe(true);
    s.inventory.line_small = 0;
    const r = s.undo();
    expect(r.ok).toBe(false);
    expect(park.pos).toEqual(sea.center);
    expect(s.journal.length).toBeGreaterThan(0);
  });
});

describe("Österreich: a Pumpspeicher moved out of the mountains", () => {
  it("holds only the normal amount there; undo gives the mountain size back", () => {
    const s = game("at");
    const m = Geo.mountains()[0];
    let inside: Vec2 | null = null;
    let outside: Vec2 | null = null;
    for (const t of s.nodes.values()) {
      for (let k = 0; k < 24; k++) {
        const q = t.pos.add(new Vec2(Math.cos(k * 0.26) * 60, Math.sin(k * 0.26) * 60));
        if (inside === null && Geo.mountainAt(q) !== "" && s.placePreview(K.BATTERY, q).ok) inside = q;
        if (outside === null && Geo.mountainAt(q) === "" && s.placePreview(K.BATTERY, q).ok) outside = q;
      }
    }
    expect(m).toBeDefined();
    const bat = s.nodes.get(s.place(K.BATTERY, inside!).nodeId!)!;
    const big = bat.capacity;
    bat.stored = big;
    expect(s.moveNode(bat.id, outside!).ok).toBe(true);
    expect(bat.capacity).toBeLessThan(big);
    expect(bat.stored).toBeLessThanOrEqual(Config.BATTERY_CAPACITY + 1e-9);
    expect(s.undo().ok).toBe(true);
    expect(bat.capacity).toBe(big);
  });
});

describe("the move button", () => {
  it("Verschieben, then a tap on the map: moved, the button is back", () => {
    const g = new Game(new MapView(), { storage: new FakeStorage(), channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    s.inventory.solar = 5;
    const park = s.nodes.get(s.place(K.SOLAR, at(0, 0)).nodeId!)!;
    g.pointerDown(park.pos, 0);
    g.pointerUp(park.pos, 0);
    expect(g.info.action?.label).toBe("Verschieben");
    g.infoAction();
    expect(g.moving).toBe(park.id);
    expect(g.info.action?.label).toBe("Abbrechen");
    // Right click while moving cancels, it never demolishes.
    g.pointerDown(park.pos, 2);
    expect(g.moving).toBe(-1);
    expect(s.nodes.has(park.id)).toBe(true);
    g.infoAction();
    g.pointerDown(at(40, 30), 0);
    expect(g.moving).toBe(-1);
    expect(park.pos.distanceTo(at(40, 30))).toBeLessThan(0.01);
    expect(g.toasts[g.toasts.length - 1].text).toContain("verschieben");
  });
});

describe("moving by dragging the piece (Henrik: the button alone was hard to understand)", () => {
  function setup() {
    const g = new Game(new MapView(), { storage: new FakeStorage(), channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    s.inventory.solar = 5;
    const park = s.nodes.get(s.place(K.SOLAR, at(0, 0)).nodeId!)!;
    return { g, s, park };
  }

  it("grab, drag, let go: moved, nothing used up, the banner text says to let go", () => {
    const { g, s, park } = setup();
    const solar = s.inventory.solar;
    expect(g.canDragMove(park.pos)).toBe(true);
    g.startDragMove(park.pos);
    expect(g.moving).toBe(park.id);
    expect(g.moveDrag).toBe(true);
    expect(g.movingName).toBe("Solarpark");
    expect(g.info.body).toContain("loslassen");
    g.pointerMove(at(40, 30));
    g.pointerUp(at(40, 30), 0);
    expect(g.moving).toBe(-1);
    expect(g.moveDrag).toBe(false);
    expect(park.pos.distanceTo(at(40, 30))).toBeLessThan(0.01);
    expect(s.inventory.solar).toBe(solar);
  });

  it("let go on the old place, or a cancel: nothing moves", () => {
    const { g, park } = setup();
    const old = park.pos;
    g.startDragMove(park.pos);
    g.pointerUp(old.add(new Vec2(3, 0)), 0);
    expect(g.moving).toBe(-1);
    expect(park.pos.distanceTo(old)).toBeLessThan(0.01);
    g.startDragMove(park.pos);
    g.pointerMove(at(40, 30));
    g.cancelMove();
    expect(g.moving).toBe(-1);
    expect(park.pos.distanceTo(old)).toBeLessThan(0.01);
  });

  it("let go where it cannot stand: it stays, the reason is shown, the move ends", () => {
    const { g, s, park } = setup();
    const old = park.pos;
    const town = [...s.nodes.values()].find((n) => n.isConsumer())!;
    g.startDragMove(park.pos);
    g.pointerUp(town.pos, 0); // on top of a town
    expect(g.moving).toBe(-1);
    expect(park.pos.distanceTo(old)).toBeLessThan(0.01);
    expect(g.toasts[g.toasts.length - 1].danger).toBe(true);
  });

  it("only built pieces with the select tool: towns and other tools do not grab", () => {
    const { g, s, park } = setup();
    const town = [...s.nodes.values()].find((n) => n.isConsumer())!;
    expect(g.canDragMove(town.pos)).toBe(false);
    g.selectTool("line_small");
    expect(g.canDragMove(park.pos)).toBe(false);
  });
});
