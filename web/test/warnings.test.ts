// Play-test: "hard to tell which city lacks power" and "Erfolge is hard to
// read". One rule decides who is short (map/shortage.ts) for the map badge,
// the red ring and the bar's status; the achievements screen shows done ones
// apart from open ones, with how far each open one is.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Kind as K } from "../src/sim/config";
import { achievementRows } from "../src/game/achievements";
import { balanceValues, status } from "../src/game/balance";
import { Game } from "../src/game/game";
import { MapView } from "../src/map/map_view";
import { isShort, placesText, shortPlaces } from "../src/map/shortage";
import { Sim } from "../src/sim/sim";
import { FakeStorage, seeded } from "./fakes";

function towns(s: Sim) {
  return [...s.nodes.values()].filter((n) => n.kind === K.HOUSING || n.kind === K.INDUSTRY);
}

/** Every town gets its full demand except the ones given here (GW missing). */
function setShort(s: Sim, missing: Map<number, number>): void {
  for (const n of towns(s)) {
    if (n.demand < 1.0) n.demand = 2.0;
    n.delivered = n.demand - (missing.get(n.id) ?? 0.0);
  }
}

describe("who lacks power", () => {
  it("short below 97 % served, towns and industry only, biggest gap first", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3);
    const [a, b] = towns(s);
    setShort(s, new Map([[a.id, 0.2], [b.id, 0.9]]));
    expect(isShort(a)).toBe(true);
    expect(shortPlaces(s).map((x) => x.id)).toEqual([b.id, a.id]);
    expect(shortPlaces(s)[0].missing).toBeCloseTo(0.9);
    // 98 % served is not short (the badge's old rule, Config.SERVED_RATIO).
    setShort(s, new Map([[a.id, a.demand * 0.02]]));
    expect(shortPlaces(s)).toEqual([]);
    for (const n of s.nodes.values()) if (n.kind === K.COAL || n.kind === K.WIND) expect(isShort(n)).toBe(false);
  });

  it("names: one, two, or the first and how many more", () => {
    const p = (name: string) => ({ id: 0, name, missing: 1 });
    expect(placesText([p("Nürnberg")])).toBe("Nürnberg");
    expect(placesText([p("Nürnberg"), p("Dresden")])).toBe("Nürnberg und Dresden");
    expect(placesText([p("Nürnberg"), p("Dresden"), p("Kiel")])).toBe("Nürnberg und 2 weiteren");
  });

  it("the bar's status says where; without a short place it stays as before", () => {
    const v = { green: 0, wind: 0, solar: 0, imported: 0, storage: 0, coal: 5, nuclear: 0, missing: 0.4, demand: 6, coalReserve: 2, gas: 0, gasReserve: 0, curtailed: 0 };
    const one = [{ id: 3, name: "Nürnberg", missing: 0.4 }];
    expect(status(v, one).text).toBe("−0.4 GW in Nürnberg: Trassen fehlen");
    expect(status({ ...v, coalReserve: 0 }, one).text).toBe("−0.4 GW in Nürnberg: zu wenig Kraftwerke");
    expect(status(v).text).toBe("−0.4 GW: Strom wäre da, Trassen fehlen");
    expect(status({ ...v, missing: 0 }, one).text).toBe("Bedarf gedeckt");
  });

  it("Zeigen selects the place missing most, again the next one, then round", () => {
    const g = new Game(new MapView(), { storage: new FakeStorage(), channel: null, fetch: (() => new Promise(() => {})) as unknown as typeof fetch, feedbackUrl: "", random: seeded(7) });
    g.startGame(Config.Mode.TOKENS, 3);
    const s = g.sim!;
    const [a, b] = towns(s);
    setShort(s, new Map([[a.id, 0.3], [b.id, 0.8]]));
    g.showShortage();
    expect(g.view.selectedNode).toBe(b.id);
    g.showShortage();
    expect(g.view.selectedNode).toBe(a.id);
    g.showShortage();
    expect(g.view.selectedNode).toBe(b.id);
    // Nobody short: nothing changes.
    setShort(s, new Map());
    g.showShortage();
    expect(g.view.selectedNode).toBe(b.id);
    expect(balanceValues(s)).toBeDefined();
  });

  it("the map fades the rest in about 0.6 s while someone is short, and back", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3);
    const v = new MapView();
    v.sim = s;
    const [a] = towns(s);
    setShort(s, new Map([[a.id, 1.0]]));
    v.update(0.3);
    expect(v.shortFade).toBeCloseTo(0.5, 1);
    v.update(0.4);
    expect(v.shortFade).toBe(1);
    setShort(s, new Map());
    v.update(0.5);
    expect(v.shortFade).toBeCloseTo(0.5, 1);
    v.update(0.6);
    expect(v.shortFade).toBe(0);
  });
});

describe("achievements screen", () => {
  it("done ones first with what you got; open ones with how far", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3);
    let rows = achievementRows(s);
    expect(rows.every((r) => !r.done)).toBe(true);
    const solar = rows.find((r) => r.id === "solar_2")!;
    expect(solar.text).toBe("2 Solarparks bauen");
    expect(solar.progressText).toBe("0 / 2");
    expect(solar.progress).toBe(0);
    s.achieved.push("coal_off");
    rows = achievementRows(s);
    expect(rows[0]).toMatchObject({ id: "coal_off", done: true, text: "Ein altes Kohlekraftwerk abgeschaltet", progress: 1 });
    expect(rows.slice(1).every((r) => !r.done)).toBe(true);
    expect(rows.slice(1).map((r) => r.id).slice(0, 2)).toEqual(["solar_2", "eco_day"]);
  });

  it("green day: today's share so far against the 50 % goal", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3);
    s.dayDelivered = 10.0;
    s.dayGreen = 2.5;
    const eco = achievementRows(s).find((r) => r.id === "eco_day")!;
    expect(eco.progressText).toBe(`heute bisher ${Math.round(s.dayGreenShare() * 100)} %`);
    expect(eco.progress).toBeCloseTo(Math.min(1, s.dayGreenShare() / 0.5));
  });

  it("before a game: nothing done, no progress", () => {
    expect(achievementRows(null).map((r) => r.done)).toEqual(Config.ACHIEVEMENTS.map(() => false));
  });
});
