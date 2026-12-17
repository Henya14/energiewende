// Play-test 4: the middle line, one rule for free links, the detour rule for
// parks, and the Umspannwerk that is worth more.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";
import { add, BIG, emptySim, K, MEDIUM, SMALL } from "./gd_helpers";

/** An empty sim with the new rules and two middle lines in stock. */
function newRules(): Sim {
  const s = emptySim();
  s.classicRules = false;
  s.inventory.line_medium = 2;
  return s;
}

const tokens = (s: Sim) => ({ small: s.inventory.line_small, medium: s.inventory.line_medium, big: s.inventory.line_big });

describe("the middle line", () => {
  it("costs a middle token and carries more than a small line, less than an HVDC", () => {
    const caps: number[] = [];
    for (const size of [SMALL, MEDIUM, BIG]) {
      const s = newRules();
      const a = add(s, K.WIND, 100);
      const b = add(s, K.HOUSING, 300, 3.0);
      const before = s.inventory[Sim.lineKey(size)];
      const r = s.buildLine(a.id, b.id, size);
      expect(r.ok).toBe(true);
      expect(s.inventory[Sim.lineKey(size)]).toBe(before - 1);
      caps.push(s.lines.get(r.lineId!)!.capacity);
    }
    expect(Sim.lineKey(MEDIUM)).toBe("line_medium");
    expect(caps[0]).toBeLessThan(caps[1]);
    expect(caps[1]).toBeLessThan(caps[2]);
    expect(caps[1]).toBeGreaterThan(Config.MEDIUM_LINE_MIN_GW - 1e-9);
  });

  it("upgrades one step: small -> middle -> HVDC, the old line comes back each time; undo goes back one step", () => {
    const s = newRules();
    const a = add(s, K.WIND, 100);
    const b = add(s, K.HOUSING, 300, 3.0);
    const id = s.buildLine(a.id, b.id, SMALL).lineId!;
    const t0 = tokens(s);
    expect(s.upgradeLine(id, MEDIUM).ok).toBe(true);
    expect(s.lines.get(id)!.size).toBe(MEDIUM);
    expect(tokens(s)).toEqual({ small: t0.small + 1, medium: t0.medium - 1, big: t0.big });
    expect(s.upgradeLine(id, BIG).ok).toBe(true);
    expect(s.lines.get(id)!.size).toBe(BIG);
    expect(tokens(s)).toEqual({ small: t0.small + 1, medium: t0.medium, big: t0.big - 1 });
    // Undo the second step: back to a middle line, not to a small one.
    expect(s.undo()).not.toBe("");
    expect(s.lines.get(id)!.size).toBe(MEDIUM);
    expect(tokens(s)).toEqual({ small: t0.small + 1, medium: t0.medium - 1, big: t0.big });
    expect(s.undo()).not.toBe("");
    expect(s.lines.get(id)!.size).toBe(SMALL);
    expect(tokens(s)).toEqual(t0);
  });

  it("a refused upgrade changes nothing (same size, smaller size, empty stock)", () => {
    const s = newRules();
    const a = add(s, K.WIND, 100);
    const b = add(s, K.HOUSING, 300, 3.0);
    const id = s.buildLine(a.id, b.id, MEDIUM).lineId!;
    const t0 = tokens(s);
    expect(s.upgradeLine(id, MEDIUM).ok).toBe(false);
    expect(s.upgradeLine(id, SMALL).ok).toBe(false);
    s.inventory.line_big = 0;
    const r = s.upgradeLine(id, BIG);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("Vorrat");
    expect(s.lines.get(id)!.size).toBe(MEDIUM);
    expect(tokens(s)).toEqual({ ...t0, big: 0 });
  });
});

describe("free automatic links: one rule", () => {
  it("are middle lines with the middle line's capacity (new rules), the old HVDC value in classic games", () => {
    for (const classic of [false, true]) {
      const s = newRules();
      s.classicRules = classic;
      const a = add(s, K.WIND, 100);
      const b = add(s, K.WIND, 125);
      s._autoLink(b);
      const auto = [...s.lines.values()].filter((l) => l.auto);
      expect(auto.length).toBe(1);
      const want = classic ? Config.LINE_CAPACITY[BIG] : Config.LINE_CAPACITY[MEDIUM];
      expect(auto[0].baseCapacity).toBe(want);
      expect(auto[0].size).toBe(classic ? SMALL : MEDIUM);
      expect(auto[0].capacity).toBeLessThanOrEqual(want);
      void a;
    }
  });

  it("a park in a row does not get a second cable over its neighbour (detour rule)", () => {
    const s = newRules();
    const a = add(s, K.WIND, 100);
    const b = add(s, K.WIND, 120);
    s._autoLink(b);
    // In a row: C-A runs over B, so only C-B.
    expect(s.autoLinkPartners(K.WIND, new Vec2(138, 400))).toEqual([b.id]);
    // Beside them (a triangle): the way over the other park is much longer, both stay.
    const tri = s.autoLinkPartners(K.WIND, new Vec2(105, 432));
    expect(tri.sort()).toEqual([a.id, b.id].sort());
  });
});

describe("the Umspannwerk is worth more", () => {
  it("a built line to it carries HUB_CAPACITY_BONUS more; the preview shows the same number", () => {
    const s = newRules();
    const w = add(s, K.WIND, 100);
    const hub = add(s, K.HUB, 300);
    const city = s._newNode(K.HOUSING, new Vec2(100, 600), "c");
    const pHub = s.linePreview(w.id, hub.id, MEDIUM);
    const pCity = s.linePreview(w.id, city.id, MEDIUM);
    const viaHub = s.lines.get(s.buildLine(w.id, hub.id, MEDIUM).lineId!)!;
    const plain = s.lines.get(s.buildLine(w.id, city.id, MEDIUM).lineId!)!;
    expect(viaHub.baseCapacity - plain.baseCapacity).toBeCloseTo(Config.HUB_CAPACITY_BONUS, 9);
    expect(pHub.capacity).toBeCloseTo(viaHub.capacity, 9);
    expect(pCity.capacity).toBeCloseTo(plain.capacity, 9);
  });

  it("not in classic games", () => {
    const s = emptySim();
    const w = add(s, K.WIND, 100);
    const hub = add(s, K.HUB, 300);
    const l = s.lines.get(s.buildLine(w.id, hub.id, SMALL).lineId!)!;
    expect(l.baseCapacity).toBe(Config.LINE_CAPACITY[SMALL]);
  });

  it("gas and coal plants near an Umspannwerk connect for free (new rules only)", () => {
    for (const kind of [K.GAS, K.COAL]) {
      const s = newRules();
      const hub = add(s, K.HUB, 100);
      expect(s.autoLinkPartners(kind, new Vec2(150, 400))).toEqual([hub.id]);
      expect(s.autoLinkPartners(kind, new Vec2(100 + Config.HUB_LINK_PX + 5, 400))).toEqual([]);
      s.classicRules = true;
      expect(s.autoLinkPartners(kind, new Vec2(150, 400))).toEqual([]);
      // And the other way: a new Umspannwerk picks up a plant in reach.
      s.classicRules = false;
      const plant = s._newNode(kind, new Vec2(400, 400), "p");
      expect(s.autoLinkPartners(K.HUB, new Vec2(440, 400))).toContain(plant.id);
    }
  });
});
