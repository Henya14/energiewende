// The numbers over the map (Henrik, 2026-12-19): which ones, and when they warn.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";
import { starsFor, thresholdsFor } from "../src/game/campaign";
import { score, scoreNow } from "../src/game/score";
import { CO2_AHEAD, keyStats, scoreStat, weekOver } from "../src/ui/key_stats";

afterAll(() => Geo.setCountry("de"));
function game(classic = false): Sim {
  const s = new Sim();
  s.classicRules = classic;
  s.start(Config.Mode.TOKENS, 4, "de");
  s.inventory.electrolyser = 0;
  return s;
}
const ids = (s: Sim) => keyStats(s).map((k) => k.id);
const one = (s: Sim, id: string) => keyStats(s).find((k) => k.id === id)!;

describe("key numbers", () => {
  it("price, green share and CO₂; hydrogen only with an electrolyser; classic rules know no price", () => {
    const s = game();
    expect(ids(s)).toEqual(["price", "green", "co2"]);
    s.inventory.electrolyser = 1;
    expect(ids(s)).toEqual(["price", "green", "co2", "h2"]);
    expect(ids(game(true))).toEqual(["green", "co2"]);
  });

  it("the price warns when no wind farm fits, and says when one does", () => {
    const s = game();
    expect([one(s, "price").alert, one(s, "price").note]).toEqual([false, "noch 25 ct zum Bauen"]);
    s.priceUp = 24.5;
    expect(one(s, "price").alert).toBe(true);
    expect(one(s, "price").note).toBe(`Windpark in etwa ${s.priceWait(Config.PRICE_CT.wind)} h`);
  });

  it("CO₂ warns only when it runs well ahead of the week", () => {
    const s = game();
    s.hourTotal = 80;
    s.co2Used = 1;
    const budget = 1 / s.co2Share();
    s.co2Used = (weekOver(s) + CO2_AHEAD - 0.02) * budget;
    expect(one(s, "co2").alert).toBe(false);
    s.co2Used = (weekOver(s) + CO2_AHEAD + 0.02) * budget;
    expect(one(s, "co2").alert).toBe(true);
  });

  it("the green share counts from day 2 and does not warn before noon", () => {
    const s = game();
    expect(one(s, "green").note).toBe("zählt ab Tag 2");
    s.hourTotal = 24 + 9;
    expect(one(s, "green").alert).toBe(false);
    s.hourTotal = 24 + 13;
    expect(one(s, "green").alert).toBe(true);
  });
});

describe("the points while playing", () => {
  function midWeek(): Sim {
    const s = game();
    s.hourTotal = 80;
    s.totalDelivered = 1000;
    s.totalGreen = 700;
    s.co2Used = 0.3 * s.co2Budget;
    return s;
  }

  it("are the final points if the week were won with the numbers as they stand", () => {
    const s = midWeek();
    const now = scoreNow(s).total;
    expect(now).toBeGreaterThan(score(s).total); // that one is scaled by the days played
    s.state = "won";
    expect(score(s).total).toBe(now);
  });

  it("a lost game shows the points it really got", () => {
    const s = midWeek();
    s.state = "lost";
    expect(scoreNow(s).total).toBe(score(s).total);
  });

  it("say how far the next star is, with the country's own marks", () => {
    const s = midWeek();
    const k = scoreStat(s);
    const stars = starsFor("de", Number(k.value));
    expect(stars).toBeLessThan(3);
    expect(k.marks).toEqual([...thresholdsFor("de")]);
    expect(k.note).toBe(`noch ${thresholdsFor("de")[stars] - Number(k.value)} bis ${"★".repeat(stars + 1)}`);
  });

  it("with everything reached: 100 and enough for three stars", () => {
    const s = midWeek();
    s.totalGreen = 1000;
    s.co2Used = 0;
    s.totalExport = 1000;
    for (const n of [...s.nodes.values()]) if (n.kind === Config.Kind.COAL) s.nodes.delete(n.id);
    s.coalShutdowns = 2;
    expect([scoreStat(s).value, scoreStat(s).note]).toEqual(["100", "reicht für ★★★"]);
  });
});
