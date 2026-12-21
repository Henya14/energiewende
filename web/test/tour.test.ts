// The guided first game (2026-12-21): once, in the first game in Germany.
import { describe, expect, it } from "vitest";
import { Game } from "../src/game/game";
import { HIGHSCORE_KEY } from "../src/game/highscores";
import { SAVE_KEY, SETTINGS_KEY } from "../src/game/storage";
import { TOUR_KEY, TOUR_STEPS, placeCard } from "../src/game/tour";
import { MapView } from "../src/map/map_view";
import * as Config from "../src/sim/config";
import { FakeStorage, seeded } from "./fakes";

function page(storage: FakeStorage | null): Game {
  const g = new Game(new MapView(), { storage, channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });
  g.briefingOn = true;
  return g;
}
/** A new game: its country card always comes first. Returns what follows it. */
const start = (g: Game, c = "de"): string => {
  g.startGame(Config.Mode.TOKENS, 5, c);
  expect(g.overlay.kind).toBe("briefing");
  g.escape();
  return g.overlay.kind;
};

describe("the tour of the first game", () => {
  it("walks through every step while the game stands still, then the map is free and paused", () => {
    const st = new FakeStorage();
    st.setItem(SETTINGS_KEY, "{}"); // picked a style: still the first game
    const g = page(st);
    expect(start(g)).toBe("tour");
    const hour = g.sim!.hourTotal;
    for (let i = 1; i < TOUR_STEPS.length; i++) {
      g.tick(1);
      g.tourStep(i);
      expect(g.overlay).toEqual({ kind: "tour", step: i });
    }
    g.tourStep(TOUR_STEPS.length); // no such step
    expect(g.overlay).toEqual({ kind: "tour", step: TOUR_STEPS.length - 1 });
    g.endTour();
    expect([g.overlay.kind, g.speed, g.sim!.hourTotal]).toEqual(["none", 0, hour]);
    expect(st.getItem(TOUR_KEY)).toBe("done");
    expect(start(g)).toBe("none"); // the second game: only the country card
    expect(start(page(st))).toBe("none");
  });
  it("Esc skips it for good", () => {
    const st = new FakeStorage();
    const g = page(st);
    start(g);
    g.key("Escape");
    expect(g.overlay.kind).toBe("none");
    expect(start(page(st))).toBe("none");
  });
  it("does not come for players who played before, or in another country", () => {
    for (const key of [SAVE_KEY, HIGHSCORE_KEY]) {
      const st = new FakeStorage();
      st.setItem(key, "[]");
      expect(start(page(st)), key).toBe("none");
    }
    expect(start(page(new FakeStorage()), "at")).toBe("none");
  });
  it("closed in the middle: the saved game and a new one both bring it back", () => {
    const st = new FakeStorage();
    const g = page(st);
    start(g);
    g.saveNow();
    const again = page(st);
    expect(again.continueGame()).toBe(true);
    expect(again.overlay).toEqual({ kind: "tour", step: 0 });
    expect(start(page(st))).toBe("tour");
  });
  it("without storage, or when writing fails: once per page, and nothing breaks", () => {
    const full = new FakeStorage();
    full.setItem = () => { throw new Error("quota"); };
    for (const st of [null, full]) {
      const g = page(st);
      expect(start(g)).toBe("tour");
      g.endTour();
      expect(start(g)).toBe("none");
    }
  });
  it("begins with a welcome that lights nothing up; the seven steps after it all do", () => {
    expect(TOUR_STEPS.map((s) => s.target === "")).toEqual([true, ...Array(7).fill(false)]);
    expect(TOUR_STEPS[0].text).toContain("7");
  });
  it("the day step warns of the dark lull and its day", () => {
    const warn = TOUR_STEPS.find((s) => s.id === "day")!.warn;
    expect(warn).toContain(`Tag ${Config.LULL_DAY}`);
    expect(warn).toContain("Dunkelflaute");
  });
  it("comes at once when the country card is switched off", () => {
    const g = page(new FakeStorage());
    g.setBriefingHidden("de", true);
    g.startGame(Config.Mode.TOKENS, 5, "de");
    expect(g.overlay).toEqual({ kind: "tour", step: 0 });
  });
  it("started from the first card's own button, it does not come a second time", () => {
    const g = page(new FakeStorage());
    g.startGame(Config.Mode.TOKENS, 5, "de");
    g.startTour(1);
    g.endTour();
    g.showOverlay({ kind: "briefing", topic: "country", back: "game" });
    g.escape();
    expect(g.overlay.kind).toBe("none");
  });
  it("another country started from the open card forgets the waiting tour", () => {
    const g = page(new FakeStorage());
    g.startGame(Config.Mode.TOKENS, 5, "de");
    expect(start(g, "pl")).toBe("none");
  });
  it("opens again from the '?' card", () => {
    const g = page(new FakeStorage());
    start(g, "pl");
    g.startTour(1); // straight to the first step, the player asked for it
    expect(g.overlay).toEqual({ kind: "tour", step: 1 });
    g.endTour();
    expect(g.overlay.kind).toBe("none");
  });
});

describe("the card next to the lit part", () => {
  const card = { w: 330, h: 170 };
  const inside = (p: { x: number; y: number }, v: { w: number; h: number }): boolean => p.x >= 0 && p.y >= 0 && p.x + card.w <= v.w && p.y + card.h <= v.h;
  it("stays on the screen and off the lit part where there is room", () => {
    const wide = { w: 1280, h: 800 };
    for (const lit of [{ x: 12, y: 340, w: 230, h: 350 }, { x: 260, y: 10, w: 175, h: 95 }, { x: 990, y: 500, w: 280, h: 290 }, { x: 260, y: 110, w: 720, h: 70 }]) {
      const p = placeCard(lit, card, wide);
      expect(inside(p, wide)).toBe(true);
      const apart = p.x >= lit.x + lit.w || p.x + card.w <= lit.x || p.y >= lit.y + lit.h || p.y + card.h <= lit.y;
      expect(apart, JSON.stringify(lit)).toBe(true);
    }
    const phone = { w: 375, h: 812 };
    expect(inside(placeCard({ x: 2, y: 205, w: 371, h: 540 }, card, phone), phone)).toBe(true);
    const low = { w: 812, h: 375 };
    expect(inside(placeCard({ x: 70, y: 2, w: 490, h: 370 }, card, low), low)).toBe(true);
  });
});
