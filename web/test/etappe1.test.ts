// Roadmap Etappe 1 (Henrik, 2026-12-16: "Etappe 1 bauen"): four small changes
// that make each decision easier to see and feel.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Game } from "../src/game/game";
import { MapView } from "../src/map/map_view";
import { FakeStorage, seeded } from "./fakes";
import { Sim } from "../src/sim/sim";
import { K } from "./gd_helpers";

afterAll(() => Geo.setCountry("de"));

function sim(country = "de", seed = 5): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed, country);
  return s;
}
const oldCoal = (s: Sim) => [...s.nodes.values()].filter((n) => n.kind === K.COAL && !n.built);
const newGame = () => new Game(new MapView(), { storage: new FakeStorage(), channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });

describe("6 · coal phase-out you can see", () => {
  it("an old coal plant that hardly ran gets an evening hint; a busy one does not", () => {
    const s = sim();
    const [idle, busy] = oldCoal(s);
    idle.dayProduced = 0.1 * Config.RATED[K.COAL] * 24; // 10 % of its power
    busy.dayProduced = 0.8 * Config.RATED[K.COAL] * 24;
    const before = s.events.length;
    s._endOfDay(2); // a full day (day 1 counts only the hours played, harder_start.test.ts)
    expect(idle.lastDayShare).toBeCloseTo(0.1, 5);
    expect(busy.lastDayShare).toBeCloseTo(0.8, 5);
    expect(idle.dayProduced).toBe(0); // counts again from midnight
    const hints = s.events.slice(before).filter((e) => e.text.includes("lief heute nur"));
    expect(hints).toHaveLength(1);
    expect(hints[0].text).toContain(idle.name);
    expect(hints[0].text).toContain("10 %");
  });

  it("the Godot rules (golden traces) get no hint", () => {
    const s = sim();
    s.classicRules = true;
    oldCoal(s)[0].dayProduced = 0;
    const before = s.events.length;
    s._endOfDay(1);
    expect(s.events.slice(before).some((e) => e.text.includes("lief heute nur"))).toBe(false);
  });

  it("a self-built coal plant gets no hint (no Strukturhilfe for it)", () => {
    const s = sim();
    for (const n of oldCoal(s)) {
      n.built = true;
      n.dayProduced = 0;
    }
    const before = s.events.length;
    s._endOfDay(1);
    expect(s.events.slice(before).some((e) => e.text.includes("lief heute nur"))).toBe(false);
  });

  it("the info card has an Abschalten button: it asks first, yes shuts down and pays", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    const coal = oldCoal(s)[0];
    coal.lastDayShare = 0.12;
    coal.lastDayPeak = 6.8;
    const lines = s.inventory.line_small ?? 0;
    g.pointerDown(coal.pos, 0);
    g.pointerUp(coal.pos, 0);
    expect(g.info.action?.label).toBe("Abschalten");
    expect(g.info.body).toContain("Gestern lief es zu 12 %");
    expect(g.info.body).toContain("Am meisten: 6.8 GW"); // play-test 6: the peak, not "Wird kaum gebraucht"
    g.infoAction();
    expect(g.overlay.kind).toBe("confirm");
    expect(s.nodes.has(coal.id)).toBe(true); // nothing happens before the yes
    g.confirm(true);
    expect(s.nodes.has(coal.id)).toBe(false);
    expect(s.coalShutdowns).toBe(1);
    expect(s.inventory.line_small ?? 0).toBeGreaterThanOrEqual(lines + Config.COAL_SHUTDOWN_REWARD_NEW.line_small);
  });

  it("No on the question keeps the plant", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    const coal = oldCoal(s)[0];
    g.pointerDown(coal.pos, 0);
    g.pointerUp(coal.pos, 0);
    g.infoAction();
    g.confirm(false);
    expect(s.nodes.has(coal.id)).toBe(true);
    expect(s.coalShutdowns).toBe(0);
  });
});

