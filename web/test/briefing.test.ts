// Country card, dark-lull card and the notices over the map (2026-12-21).
import { afterAll, describe, expect, it } from "vitest";
import * as Brief from "../src/game/briefing";
import { Game } from "../src/game/game";
import { MapView } from "../src/map/map_view";
import * as Config from "../src/sim/config";
import { COUNTRIES } from "../src/sim/countries";
import * as Geo from "../src/sim/geo";
import type { Sim } from "../src/sim/sim";
import { TOUR_KEY } from "../src/game/tour";
import { FakeStorage, seeded } from "./fakes";

afterAll(() => Geo.setCountry("de"));

function newGame(storage: FakeStorage | null = new FakeStorage()): Game {
  const g = new Game(new MapView(), { storage, channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });
  g.briefingOn = true;
  // Not the first game: that one begins with the tour (tour.test.ts).
  storage?.setItem(TOUR_KEY, "done");
  return g;
}

/** A running game with the country card closed. */
function playing(storage: FakeStorage | null = new FakeStorage(), country = "de"): { g: Game; s: Sim } {
  const g = newGame(storage);
  g.startGame(Config.Mode.TOKENS, 5, country);
  if (g.overlay.kind !== "none") g.escape();
  return { g, s: g.sim! };
}

/** Lets the game run over `hour` with everybody supplied. */
function runOver(g: Game, hour: number): void {
  const s = g.sim!;
  s.hourTotal = hour - 0.05;
  g.selectSpeed(2);
  for (let i = 0; i < 40 && s.hourTotal < hour; i++) g.tick(0.05);
  expect(s.hourTotal).toBeGreaterThanOrEqual(hour);
}

describe("the country card", () => {
  it("comes before every new game, also the daily challenge, and leaves the game paused on the map", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5, "pl");
    expect(g.overlay).toEqual({ kind: "briefing", topic: "country", back: "game" });
    const before = g.sim!.hourTotal;
    g.tick(1);
    expect(g.sim!.hourTotal).toBe(before);
    g.escape();
    expect(g.overlay.kind).toBe("none");
    expect(g.speed).toBe(0);
    g.startDaily("2026-12-21");
    expect(g.overlay.kind).toBe("briefing");
  });
  it("'don't show again' counts for this country only and can be taken back", () => {
    const st = new FakeStorage();
    const g = newGame(st);
    g.setBriefingHidden("de", true);
    g.startGame(Config.Mode.TOKENS, 5, "de");
    expect(g.overlay.kind).toBe("none");
    g.startGame(Config.Mode.TOKENS, 5, "at");
    expect(g.overlay.kind).toBe("briefing");
    // The "?" opens it all the same.
    g.escape();
    g.showOverlay({ kind: "briefing", topic: "country", back: "game" });
    expect(g.overlay.kind).toBe("briefing");
    g.setBriefingHidden("de", false);
    expect(newGame(st).briefingHidden("de")).toBe(false);
  });
  it("a write that fails, no storage or broken text only shows the card again", () => {
    const st = new FakeStorage();
    const g = newGame(st);
    const set = st.setItem.bind(st);
    st.setItem = () => { throw new Error("quota"); };
    expect(() => g.setBriefingHidden("de", true)).not.toThrow();
    expect(g.briefingHidden("de")).toBe(false);
    st.setItem = set;
    st.setItem(Brief.BRIEFING_KEY, "{broken");
    expect(g.briefingHidden("de")).toBe(false);
    expect(newGame(null).briefingHidden("de")).toBe(false);
  });
  it("two tabs: each adds its card to what the other stored", () => {
    const st = new FakeStorage();
    const a = newGame(st);
    const b = newGame(st);
    a.setBriefingHidden("de", true);
    b.setBriefingHidden("lull", true);
    expect([a.briefingHidden("de"), a.briefingHidden("lull")]).toEqual([true, true]);
  });
  it("every country says what is different and tells to keep lines back", () => {
    const seen = new Set<string>();
    for (const c of COUNTRIES) {
      const b = Brief.countryBrief(c.id);
      expect(b.different.length, c.id).toBeGreaterThanOrEqual(2);
      expect(b.watch.at(-1)!.text, c.id).toContain("1 bis 2 in Reserve");
      seen.add(b.different[0].text);
      expect(JSON.stringify(b)).not.toMatch(/schabi|undefined|NaN/i);
    }
    expect(seen.size).toBe(COUNTRIES.length); // none falls back to the basic text
  });
});

