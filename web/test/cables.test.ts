// Henrik, 2026-12-17 (Denmark, Roskilde): "the cables look weird". Roskilde
// came up right on the HVDC line Asnæs-København, so the line ran through
// the town, and a new line Roskilde-København was laid on top of it.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";

afterAll(() => Geo.setCountry("de"));

/** Denmark, seed 4, until Roskilde has come up. */
function roskilde(classic = false): { s: Sim; id: (name: string) => number } {
  const s = new Sim();
  s.classicRules = classic;
  s.start(Config.Mode.TOKENS, 4, "dk");
  for (let i = 0; i < 20 && ![...s.nodes.values()].some((n) => n.name === "Roskilde"); i++) s._spawnNext();
  const id = (name: string) => [...s.nodes.values()].find((n) => n.name === name)!.id;
  return { s, id };
}

const between = (s: Sim, a: number, b: number) => [...s.lines.values()].find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))!;

describe("lines and new towns", () => {
  it("a town that comes up on a line makes the line go around it (same line, same ends)", () => {
    const { s, id } = roskilde();
    const line = between(s, id("Asnæs"), id("København"));
    const town = s.nodes.get(id("Roskilde"))!;
    expect(Geo.pathPassesPoint(line.path, [town.pos], Config.ROUTE_NODE_CLEARANCE)).toBe(false);
    expect(line.lengthPx).toBeCloseTo(Geo._length(line.path), 6);
    expect(line.path.length).toBe(4); // a detour: aside, parallel, back
  });

  it("classic games keep the old path (golden traces)", () => {
    const { s, id } = roskilde(true);
    const line = between(s, id("Asnæs"), id("København"));
    expect(line.path.length).toBe(3);
  });

  it("a new line is not laid on top of an old one", () => {
    const { s, id } = roskilde();
    // Put the old line back straight through, as it was before the fix.
    const old = between(s, id("Asnæs"), id("København"));
    const a = s.nodes.get(old.a)!.pos;
    const b = s.nodes.get(old.b)!.pos;
    old.path = [a, new Vec2(a.x + 2, b.y), b];
    const p = s.linePreview(id("Roskilde"), id("København"), Config.LineSize.BIG);
    expect(p.ok, p.reason).toBe(true);
    expect(Geo.runsAlong(p.path, [old.path])).toBe(false);
  });

  it("runsAlong: on top counts, side by side or only meeting at the ends does not", () => {
    const line = [new Vec2(0, 0), new Vec2(100, 0)];
    expect(Geo.runsAlong([new Vec2(30, 2), new Vec2(80, 2)], [line])).toBe(true);
    expect(Geo.runsAlong([new Vec2(30, 14), new Vec2(80, 14)], [line])).toBe(false);
    expect(Geo.runsAlong([new Vec2(100, 0), new Vec2(100, 60)], [line])).toBe(false);
  });
});
