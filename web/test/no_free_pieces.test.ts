// Nobody gets pieces for free (Henrik and Sven, 2026-12-18): an HVDC line with
// an Umspannwerk put into it gave its token back with the first half, while the
// other half went on. Whatever is built, split, upgraded, moved, traded, undone
// and demolished: in the end the stock is worth what it was at the start.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import * as Save from "../src/sim/save";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";

const K = Config.Kind;
const { SMALL, BIG, MEDIUM } = Config.LineSize;
const KEYS = ["line_small", "line_medium", "line_big", "hub", "wind", "solar", "battery"];
afterAll(() => Geo.setCountry("de"));

function game(seed = 4): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed, "de");
  for (const k of KEYS) s.inventory[k] = 9;
  return s;
}
const own = (s: Sim) => [...s.lines.values()].filter((l) => !l.auto && !l.prebuilt);
const VALUE: Readonly<Record<number, number>> = { [SMALL]: 1, [MEDIUM]: 2, [BIG]: 4 };
/** Lines in small ones (the trades: 2 small = 1 middle, 2 middle = 1 HVDC), then the buildings in stock
 * or standing (a hub in the line of an old coal plant has to stay). */
const worth = (s: Sim) => [s.inventory.line_small + 2 * s.inventory.line_medium + 4 * s.inventory.line_big + own(s).filter((l) => l.refundToken).reduce((sum, l) => sum + VALUE[l.size], 0), ...KEYS.slice(3).map((k) => s.inventory[k] + [...s.nodes.values()].filter((n) => n.built && Sim.BUILD_KEYS[n.kind] === k).length)];

/** An HVDC line with an Umspannwerk in it. */
function split(s: Sim): { hub: number; halves: number[] } {
  const towns = [...s.nodes.values()];
  for (const a of towns) {
    for (const b of towns) {
      if (a.id >= b.id || !s.linePreview(a.id, b.id, BIG).ok) continue;
      const id = s.buildLine(a.id, b.id, BIG).lineId!;
      const path = s.lines.get(id)!.path;
      for (let t = 0.3; t < 0.8; t += 0.05) {
        const r = s.place(K.HUB, path[0].lerp(path[1], t));
        if (r.ok && !s.lines.has(id)) return { hub: r.nodeId!, halves: own(s).map((l) => l.id) };
        if (r.ok) s.undo();
      }
      s.undo();
    }
  }
  throw new Error("no line to split");
}

describe("a split line", () => {
  it("comes back once, with its last half, in either order", () => {
    for (const order of [0, 1]) {
      const s = game();
      const { halves } = split(s);
      expect(s.inventory.line_big).toBe(8);
      s.removeLine(halves[order]);
      expect(s.inventory.line_big).toBe(8);
      s.removeLine(halves[1 - order]);
      expect(s.inventory.line_big).toBe(9);
    }
  });

  it("Sven's way: HVDC, Umspannwerk, a small line to another town, then the HVDC away", () => {
    const s = game();
    const { hub, halves } = split(s);
    const ends = new Set(halves.flatMap((id) => [s.lines.get(id)!.a, s.lines.get(id)!.b]));
    const other = [...s.nodes.values()].find((n) => !ends.has(n.id) && s.linePreview(hub, n.id, SMALL).ok)!;
    expect(s.buildLine(hub, other.id, SMALL).ok).toBe(true);
    for (const id of halves) s.removeLine(id);
    expect([s.inventory.line_big, s.inventory.line_small]).toEqual([9, 8]);
  });

  it("upgrading one half does not give the old line back while the other stands", () => {
    const s = game();
    const { halves } = split(s);
    for (const id of halves) s.removeLine(id);
    const a = s.lines.size;
    const t = [...s.nodes.values()];
    const pair = t.flatMap((x) => t.map((y) => [x.id, y.id])).find(([x, y]) => x < y && s.linePreview(x, y, SMALL).ok)!;
    const id = s.buildLine(pair[0], pair[1], SMALL).lineId!;
    const path = s.lines.get(id)!.path;
    for (let k = 0.3; k < 0.8 && s.lines.has(id); k += 0.05) {
      const r = s.place(K.HUB, path[0].lerp(path[1], k));
      if (r.ok && s.lines.has(id)) s.undo();
    }
    expect(s.lines.size).toBeGreaterThan(a + 1);
    const before = { ...s.inventory };
    const [first, second] = own(s);
    expect(s.upgradeLine(first.id, MEDIUM).ok).toBe(true);
    expect(s.inventory.line_small).toBe(before.line_small);
    s.removeLine(second.id);
    expect(s.inventory.line_small).toBe(before.line_small + 1);
    s.undo();
    s.undo();
    expect(s.inventory).toEqual(before);
    expect([first.refundToken, second.refundToken]).toEqual([true, false]);
  });

  it("undo and saving keep count", () => {
    const s = game();
    const { hub, halves } = split(s);
    const before = { ...s.inventory };
    s.removeLine(halves[0]);
    const t = Save.fromJson(Save.toJson(s))!;
    t.removeLine(halves[1]);
    expect(t.inventory.line_big).toBe(9);
    s.undo();
    s.removeNode(hub);
    expect([s.inventory.line_big, s.inventory.hub]).toEqual([9, 9]);
    s.undo();
    expect(s.inventory).toEqual(before);
    s.removeLine(halves[0]);
    s.removeLine(halves[1]);
    expect(s.inventory.line_big).toBe(9);
  });
});

it("random building and demolishing never makes or loses a piece", () => {
  for (let seed = 1; seed <= 150; seed++) {
    let x = seed * 7919;
    const rnd = (n: number): number => ((x = (x * 48271) % 2147483647) >> 4) % n;
    const s = game(seed);
    for (const a of Config.ACHIEVEMENTS) s.achieved.push(a.id); // their rewards are earned, not a leak
    const start = worth(s);
    const log: string[] = [];
    for (let step = 0; step < 60; step++) {
      s.priceLog = []; // the Strompreis is not the point here
      const nodes = [...s.nodes.values()];
      const lines = own(s);
      const line = lines[rnd(Math.max(1, lines.length))];
      const node = nodes[rnd(nodes.length)];
      const what = rnd(10);
      log.push(String(what));
      if (what < 3) s.buildLine(node.id, nodes[rnd(nodes.length)].id, rnd(3));
      else if (what < 5 && line) s.place([K.HUB, K.BATTERY][rnd(2)], line.path[0].lerp(line.path[1], 0.2 + rnd(7) / 10));
      else if (what === 5) s.place([K.WIND, K.SOLAR, K.HUB][rnd(3)], new Vec2(60 + rnd(600), 60 + rnd(600)));
      else if (what === 6 && line) s.upgradeLine(line.id, [MEDIUM, BIG][rnd(2)]);
      else if (what === 7) line && rnd(2) ? s.removeLine(line.id) : node.built && s.removeNode(node.id);
      else if (what === 8) rnd(2) ? s.undo() : node.built && s.moveNode(node.id, new Vec2(60 + rnd(600), 60 + rnd(600)));
      else if (what === 9) s.tradeLines(Object.keys(Config.LINE_TRADES).filter((k) => k !== "small_big")[rnd(4)] as Config.LineTrade);
    }
    for (const l of own(s)) s.removeLine(l.id);
    for (const n of [...s.nodes.values()]) if (n.built) s.removeNode(n.id);
    expect(worth(s), `seed ${seed}: ${log.join("")}`).toEqual(start);
  }
}, 60000);
