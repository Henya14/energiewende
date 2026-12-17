// Play-test 5 (morning of 17 Dec), second part: plant names on demand, the
// bend of a line, line trades one size up.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Game } from "../src/game/game";
import { MapView } from "../src/map/map_view";
import { LabelLayout, type LayoutState } from "../src/map/layout";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";
import { toolHelp } from "../src/game/hud_text";
import { FakeStorage, seeded } from "./fakes";
import { emptySim, K, SMALL } from "./gd_helpers";

afterAll(() => Geo.setCountry("de"));

function newRules(): Sim {
  const s = emptySim();
  s.classicRules = false;
  s.inventory.line_medium = 0;
  return s;
}

function view(s: Sim, over: Partial<LayoutState> = {}): LayoutState {
  return { sim: s, hoverNode: -1, selectedNode: -1, infoLine: -1, hoverLine: -1, showAllNumbers: false, showZoneKind: -1, placeKind: -1, ...over };
}

describe("coal and gas plant names", () => {
  it("new rules: hidden until hovered, selected or their build tool is in hand", () => {
    const s = newRules();
    const coal = s._newNode(K.COAL, new Vec2(300, 200), "Kraftwerk A");
    const gas = s._newNode(K.GAS, new Vec2(500, 200), "Gaswerk B");
    expect(LabelLayout.nodeRows(view(s), coal)).toEqual([]);
    expect(LabelLayout.nodeRows(view(s), gas)).toEqual([]);
    expect(LabelLayout.nodeRows(view(s, { hoverNode: coal.id }), coal).some((r) => r.text === "Kraftwerk A")).toBe(true);
    expect(LabelLayout.nodeRows(view(s, { selectedNode: gas.id }), gas).some((r) => r.text === "Gaswerk B")).toBe(true);
    // The coal tool shows the coal plants, not the gas plants.
    expect(LabelLayout.nodeRows(view(s, { placeKind: K.COAL }), coal).map((r) => r.text)).toEqual(["Kraftwerk A"]);
    expect(LabelLayout.nodeRows(view(s, { placeKind: K.COAL }), gas)).toEqual([]);
  });

  it("classic rules keep them on the map", () => {
    const s = emptySim();
    const coal = s._newNode(K.COAL, new Vec2(300, 200), "Kraftwerk A");
    expect(LabelLayout.nodeRows(view(s), coal).map((r) => r.text)).toEqual(["Kraftwerk A"]);
  });
});

