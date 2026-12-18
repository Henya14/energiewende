// The Strompreis (Henrik and Sven, 2026-12-18): a brake on building. Plus the
// two rules that came with it: plants stay put, and industry works by day.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { COUNTRIES } from "../src/sim/countries";
import * as Geo from "../src/sim/geo";
import * as Save from "../src/sim/save";
import { Sim } from "../src/sim/sim";
import { deliveryText } from "../src/game/achievements";
import { Vec2 } from "../src/sim/vec2";

const K = Config.Kind;
afterAll(() => Geo.setCountry("de"));

function game(country = "de", classic = false): Sim {
  const s = new Sim();
  s.classicRules = classic;
  s.start(Config.Mode.TOKENS, 4, country);
  return s;
}
/** A free spot for `kind`, at least 60 px from everything else. */
function spot(s: Sim, kind: number): Vec2 {
  for (let y = 60; y < 700; y += 22) {
    for (let x = 60; x < 700; x += 22) {
      const p = new Vec2(x, y);
      if ([...s.nodes.values()].some((n) => n.pos.distanceTo(p) < 60)) continue;
      const pv = s.placePreview(kind, p);
      if (pv.ok || pv.reason.startsWith("Strompreis")) if (pv.splitsLine === undefined) return p;
    }
  }
  throw new Error("no spot");
}
const put = (s: Sim, kind: number) => s.place(kind, spot(s, kind));
/** The evening comes and the first cards are taken. Nobody loses here. */
function nextDay(s: Sim): void {
  const d = s.day();
  while (s.day() === d) {
    for (const n of s.nodes.values()) n.pressure = 0;
    s.co2Used = 0;
    s.advance(0.25);
  }
  expect(s.state).toBe("upgrade");
  s.chooseUpgrade(0, 0);
}

describe("Strompreis", () => {
  it("starts at 25, a wind farm makes it 30, an HVDC upgrade or line adds 2.5", () => {
    const s = game();
    expect(s.price()).toBe(25);
    expect(put(s, K.WIND).ok).toBe(true);
    expect(s.price()).toBe(30);
    expect(s.placePreview(K.WIND, spot(s, K.WIND)).ct).toBe(5);
    expect(Config.PRICE_CT.line_big).toBe(2.5);
  });

  it("falls every hour, never below 25, and faster with more wind and sun", () => {
    const s = game();
    s.inventory.wind = 4;
    for (let i = 0; i < 4; i++) put(s, K.WIND);
    let before = s.price();
    for (let h = 0; h < 10; h++) {
      s.advance(1);
      expect(s.price()).toBeLessThan(before);
      before = s.price();
    }
    nextDay(s);
    nextDay(s);
    nextDay(s);
    expect(s.price()).toBe(25);
    const weather = (h: number): number => s.windAt(h) + s.sunAtHour(h);
    const hours = Array.from({ length: 144 }, (_, h) => h + 7).sort((a, b) => weather(a) - weather(b));
    expect(s.priceFall(hours[143])).toBeGreaterThan(2 * s.priceFall(hours[0]));
  });

  it("a refused wind farm says when it fits, and then it does", () => {
    const s = game();
    s.inventory.wind = 9;
    for (let i = 0; i < 4; i++) put(s, K.WIND);
    const hrs = s.priceWait(Config.PRICE_CT.wind);
    expect(hrs).toBeGreaterThan(3);
    expect(hrs).toBeLessThan(24);
    expect(put(s, K.WIND).reason).toContain(`in etwa ${hrs} h`);
    for (let i = 0; i <= hrs; i++) {
      for (const n of s.nodes.values()) n.pressure = 0;
      s.advance(1);
    }
    expect(put(s, K.WIND).ok).toBe(true);
    expect(s.price()).toBeLessThanOrEqual(Config.PRICE_MAX);
  });

  it("at the limit a line can still be upgraded, like a new one", () => {
    const s = game();
    Object.assign(s.inventory, { line_small: 1, line_medium: 1 });
    const towns = [...s.nodes.values()].filter((n) => n.isConsumer());
    const id = towns.slice(1).map((t) => s.buildLine(towns[0].id, t.id, Config.LineSize.SMALL)).find((r) => r.ok)!.lineId!;
    s.priceUp = Config.PRICE_MAX - Config.PRICE_BASE;
    expect(s.upgradeLine(id, Config.LineSize.MEDIUM).ok).toBe(true);
    expect(s.price()).toBe(45);
  });

  it("never goes above 45: the build is refused and changes nothing", () => {
    const s = game();
    s.inventory.wind = 9;
    for (let i = 0; i < 4; i++) expect(put(s, K.WIND).ok).toBe(true);
    expect(s.price()).toBe(45);
    const nodes = s.nodes.size;
    const r = put(s, K.WIND);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("Strompreis am Limit");
    expect([s.price(), s.nodes.size, s.inventory.wind]).toEqual([45, nodes, 5]);
  });

  it("at the limit gas plants still work, and the price stays at 45", () => {
    const s = game();
    s.inventory.wind = 4;
    s.inventory.gas = 1;
    for (let i = 0; i < 4; i++) put(s, K.WIND);
    expect(put(s, K.GAS).ok).toBe(true);
    expect(s.price()).toBe(45);
    // undoing it gives back only what it added: nothing
    expect(s.undo().ok).toBe(true);
    expect([s.price(), s.inventory.gas]).toEqual([45, 1]);
  });

  it("at the limit everything a town in trouble needs still works", () => {
    const s = game();
    Object.assign(s.inventory, { wind: 5, solar: 1, battery: 1, hub: 1, coal: 1, line_big: 2, line_medium: 2 });
    for (let i = 0; i < 4; i++) put(s, K.WIND);
    for (const k of [K.BATTERY, K.HUB, K.COAL]) expect(put(s, k).ok, `kind ${k}`).toBe(true);
    for (const key of ["line_small", "line_medium", "line_big"]) expect(s.priceBlocked(s.priceOf(key)), key).toBe("");
    for (const k of [K.WIND, K.SOLAR]) expect(put(s, k).ok, `kind ${k}`).toBe(false);
    expect(s.price()).toBe(45);
  });

  it("undo gives the ct back, demolishing does not", () => {
    const s = game();
    put(s, K.WIND);
    expect(s.undo().ok).toBe(true);
    expect(s.price()).toBe(25);
    const id = put(s, K.WIND).nodeId!;
    s.removeNode(id);
    expect(s.price()).toBe(30);
    expect(s.undo().ok).toBe(true); // the demolition back: no ct either way
    expect(s.price()).toBe(30);
  });

  it("shutting down an old plant adds 5 and is refused without room, paying nothing", () => {
    const s = game();
    const old = [...s.nodes.values()].find((n) => n.kind === K.COAL)!;
    expect(s.shutdownCoal(old.id)).toBe(true);
    expect(s.price()).toBe(30);
    const f = game();
    f.inventory.wind = 4;
    for (let i = 0; i < 4; i++) put(f, K.WIND);
    const before = { ...f.inventory };
    const plant = [...f.nodes.values()].find((n) => n.kind === K.COAL)!;
    expect(f.shutdownBlocked()).toContain("Strompreis am Limit");
    expect(f.shutdownCoal(plant.id)).toBe(false);
    expect([f.inventory, f.nodes.has(plant.id), f.price()]).toEqual([before, true, 45]);
  });

  it("survives saving, and an old save without it starts at 25", () => {
    const s = game();
    put(s, K.WIND);
    expect(Save.fromJson(Save.toJson(s))!.price()).toBe(30);
    const old = JSON.parse(Save.toJson(s));
    delete old.sim.props.priceUp;
    old.sim.props.priceLog = [0, 10]; // a save from before the hourly fall
    expect(Save.fromJson(JSON.stringify(old))!.price()).toBe(25);
  });

  it("classic rules know no price", () => {
    const s = game("de", true);
    s.inventory.wind = 9;
    for (let i = 0; i < 6; i++) expect(put(s, K.WIND).ok).toBe(true);
    expect(s.price()).toBe(25);
  });

  it("gas for the dark lull does not depend on the cards: evenings 3 and 4 bring a plant each", () => {
    expect(Config.DAILY_DELIVERY.slice(0, Config.LULL_DAY - 1).reduce((a, d) => a + (d.gas ?? 0), 0)).toBe(2);
  });

  it("every delivery has a name on the evening card", () => {
    for (const d of Config.DAILY_DELIVERY) {
      const text = deliveryText(d);
      for (const key in d) expect(text, key).not.toContain(key);
    }
    expect(deliveryText(Config.DAILY_DELIVERY[2])).toContain("Gaskraftwerk");
  });

  it("a delivery comes every evening, in every country", () => {
    for (const c of COUNTRIES) {
      const s = game(c.id);
      for (const v of Object.values(s.inventory)) expect(v, c.id).toBeGreaterThanOrEqual(0);
    }
    const s = game();
    const big = s.inventory.line_big;
    nextDay(s);
    expect(s.inventory.line_big).toBeGreaterThanOrEqual(big + Config.DAILY_DELIVERY[0].line_big);
  });
});

