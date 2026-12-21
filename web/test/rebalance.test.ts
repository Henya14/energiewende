// The campaign rebalance of 2026-12-21: a new town can always be connected, the
// per-country settings, and safe play without a third star.
import { afterAll, describe, expect, it } from "vitest";
import { CAMPAIGN_ORDER, countriesInOrder, starsFor } from "../src/game/campaign";
import { greenFull, score } from "../src/game/score";
import * as Config from "../src/sim/config";
import { COUNTRIES, countryById } from "../src/sim/countries";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";
import { playHuman } from "./bot_human";

afterAll(() => Geo.setCountry("de"));

function game(country: string, seed = 4): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed, country);
  return s;
}

describe("a new town brings its line", () => {
  /** The second new town, with this stock of lines (before 0.8 only every third brought one). */
  function second(lines: Partial<Record<string, number>>): Sim {
    const s = game("de");
    s._spawnNext();
    for (const key of Config.LINE_KEYS) s.inventory[key] = lines[key] ?? 0;
    s.events.length = 0;
    s._spawnNext();
    return s;
  }
  it("one small line with none left in stock, and says so", () => {
    const s = second({});
    expect(s.inventory.line_small).toBe(1);
    expect(s.events.some((e) => e.text.includes("+1 kleine Trasse zum Anschließen"))).toBe(true);
  });
  it("one small line too while others are left", () => {
    for (const key of Config.LINE_KEYS) {
      const s = second({ [key]: 1 });
      expect(Config.LINE_KEYS.reduce((n, k) => n + s.inventory[k], 0), key).toBe(2);
      expect(s.inventory.line_small, key).toBe(key === "line_small" ? 2 : 1);
    }
  });
});

it("a town moved off its taken spot stays on its side of the mountains", () => {
  for (const name of ["Nizza", "Grenoble"]) {
    const place = countryById("fr")!.places.find((p) => p.name === name)!;
    const s = game("fr");
    const base = Geo.project(place.lon, place.lat);
    // Storage on the spot itself and around it, as in the lost games.
    for (const [dx, dy] of [[0, 0], [-36, 0], [36, 0], [0, 36], [-30, 30], [-60, 0]]) s.place(Config.Kind.BATTERY, base.add(new Vec2(dx, dy)));
    const node = s._addPlace({ ...place, name: `${name} (taken)` });
    node.pos = base;
    const pos = s.spawnPos(place);
    expect(pos.equals(base), name).toBe(false);
    expect(Geo.pathBlockedBy([base, pos]), name).toBe("");
  }
});

it("Villach comes up near its place although the solar field next to it is full", () => {
  const at = countryById("at")!;
  const zone = at.zones.find((z) => z.name === "Oberkärnten")!;
  const place = at.places.find((p) => p.name === "Villach")!;
  const s = game("at");
  while (!s.spawnPool[0].name.includes("Villach")) s._spawnNext(); // Klagenfurt next door is there
  s.inventory.solar = Config.ZONE_SLOTS;
  const c = Geo.project(zone.lon, zone.lat);
  let built = 0;
  for (let x = 22; x >= -22 && built < Config.ZONE_SLOTS; x -= 4) for (let y = -22; y <= 22 && built < Config.ZONE_SLOTS; y += 4) {
    s.priceUp = 0;
    if (Math.hypot(x, y) < 23 && s.place(Config.Kind.SOLAR, c.add(new Vec2(x, y))).ok) built += 1;
  }
  expect(built).toBe(Config.ZONE_SLOTS);
  const home = Geo.project(place.lon, place.lat);
  const pos = s.spawnPos(place);
  expect(pos.distanceTo(home)).toBeLessThanOrEqual(Config.SPAWN_SHIFT_MAX + 6);
  expect(Geo.pathBlockedBy([home, pos])).toBe("");
});

it("Denmark's price falls faster by its own setting, elsewhere it does not", () => {
  const more = countryById("dk")!.balance!.priceFallMore!;
  const fall = (s: Sim): number => {
    const weather = Math.min(1, (s.windAt(s.hourTotal) + s.sunAtHour(s.hourTotal)) / (Config.WIND_MAX + 1));
    return s.priceFall() - Config.PRICE_FALL - Config.PRICE_FALL_WEATHER * weather;
  };
  expect(fall(game("dk"))).toBeCloseTo(more, 9);
  expect(fall(game("de"))).toBeCloseTo(0, 9);
});

it("full green points start at the country's own share, and the hint says it", () => {
  const s = game("pl");
  s.greenShare = () => greenFull(s);
  const green = score(s).parts[0];
  expect(green.hint).toContain("voll ab 70 %");
  s.state = "won";
  expect(score(s).parts[0].points).toBe(35);
  expect(greenFull({ country: "de" })).toBe(0.9);
});

it("safe play (old coal kept through the lull) wins, but never with three stars", () => {
  for (const c of ["de", "pl", "it", "at", "gb", "dk", "es"]) {
    let won = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = playHuman(c, seed, "careful");
      if (s.state !== "won") continue;
      won += 1;
      expect(starsFor(c, score(s).total), `${c} seed ${seed}`).toBeLessThan(3);
    }
    expect(won, c).toBeGreaterThanOrEqual(3);
  }
}, 60000);

it("newcomers win Germany, the first level, in most games", () => {
  let won = 0;
  for (let seed = 1; seed <= 20; seed++) if (playHuman("de", seed, "beginner").state === "won") won += 1;
  expect(won).toBeGreaterThanOrEqual(15); // measured: 89 % of 192 games
}, 60000);

describe("the countries on the start screen", () => {
  it("stand in campaign order with their number, and none is missing", () => {
    const list = countriesInOrder();
    expect(list.map((x) => x.country.id)).toEqual([...CAMPAIGN_ORDER]);
    expect(list.map((x) => x.no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(list.length).toBe(COUNTRIES.length);
  });
  it("sorting them leaves the daily challenge's own list alone", () => {
    const before = COUNTRIES.map((c) => c.id);
    countriesInOrder();
    expect(COUNTRIES.map((c) => c.id)).toEqual(before);
  });
});
