// Roadmap r7, "Herausforderung des Tages": one country and seed per date, an
// own leaderboard per date in localStorage, a share text on the end screen.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { COUNTRIES } from "../src/sim/countries";
import {
  DAILY_DATES,
  DAILY_KEY,
  DAILY_PER_DATE,
  copyText,
  dailyChallenge,
  dayNumber,
  loadAllDaily,
  loadDaily,
  localDateKey,
  recordDaily,
  shareText,
  type DailyEntry,
} from "../src/game/daily";
import { HIGHSCORE_KEY } from "../src/game/highscores";
import { Game } from "../src/game/game";
import { SAVE_KEY, loadGame } from "../src/game/storage";
import { MapView } from "../src/map/map_view";
import { toJson } from "../src/sim/save";
import { Sim } from "../src/sim/sim";
import { FakeStorage, seeded } from "./fakes";

afterAll(() => Geo.setCountry("de"));

/** "YYYY-MM-DD" of day `n` after 2026-12-01. */
function date(n: number): string {
  const d = new Date(Date.UTC(2026, 11, 1 + n));
  return d.toISOString().slice(0, 10);
}

let ids = 0;
function entry(over: Partial<DailyEntry> = {}): DailyEntry {
  ids += 1;
  return { id: `e${ids}`, date: "2026-12-16", score: 50, at: 1000 + ids, won: true, day: 7, country: "dk", ...over };
}

const newGame = (storage = new FakeStorage()) =>
  new Game(new MapView(), { storage, channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7), now: () => 5000 });

describe("r7 · date -> country and seed", () => {
  it("the same date gives the same country and seed, every time", () => {
    expect(dailyChallenge("2026-12-16")).toEqual(dailyChallenge("2026-12-16"));
    const c = dailyChallenge("2026-12-16")!;
    expect(COUNTRIES.some((k) => k.id === c.country)).toBe(true);
    expect(c.seed).toBeGreaterThanOrEqual(1);
    expect(c.seed).toBeLessThan(2147483647);
  });

  it("different dates differ: other seed, and no country twice in a row", () => {
    const seeds = new Set<number>();
    let last = "";
    for (let i = 0; i < 120; i++) {
      const c = dailyChallenge(date(i))!;
      seeds.add(c.seed);
      expect(c.country).not.toBe(last);
      last = c.country;
    }
    expect(seeds.size).toBe(120);
  });

  it("every country comes once in each round of n days", () => {
    const n = COUNTRIES.length - 1; // without Spain, the locked finale
    const start = dayNumber("2026-12-01")!;
    const first = n * Math.ceil(start / n) - start; // first day of a round
    const round = Array.from({ length: n }, (_, i) => dailyChallenge(date(first + i))!.country);
    expect(new Set(round).size).toBe(n);
    expect(round).not.toContain("es");
  });

  it("a string that is no date starts nothing", () => {
    for (const bad of ["", "heute", "2026-02-31", "2026-13-01", "2026-1-5", " 2026-12-16"]) expect(dailyChallenge(bad)).toBeNull();
  });

  it("the UI's date key is the local calendar day", () => {
    expect(localDateKey(new Date(2026, 11, 16, 23, 59))).toBe("2026-12-16");
    expect(localDateKey(new Date(2027, 0, 2, 0, 1))).toBe("2027-01-02");
  });
});

