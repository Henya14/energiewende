// Spain, the campaign's finale (Henrik, 2026-12-21): all twists in one week,
// locked until every other country has a star, never the daily challenge.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { countryById } from "../src/sim/countries";
import * as Geo from "../src/sim/geo";
import * as Rules from "../src/sim/rules";
import { Sim } from "../src/sim/sim";
import { countryBrief } from "../src/game/briefing";
import { CAMPAIGN_ORDER, FINALE_COUNTRY, STAR_THRESHOLDS, campaignFromBest, campaignState, countryLocked, finaleNeeds, lockTexts } from "../src/game/campaign";
import { dailyChallenge } from "../src/game/daily";
import { Game } from "../src/game/game";
import { entryFor, loadHighscores, recordHighscore } from "../src/game/highscores";
import type { Score } from "../src/game/score";
import { MapView } from "../src/map/map_view";
import { playHuman, type Persona } from "./bot_human";
import { FakeStorage, seeded } from "./fakes";

afterAll(() => Geo.setCountry("de"));

const OTHERS = CAMPAIGN_ORDER.filter((c) => c !== FINALE_COUNTRY);
const spain = (seed = 5): Sim => {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed, "es");
  return s;
};
const record = (st: FakeStorage, c: string, score: number, won = true, n = 0): void => {
  recordHighscore(st, entryFor(`${c}-${score}-${won}-${n}`, { total: score } as Score, n + 1, Config.Mode.TOKENS, won, won ? 7 : 5, c));
};
const newGame = (st: FakeStorage): Game => new Game(new MapView(), { storage: st, channel: null, fetch: undefined, feedbackUrl: "", random: seeded(7) });

describe("the lock", () => {
  it("opens only when every other country has a star, whatever the order", () => {
    const st = new FakeStorage();
    for (const c of [...OTHERS].reverse()) {
      expect(countryLocked(campaignState(st), "es"), c).toBe(true);
      record(st, c, STAR_THRESHOLDS[c][0]);
    }
    expect(countryLocked(campaignState(st), "es")).toBe(false);
    expect(campaignState(st).next).toBe("es");
  });

  it("a lost game or too few points open nothing, and no other country is ever locked", () => {
    const st = new FakeStorage();
    for (const c of OTHERS) record(st, c, 100, c !== "it");
    expect(finaleNeeds(campaignState(st))).toEqual(["it"]);
    record(st, "it", STAR_THRESHOLDS.it[0] - 1);
    expect(finaleNeeds(campaignState(st))).toEqual(["it"]);
    for (const c of OTHERS) expect(countryLocked(campaignFromBest({}), c), c).toBe(false);
  });

  it("names the missing countries and says that lost games do not count", () => {
    const t = lockTexts(campaignFromBest({ de: 90, pl: 90, fr: 90, gb: 90, dk: 90 }));
    expect(t.missing).toBe("Noch 2: Italien, Österreich");
    expect(t.rule).toContain("mindestens 1 Stern");
    expect(t.how).toContain("Verlorene Spiele zählen nicht");
  });

  it("holds for every way into a new game and leaves the running game alone", () => {
    const st = new FakeStorage();
    const g = newGame(st);
    g.startGame(Config.Mode.TOKENS, 5, "de");
    const running = g.sim;
    g.startGame(Config.Mode.TOKENS, 5, "es");
    expect(g.sim).toBe(running);
    expect(g.settings.country).toBe("de");
    expect(g.toasts.at(-1)!.text).toContain("Noch 7: Deutschland");
    const fresh = newGame(new FakeStorage());
    fresh.startGame(Config.Mode.TOKENS, 5, "es");
    expect(fresh.sim).toBeNull();
    expect(fresh.overlay.kind).toBe("start");
    for (const c of OTHERS) record(st, c, 100);
    g.startGame(Config.Mode.TOKENS, 5, "es");
    expect(g.sim!.country).toBe("es");
  });

  it("ten lost games with more points do not push out the won one (the star stays)", () => {
    const st = new FakeStorage();
    record(st, "de", 41);
    for (let i = 0; i < 12; i++) record(st, "de", 80, false, i);
    const list = loadHighscores(st, "de");
    expect(list).toHaveLength(10);
    expect(list.at(-1)).toMatchObject({ score: 41, won: true });
    expect(campaignState(st).countries[0].stars).toBe(1);
  });
});

