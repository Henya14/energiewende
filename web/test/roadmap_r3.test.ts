// Roadmap r3: Wasserstoff aus Überschuss. An Elektrolyseur takes green power
// that would be curtailed and fills one hydrogen store for the country; gas
// plants burn it first, CO₂-free and counted as green.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { fromJson, toJson } from "../src/sim/save";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";
import { balanceValues, legend, parts } from "../src/game/balance";
import { TOOLS, toolHelp } from "../src/game/hud_text";
import { h2Tip, showH2 } from "../src/ui/left_panel";
import { Game } from "../src/game/game";
import { MapView } from "../src/map/map_view";
import { FakeStorage, seeded } from "./fakes";
import { add, BIG, emptySim, K } from "./gd_helpers";

/** A wind park at `wind` GW with nobody to feed; optionally an Elektrolyseur
 * on a line to it. Fixed yield, so the test does not depend on the weather. */
function surplus(opts: { classic?: boolean; electrolyser?: boolean; wind?: number } = {}) {
  const s = emptySim();
  s.classicRules = opts.classic ?? false;
  const wind = opts.wind ?? 4.0;
  const w = add(s, K.WIND, 300);
  const el = opts.electrolyser === false ? null : add(s, K.ELECTROLYSER, 420);
  if (el !== null) expect(s.buildLine(w.id, el.id, BIG).ok).toBe(true);
  s._updatePowerValues = () => {
    for (const n of s.nodes.values()) {
      n.available = n.kind === K.WIND ? wind : 0.0;
      n.demand = 0.0;
    }
  };
  return { s, w, el };
}

/** A town fed only by a gas plant. */
function gasTown(demand: number, h2: number) {
  const s = emptySim();
  s.classicRules = false;
  const town = add(s, K.INDUSTRY, 500, demand);
  const gas = add(s, K.GAS, 300);
  expect(s.buildLine(gas.id, town.id, BIG).ok).toBe(true);
  s.h2Stored = h2;
  return { s, town, gas };
}

describe("Elektrolyseur", () => {
  it("takes surplus green power: curtailment drops", () => {
    const without = surplus({ electrolyser: false });
    without.s.solve(0.0);
    expect(without.w.curtailed).toBeCloseTo(4.0, 3);

    const { s, w, el } = surplus();
    s.solve(0.0);
    const rated = Config.RATED[K.ELECTROLYSER];
    expect(s.nowH2In).toBeCloseTo(rated, 3);
    expect(el!.h2In).toBeCloseTo(rated, 3);
    expect(w.curtailed).toBeCloseTo(4.0 - rated, 3);
    expect(s.nowCurtailed).toBeLessThan(without.s.nowCurtailed - rated + 0.01);
    // The park's info card and the map highlight show where the power goes.
    expect(s.destinations(w.id).map(([id]) => id)).toContain(el!.id);
  });

  it("fills the store only from surplus, with the efficiency, never above the cap", () => {
    const { s } = surplus();
    s.solve(1.0);
    expect(s.h2Stored).toBeCloseTo(Config.RATED[K.ELECTROLYSER] * Config.H2_EFFICIENCY, 6);
    for (let i = 0; i < 200; i++) s.solve(1.0);
    expect(s.h2Stored).toBeLessThanOrEqual(Config.H2_CAP_GWH + 1e-9);
    expect(s.h2Stored).toBeCloseTo(Config.H2_CAP_GWH, 6);
    // Full: it takes nothing more, the rest is curtailed again.
    s.solve(1.0);
    expect(s.nowH2In).toBe(0);

    // Two electrolysers just below the cap share the room left: still no overflow.
    const two = surplus({ wind: 8.0 });
    const second = add(two.s, K.ELECTROLYSER, 360);
    expect(two.s.buildLine(two.w.id, second.id, BIG).ok).toBe(true);
    two.s.h2Stored = Config.H2_CAP_GWH - 0.5;
    two.s.solve(Config.TICK_HOURS);
    expect(two.s.h2Stored).toBeLessThanOrEqual(Config.H2_CAP_GWH + 1e-9);
    expect(two.el!.h2In).toBeCloseTo(second.h2In, 6);
  });

  it("does not take power a town needs", () => {
    const { s, w, el } = surplus({ wind: 3.0 });
    const town = add(s, K.INDUSTRY, 360, 3.0);
    expect(s.buildLine(w.id, town.id, BIG).ok).toBe(true);
    s._updatePowerValues = () => {
      for (const n of s.nodes.values()) {
        n.available = n.kind === K.WIND ? 3.0 : 0.0;
        n.demand = n.kind === K.INDUSTRY ? 3.0 : 0.0;
      }
    };
    s.solve(1.0);
    expect(town.delivered).toBeCloseTo(3.0, 3);
    expect(el!.h2In).toBeCloseTo(0.0, 6);
    expect(s.h2Stored).toBe(0);
  });

  it("charges the Speicher first", () => {
    const { s, w, el } = surplus({ wind: 5.0 });
    const bat = add(s, K.BATTERY, 360);
    expect(s.buildLine(w.id, bat.id, BIG).ok).toBe(true);
    s._updatePowerValues = () => {
      for (const n of s.nodes.values()) {
        n.available = n.kind === K.WIND ? 5.0 : 0.0;
        n.demand = 0.0;
      }
    };
    s.solve(0.0);
    expect(bat.batteryFlow).toBeCloseTo(Config.RATED[K.BATTERY], 3);
    expect(el!.h2In).toBeCloseTo(1.0, 3);
  });
});