describe("r7 · leaderboard per date", () => {
  it("keeps the best per date, apart from other dates, best first", () => {
    const st = new FakeStorage();
    for (const score of [40, 90, 10, 70, 60, 80, 20]) recordDaily(st, entry({ score }));
    recordDaily(st, entry({ date: "2026-12-15", score: 99 }));
    expect(loadDaily(st, "2026-12-16").map((e) => e.score)).toEqual([90, 80, 70, 60, 40]);
    expect(loadDaily(st, "2026-12-16")).toHaveLength(DAILY_PER_DATE);
    expect(loadDaily(st, "2026-12-15").map((e) => e.score)).toEqual([99]);
    // Not mixed into the normal highscores.
    expect(st.getItem(HIGHSCORE_KEY)).toBeNull();
  });

  it("a worse game than the best five writes nothing and gets rank 0", () => {
    const st = new FakeStorage();
    for (let i = 0; i < DAILY_PER_DATE; i++) recordDaily(st, entry({ score: 80 }));
    const writes = st.writes;
    const r = recordDaily(st, entry({ score: 5 }));
    expect(r).toMatchObject({ rank: 0, saved: true });
    expect(st.writes).toBe(writes);
  });

  it("keeps only the newest dates", () => {
    const st = new FakeStorage();
    for (let i = 0; i < DAILY_DATES + 3; i++) recordDaily(st, entry({ date: date(i) }));
    const dates = [...new Set(loadAllDaily(st).map((e) => e.date))].sort();
    expect(dates).toHaveLength(DAILY_DATES);
    expect(dates[0]).toBe(date(3));
    expect(dates[dates.length - 1]).toBe(date(DAILY_DATES + 2));
    // A game of a date too old to keep is not written at all.
    const writes = st.writes;
    expect(recordDaily(st, entry({ date: date(0), score: 100 })).rank).toBe(0);
    expect(st.writes).toBe(writes);
  });

  it("setItem throwing leaves the old list and says so", () => {
    const st = new FakeStorage();
    recordDaily(st, entry({ score: 30 }));
    const old = st.getItem(DAILY_KEY);
    st.failing = true;
    const r = recordDaily(st, entry({ score: 90 }));
    expect(r.saved).toBe(false);
    expect(r.rank).toBe(0);
    expect(r.list.map((e) => e.score)).toEqual([30]);
    expect(st.getItem(DAILY_KEY)).toBe(old);
  });

  it("the same game recorded twice counts once", () => {
    const st = new FakeStorage();
    const e = entry({ score: 60 });
    const a = recordDaily(st, e);
    const writes = st.writes;
    const b = recordDaily(st, { ...e });
    expect(a.rank).toBe(1);
    expect(b).toMatchObject({ rank: 1, saved: true });
    expect(st.writes).toBe(writes);
    expect(loadAllDaily(st)).toHaveLength(1);
  });

  it("garbage in storage is ignored, valid entries are kept", () => {
    const st = new FakeStorage();
    for (const junk of ["{kaputt", "null", "42", JSON.stringify({ a: 1 })]) {
      st.setItem(DAILY_KEY, junk);
      expect(loadAllDaily(st)).toEqual([]);
      expect(recordDaily(st, entry({ score: 10 })).rank).toBe(1);
    }
    const good = entry({ score: 70 });
    st.setItem(
      DAILY_KEY,
      JSON.stringify([null, "x", { ...entry(), score: 101 }, { ...entry(), date: "2026-02-31" }, { ...entry(), day: 0 }, { ...entry(), country: "DEU" }, good, { ...good, score: 5 }]),
    );
    expect(loadAllDaily(st)).toEqual([good]);
  });
});

describe("r7 · share text", () => {
  it("date, country, points and ten squares", () => {
    expect(shareText({ date: "2026-12-16", score: 72, won: true, day: 7 }, "Dänemark")).toBe(
      "Energiewende · Herausforderung des Tages 16.12.2026\nDänemark · 72 von 100 Punkten · Woche geschafft\n🟩🟩🟩🟩🟩🟩🟩⬜⬜⬜ ✅",
    );
    expect(shareText({ date: "2026-12-16", score: 4, won: false, day: 3 }, "Polen")).toBe(
      "Energiewende · Herausforderung des Tages 16.12.2026\nPolen · 4 von 100 Punkten · bis Tag 3\n⬜⬜⬜⬜⬜⬜⬜⬜⬜⬜ ❌",
    );
  });

  it("copying: true through the clipboard, false when it is missing or refuses", async () => {
    let got = "";
    expect(await copyText("hallo", { writeText: async (t) => void (got = t) })).toBe(true);
    expect(got).toBe("hallo");
    expect(await copyText("hallo", undefined)).toBe(false);
    expect(await copyText("hallo", { writeText: () => Promise.reject(new Error("nein")) })).toBe(false);
  });
});

