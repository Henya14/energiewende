// Play-test 4: trade small lines for an HGÜ, and the "Supraleiter" evening card.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Sim } from "../src/sim/sim";
import { fromJson, toJson } from "../src/sim/save";
import { BIG, emptySim, MEDIUM, SMALL, add, K } from "./gd_helpers";

function newRules(): Sim {
  const s = emptySim();
  s.classicRules = false;
  return s;
}

// Classic rules keep the play-test 4 trade; new rules: see playtest5b.test.ts.
describe("classic: trade 2 small lines for 1 HGÜ", () => {
  it("trades, and undo gives the small lines back", () => {
    const s = emptySim();
    s.inventory.line_small = 4;
    s.inventory.line_big = 1;
    const r = s.tradeLines();
    expect(r.ok).toBe(true);
    expect([s.inventory.line_small, s.inventory.line_big]).toEqual([4 - Config.TRADE_SMALL_FOR_BIG, 2]);
    expect(s.undoLabel()).toBe(r.label);
    expect(s.undo().ok).toBe(true);
    expect([s.inventory.line_small, s.inventory.line_big]).toEqual([4, 1]);
  });

  it("too few: refused, nothing changes", () => {
    const s = emptySim();
    s.inventory.line_small = Config.TRADE_SMALL_FOR_BIG - 1;
    s.inventory.line_big = 0;
    const journal = s.journal.length;
    const r = s.tradeLines();
    expect(r.ok).toBe(false);
    expect(r.reason).toContain(`${Config.TRADE_SMALL_FOR_BIG} kleine Trassen`);
    expect([s.inventory.line_small, s.inventory.line_big]).toEqual([Config.TRADE_SMALL_FOR_BIG - 1, 0]);
    expect(s.journal.length).toBe(journal);
  });

  it("undo is refused once the HGÜ is spent, and then changes nothing", () => {
    const s = emptySim();
    s.inventory.line_small = Config.TRADE_SMALL_FOR_BIG;
    s.inventory.line_big = 0;
    expect(s.tradeLines().ok).toBe(true);
    s.inventory.line_big = 0; // the traded HGÜ is gone (spent)
    const r = s.undo();
    expect(r.ok).toBe(false);
    expect([s.inventory.line_small, s.inventory.line_big]).toEqual([0, 0]);
    expect(s.journal.length).toBe(1);
  });
});

describe("Supraleiter: HGÜ lines +6 GW", () => {
  it("is in the pool, and raises built and new HGÜ lines, not small ones", () => {
    expect(Config.UPGRADES.some((u) => u.id === "superconductor")).toBe(true);
    const s = newRules();
    s.inventory.line_big = 2;
    s.inventory.line_small = 2;
    const a = add(s, K.COAL, 600);
    const b = add(s, K.HUB, 650);
    const big = s.lines.get(s.buildLine(a.id, b.id, BIG).lineId!)!;
    const small = s.lines.get(s.buildLine(a.id, b.id, SMALL).lineId!)!;
    const [bigBefore, smallBefore] = [big.baseCapacity, small.baseCapacity];
    s.state = "upgrade";
    s.upgradeChoices = [Config.UPGRADES.find((u) => u.id === "superconductor")!];
    s.supplyChoices = [{ id: "x", title: "nichts", text: "", give: {} } as never];
    s.chooseUpgrade(0, 0);
    expect(big.baseCapacity).toBeCloseTo(bigBefore + 6, 9);
    expect(small.baseCapacity).toBeCloseTo(smallBefore, 9);
    expect(s.linePreview(a.id, b.id, BIG).capacity).toBeCloseTo(big.capacity, 9);
  });

  it("the Godot pool (classic rules) never offers it", () => {
    let evenings = 0;
    let offered = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const classic of [true, false]) {
        const s = new Sim();
        s.classicRules = classic;
        s.start(Config.Mode.TOKENS, seed);
        s.hourTotal = 24.0 - 0.25; // just before the first midnight
        for (const n of s.nodes.values()) n.pressure = 0;
        s.advance(0.5);
        if (s.state !== "upgrade") continue;
        const ids = s.upgradeChoices.map((u) => u.id);
        if (classic) {
          evenings += 1;
          expect(ids).not.toContain("superconductor");
        } else {
          // New rules: a research goal, always on the list, never a matter of luck.
          expect(ids).not.toContain("superconductor");
          if (s.researchGoals().some((r) => r.id === "superconductor")) offered += 1;
        }
      }
    }
    expect(evenings).toBeGreaterThan(10);
    expect(offered).toBeGreaterThan(10);
  });
});