describe("gas plants burn hydrogen", () => {
  it("first: no CO₂, counts as green", () => {
    const { s, gas } = gasTown(2.0, 10.0);
    s.solve(1.0);
    expect(gas.produced).toBeCloseTo(2.0, 6);
    expect(s.nowH2Out).toBeCloseTo(2.0, 6);
    expect(s.co2Used).toBeCloseTo(0.0, 9);
    expect(s.totalGreen).toBeCloseTo(2.0, 6);
    expect(s.dayGreen).toBeCloseTo(2.0, 6);
    expect(s.h2Stored).toBeCloseTo(8.0, 6);
    expect(s.totalH2Out).toBeCloseTo(2.0, 6);
  });

  it("only as much as the store has; the rest is fossil gas", () => {
    const { s } = gasTown(2.0, 0.5 * Config.TICK_HOURS);
    s.solve(Config.TICK_HOURS);
    const h2 = 0.5 * Config.TICK_HOURS;
    expect(s.h2Stored).toBeCloseTo(0.0, 9);
    expect(s.totalGreen).toBeCloseTo(h2, 9);
    expect(s.co2Used).toBeCloseTo((2.0 * Config.TICK_HOURS - h2) * Config.GAS_CO2_PER_GWH, 9);
    // Empty store: plain gas as before.
    s.solve(1.0);
    expect(s.nowH2Out).toBe(0);
  });

  it("the balance bar shows the hydrogen part on its own", () => {
    const { s } = gasTown(2.0, 10.0);
    s.solve(0.0);
    const v = balanceValues(s);
    expect(v.h2).toBeCloseTo(2.0, 6);
    expect(v.gas).toBeCloseTo(2.0, 6);
    const bar = parts(v);
    const sum = bar.reduce((a, p) => a + p.value, 0);
    expect(sum).toBeCloseTo(v.demand + v.coalReserve + v.curtailed, 6);
    expect(legend(v).some((e) => e.color === Config.C_H2)).toBe(true);
  });
});

