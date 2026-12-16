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

describe("trade 3 small lines for 1 HGÜ", () => {
  it("trades, and undo gives the small lines back", () => {
    const s = newRules();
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
    const s = newRules();
    s.inventory.line_small = Config.TRADE_SMALL_FOR_BIG - 1;
    s.inventory.line_big = 0;
    const journal = s.journal.length;
    const r = s.tradeLines();
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("3 kleine Trassen");
    expect([s.inventory.line_small, s.inventory.line_big]).toEqual([Config.TRADE_SMALL_FOR_BIG - 1, 0]);
    expect(s.journal.length).toBe(journal);
  });

  it("undo is refused once the HGÜ is spent, and then changes nothing", () => {
    const s = newRules();
    s.inventory.line_small = 3;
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
        } else if (ids.includes("superconductor")) offered += 1;
      }
    }
    expect(evenings).toBeGreaterThan(10);
    expect(offered).toBeGreaterThan(0); // with this game's rules it does come up
  });
});