describe("every line size carries twice the one below (brief 0.8)", () => {
  /** Capacity of a built line of this size and km between two towns. */
  function built(size: number, px: number, classic = false): { s: Sim; id: number } {
    const s = emptySim();
    s.classicRules = classic;
    s.inventory[Sim.lineKey(size)] = 1;
    const a = add(s, K.HOUSING, 300, 3.0);
    const b = add(s, K.HOUSING, 300 + px, 3.0);
    return { s, id: s.buildLine(a.id, b.id, size).lineId! };
  }
  const base = (size: number, classic = false): number => {
    const { s, id } = built(size, 100, classic);
    return s.lines.get(id)!.baseCapacity;
  };

  it("4.5, 9 and 18 GW, so no trade up loses capacity; classic keeps 3, 6 and 8", () => {
    expect([base(SMALL), base(MEDIUM), base(BIG)]).toEqual([4.5, 9, 18]);
    for (const kind of ["small_medium", "medium_big"] as const) {
      const t = Config.LINE_TRADES[kind];
      const size = (key: string): number => [SMALL, MEDIUM, BIG].find((x) => Sim.lineKey(x) === key)!;
      expect(base(size(t.to)), kind).toBeGreaterThanOrEqual(t.n * base(size(t.from)));
    }
    expect([base(SMALL, true), base(MEDIUM, true), base(BIG, true)]).toEqual([3, 6, 8]);
  });

  it("a middle line keeps 8.1 GW over any length", () => {
    const { s, id } = built(MEDIUM, 600);
    expect(s.lines.get(id)!.capacity).toBeCloseTo(Config.MEDIUM_LINE_MIN_GW, 9);
  });

  it("a game saved with the old 6 and 8 GW goes on with the new ones", () => {
    for (const [size, old] of [[MEDIUM, 6], [BIG, 8]] as const) {
      const { s, id } = built(size, 100);
      const line = s.lines.get(id)!;
      const want = line.capacity;
      line.capacity *= old / line.baseCapacity;
      line.baseCapacity = old;
      const back = fromJson(toJson(s))!;
      expect(back.lines.get(id)!.capacity).toBeCloseTo(want, 9);
      expect(back.lines.get(id)!.baseCapacity).toBe(size === BIG ? 18 : 9);
    }
  });

  it("loading does not mend a line a storm has cut", () => {
    const { s, id } = built(BIG, 100);
    s.incidents.push({ kind: "storm", phase: "on", target: id, at: 0, until: 999, factor: 1 } as never);
    s.lines.get(id)!.capacity = 0;
    expect(fromJson(toJson(s))!.lines.get(id)!.capacity).toBe(0);
  });
});

describe("one small line is enough for a small town (play-test 4)", () => {
  it("4.5 GW, and however long, never below 4.1 GW: a 2.5 GW town at the evening peak on day 7", () => {
    const s = newRules();
    s.inventory.line_small = 3;
    const coal = add(s, K.COAL, 100);
    const far = add(s, K.HOUSING, 900, 2.5);
    const near = add(s, K.HOUSING, 160, 2.5);
    const long = s.linePreview(coal.id, far.id, SMALL);
    expect(long.km).toBeGreaterThan(400);
    expect(long.capacity).toBeCloseTo(Config.SMALL_LINE_MIN_GW, 9);
    expect(s.linePreview(coal.id, near.id, SMALL).capacity).toBeGreaterThan(Config.SMALL_LINE_MIN_GW);
    const peak = 2.5 * Math.max(...Config.HOUSING_CURVE) * (1 + (Config.DEMAND_GROWTH_PER_DAY * (6 * 24 + 21 - Config.START_HOUR)) / 24);
    expect(long.capacity).toBeGreaterThanOrEqual(peak);
    // A real 400 km run of a built line too.
    const l = s.lines.get(s.buildLine(coal.id, far.id, SMALL).lineId!)!;
    expect(l.capacity).toBeCloseTo(long.capacity, 9);
  });

  it("the Godot rules keep 3 GW and the full loss (golden traces)", () => {
    const s = emptySim();
    const coal = add(s, K.COAL, 100);
    const far = add(s, K.HOUSING, 900, 2.5);
    const p = s.linePreview(coal.id, far.id, SMALL);
    expect(p.capacity).toBeLessThan(3.0 * 0.8);
  });
});