describe("Elektrolyseur in the game", () => {
  it("every country starts with one; it is built from the stock and gives back", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 2, "de");
    expect(s.inventory.electrolyser).toBe(1);
    const spot = [...s.nodes.values()].find((n) => n.name === "Berlin")!.pos.add(new Vec2(0, 60));
    const r = s.place(K.ELECTROLYSER, spot);
    expect(r.ok, r.reason).toBe(true);
    expect(s.inventory.electrolyser).toBe(0);
    expect(s.events.some((e) => e.text.includes("Wasserstoff"))).toBe(true);
    s.removeNode(r.nodeId!);
    expect(s.inventory.electrolyser).toBe(1);
    const italy = new Sim();
    italy.start(Config.Mode.TOKENS, 2, "it");
    expect(italy.inventory.electrolyser).toBe(Config.H2_START);
  });

  it("the evening offers it as the last supply card (new rules only)", () => {
    const s = emptySim(Config.Mode.TOKENS, 23.5);
    s.classicRules = false;
    s.advance(1.0);
    expect(s.state).toBe("upgrade");
    expect(s.supplyChoices.length).toBe(Config.DAILY_SUPPLY.length + 1);
    const last = s.supplyChoices[s.supplyChoices.length - 1];
    expect(last.id).toBe("s_h2");
    const before = s.inventory.electrolyser ?? 0;
    s.chooseUpgrade(0, s.supplyChoices.length - 1);
    expect(s.inventory.electrolyser).toBe(before + 1);
  });

  it("the left panel shows the H₂ meter once there is an Elektrolyseur", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 2, "de");
    expect(showH2(s)).toBe(true);
    s.inventory.electrolyser = 0;
    expect(showH2(s)).toBe(false);
    s.h2Stored = 1.0;
    expect(showH2(s)).toBe(true);
    expect(h2Tip(12.4, Config.H2_CAP_GWH)).toContain("12 von 60 GWh");
    s.classicRules = true;
    expect(showH2(s)).toBe(false);
  });

  it("has a tool with a key and a German explanation", () => {
    const t = TOOLS.find((x) => x.id === "electrolyser")!;
    expect(t.key).toBe("electrolyser");
    expect(t.shortcut).toBe("E");
    expect(toolHelp("electrolyser").text).toContain("Wasserstoff");
    const g = new Game(new MapView(), { storage: new FakeStorage(), channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });
    g.startGame(Config.Mode.TOKENS, 5);
    g.key("e");
    expect(g.tool).toBe("electrolyser");
    g.key("g");
    expect(g.tool).toBe("gas");
  });
});

describe("classic rules", () => {
  it("unchanged: no hydrogen, no card, no stock", () => {
    const { s, w, el } = surplus({ classic: true });
    s.h2Stored = 10.0;
    s.solve(1.0);
    expect(s.nowH2In).toBe(0);
    expect(el!.h2In).toBe(0);
    expect(w.curtailed).toBeCloseTo(4.0, 3);
    expect(s.h2Stored).toBe(10.0);

    const g = gasTown(2.0, 10.0);
    g.s.classicRules = true;
    g.s.solve(1.0);
    expect(g.s.nowH2Out).toBe(0);
    expect(g.s.co2Used).toBeCloseTo(2.0 * Config.GAS_CO2_PER_GWH, 9);

    const day = emptySim(Config.Mode.TOKENS, 23.5);
    day.advance(1.0);
    expect(day.supplyChoices.some((c) => c.id === "s_h2")).toBe(false);

    const c = new Sim();
    c.classicRules = true;
    c.start(Config.Mode.TOKENS, 2, "de");
    expect(c.inventory.electrolyser ?? 0).toBe(0);
  });
});

describe("save", () => {
  it("keeps the hydrogen store and the electrolysers", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 4, "de");
    const spot = [...s.nodes.values()].find((n) => n.name === "Berlin")!.pos.add(new Vec2(0, 60));
    expect(s.place(K.ELECTROLYSER, spot).ok).toBe(true);
    s.h2Stored = 23.5;
    s.totalH2In = 40.0;
    s.totalH2Out = 7.0;
    const back = fromJson(toJson(s))!;
    expect(back).not.toBeNull();
    expect(back.h2Stored).toBe(23.5);
    expect(back.totalH2In).toBe(40.0);
    expect(back.totalH2Out).toBe(7.0);
    expect([...back.nodes.values()].filter((n) => n.kind === K.ELECTROLYSER).length).toBe(1);
  });

  it("an old save without the fields loads with an empty store", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 4, "de");
    const data = JSON.parse(toJson(s));
    const props = data.sim.props as Record<string, unknown>;
    for (const k of ["h2Stored", "nowH2In", "nowH2Out", "totalH2In", "totalH2Out"]) delete props[k];
    const back = fromJson(JSON.stringify(data))!;
    expect(back).not.toBeNull();
    expect(back.h2Stored).toBe(0);
  });
});