describe("2 · evening cards with a catch (deals)", () => {
  /** Runs a day to its evening (new rules) and returns the sim. */
  function evening(seed: number): Sim {
    const s = sim("de", seed);
    s._endOfDay(1);
    expect(s.state).toBe("upgrade");
    return s;
  }

  it("every evening offers at least one deal, and its price is on the card data", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = evening(seed);
      const deals = s.upgradeChoices.filter((u) => u.deal === true);
      expect(deals.length, `seed ${seed}`).toBeGreaterThanOrEqual(1);
      for (const d of deals) expect(d.catchText).toBeTruthy();
    }
  });

  it("a deal the stock cannot pay is never offered", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = sim("de", seed);
      s.inventory.wind = 0;
      s.inventory.line_small = 0;
      s._endOfDay(1);
      expect(s.upgradeChoices.some((u) => u.id === "deal_lease" || u.id === "deal_offshore"), `seed ${seed}`).toBe(false);
    }
  });

  it("choosing a deal gives, takes its price and cuts the CO₂ budget once", () => {
    const s = evening(3);
    const coal = Config.UPGRADES.find((u) => u.id === "deal_coal")!;
    s.upgradeChoices = [coal];
    const budget = s.co2Budget;
    const coalTokens = s.inventory.coal ?? 0;
    s.chooseUpgrade(0, 0);
    expect(s.inventory.coal).toBe(coalTokens + 1);
    expect(s.co2Budget).toBeCloseTo(budget * 0.9, 6);
    expect(s.events[s.events.length - 1].text).toContain("Haken: CO₂-Budget −10 %");
    // A second pick on the gone card changes nothing.
    s.chooseUpgrade(0, 0);
    expect(s.co2Budget).toBeCloseTo(budget * 0.9, 6);
  });

  it("a deal with a token price takes exactly that price", () => {
    const s = evening(3);
    s.inventory.wind = 2;
    const lease = Config.UPGRADES.find((u) => u.id === "deal_lease")!;
    s.upgradeChoices = [lease];
    const battery = s.inventory.battery ?? 0;
    const supWind = s.supplyChoices[0].give.wind ?? 0;
    const supBattery = s.supplyChoices[0].give.battery ?? 0;
    s.chooseUpgrade(0, 0);
    expect(s.inventory.wind).toBe(2 + supWind - 1);
    expect(s.inventory.battery).toBe(battery + supBattery + 3);
  });

  it("the Godot rules never offer a deal (golden traces)", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = sim("de", seed);
      s.classicRules = true;
      s._endOfDay(1);
      expect(s.upgradeChoices.some((u) => u.deal === true)).toBe(false);
    }
  });
});

describe("5 · 24-hour forecast", () => {
  it("covers 24 hours, matches the live weather and marks the Dunkelflaute", async () => {
    const { forecast } = await import("../src/ui/left_panel");
    const s = sim();
    const f = forecast(s);
    expect(f).toHaveLength(24);
    const h0 = Math.floor(s.hourTotal);
    expect(f[0].wind).toBeCloseTo(s.windAt(h0), 9);
    // The forecast is the weather: after the hours pass, it is what happens.
    for (const i of [3, 11, 20]) expect(f[i].sun).toBeCloseTo(s.sunAtHour(h0 + i + 0.5), 9);
    // Night hours have no sun.
    const night = f.filter((_, i) => { const h = (h0 + i) % 24; return h < 6 || h >= 18; });
    expect(night.every((x) => x.sun === 0)).toBe(true);
    // A day before the lull, its hours are marked.
    if (s.lullFrom >= 0) {
      s.hourTotal = s.lullFrom - 6;
      const g = forecast(s);
      expect(g.slice(0, 6).some((x) => x.lull)).toBe(false);
      expect(g.slice(6, 24).every((x) => x.lull)).toBe(true);
      expect(g[10].sun).toBeLessThanOrEqual(Config.LULL_SUN + 1e-9);
    }
  });

  it("sunAtHour agrees with sun() at the current hour", () => {
    const s = sim();
    for (const h of [7, 12.5, 15, 30.25]) {
      s.hourTotal = h;
      expect(s.sunAtHour(h)).toBeCloseTo(s.sun(), 12);
    }
  });
});

