// The special rule of each country (sim/rules.ts). Written against whatever
// map the country has, so they hold for the real maps too.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import * as Rules from "../src/sim/rules";
import { Sim } from "../src/sim/sim";
import { centroid } from "../src/map/geometry";
import { add, BIG, SMALL, K } from "./gd_helpers";

afterAll(() => Geo.setCountry("de"));

function game(country: string, seed = 5): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed, country);
  s.inventory = { ...s.inventory, battery: 5, wind: 5, line_small: 5, line_big: 5 };
  return s;
}

describe("Österreich: Pumpspeicher", () => {
  it("a Speicher goes into the mountains and holds three times as much", () => {
    const s = game("at");
    const m = Geo.mountains()[0];
    const p = centroid(m.poly);
    expect(Geo.mountainAt(p)).toBe(m.name);
    expect(s.placePreview(K.WIND, p).ok).toBe(false);
    const pv = s.place(K.BATTERY, p);
    expect(pv.ok, pv.reason).toBe(true);
    const n = [...s.nodes.values()].find((x) => x.kind === K.BATTERY)!;
    expect(Rules.batteryCapacity(n)).toBe(Config.BATTERY_CAPACITY * 3);
  });

  it("Germany keeps its mountains closed", () => {
    const s = game("de");
    const p = centroid(Geo.mountains()[0].poly);
    expect(s.placePreview(K.BATTERY, p).ok).toBe(false);
  });
});

describe("Dänemark: Seekabel", () => {
  it("over water only a big line", () => {
    const s = game("dk");
    const sea = Geo.zones().find((z) => z.offshore)!;
    const w = s.place(K.WIND, sea.center);
    expect(w.ok, w.reason).toBe(true);
    const park = [...s.nodes.values()].find((n) => n.kind === K.WIND)!;
    // The nearest place on land.
    const land = [...s.nodes.values()].filter((n) => n.isConsumer()).sort((a, b) => a.pos.distanceTo(park.pos) - b.pos.distanceTo(park.pos))[0];
    const small = s.linePreview(park.id, land.id, SMALL);
    expect(small.ok).toBe(false);
    expect(small.reason).toContain("Seekabel");
    expect(s.linePreview(park.id, land.id, BIG).reason).not.toContain("Seekabel");
  });
});

describe("Frankreich: Atomkraft", () => {
  function plant() {
    const s = game("fr");
    s.nodes.clear();
    s.lines.clear();
    s.hourTotal = 2 + 24; // day 2, 2 o'clock
    const a = add(s, K.NUCLEAR, 300);
    a.level = 1.0;
    a.offDay = 0;
    const town = add(s, K.INDUSTRY, 360, 2.0);
    expect(s.buildLine(a.id, town.id, BIG).ok).toBe(true);
    return { s, a, town };
  }

  it("runs CO₂-free, but cannot ramp down faster than 15 % per hour", () => {
    const { s, a, town } = plant();
    s.solve(Config.TICK_HOURS);
    // The town needs 2 of 6 GW: the plant goes down only one step.
    const step = Rules.NUCLEAR_RAMP * Config.TICK_HOURS;
    expect(a.level).toBeCloseTo(1.0 - step, 6);
    expect(town.delivered).toBeCloseTo(town.demand, 3);
    // What the line carries (a bit more than arrives: line losses), the rest is wasted.
    expect(a.curtailed).toBeCloseTo(6.0 * (1.0 - step) - s.nowNuclear, 3);
    expect(a.curtailed).toBeGreaterThan(3.0);
    expect(s.co2Used).toBe(0);
    // After 6 hours it has come down to what the town needs: nothing wasted.
    for (let i = 0; i < 16 * 6; i++) s.solve(Config.TICK_HOURS);
    expect(a.level).toBeLessThan(0.4);
    expect(a.curtailed).toBeLessThan(0.1);
  });

  it("its must-run part runs before wind, which then curtails", () => {
    const { s, a, town } = plant();
    const w = add(s, K.WIND, 330);
    w.siteFactor = 1.0;
    expect(s.buildLine(w.id, town.id, BIG).ok).toBe(true);
    s.solve(Config.TICK_HOURS);
    expect(town.delivered).toBeCloseTo(town.demand, 3);
    expect(town.deliveredBy[0]).toBeCloseTo(0.0, 3); // nothing green arrives
    expect(w.produced).toBeCloseTo(0.0, 3);
    expect(a.level).toBeGreaterThan(0.9);
  });

  it("is off on its revision day, announced the evening before", () => {
    const { s, a } = plant();
    a.offDay = 3;
    s.events.length = 0;
    s._endOfDay(2);
    expect(s.events.some((e) => e.text.includes("Revision"))).toBe(true);
    s.hourTotal = 2 * 24 + 10;
    expect(Rules.nuclearWindow(s, a)).toEqual([0, 0]);
  });

  it("a new game gives each plant its own revision day", () => {
    const s = game("fr");
    const days = [...s.nodes.values()].filter((n) => n.kind === K.NUCLEAR).map((n) => n.offDay);
    for (const d of days) {
      expect(d).toBeGreaterThanOrEqual(2);
      expect(d).toBeLessThanOrEqual(Config.DAYS_TO_WIN);
    }
    if (days.length <= Config.DAYS_TO_WIN - 1) expect(new Set(days).size).toBe(days.length);
  });
});