describe("plants stay put", () => {
  it("a coal or gas plant cannot be moved, and demolished it does not come back", () => {
    for (const [kind, key] of [[K.COAL, "coal"], [K.GAS, "gas"]] as const) {
      const s = game();
      s.inventory[key] = 1;
      const id = put(s, kind).nodeId!;
      expect(s.canMoveNode(id)).toBe(false);
      s.removeNode(id);
      expect([s.nodes.has(id), s.inventory[key]]).toEqual([false, 0]);
      // Taking the demolition back costs no piece, because none came back.
      expect(s.undo().ok).toBe(true);
      expect([s.nodes.has(id), s.inventory[key]]).toEqual([true, 0]);
    }
  });

  it("undo right after building works, an hour later it does not", () => {
    const s = game();
    put(s, K.COAL);
    expect(s.undo().ok).toBe(true);
    expect(s.inventory.coal).toBe(1);
    const id = put(s, K.COAL).nodeId!;
    s.advance(1);
    expect(s.undo().ok).toBe(false);
    expect([s.nodes.has(id), s.inventory.coal]).toEqual([true, 0]);
  });

  it("a wind farm still comes back and moves", () => {
    const s = game();
    const have = s.inventory.wind;
    const id = put(s, K.WIND).nodeId!;
    expect(s.canMoveNode(id)).toBe(true);
    s.removeNode(id);
    expect(s.inventory.wind).toBe(have);
  });
});

describe("demand over the day", () => {
  const top = (f: (h: number) => number): number => Array.from({ length: 24 }, (_, h) => h).reduce((a, h) => (f(h) > f(a) ? h : a), 0);
  it("industry works by day, homes peak in the evening and are lowest at 4", () => {
    const s = game();
    expect(s.industryCurve(12)).toBeGreaterThan(1.5 * s.industryCurve(3));
    expect(top((h) => s.homeCurve(h))).toBe(19);
    expect(Math.min(...Config.HOUSING_CURVE_NEW)).toBe(s.homeCurve(4));
    expect(s.demandAtHour(36).industry).toBeGreaterThan(s.demandAtHour(27).industry);
  });

  it("classic rules keep the flat industry", () => {
    const s = game("de", true);
    expect([s.industryCurve(3), s.industryCurve(12)]).toEqual([1, 1]);
  });
});
