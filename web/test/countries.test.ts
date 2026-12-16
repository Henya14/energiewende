// Countries: the framework (active map), saves and highscores per country.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";
import { fromJson, toJson } from "../src/sim/save";
import { HIGHSCORE_KEY, MAX_ENTRIES, loadAllHighscores, loadHighscores, recordHighscore, type HighscoreEntry } from "../src/game/highscores";
import { FakeStorage } from "./fakes";

function entry(id: string, points: number, country: string, at = 1000, mode: number = Config.Mode.TOKENS): HighscoreEntry {
  return { id, score: points, at, mode, won: true, day: 7, country };
}

describe("active country", () => {
  it("an unknown id changes nothing", () => {
    Geo.setCountry("de");
    expect(Geo.setCountry("xx")).toBe(false);
    expect(Geo.countryId()).toBe("de");
  });

  it("withCountry restores the country also when the work throws", () => {
    Geo.setCountry("de");
    expect(() => Geo.withCountry("de", () => { throw new Error("boom"); })).toThrow("boom");
    expect(Geo.countryId()).toBe("de");
    expect(Geo.withCountry("xx", () => 1)).toBe(null);
  });

  it("a new game records the country it plays", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3, "de");
    expect(s.country).toBe("de");
    const u = new Sim();
    u.start(Config.Mode.TOKENS, 3, "xx"); // unknown: plays the active one
    expect(u.country).toBe(Geo.countryId());
  });
});

describe("saves with a country", () => {
  it("round trip keeps the country", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3, "de");
    expect(fromJson(toJson(s))!.country).toBe("de");
  });

  it("a save of an unknown country is ignored, not half-loaded", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3, "de");
    const text = toJson(s);
    expect(text).toContain('"country":"de"');
    expect(fromJson(text.replace('"country":"de"', '"country":"xx"'))).toBe(null);
    expect(Geo.countryId()).toBe("de");
  });

  it("an old save without the field is Germany", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3, "de");
    const old = toJson(s).replace('"country":"de",', "").replace(',"country":"de"', "");
    expect(old).not.toContain('"country"');
    expect(fromJson(old)!.country).toBe("de");
  });
});

describe("highscores per country", () => {
  it("an old entry without a country counts for Germany", () => {
    const st = new FakeStorage();
    const legacy = { id: "old", score: 70, at: 5, mode: Config.Mode.TOKENS, won: true, day: 7 };
    st.setItem(HIGHSCORE_KEY, JSON.stringify([legacy]));
    expect(loadHighscores(st, "de").map((e) => e.id)).toEqual(["old"]);
    expect(loadHighscores(st, "at")).toEqual([]);
  });

  it("keeps ten per country and leaves other countries alone", () => {
    const st = new FakeStorage();
    for (let i = 0; i < MAX_ENTRIES; i++) recordHighscore(st, entry(`de${i}`, 50 + i, "de"));
    for (let i = 0; i < 3; i++) recordHighscore(st, entry(`at${i}`, 20 + i, "at"));
    // A weak Austrian game still enters its own list.
    const r = recordHighscore(st, entry("atLow", 5, "at"));
    expect(r.rank).toBe(4);
    expect(loadHighscores(st, "at").length).toBe(4);
    // A German game below the German top ten writes nothing.
    const writes = st.writes;
    expect(recordHighscore(st, entry("deLow", 10, "de")).rank).toBe(0);
    expect(st.writes).toBe(writes);
    // A better German game pushes the worst German one out, Austria untouched.
    expect(recordHighscore(st, entry("deTop", 99, "de")).rank).toBe(1);
    expect(loadHighscores(st, "de").length).toBe(MAX_ENTRIES);
    expect(loadHighscores(st, "de").some((e) => e.id === "de0")).toBe(false);
    expect(loadHighscores(st, "at").map((e) => e.id)).toEqual(["at2", "at1", "at0", "atLow"]);
  });

  it("a refused write leaves every list as it was", () => {
    const st = new FakeStorage();
    recordHighscore(st, entry("a", 40, "at"));
    recordHighscore(st, entry("d", 60, "de"));
    const before = st.getItem(HIGHSCORE_KEY);
    st.failing = true;
    const r = recordHighscore(st, entry("x", 90, "at"));
    expect(r).toMatchObject({ rank: 0, saved: false });
    expect(st.getItem(HIGHSCORE_KEY)).toBe(before);
  });

  it("budget games (mode B) stay stored but are not shown", () => {
    const st = new FakeStorage();
    recordHighscore(st, entry("b", 95, "de", 1, Config.Mode.MONEY));
    recordHighscore(st, entry("a", 50, "de"));
    expect(loadHighscores(st, "de").map((e) => e.id)).toEqual(["a"]);
    expect(loadAllHighscores(st).map((e) => e.id).sort()).toEqual(["a", "b"]);
  });

  it("the same game twice counts once", () => {
    const st = new FakeStorage();
    const e = entry("same", 70, "at");
    const [r1, r2] = [recordHighscore(st, e), recordHighscore(st, e)];
    expect(r1.rank).toBe(1);
    expect(r2.rank).toBe(1);
    expect(loadAllHighscores(st).length).toBe(1);
  });
});
