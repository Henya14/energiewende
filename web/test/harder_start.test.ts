// Play-test 5, "harder start": old coal plants keep a base load until they
// are shut down (A), and achievement rewards wait for the evening (D).
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Rules from "../src/sim/rules";
import * as Save from "../src/sim/save";
import { Sim } from "../src/sim/sim";
import type { PowerNode } from "../src/sim/power_node";
import { Vec2 } from "../src/sim/vec2";
import { add, BIG, emptySim, K, gridHere } from "./gd_helpers";
import { achievementRows, eveningRewardText } from "../src/game/achievements";

const BASE = Config.COAL_BASE_SHARE * Config.RATED[K.COAL];

/** A town of `demand` GW with an old coal plant and plenty of wind, all on HVDC lines. */
function grid(demand: number, classic = false) {
  const s = emptySim(Config.Mode.TOKENS, 13.0);
  s.classicRules = classic;
  s.inventory.line_big = 20;
  const town = add(s, K.INDUSTRY, 500, demand);
  const coal = add(s, K.COAL, 700);
  const winds: PowerNode[] = [];
  for (let i = 0; i < 6; i++) {
    const w = add(s, K.WIND, 300 - i * 10);
    winds.push(w);
    expect(s.buildLine(w.id, town.id, BIG).ok).toBe(true);
  }
  expect(s.buildLine(coal.id, town.id, BIG).ok).toBe(true);
  s.solve(0.0);
  const wind = (): number => winds.reduce((t, w) => t + w.produced, 0.0);
  const windAvailable = winds.reduce((t, w) => t + w.available, 0.0);
  return { s, town, coal, wind, windAvailable };
}

describe("A · old coal keeps a base load", () => {
  it("runs before the wind: the base load is served first, the wind gets the rest", () => {
    const { s, town, coal, wind, windAvailable } = grid(6.0);
    expect(windAvailable).toBeGreaterThan(6.0); // the wind alone could carry the town
    expect(coal.produced).toBeCloseTo(BASE, 6);
    expect(wind()).toBeCloseTo(town.demand - BASE, 1); // plus the line loss
    expect(town.delivered).toBeCloseTo(town.demand, 6);
    expect(s.nowCoal).toBeCloseTo(BASE, 6);
  });

  it("books CO₂ for what it burns", () => {
    const { s, coal } = grid(6.0);
    const before = s.co2Used;
    s.solve(1.0);
    expect(s.co2Used - before).toBeCloseTo(coal.produced, 6);
  });

  it("a smaller demand takes only what it needs; the rest is not burned", () => {
    const { town, coal, wind } = grid(1.0);
    expect(coal.produced).toBeCloseTo(town.demand, 1); // plus the line loss
    expect(wind()).toBeCloseTo(0.0, 6);
  });

  it("without a line it burns nothing", () => {
    const s = emptySim();
    s.classicRules = false;
    const coal = add(s, K.COAL, 700);
    add(s, K.INDUSTRY, 500, 5.0);
    s.solve(1.0);
    expect(coal.produced).toBe(0.0);
    expect(s.co2Used).toBe(0.0);
  });

  it("a self-built plant has one too (play-test 6); the classic rules have none", () => {
    const own = grid(6.0);
    own.coal.built = true;
    own.s.solve(0.0);
    expect(own.coal.produced).toBeGreaterThan(Config.COAL_BASE_SHARE * Config.RATED[K.COAL] - 0.3); // minus line loss
    expect(Rules.coalBase(own.s, own.coal)).toBeCloseTo(Config.COAL_BASE_SHARE * own.coal.available, 9);
    const classic = grid(6.0, true);
    expect(classic.coal.produced).toBeCloseTo(0.0, 6);
  });

  it("idle now means hardly more than the base load; classic keeps 25 %", () => {
    const s = emptySim();
    expect(Rules.coalIdleShare(s)).toBe(Config.COAL_IDLE_SHARE);
    s.classicRules = false;
    expect(Rules.coalIdleShare(s)).toBeGreaterThan(Config.COAL_BASE_SHARE);
    expect(Rules.coalIdleShare(s)).toBeCloseTo(Config.COAL_BASE_SHARE + Config.COAL_IDLE_SHARE * (1 - Config.COAL_BASE_SHARE), 9);
  });

  it("day 1 counts only the hours played: a plant at its base load does not read below it", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3, "de");
    const coal = [...s.nodes.values()].find((n) => n.kind === K.COAL && !n.built)!;
    coal.dayProduced = Config.COAL_BASE_SHARE * Config.RATED[K.COAL] * (24 - Config.START_HOUR);
    s._endOfDay(1);
    expect(coal.lastDayShare).toBeCloseTo(Config.COAL_BASE_SHARE, 6);
    expect(s.events.some((e) => e.text.includes("lief heute nur"))).toBe(true); // at its base load: idle
  });

  it("is told at the start, with the share", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3, "de");
    expect(s.events.some((e) => e.text.includes(`Jedes alte Kohlekraftwerk liefert zuerst ${Rules.coalBaseText()} seiner Leistung`))).toBe(true);
    expect(Rules.coalBaseText()).toBe(Config.COAL_BASE_SHARE === 0.25 ? "ein Viertel" : Rules.coalBaseText());
  });
});