it("is never the daily challenge", () => {
  for (let i = 0; i < 400; i++) {
    const d = new Date(Date.UTC(2026, 11, 1) + i * 86400000).toISOString().slice(0, 10);
    expect(dailyChallenge(d)!.country, d).not.toBe("es");
  }
});

describe("the week", () => {
  it("has its fixed days: maintenance 3 and 7, heat wave 4, the islands 6 and 7", () => {
    for (let seed = 1; seed <= 8; seed++) {
      const s = spain(seed);
      const off = Object.fromEntries([...s.nodes.values()].filter((n) => n.kind === Config.Kind.NUCLEAR).map((n) => [n.name, n.offDay]));
      expect(off).toEqual({ "Almaraz": 3, "Ascó": 7 });
      expect(s.ruleDays).toEqual([4]);
      const came = new Map<string, number>();
      while (s.day() <= Config.DAYS_TO_WIN && s.hourTotal < Config.DAYS_TO_WIN * 24 - 1) {
        if (s.nextSpawnAt <= s.hourTotal && s.spawnPool.length > 0) s._spawnNext();
        for (const n of s.nodes.values()) if (!came.has(n.name)) came.set(n.name, s.day());
        s.hourTotal += Config.TICK_HOURS;
      }
      expect([came.get("Palma"), came.get("Ibiza")], `seed ${seed}`).toEqual([6, 7]);
    }
  });

  it("combines the rules: pumped storage, sea cable, late dinner, heat; no tea time", () => {
    const s = spain();
    for (const r of ["pumped", "seacable", "nuclear", "heatwave", "latedinner"] as const) expect(Rules.hasRule(s, r), r).toBe(true);
    expect(Rules.hasRule(s, "teatime")).toBe(false);
    expect(Rules.demandFactor(s, Config.Kind.HOUSING, 21.5)).toBe(Rules.DINNER_FACTOR);
    expect(Rules.demandFactor(s, Config.Kind.HOUSING, 22)).toBe(1);
    expect(Rules.demandFactor(s, Config.Kind.INDUSTRY, 21.5)).toBe(1);
    const p = Geo.PLACES.find((x) => x.name === "Palma")!;
    const palma = s._addPlace(p);
    const barcelona = [...s.nodes.values()].find((n) => n.name === "Barcelona")!;
    s.inventory = { ...s.inventory, line_small: 5, line_big: 5 };
    expect(s.linePreview(barcelona.id, palma.id, Config.LineSize.SMALL).ok).toBe(false);
    expect(s.linePreview(barcelona.id, palma.id, Config.LineSize.BIG).ok).toBe(true);
    // Old coal stays what the phase-out badge counts, not the AKWs as in France.
    expect(Rules.nuclearPhaseOut(s)).toBe(false);
    expect(s.oldPlantsLeft()).toBe(2);
  });

  it("warns of each island on the two evenings before", () => {
    const s = spain();
    const says = (day: number): string => Rules.dayEvents(s, day, s.nodes.values()).map((e) => e.text).join(" | ");
    expect(says(3)).not.toContain("Palma");
    expect(says(4)).toContain("Übermorgen braucht Palma Strom");
    expect(says(5)).toContain("Morgen braucht Palma Strom");
    expect(says(5)).toContain("Übermorgen braucht Ibiza Strom");
    expect(says(6)).toContain("Morgen braucht Ibiza Strom");
  });

  it("the country card lists the days in order", () => {
    const days = countryBrief("es").watch.slice(0, -1).map((p) => Number(/^Tag (\d)/.exec(p.text)![1]));
    expect(days).toEqual([...days].sort());
    expect(new Set(days)).toEqual(new Set([3, 4, 5, 6, 7]));
    expect(countryBrief("es").watch.map((p) => p.text).join()).toContain("Tag 6 und 7: Palma und Ibiza");
    expect(countryById("es")!.places.filter((p) => p.fromDay !== undefined)).toHaveLength(2);
  });
});

it("is hard but fair: every one of these games is won by some way of playing, each way wins some", () => {
  const wins: Record<string, number> = { careful: 0, sven: 0 };
  for (let seed = 1; seed <= 6; seed++) {
    let any = false;
    for (let st = 0; st < 3; st++) for (const p of ["careful", "sven"] as Persona[]) {
      if (playHuman("es", seed, p, undefined, undefined, seed + st * 1000).state !== "won") continue;
      any = true;
      wins[p] += 1;
    }
    expect(any, `seed ${seed}`).toBe(true);
  }
  expect(wins.careful).toBeGreaterThan(3);
  expect(wins.sven).toBeGreaterThan(3);
}, 60000);
