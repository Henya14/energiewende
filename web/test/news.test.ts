// "Was ist neu" (news.ts): once after an update, only for players who played
// before; the write that marks it seen may fail without harm.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Game } from "../src/game/game";
import { HIGHSCORE_KEY } from "../src/game/highscores";
import { NEWS, NEWS_KEY, markNewsSeen, unseenNews } from "../src/game/news";
import { SETTINGS_KEY } from "../src/game/storage";
import { MapView } from "../src/map/map_view";
import { FakeStorage, seeded } from "./fakes";

function game(storage: FakeStorage | null): Game {
  return new Game(new MapView(), { storage, channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });
}

describe("what's new", () => {
  it("a first visit shows no card, and the second visit none either (the e2e found this)", () => {
    const st = new FakeStorage();
    const g = game(st);
    expect(g.overlay.kind).toBe("start");
    expect(st.getItem(NEWS_KEY)).toBe(NEWS[0].id);
    st.setItem(SETTINGS_KEY, "{}"); // played in between
    expect(game(st).overlay.kind).toBe("start");
  });

  it("a player who played before sees the newest entry once", () => {
    const st = new FakeStorage();
    st.setItem(SETTINGS_KEY, JSON.stringify({ sound: true }));
    const g = game(st);
    expect(g.overlay).toMatchObject({ kind: "news", back: "start", entries: [NEWS[0]] });
    expect(st.getItem(NEWS_KEY)).toBe(NEWS[0].id);
    g.escape();
    expect(g.overlay.kind).toBe("start");
    expect(game(st).overlay.kind).toBe("start");
  });

  it("only entries newer than the one seen come", () => {
    const st = new FakeStorage();
    st.setItem(HIGHSCORE_KEY, "[]");
    st.setItem(NEWS_KEY, NEWS[0].id);
    expect(unseenNews(st)).toEqual([]);
    st.setItem(NEWS_KEY, "2000-01-01");
    expect(unseenNews(st).map((e) => e.id)).toEqual(NEWS.map((e) => e.id));
  });

  it("a failing write leaves nothing stored and the card comes again next time", () => {
    const st = new FakeStorage();
    st.setItem(SETTINGS_KEY, "{}");
    const set = st.setItem.bind(st);
    st.setItem = (k: string, v: string) => {
      if (k === NEWS_KEY) throw new Error("quota");
      set(k, v);
    };
    expect(() => markNewsSeen(st)).not.toThrow();
    expect(st.getItem(NEWS_KEY)).toBeNull();
    expect(game(st).overlay.kind).toBe("news");
    expect(game(st).overlay.kind).toBe("news");
  });

  it("without storage there is no card; from the menu it opens and goes back to the menu", () => {
    expect(game(null).overlay.kind).toBe("start");
    const g = game(new FakeStorage());
    g.startGame(Config.Mode.TOKENS, 5);
    g.openMenu();
    g.showOverlay({ kind: "news", back: "menu", entries: NEWS.slice(0, 1) });
    expect(g.overlay.kind).toBe("news");
    g.escape();
    expect(g.overlay.kind).toBe("menu");
  });

  it("ids sort by date, newest first", () => {
    for (let i = 1; i < NEWS.length; i++) expect(NEWS[i - 1].id > NEWS[i].id).toBe(true);
    // A letter after the date marks a second update on the same day ("2026-12-16b").
    for (const e of NEWS) expect(e.id).toMatch(/^\d{4}-\d{2}-\d{2}[a-z]?$/);
  });
});