describe("10 · day review on the evening card", () => {
  it("the sim logs each hour of the day and hands the finished day over at midnight", () => {
    const s = sim();
    while (s.state === "running") {
      s.advance(Config.TICK_HOURS);
      for (const n of s.nodes.values()) n.pressure = 0;
    }
    const log = s.lastDayLog!;
    expect(log).not.toBeNull();
    // Day 1 starts at 7:00: nothing before, demand in every later hour.
    for (let h = 0; h < 7; h++) expect(log.demand[h], `hour ${h}`).toBe(0);
    for (let h = 7; h < 24; h++) expect(log.demand[h], `hour ${h}`).toBeGreaterThan(0);
    // The log adds up to the day's own counters.
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    expect(sum(log.demand) - sum(log.unserved)).toBeCloseTo(s.totalDelivered, 6);
    // The new day starts empty.
    expect(sum(s.dayLog.demand)).toBeLessThan(0.5);
  });

  const blank = () => {
    const z = () => new Array<number>(24).fill(0);
    return { demand: z(), green: z(), storage: z(), import: z(), nuclear: z(), gas: z(), coal: z(), unserved: z(), curtailed: z(), export: z() };
  };

  it("names the worst hour: lines full when power was wasted in the same hour", async () => {
    const { reviewDay } = await import("../src/game/day_review");
    const log = blank();
    log.demand[14] = 10;
    log.unserved[14] = 2;
    log.curtailed[14] = 3;
    const r = reviewDay(log);
    expect(r.kind).toBe("stuck");
    expect(r.hour).toBe(14);
    expect(r.text).toContain("Um 14 Uhr fehlten 2,0 GW");
  });

  it("a shortage at night asks for storage, gas or import; by day for more plants", async () => {
    const { reviewDay } = await import("../src/game/day_review");
    const night = blank();
    night.demand[21] = 8;
    night.unserved[21] = 1.5;
    expect(reviewDay(night).kind).toBe("short_night");
    const day = blank();
    day.demand[11] = 8;
    day.unserved[11] = 1.5;
    expect(reviewDay(day).kind).toBe("short_day");
  });

  it("no shortage: wasted green power, then a coal-heavy day, then praise", async () => {
    const { reviewDay } = await import("../src/game/day_review");
    const waste = blank();
    waste.demand[12] = 8;
    waste.green[12] = 8;
    waste.curtailed[12] = 20;
    const w = reviewDay(waste);
    expect(w.kind).toBe("wasted");
    expect(w.hour).toBe(12);
    const coal = blank();
    coal.demand[10] = 8;
    coal.coal[10] = 6;
    coal.green[10] = 2;
    expect(reviewDay(coal).kind).toBe("coal");
    const good = blank();
    good.demand[10] = 8;
    good.green[10] = 8;
    expect(reviewDay(good)).toMatchObject({ kind: "good", hour: -1 });
  });

  it("a save made after an evening loads with its review; an older save without the fields loads too", async () => {
    const { toJson, fromJson } = await import("../src/sim/save");
    const s = sim();
    while (s.state === "running") {
      s.advance(Config.TICK_HOURS);
      for (const n of s.nodes.values()) n.pressure = 0;
    }
    expect(s.lastDayLog).not.toBeNull();
    const back = fromJson(toJson(s));
    expect(back, "save with a day log").not.toBeNull();
    expect(back!.lastDayLog!.demand[12]).toBeCloseTo(s.lastDayLog!.demand[12], 9);
    // A save from the build before: no dayLog, no lastDayLog, no coal fields.
    const old = JSON.parse(toJson(sim()));
    expect(old.sim.props.dayLog).toBeTruthy(); // the path below really is the field
    delete old.sim.props.dayLog;
    delete old.sim.props.lastDayLog;
    const loaded = fromJson(JSON.stringify(old));
    expect(loaded, "save without the new fields").not.toBeNull();
    expect(loaded!.lastDayLog).toBeNull();
    expect(loaded!.dayLog.demand).toHaveLength(24);
  });
});