describe("the bend of a line", () => {
  const a = new Vec2(100, 100);
  const b = new Vec2(300, 180);
  const [c0, c1] = Geo.bendCorners(a, b);

  it("has two corners, the usual one diagonal first", () => {
    expect([c0.x, c0.y]).toEqual([180, 180]);
    expect([c1.x, c1.y]).toEqual([220, 100]);
  });

  it("follows the drag: through the other corner picks it, a straight or wobbly drag keeps the usual one", () => {
    expect(Geo.bendFromTrail(a, b, [])).toBe(0);
    expect(Geo.bendFromTrail(a, b, [a.lerp(b, 0.3), a.lerp(b, 0.6), b])).toBe(0);
    expect(Geo.bendFromTrail(a, b, [new Vec2(160, 100), new Vec2(215, 102), b])).toBe(1);
    expect(Geo.bendFromTrail(a, b, [new Vec2(185, 175), b])).toBe(0);
    // Slightly nearer the other corner than the usual one is not enough.
    const mid = a.lerp(b, 0.5).add(new Vec2(3, -3));
    expect(Geo.bendFromTrail(a, b, [mid])).toBe(0);
    // A straight or pure diagonal line has no choice.
    expect(Geo.bendFromTrail(a, new Vec2(300, 100), [new Vec2(200, 40)])).toBe(0);
  });

  it("route and buildLine take the asked-for corner; nothing else changes", () => {
    expect(Geo.route(a, b).path[1]).toEqual(c0);
    expect(Geo.route(a, b, [], undefined, 1).path[1]).toEqual(c1);
    const s = newRules();
    const x = s._newNode(K.HOUSING, a, "x");
    const y = s._newNode(K.HOUSING, b, "y");
    const before = s.inventory.line_small;
    const r = s.buildLine(x.id, y.id, SMALL, 1);
    expect(r.ok).toBe(true);
    expect(s.lines.get(r.lineId!)!.path[1]).toEqual(c1);
    expect(s.inventory.line_small).toBe(before - 1);
  });

  it("in the game the F key flips the bend of the line being dragged, and resets after the drag", () => {
    const g = new Game(new MapView(), { storage: new FakeStorage(), channel: null, random: seeded(7) });
    g.startGame(Config.Mode.TOKENS, 5, "de");
    const s = g.sim!;
    // Two places whose two bends are both free (no mountain, no place in the way).
    const nodes = [...s.nodes.values()];
    let pair: [number, number] | null = null;
    for (const p of nodes) {
      for (const q of nodes) {
        if (p.id === q.id || pair !== null) continue;
        const r0 = s.routeBetween(p.id, q.id, 0);
        const r1 = s.routeBetween(p.id, q.id, 1);
        if (r0.path.length === 3 && r1.path.length === 3 && !r0.path[1].isEqualApprox(r1.path[1]) && r0.blockedBy === "" && r1.blockedBy === "" && !r0.passesNode && !r1.passesNode) pair = [p.id, q.id];
      }
    }
    expect(pair).not.toBe(null);
    const [pa, pb] = [s.nodes.get(pair![0])!.pos, s.nodes.get(pair![1])!.pos];
    g.selectTool("line_small");
    g.pointerDown(pa, 0);
    g.pointerMove(pb);
    const first = g.view.dragPreview.path![1];
    expect(g.key("f")).toBe(true);
    const flipped = g.view.dragPreview.path![1];
    expect(flipped.isEqualApprox(first)).toBe(false);
    g.pointerUp(pb, 0);
    const built = [...s.lines.values()].pop()!;
    expect(built.path[1].isEqualApprox(flipped)).toBe(true);
    // Next drag starts with the usual bend again.
    g.pointerDown(pa, 0);
    g.pointerMove(pb);
    expect(g.view.dragPreview.path![1].isEqualApprox(first)).toBe(true);
  });

  it("the line tools explain it", () => {
    for (const t of ["line_small", "line_medium", "line_big"]) expect(toolHelp(t).text).toContain("F drücken");
    expect(toolHelp("wind").text).not.toContain("F drücken");
  });
});

describe("line trades, one size up", () => {
  it("new rules: 2 small for 1 middle, 2 middle for 1 HGÜ; small straight to HGÜ is refused", () => {
    const s = newRules();
    s.inventory.line_small = 4;
    s.inventory.line_big = 0;
    const journal = s.journal.length;
    const no = s.tradeLines("small_big");
    expect(no.ok).toBe(false);
    expect([s.inventory.line_small, s.inventory.line_medium, s.inventory.line_big]).toEqual([4, 0, 0]);
    expect(s.journal.length).toBe(journal);
    expect(s.tradeLines("small_medium").ok).toBe(true);
    expect(s.tradeLines("small_medium").ok).toBe(true);
    expect(s.tradeLines("medium_big").label).toBe("2 mittlere Trassen gegen 1 HGÜ getauscht");
    expect([s.inventory.line_small, s.inventory.line_medium, s.inventory.line_big]).toEqual([0, 0, 1]);
  });

  it("undo takes one trade back at a time", () => {
    const s = newRules();
    s.inventory.line_small = 4;
    s.inventory.line_big = 0;
    s.tradeLines("small_medium");
    s.tradeLines("small_medium");
    s.tradeLines("medium_big");
    expect(s.undo().ok).toBe(true);
    expect([s.inventory.line_small, s.inventory.line_medium, s.inventory.line_big]).toEqual([0, 2, 0]);
    expect(s.undo().ok).toBe(true);
    expect([s.inventory.line_small, s.inventory.line_medium, s.inventory.line_big]).toEqual([2, 1, 0]);
  });

  it("too few middle lines: refused, nothing changes", () => {
    const s = newRules();
    s.inventory.line_medium = 1;
    s.inventory.line_big = 0;
    const r = s.tradeLines("medium_big");
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("Zum Tauschen braucht es 2 mittlere Trassen im Vorrat");
    expect([s.inventory.line_medium, s.inventory.line_big]).toEqual([1, 0]);
  });

  it("classic keeps the one trade, small straight to HGÜ", () => {
    const s = emptySim();
    expect(s.tradeLines("small_medium").ok).toBe(false);
    expect(s.tradeLines().label).toBe("2 kleine Trassen gegen 1 HGÜ getauscht");
  });
});
