// Play-test 4: trade small lines for an HGÜ, and the "Supraleiter" evening card.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Sim } from "../src/sim/sim";
import { BIG, emptySim, SMALL, add, K } from "./gd_helpers";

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

describe("Supraleiter: HGÜ lines +3 GW", () => {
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
    expect(big.baseCapacity).toBeCloseTo(bigBefore + 3, 9);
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