function started(): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, 3, "de");
  return s;
}

/** A spot where `kind` can be built (scans the map). */
function spot(s: Sim, kind: number) {
  for (let x = 40; x < 1000; x += 17) {
    for (let y = 40; y < 1000; y += 17) {
      const pv = s.placePreview(kind, new Vec2(x, y));
      if (pv.ok) return pv.pos!;
    }
  }
  throw new Error("no spot");
}

describe("D · rewards come at once (Sven, 2026-12-17; the evening queue of play-test 5 is gone)", () => {
  it("an achievement pays its reward right away", () => {
    const s = started();
    const wind = s.inventory.wind;
    expect(s._unlock("wind_2")).toBe(true);
    expect(s.pendingRewards).toEqual([]);
    expect(s.inventory.wind).toBe(wind + 1);
    expect(s.events[s.events.length - 1].text).not.toContain("kommt am Abend");
    expect(achievementRows(s).find((r) => r.id === "wind_2")!.reward).toBe("+1 Windpark");
  });

  it("an older save's queue is still paid in the evening", () => {
    const s = started();
    s.pendingRewards = ["wind_2"];
    s.achieved.push("wind_2");
    const back = Save.fromJson(Save.toJson(s))!;
    const wind = back.inventory.wind;
    back._endOfDay(1);
    expect(back.inventory.wind).toBe(wind + 1);
    expect(back.pendingRewards).toEqual([]);
    expect(eveningRewardText(back)).toContain("Belohnung heute");
  });

  it("undo of the build that reached it takes the achievement and its reward back", () => {
    const s = started();
    s.inventory.solar = 4;
    // Badges count parks on the grid only: each one next to a wired Umspannwerk.
    for (let i = 0; i < 4 && !s.achieved.includes("solar_2"); i++) {
      const p = spot(s, K.SOLAR);
      gridHere(s, p);
      if (i === 1) {
        const before = s.inventory.solar;
        expect(s.place(K.SOLAR, p).ok).toBe(true);
        expect(s.inventory.solar).toBe(before); // one park built, one came as the reward
        expect(s.undo().ok).toBe(true);
        expect(s.achieved).not.toContain("solar_2");
        expect(s.inventory.solar).toBe(before);
        return;
      }
      expect(s.place(K.SOLAR, p).ok).toBe(true);
    }
    throw new Error("solar_2 not reached");
  });

  it("classic rules pay at once, as before", () => {
    const s = emptySim();
    const solar = s.inventory.solar;
    expect(s._unlock("solar_2")).toBe(true);
    expect(s.inventory.solar).toBe(solar + 1);
    expect(s.pendingRewards).toEqual([]);
  });
});
