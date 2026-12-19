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
import { fitsIn } from "../src/ui/price_chart";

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
const [BASE, MAX] = [Config.PRICE_BASE, Config.PRICE_MAX];
/** The price at its limit, as after a morning of building. */
const full = (s: Sim): void => { s.priceUp = MAX - BASE; };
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
  it("starts at the base price, a wind farm adds its ct, an HVDC upgrade or line adds 2.5", () => {
    const s = game();
    expect(s.price()).toBe(BASE);
    expect(put(s, K.WIND).ok).toBe(true);
    expect(s.price()).toBe(BASE + Config.PRICE_CT.wind);
    expect(s.placePreview(K.WIND, spot(s, K.WIND)).ct).toBe(Config.PRICE_CT.wind);
    expect(Config.PRICE_CT.line_big).toBe(2.5);
  });

  it("falls every hour, never below the base price, and faster with more wind and sun", () => {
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
    expect(s.price()).toBe(BASE);
    const weather = (h: number): number => s.windAt(h) + s.sunAtHour(h);
    const hours = Array.from({ length: 144 }, (_, h) => h + 7).sort((a, b) => weather(a) - weather(b));
    expect(s.priceFall(hours[143])).toBeGreaterThan(2 * s.priceFall(hours[0]));
  });

  it("a refused wind farm says when it fits, and then it does", () => {
    const s = game();
    s.inventory.wind = 9;
    full(s);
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
    const line = s.lines.get(id)!;
    const step = s.lineCt(Config.LineSize.MEDIUM, line.lengthPx) - s.lineCt(Config.LineSize.SMALL, line.lengthPx);
    expect(step).toBeGreaterThan(0);
    expect(s.upgradeLine(id, Config.LineSize.MEDIUM).ok).toBe(true);
    expect(s.price()).toBeCloseTo(MAX + step, 9);
    expect(s.undo().ok).toBe(true);
    expect(s.price()).toBeCloseTo(MAX, 9);
  });

  it("a line costs its length: the long one more, the preview says the same", () => {
    const s = game();
    s.inventory.line_small = 9;
    const n = [...s.nodes.values()];
    const all = n.flatMap((a) => n.map((b) => ({ a: a.id, b: b.id, p: s.linePreview(a.id, b.id, Config.LineSize.SMALL) }))).filter((x) => x.a < x.b && x.p.ok).sort((x, y) => x.p.km - y.p.km);
    const [short, long] = [all[0], all[all.length - 1]];
    expect(long.p.ct!).toBeGreaterThan(short.p.ct!);
    expect(s.buildLine(long.a, long.b, Config.LineSize.SMALL).ok).toBe(true);
    expect(s.price()).toBeCloseTo(BASE + long.p.ct!, 9);
    const big = [1, Config.PRICE_LINE_KM, 5000].map((km) => s.lineCt(Config.LineSize.BIG, km / Config.KM_PER_PX));
    expect(big).toEqual([0.8, 2.5, 6.3]);
  });

  it("above the limit a line still goes, the rest waits longer, and 60 is the top", () => {
    const s = game();
    Object.assign(s.inventory, { line_small: 9, wind: 2 });
    s.priceUp = Config.PRICE_MAX - Config.PRICE_BASE;
    const n = [...s.nodes.values()];
    const pair = n.flatMap((a) => n.map((b) => [a.id, b.id])).find(([a, b]) => a < b && s.linePreview(a, b, Config.LineSize.SMALL).ok)!;
    expect(s.buildLine(pair[0], pair[1], Config.LineSize.SMALL).ok).toBe(true);
    expect(s.price()).toBeGreaterThan(MAX);
    expect(s.priceRoom()).toBe(0);
    expect(s.priceBlocked(Config.PRICE_CT.wind)).not.toBe("");
    const wait = s.priceWait(5);
    s._addPrice(8);
    expect(s.priceWait(5)).toBeGreaterThan(wait);
    s._addPrice(100);
    expect(s.price()).toBe(60);
  });

  it("a park built near and carried away pays for the longer line; undo gives it back", () => {
    const s = game();
    Object.assign(s.inventory, { wind: 1, line_small: 3 });
    const town = [...s.nodes.values()].find((n) => n.isConsumer())!;
    const near = [40, 55, 70].flatMap((r) => Array.from({ length: 12 }, (_, i) => new Vec2(town.pos.x + r * Math.cos(i / 2), town.pos.y + r * Math.sin(i / 2)))).find((p) => s.placePreview(K.WIND, p).ok)!;
    const id = s.place(K.WIND, near).nodeId!;
    expect(s.buildLine(id, town.id, Config.LineSize.SMALL).ok).toBe(true);
    const price = s.price();
    let best: { pos: Vec2; ct: number } = { pos: new Vec2(0, 0), ct: 0 };
    for (let y = 40; y < 700; y += 22) {
      for (let x = 40; x < 700; x += 22) {
        const pv = s.movePreview(id, new Vec2(x, y));
        if (pv.ok && pv.drop!.length === 0 && (pv.ct ?? 0) > best.ct) best = { pos: new Vec2(x, y), ct: pv.ct! };
      }
    }
    expect(best.ct).toBeGreaterThan(0);
    expect(s.moveNode(id, best.pos).ok).toBe(true);
    expect(s.price()).toBeCloseTo(price + best.ct, 9);
    expect(s.undo().ok).toBe(true);
    expect(s.price()).toBeCloseTo(price, 9);
  });

  it("never goes above the limit: the build is refused and changes nothing", () => {
    const s = game();
    s.inventory.wind = 9;
    s.priceUp = MAX - BASE - 2 * Config.PRICE_CT.wind;
    for (let i = 0; i < 2; i++) expect(put(s, K.WIND).ok).toBe(true);
    const left = s.inventory.wind;
    expect(s.price()).toBe(MAX);
    const nodes = s.nodes.size;
    const r = put(s, K.WIND);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("Strompreis am Limit");
    expect([s.price(), s.nodes.size, s.inventory.wind]).toEqual([MAX, nodes, left]);
  });

  it("at the limit gas and coal wait like wind and sun; refused, nothing changes", () => {
    const s = game();
    Object.assign(s.inventory, { gas: 1, coal: 1 });
    full(s);
    const nodes = s.nodes.size;
    for (const k of [K.GAS, K.COAL]) expect(put(s, k).reason, `kind ${k}`).toContain("Strompreis am Limit");
    expect([s.price(), s.nodes.size, s.inventory.gas, s.inventory.coal]).toEqual([MAX, nodes, 1, 1]);
    s.priceUp -= Config.PRICE_CT.gas;
    expect(put(s, K.GAS).ok).toBe(true);
    expect(s.price()).toBe(MAX);
  });

  it("at the limit everything a town in trouble needs still works", () => {
    const s = game();
    Object.assign(s.inventory, { wind: 5, solar: 1, battery: 1, hub: 1, line_big: 2, line_medium: 2 });
    full(s);
    for (const k of [K.BATTERY, K.HUB]) expect(put(s, k).ok, `kind ${k}`).toBe(true);
    for (const key of ["line_small", "line_medium", "line_big"]) expect(s.priceBlocked(s.priceOf(key)), key).toBe("");
    for (const k of [K.WIND, K.SOLAR]) expect(put(s, k).ok, `kind ${k}`).toBe(false);
    expect(s.price()).toBe(MAX);
  });

  it("undo gives all the ct back, demolishing half; undoing that takes them again", () => {
    const s = game();
    const wind = Config.PRICE_CT.wind;
    put(s, K.WIND);
    expect(s.undo().ok).toBe(true);
    expect(s.price()).toBe(BASE);
    const id = put(s, K.WIND).nodeId!;
    expect(s.demolishCt(-1, id)).toBe(wind / 2);
    s.removeNode(id);
    expect(s.price()).toBe(BASE + wind / 2);
    expect(s.undo().ok).toBe(true);
    expect([s.price(), s.nodes.get(id)!.paidCt]).toEqual([BASE + wind, wind]);
    s.removeNode(id);
    put(s, K.WIND);
    expect(s.price()).toBe(BASE + 1.5 * wind); // built, demolished, built again
  });

  it("demolishing never goes below the base price, and undo gives back only what it took", () => {
    const s = game();
    const id = put(s, K.WIND).nodeId!;
    s.priceUp = 0.5;
    expect(s.demolishCt(-1, id)).toBe(0.5);
    s.removeNode(id);
    expect(s.price()).toBe(BASE);
    expect(s.undo().ok).toBe(true);
    expect(s.price()).toBe(BASE + 0.5);
  });

  it("what was free at the limit gives nothing back", () => {
    const s = game();
    s.inventory.battery = 1;
    full(s);
    const id = put(s, K.BATTERY).nodeId!;
    s.removeNode(id);
    expect(s.price()).toBe(MAX);
  });

  /** A line the player laid between two towns. */
  function ownLine(s: Sim, size: number): number {
    const n = [...s.nodes.values()];
    for (const a of n) for (const b of n) if (a.id < b.id) {
      const r = s.buildLine(a.id, b.id, size);
      if (r.ok) return r.lineId!;
    }
    throw new Error("no line");
  }

  it("a line split by a substation gives back as much as the whole one", () => {
    const s = game();
    Object.assign(s.inventory, { line_big: 2, hub: 1 });
    const whole = ownLine(s, Config.LineSize.BIG);
    const paid = s.lines.get(whole)!.paidCt;
    expect(paid).toBeGreaterThan(0);
    const l = s.lines.get(whole)!;
    const at = [0.5, 0.4, 0.6, 0.3, 0.7].flatMap((f) => l.path.slice(1).map((q, i) => l.path[i].lerp(q, f))).find((p) => s.placePreview(K.HUB, p).splitsLine === whole && s.placePreview(K.HUB, p).ok)!;
    expect(s.place(K.HUB, at).ok).toBe(true);
    const halves = [...s.lines.values()].filter((x) => x.piece === whole);
    expect(halves.length).toBe(2);
    expect(halves[0].paidCt + halves[1].paidCt).toBeCloseTo(paid, 9);
    const before = s.price();
    for (const h of halves) s.removeLine(h.id);
    expect(s.price()).toBeCloseTo(before - paid / 2, 9);
    while (s.journal.length > 0) expect(s.undo().ok).toBe(true);
    expect(s.price()).toBeCloseTo(BASE, 9);
  });

  it("an upgraded line gives back half of both steps; undoing the upgrade forgets its step", () => {
    const s = game();
    Object.assign(s.inventory, { line_small: 1, line_big: 1 });
    const id = ownLine(s, Config.LineSize.SMALL);
    const small = s.lines.get(id)!.paidCt;
    expect(s.upgradeLine(id, Config.LineSize.BIG).ok).toBe(true);
    expect(s.lines.get(id)!.paidCt).toBeCloseTo(s.priceUp, 9);
    expect(s.undo().ok).toBe(true);
    expect(s.lines.get(id)!.paidCt).toBe(small);
    expect(s.upgradeLine(id, Config.LineSize.BIG).ok).toBe(true);
    const up = s.priceUp;
    s.removeLine(id);
    expect(s.priceUp).toBeCloseTo(up / 2, 9);
  });

  it("roof solar taken off gives half back, and undo restores it", () => {
    const s = game();
    s.inventory.buerger_pv = 2;
    const home = [...s.nodes.values()].find((n) => n.kind === K.HOUSING)!;
    const pv = Config.PRICE_CT.buerger_pv;
    for (let i = 0; i < 2; i++) expect(s.applyBuergerPv(home.id).ok).toBe(true);
    expect(s.removeBuergerPv(home.id).ok).toBe(true);
    expect([s.priceUp, home.paidCt]).toEqual([1.5 * pv, pv]);
    expect(s.undo().ok).toBe(true);
    expect([s.priceUp, home.paidCt]).toEqual([2 * pv, 2 * pv]);
  });

  it("the forecast starts at the price, never rises, and names the same hour as the refusal", () => {
    const s = game();
    expect(fitsIn(s.priceAhead(), Config.PRICE_CT.wind)).toBe(0);
    for (const up of [23, 25, 32, 40]) {
      s.priceUp = up;
      const ahead = s.priceAhead();
      expect([ahead.length, ahead[0]]).toEqual([25, BASE + up]);
      for (let i = 1; i < ahead.length; i++) expect(ahead[i]).toBeLessThanOrEqual(ahead[i - 1]);
      const at = fitsIn(ahead, Config.PRICE_CT.wind);
      if (at >= 0) expect(at).toBe(s.priceWait(Config.PRICE_CT.wind));
      else expect(s.priceWait(Config.PRICE_CT.wind)).toBe(24);
    }
  });

  it("shutting down an old plant adds 5 and is refused without room, paying nothing", () => {
    const s = game();
    const old = [...s.nodes.values()].find((n) => n.kind === K.COAL)!;
    expect(s.shutdownCoal(old.id)).toBe(true);
    expect(s.price()).toBe(BASE + Config.PRICE_SHUTDOWN);
    const f = game();
    full(f);
    const before = { ...f.inventory };
    const plant = [...f.nodes.values()].find((n) => n.kind === K.COAL)!;
    expect(f.shutdownBlocked()).toContain("Strompreis am Limit");
    expect(f.shutdownCoal(plant.id)).toBe(false);
    expect([f.inventory, f.nodes.has(plant.id), f.price()]).toEqual([before, true, MAX]);
  });

  it("survives saving, and an old save without it starts at the base price", () => {
    const s = game();
    put(s, K.WIND);
    expect(Save.fromJson(Save.toJson(s))!.price()).toBe(BASE + Config.PRICE_CT.wind);
    const old = JSON.parse(Save.toJson(s));
    delete old.sim.props.priceUp;
    // ...and from before demolishing gave ct back
    for (const [, n] of old.sim.props.nodes.dict) delete n.props.paidCt;
    old.sim.props.priceLog = [0, 10]; // a save from before the hourly fall
    expect(Save.fromJson(JSON.stringify(old))!.price()).toBe(BASE);
  });

  it("classic rules know no price", () => {
    const s = game("de", true);
    s.inventory.wind = 9;
    for (let i = 0; i < 6; i++) expect(put(s, K.WIND).ok).toBe(true);
    expect(s.price()).toBe(BASE);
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