describe("r7 · the game", () => {
  it("startDaily plays the date's country and seed, keeps the last country pick, and says what it is", () => {
    const st = new FakeStorage();
    const g = newGame(st);
    const before = g.settings.country;
    const ch = dailyChallenge("2026-12-16")!;
    g.startDaily("2026-12-16");
    const s = g.sim!;
    expect(s.country).toBe(ch.country);
    expect(s.dailyDate).toBe("2026-12-16");
    expect(g.settings.country).toBe(before);
    expect(g.toasts.some((t) => t.text.includes("Herausforderung des Tages 16.12.2026"))).toBe(true);
    // Same map as any other start with that seed: the challenge changes no rule.
    const plain = new Sim();
    plain.start(Config.Mode.TOKENS, ch.seed, ch.country);
    plain.dailyDate = "2026-12-16";
    expect(toJson(plain)).toBe(toJson(s));
    // A bad date starts nothing.
    g.startDaily("morgen");
    expect(g.sim).toBe(s);
  });

  it("the daily mark survives saving and loading", () => {
    const st = new FakeStorage();
    const g = newGame(st);
    g.startDaily("2026-12-16");
    g.tick(0.016);
    expect(loadGame(st)!.dailyDate).toBe("2026-12-16");
    expect(st.getItem(SAVE_KEY)).not.toBeNull();
  });

  it("the end goes into the daily list once (end shown twice), not into the highscores, with a share text", () => {
    const st = new FakeStorage();
    const g = newGame(st);
    g.startDaily("2026-12-16");
    const s = g.sim!;
    s.state = "lost";
    s.endReason = "Blackout";
    g.tick(0.016);
    expect(g.overlay.kind).toBe("end");
    const o = g.overlay as Extract<typeof g.overlay, { kind: "end" }>;
    expect(o.daily).toMatchObject({ date: "2026-12-16", rank: 1, saved: true });
    expect(o.daily!.share).toContain("16.12.2026");
    expect(o.record.list).toEqual([]);
    // The end card comes back (feedback and back): still one entry.
    g.showOverlay({ kind: "feedback", back: "end" });
    g.escape();
    expect(g.overlay.kind).toBe("end");
    expect(loadAllDaily(st)).toHaveLength(1);
    expect(g.dailyBest("2026-12-16")).toHaveLength(1);
    expect(st.getItem(HIGHSCORE_KEY)).toBeNull();
  });

  it("a normal game still goes into the highscores, not into the daily list", () => {
    const st = new FakeStorage();
    const g = newGame(st);
    g.startGame(Config.Mode.TOKENS, 5, "de");
    g.sim!.state = "lost";
    g.tick(0.016);
    const o = g.overlay as Extract<typeof g.overlay, { kind: "end" }>;
    expect(o.daily).toBeUndefined();
    expect(st.getItem(DAILY_KEY)).toBeNull();
    expect(st.getItem(HIGHSCORE_KEY)).not.toBeNull();
  });

  it("a refused write at the end says not saved and keeps the old daily list", () => {
    const st = new FakeStorage();
    recordDaily(st, entry({ score: 1 }));
    const old = st.getItem(DAILY_KEY);
    const g = newGame(st);
    g.startDaily("2026-12-16");
    st.failing = true;
    g.sim!.state = "lost";
    g.tick(0.016);
    const o = g.overlay as Extract<typeof g.overlay, { kind: "end" }>;
    expect(o.daily).toMatchObject({ saved: false, rank: 0 });
    expect(o.record.saved).toBe(false);
    expect(st.getItem(DAILY_KEY)).toBe(old);
  });
});
