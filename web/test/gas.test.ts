// Play-test 4: a gas plant (LNG) for the Dunkelflaute: after the imports,
// before coal, with less CO₂ per GWh.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Game } from "../src/game/game";
import { MapView } from "../src/map/map_view";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";
import { add, BIG, emptySim, K } from "./gd_helpers";
import { FakeStorage, seeded } from "./fakes";

/** Every coal plant's base load (play-test 6: self-built ones too). */
const BASE = Config.COAL_BASE_SHARE * Config.RATED[K.COAL];

/** A town fed by a gas plant and a coal plant, nothing green: `demand` GW on
 * top of the coal plant's base load, which always runs first. */
function grid(demand: number) {
  const s = emptySim();
  s.classicRules = false;
  s.inventory.line_big = 4;
  const town = add(s, K.INDUSTRY, 500, demand + BASE);
  const gas = add(s, K.GAS, 300);
  const coal = add(s, K.COAL, 700);
  coal.built = true;
  expect(s.buildLine(gas.id, town.id, BIG).ok).toBe(true);
  expect(s.buildLine(coal.id, town.id, BIG).ok).toBe(true);
  return { s, town, gas, coal };
}

describe("gas plant", () => {
  it("runs before coal and burns less CO₂", () => {
    const { s, gas, coal } = grid(2.0);
    s.solve(1.0);
    expect(gas.produced).toBeCloseTo(2.0, 6);
    expect(coal.produced).toBeCloseTo(BASE, 6); // only its base load
    expect(s.nowGas).toBeCloseTo(2.0, 6);
    expect(s.co2Used).toBeCloseTo(2.0 * Config.GAS_CO2_PER_GWH + BASE, 6); // coal: 1 per GWh
    expect(s.totalGas).toBeCloseTo(2.0, 6);
  });

  it("coal covers what gas cannot, and the rest of the gas is reserve", () => {
    const big = grid(5.0);
    big.s.solve(1.0);
    expect(big.gas.produced).toBeCloseTo(Config.RATED[K.GAS], 6);
    expect(big.coal.produced).toBeCloseTo(BASE + 5.0 - Config.RATED[K.GAS], 6);
    const small = grid(1.0);
    small.s.solve(0.0);
    expect(small.s.nowGasReserve).toBeCloseTo(Config.RATED[K.GAS] - 1.0, 6);
  });

  it("is built from a token and does not come back when demolished; the start brings none (Config.START_GAS)", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 2);
    // Balance 2026-12-17: no gas plant at the start; it comes from the cards.
    expect(Config.START_GAS).toBe(0);
    expect(s.inventory.gas ?? 0).toBe(0);
    s.inventory.gas = 1;
    const spot = [...s.nodes.values()].find((n) => n.name === "Berlin")!.pos.add(new Vec2(0, 60));
    const r = s.place(K.GAS, spot);
    expect(r.ok, r.reason).toBe(true);
    expect(s.inventory.gas).toBe(0);
    s.removeNode(r.nodeId!);
    // 2026-12-18: plants are not carried from town to town any more (price.test.ts).
    expect(s.inventory.gas).toBe(0);
  });

  it("the evening card offers it only with this game's rules", () => {
    expect(Config.UPGRADES.find((u) => u.id === "gas")).toMatchObject({ give: { gas: 1 }, newRules: true });
    const classic = new Sim();
    classic.classicRules = true;
    classic.start(Config.Mode.TOKENS, 2);
    expect(classic.inventory.gas ?? 0).toBe(0);
  });

  it("key G picks the tool, the number keys stay", () => {
    const g = new Game(new MapView(), { storage: new FakeStorage(), channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });
    g.startGame(Config.Mode.TOKENS, 5);
    g.key("g");
    expect(g.tool).toBe("gas");
    g.key("9");
    expect(g.tool).toBe("demolish");
    g.key("8");
    expect(g.tool).toBe("coal");
  });
});