describe("Italien: Hitzewelle", () => {
  it("two days, picked at the start, announced, +35 % in the afternoon", () => {
    const s = game("it");
    expect(s.ruleDays.length).toBe(2);
    const day = s.ruleDays[0];
    expect(day).toBeGreaterThanOrEqual(3);
    s.hourTotal = (day - 1) * 24 + 15;
    expect(Rules.demandFactor(s, K.HOUSING, 15)).toBe(Rules.HEAT_FACTOR);
    expect(Rules.demandFactor(s, K.INDUSTRY, 15)).toBe(1);
    expect(Rules.demandFactor(s, K.HOUSING, 10)).toBe(1);
    s.events.length = 0;
    s._endOfDay(day - 1);
    expect(s.events.some((e) => e.text.includes("Hitzewelle"))).toBe(true);
  });

  it("a saved game keeps its heat days", async () => {
    const { fromJson, toJson } = await import("../src/sim/save");
    const s = game("it");
    expect(fromJson(toJson(s))!.ruleDays).toEqual(s.ruleDays);
  });
});

describe("Großbritannien: Tea Time", () => {
  it("every day from 17:00 to 17:30 +40 % in housing", () => {
    const s = game("gb");
    expect(Rules.demandFactor(s, K.HOUSING, 17.25)).toBe(Rules.TEA_FACTOR);
    expect(Rules.demandFactor(s, K.HOUSING, 17.5)).toBe(1);
    expect(Rules.demandFactor(s, K.HOUSING, 16.9)).toBe(1);
  });
});

describe("Polen: Kohleausstieg", () => {
  it("less CO₂ budget, double Strukturhilfe", () => {
    const s = game("pl");
    expect(s.co2Budget).toBeCloseTo(Config.CO2_BUDGET_GWH * Rules.COAL_EXIT_BUDGET, 6);
    const coal = [...s.nodes.values()].find((n) => n.kind === K.COAL && !n.built)!;
    const before = { ...s.inventory };
    expect(s.shutdownCoal(coal.id)).toBe(true);
    for (const key in Config.COAL_SHUTDOWN_REWARD) {
      expect(s.inventory[key]).toBe((before[key] ?? 0) + 2 * Config.COAL_SHUTDOWN_REWARD[key]);
    }
  });
});

describe("no rule leaks", () => {
  it("Germany and the Godot rules: no rule at all", () => {
    const s = game("de");
    expect(Rules.ruleOf(s)).toBe("none");
    s.country = "gb";
    s.classicRules = true;
    expect(Rules.ruleOf(s)).toBe("none");
    expect(Rules.demandFactor(s, K.HOUSING, 17.25)).toBe(1);
  });
});