describe("the dark lull", () => {
  it("is explained at noon of day 1; then the game goes on at its speed", () => {
    const { g, s } = playing();
    runOver(g, Brief.LULL_CARD_AT);
    expect(g.overlay).toEqual({ kind: "briefing", topic: "lull", back: "game" });
    g.escape();
    expect(g.speed).toBe(2);
    g.tick(0.05);
    expect(g.overlay.kind).toBe("none"); // once
    expect(s.state).toBe("running");
  });
  it("waits while a piece is being moved", () => {
    const { g } = playing();
    g.moving = 1;
    runOver(g, Brief.LULL_CARD_AT);
    expect(g.overlay.kind).toBe("none");
    g.moving = -1;
    g.tick(0.01);
    expect(g.overlay.kind).toBe("briefing");
  });
  it("a new game forgets a card that was still waiting", () => {
    const { g } = playing();
    g.moving = 1;
    runOver(g, Brief.LULL_CARD_AT);
    g.setBriefingHidden("de", true);
    g.startGame(Config.Mode.TOKENS, 5, "de");
    g.tick(0.01);
    expect(g.overlay.kind).toBe("none");
  });
  it("day 2 reminds; its button explains and ends the reminder; switched off means neither", () => {
    const { g, s } = playing();
    s.hourTotal = Brief.LULL_REMIND_FROM - 0.1;
    expect(g.notice).toBeNull();
    s.hourTotal = Brief.LULL_REMIND_FROM;
    expect(g.notice?.id).toBe("lull");
    g.noticeAction();
    expect(g.overlay).toMatchObject({ kind: "briefing", topic: "lull" });
    g.escape();
    expect(g.notice).toBeNull();

    const st = new FakeStorage();
    const off = playing(st);
    off.g.setBriefingHidden("lull", true);
    runOver(off.g, Brief.LULL_CARD_AT);
    expect(off.g.overlay.kind).toBe("none");
    off.s.hourTotal = Brief.LULL_REMIND_FROM;
    expect(off.g.notice).toBeNull();
  });
});

describe("gas on standby", () => {
  function withGas(n: number): { g: Game; s: Sim } {
    const r = playing();
    for (let i = 0; i < n; i++) r.s._newNode(Config.Kind.GAS, Geo.project(10 + i, 51), `Gas ${i}`);
    r.s.hourTotal = r.s.lullFrom + 1;
    return r;
  }
  it("only in the lull; one press switches all on and the notice goes", () => {
    const { g, s } = withGas(2);
    expect(g.notice?.id).toBe("gas");
    expect(g.notice!.text).toContain("2 Gaskraftwerke");
    s.hourTotal = s.lullFrom - 1;
    expect(g.notice).toBeNull();
    s.hourTotal = s.lullFrom + 1;
    g.noticeAction();
    g.noticeAction(); // a double click changes nothing more
    expect([...s.nodes.values()].filter((n) => n.kind === Config.Kind.GAS).every((n) => n.gasOn)).toBe(true);
    expect(g.notice).toBeNull();
  });
  it("counts one plant in the singular, and stays closed when closed", () => {
    const { g } = withGas(1);
    expect(g.notice!.text).toContain("1 Gaskraftwerk wartet");
    g.closeNotice();
    expect(g.notice).toBeNull();
  });
  it("does nothing while a menu is open", () => {
    const { g, s } = withGas(2);
    g.openMenu();
    g.noticeAction();
    expect([...s.nodes.values()].some((n) => n.gasOn)).toBe(false);
  });
});

describe("the price after rebuilding", () => {
  const many = { "remove_line:line_small": 2, move_node: 1, "place:wind": 9 };
  it("needs a high price and tear-downs, not just much building", () => {
    const { s } = playing();
    s.priceUp = 52 - Config.PRICE_BASE;
    expect(Brief.currentNotice(s, { "place:wind": 9 }, new Set(), false)).toBeNull();
    const n = Brief.currentNotice(s, many, new Set(), false)!;
    expect(n.text).toContain("52 ct/kWh");
    expect(n.text).toContain(`etwa ${s.priceWait(Config.PRICE_CT.wind)} h`);
    expect(Brief.currentNotice(s, many, new Set([n.id]), false)).toBeNull();
    s.priceUp = 0;
    expect(Brief.currentNotice(s, many, new Set(), false)).toBeNull();
  });
  it("counts real tear-downs of the game", () => {
    const { g, s } = playing();
    s.priceUp = 30;
    s.inventory.battery = 5;
    for (let i = 0; i < Brief.REBUILD_MIN; i++) {
      expect(g.notice).toBeNull();
      const r = s.place(Config.Kind.BATTERY, Geo.project(10, 51.6));
      expect(r.ok, r.reason).toBe(true);
      s.removeNode(r.nodeId!);
      s.priceUp = 30;
    }
    expect(g.notice?.id).toBe("rebuild1");
  });
});
