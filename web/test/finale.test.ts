// The campaign's jury ceremony (Henrik, 2026-12-17): it comes once, at the end
// of a won game when every country has a star, and stops on "Du bist doof"
// in every language.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import type { GameDeps, Overlay } from "../src/game/api";
import { CAMPAIGN_ORDER, FINALE_KEY, FINALE_RANK, campaignComplete, campaignState, rouletteDelays } from "../src/game/campaign";
import { Game } from "../src/game/game";
import { entryFor, recordHighscore } from "../src/game/highscores";
import type { Score } from "../src/game/score";
import { MapView } from "../src/map/map_view";
import { FakeStorage, seeded } from "./fakes";

function newGame(storage: FakeStorage, deps: Partial<GameDeps> = {}): Game {
  return new Game(new MapView(), { storage, channel: null, fetch: undefined, feedbackUrl: "", random: seeded(7), ...deps });
}

/** A won game with a high score in each of these countries. */
function wonIn(st: FakeStorage, countries: readonly string[]): void {
  countries.forEach((c, i) => recordHighscore(st, entryFor(`w-${c}`, { total: 100 } as Score, i + 1, Config.Mode.TOKENS, true, 7, c)));
}

/** Ends the running game as won or lost (as the sim would at day 7). */
function endGame(g: Game, state: "won" | "lost"): Overlay {
  g.sim!.state = state;
  (g as unknown as { _onStateChanged(): void })._onStateChanged();
  return g.overlay;
}

describe("the campaign finale", () => {
  it("is complete only when every country of the path has a star", () => {
    const st = new FakeStorage();
    wonIn(st, CAMPAIGN_ORDER.slice(0, -1));
    expect(campaignComplete(campaignState(st))).toBe(false);
    wonIn(st, CAMPAIGN_ORDER.slice(-1));
    expect(campaignComplete(campaignState(st))).toBe(true);
  });

  it("comes up once after the won game that completes the campaign, then the end card", () => {
    const st = new FakeStorage();
    wonIn(st, CAMPAIGN_ORDER.filter((c) => c !== "de"));
    const g = newGame(st);
    g.startGame(Config.Mode.TOKENS, 5, "de");
    // The score of this game must give Germany its star: record one high
    // enough by hand, as a real winning week would.
    wonIn(st, ["de"]);
    const o = endGame(g, "won");
    expect(o.kind).toBe("finale");
    expect(st.getItem(FINALE_KEY)).toBe("1"); // stored before it shows
    // Closing brings back this game's end card, rated and recorded once.
    const then = (o as Extract<Overlay, { kind: "finale" }>).then;
    expect(then).toMatchObject({ kind: "end", won: true });
    g.escape();
    expect(g.overlay).toBe(then);

    // The next won game: no ceremony again.
    g.startGame(Config.Mode.TOKENS, 5, "at");
    expect(endGame(g, "won").kind).toBe("end");
  });

  it("does not come for a lost game, a daily challenge or an incomplete campaign", () => {
    const full = new FakeStorage();
    wonIn(full, CAMPAIGN_ORDER);
    const g = newGame(full);
    g.startGame(Config.Mode.TOKENS, 5, "de");
    expect(endGame(g, "lost").kind).toBe("end");
    expect(full.getItem(FINALE_KEY)).toBe(null);

    const part = new FakeStorage();
    wonIn(part, CAMPAIGN_ORDER.slice(0, -1));
    const h = newGame(part);
    h.startGame(Config.Mode.TOKENS, 5, "de");
    expect(endGame(h, "won").kind).toBe("end");
    expect(part.getItem(FINALE_KEY)).toBe(null);

    const d = newGame(full);
    d.startDaily?.("2026-12-17");
    expect(d.sim?.dailyDate).toBe("2026-12-17");
    expect(endGame(d, "won").kind).toBe("end");
    expect(full.getItem(FINALE_KEY)).toBe(null);
  });

  it("shows anyway when the storage refuses the flag, and may come once more", () => {
    const st = new FakeStorage();
    wonIn(st, CAMPAIGN_ORDER);
    const g = newGame(st);
    g.startGame(Config.Mode.TOKENS, 5, "de");
    st.failing = true;
    expect(endGame(g, "won").kind).toBe("finale");
    expect(st.getItem(FINALE_KEY)).toBe(null);
    g.closeFinale();
    expect(g.overlay.kind).toBe("end");
  });

  it("the campaign box replays it over the start screen, and closing returns there", () => {
    const st = new FakeStorage();
    const g = newGame(st);
    const start = g.overlay;
    expect(start.kind).toBe("start");
    g.showFinale();
    expect(g.overlay).toEqual({ kind: "finale", then: start });
    g.showFinale(); // a double click opens no second ceremony
    expect(g.overlay).toEqual({ kind: "finale", then: start });
    g.closeFinale();
    expect(g.overlay).toBe(start);
    // A replay writes nothing.
    expect(st.getItem(FINALE_KEY)).toBe(null);
  });

  it("the roulette slows down and the rank is the same in every language", () => {
    const d = rouletteDelays();
    for (let i = 1; i < d.length; i++) expect(d[i]).toBeGreaterThanOrEqual(d[i - 1]);
    expect(d[d.length - 1]).toBeGreaterThan(4 * d[0]);
    expect(FINALE_RANK).toBe("Du bist doof");
  });
});
