// Sven, 2026-12-17/18, step 2: the dark lull a person can beat, storage loss,
// the hydrogen store, the phase-out aid, demand forecast and week statistics.
import { afterEach, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { COUNTRIES } from "../src/sim/countries";
import * as Geo from "../src/sim/geo";
import * as Rules from "../src/sim/rules";
import * as Save from "../src/sim/save";
import { Sim } from "../src/sim/sim";
import { curtailedPct, weekDays, weekRows } from "../src/game/stats";
import { lullTip } from "../src/ui/texts";
import { K, add, emptySim } from "./gd_helpers";

afterEach(() => Geo.setCountry("de"));

function game(country = "de", seed = 3): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed, country);
  return s;
}

/** GWh missing in the lull for what a real player had built on day 5 (play
 * statistics, 2026-12-18, Germany): 7 wind farms on land, 4 at sea, 6 solar
 * farms, 10 full storage units, 1 gas and 1 new coal plant. Best case: a grid
 * without any bottleneck. If even that fails, the game cannot be won so. */
function missingInLull(seed: number, coldPct: number): number {
  const s = game("de", seed);
  const places = [...s.nodes.values()].filter((n) => n.isConsumer()).map((n) => ({ kind: n.kind, demand: n.baseDemand }));
  let next = s.nextSpawnAt;
  for (const p of s.spawnPool) {
    if (next >= s.lullFrom) break;
    places.push({ kind: p.kind, demand: p.demand ?? 0 });
    next += Config.SPAWN_INTERVAL_START; // the fastest rhythm: rather too many areas
  }
  let stored = 10 * Config.BATTERY_CAPACITY;
  let imports = 2 * Config.IMPORT_DAY_GWH;
  let missing = 0;
  const dt = 0.25;
  for (let h = s.lullFrom; h < s.lullFrom + Config.LULL_HOURS; h += dt) {
    s.hourTotal = h;
    if (h === Config.LULL_DAY * 24) imports = 2 * Config.IMPORT_DAY_GWH;
    let need = 0;
    for (const p of places) need += p.demand * s.growth() * (p.kind === K.HOUSING ? Sim.housingCurve(h % 24) * (1 + coldPct / 100) : 1);
    need -= (7 * 1.3 + 4 * 1.65) * Config.RATED[K.WIND] * s.windAt(h) + 6 * 1.3 * Config.RATED[K.SOLAR] * s.sunAtHour(h);
    const imported = Math.min(Math.max(need, 0), 4 * Config.RATED[K.IMPORT], imports / dt);
    imports -= imported * dt;
    need -= imported + Config.RATED[K.GAS];
    const fromStorage = Math.min(Math.max(need, 0), 10 * Config.RATED[K.BATTERY], stored / dt);
    stored = (stored - fromStorage * dt) * (1 - Config.BATTERY_LOSS_PER_HOUR * dt);
    need -= fromStorage + Config.NEW_COAL_RATED;
    if (need > 0) missing += need * dt;
  }
  return missing;
}

describe("the dark lull can be beaten", () => {
  it("a real player's grid (10 storage units) gets through in every weather; at +90 % it never did", () => {
    for (let seed = 1; seed <= 16; seed++) {
      expect(missingInLull(seed, game().lullColdPct()), `seed ${seed}`).toBeLessThan(1);
      expect(missingInLull(seed, 90), `seed ${seed}, the old cold`).toBeGreaterThan(1);
    }
  });

  it("no country hides its cold: report and tip name the percent", () => {
    for (const c of COUNTRIES) {
      const s = game(c.id);
      const pct = `${s.lullColdPct()} % mehr Strom`;
      expect(s.lullColdPct(), c.id).toBeLessThanOrEqual(50);
      expect(s.events.some((e) => e.text.startsWith("Wetterbericht") && e.text.includes(pct)), c.id).toBe(true);
      expect(lullTip(s)).toContain(pct);
    }
    expect(lullTip(game())).toContain("rund 12 %"); // the real wind, not the classic 40 %
  });
});

describe("storage loss", () => {
  it("0.5 % per hour under the new rules, none under the classic ones", () => {
    for (const classic of [false, true]) {
      const s = emptySim();
      s.classicRules = classic;
      const b = add(s, K.BATTERY, 600);
      b.stored = 20;
      s.advance(10);
      expect(b.stored).toBeCloseTo(classic ? 20 : 20 * Math.exp(-10 * Config.BATTERY_LOSS_PER_HOUR), 2);
    }
  });
});

describe("hydrogen store", () => {
  it("grows with each Elektrolyseur, never below one", () => {
    const s = emptySim();
    s.classicRules = false;
    expect(Rules.h2Cap(s)).toBe(60);
    add(s, K.ELECTROLYSER, 300);
    expect(Rules.h2Cap(s)).toBe(60);
    add(s, K.ELECTROLYSER, 400);
    expect(Rules.h2Cap(s)).toBe(120);
    s.h2Stored = 100;
    s.advance(1);
    expect(s.h2Stored).toBeCloseTo(100, 6);
  });
});

describe("demand forecast", () => {
  it("now equals the real demand, and the lull shows its cold", () => {
    const s = game();
    const now = s.demandAtHour(s.hourTotal);
    expect(now.homes + now.industry).toBeCloseTo(s.nowDemand, 6);
    s.hourTotal = s.lullFrom + 12;
    s.solve(0);
    const then = s.demandAtHour(s.hourTotal);
    let real = 0;
    for (const n of s.nodes.values()) if (n.isConsumer()) real += n.demand;
    expect(then.homes + then.industry).toBeCloseTo(real, 6);
  });
});

describe("week statistics", () => {
  function twoDays(): Sim {
    const s = game();
    for (let i = 0; i < 40; i++) {
      for (const n of s.nodes.values()) n.pressure = 0; // nobody loses here
      s.advance(1);
      if (s.state === "upgrade") s.chooseUpgrade(0, 0);
    }
    return s;
  }

  it("one sum per finished day plus the day it broke off; a save keeps them", () => {
    const s = twoDays();
    expect(s.weekLog.map((d) => d.day)).toEqual([1]);
    expect(weekDays(s).map((d) => d.day)).toEqual([1, 2]);
    const total = weekDays(s).reduce((a, d) => a + d.demand - d.unserved, 0);
    expect(total).toBeCloseTo(s.totalDelivered, 3);
    expect(weekDays(Save.fromJson(Save.toJson(s))!)).toEqual(weekDays(s));
  });

  it("a save from before these fields loads; the percent stays between 0 and 100", () => {
    const s = twoDays();
    s.totalCurtailed = 50;
    s.totalGreen = 150;
    const data = JSON.parse(Save.toJson(s));
    delete data.sim.props.weekLog;
    delete data.sim.props.totalGreenMade;
    const old = Save.fromJson(JSON.stringify(data))!;
    expect(old.weekLog).toEqual([]);
    expect(weekDays(old).map((d) => d.day)).toEqual([2]);
    expect(curtailedPct(old)).toBe(25);
    expect(weekRows(old).some((r) => r.value === "50 GWh (25 %)")).toBe(true);
  });
});
