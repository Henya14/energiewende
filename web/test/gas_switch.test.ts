// Sven, 2026-12-17: "Gaskraftwerke solltest du ein- und ausschalten können";
// "Import sollte vor dem Liefern aus den Speichern loslaufen".
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Sim } from "../src/sim/sim";
import { BIG, K, add, emptySim } from "./gd_helpers";

/** A town fed by a gas plant and a full storage, both on big lines. */
function grid(classic = false): { s: Sim; gas: number; bat: number; town: number } {
  const s = emptySim();
  s.classicRules = classic;
  const town = add(s, K.INDUSTRY, 500, 3.0);
  const gas = add(s, K.GAS, 300);
  const bat = add(s, K.BATTERY, 700);
  bat.stored = Config.BATTERY_CAPACITY;
  s.inventory = { line_big: 9 };
  expect(s.buildLine(gas.id, town.id, BIG).ok).toBe(true);
  expect(s.buildLine(bat.id, town.id, BIG).ok).toBe(true);
  return { s, gas: gas.id, bat: bat.id, town: town.id };
}

describe("gas plant on / standby", () => {
  it("standby (the default): the storage delivers first, gas only for the rest", () => {
    const { s, gas, bat } = grid();
    s.solve(0.0);
    expect(s.nowStorage).toBeGreaterThan(0);
    expect(s.nodes.get(bat)).toBeDefined();
    expect(s.nodes.get(gas)!.gasOn).toBe(false);
  });

  it("switched on: gas runs before the storage, which stays full; standby again undoes it", () => {
    const { s, gas, bat } = grid();
    s.solve(0.0);
    const fromStorage = s.nowStorage;
    const r = s.toggleGas(gas);
    expect(r.ok).toBe(true);
    expect(r.label).toContain("vor dem Speicher");
    expect(s.nowGas).toBeGreaterThan(0);
    expect(s.nowStorage).toBeLessThan(fromStorage);
    expect(s.toggleGas(gas).label).toContain("Bereitschaft");
    expect(s.nowStorage).toBeCloseTo(fromStorage, 9);
    expect(s.nodes.get(bat)).toBeDefined();
  });

  it("all plants at once: off as soon as another one is on, else on; the storage is spared or used again", () => {
    const { s, gas } = grid();
    expect(s.allGasTarget(gas)).toBeNull(); // one plant needs no second button
    const second = add(s, K.GAS, 320).id;
    const third = add(s, K.GAS, 340).id;
    const on = (): boolean[] => [gas, second, third].map((id) => s.nodes.get(id)!.gasOn);
    expect(s.allGasTarget(gas)).toEqual({ on: true, count: 3 });
    s.toggleGas(gas);
    expect(s.allGasTarget(gas)!.on).toBe(true); // the only one on: the others can follow
    expect(s.allGasTarget(second)!.on).toBe(false);
    expect(s.setAllGas(true).ok).toBe(true);
    expect(on()).toEqual([true, true, true]);
    const spared = s.nowStorage;
    expect(s.setAllGas(false).label).toContain("Bereitschaft");
    expect(on()).toEqual([false, false, false]);
    expect(s.nowStorage).toBeGreaterThan(spared);
    expect(s.setAllGas(false).ok).toBe(false); // a second click changes nothing
    expect(on()).toEqual([false, false, false]);
  });

  it("classic games have no switch and keep the old order", () => {
    const { s, gas } = grid(true);
    expect(s.toggleGas(gas).ok).toBe(false);
  });

  it("is kept in a save", async () => {
    const Save = await import("../src/sim/save");
    const { s, gas } = grid();
    s.toggleGas(gas);
    const back = Save.fromJson(Save.toJson(s))!;
    expect(back.nodes.get(gas)!.gasOn).toBe(true);
  });
});

describe("import before the storage (new rules)", () => {
  it("a border point delivers first; the storage only for the rest", () => {
    const s = emptySim();
    s.classicRules = false;
    const town = add(s, K.INDUSTRY, 500, 1.0);
    const imp = add(s, K.IMPORT, 300);
    imp.stored = s.importDayGwh(); // today's import, as addMissingImports gives it
    const bat = add(s, K.BATTERY, 700);
    bat.stored = Config.BATTERY_CAPACITY;
    s.inventory = { line_big: 9 };
    expect(s.buildLine(imp.id, town.id, BIG).ok).toBe(true);
    expect(s.buildLine(bat.id, town.id, BIG).ok).toBe(true);
    s.solve(0.0);
    expect(s.nowImport).toBeGreaterThan(0);
    expect(s.nowStorage).toBeCloseTo(Math.max(0, s.nowDemand - s.nowImport - s.nowGreen), 6);
  });
});

describe("evening cards before the dark lull (Sven, 2026-12-17)", () => {
  it("every evening up to the lull offers +2 Speicher or +1 Gaskraftwerk", async () => {
    const { Sim } = await import("../src/sim/sim");
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      const s = new Sim();
      s.start(Config.Mode.TOKENS, seed);
      for (let day = 1; day < Config.LULL_DAY; day++) {
        s._endOfDay(day);
        expect(s.state).toBe("upgrade");
        const ids = s.upgradeChoices.map((u) => u.id);
        expect(ids.includes("battery") || ids.includes("gas"), `seed ${seed} day ${day}: ${ids.join(",")}`).toBe(true);
        s.chooseUpgrade(0, 0);
      }
    }
  });
});
