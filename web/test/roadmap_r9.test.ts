// Roadmap r9, "Balance je Land, gemessen": the smart bot (test/bot_smart.ts)
// plays every country with seeds 1-8. Alarm when its typical score does not
// fit the country's stars, when it wins a country less than MIN_WIN_SHARE,
// when the benchmark bot (test/bot_smart_v1.ts, the first smart bot) wins a
// country less than BENCHMARK_MIN_WIN_SHARE, or when doing nothing survives
// past day 3.
//
// After a merge, rerun the measurement and look at the table:
//   BALANCE_REPORT=balance.md npx vitest run test/roadmap_r9.test.ts
// More seeds: BALANCE_SEEDS=1-16. Only some countries: BALANCE_COUNTRIES=de,pl
// (one process per country side by side is much faster than all in one).
// Tune only the `balance` blocks and place demands in src/sim/countries/*.ts
// (never Germany: the golden traces).
import { writeFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { COUNTRIES } from "../src/sim/countries";
import * as Geo from "../src/sim/geo";
import { balanceReport, median, parseSeeds, reportMarkdown } from "./balance_report";
import { thresholdsFor } from "../src/game/campaign";
import { playBot } from "./bot";
import { playSmart as playBenchmark } from "./bot_smart_v1";

/** The report marks countries further than this from the overall median. */
const GOAL = 10;
const IDLE_LOST_BY = 3;
/** Henrik, 2026-12-17: "harder, for smart players, and not luck", tuned with
 * the countries' lullCold, co2NewRules and newRulesInventory on seeds 1-32:
 * the smart bot wins about 7 of 8 games in every country, the benchmark bot
 * about 3 of 8.
 * 2026-12-18: that was too hard for people. Both bots look ahead on a copy of
 * the game; a real player with 10 storage units and 100 % green power lost on
 * day 5 every time (playtest7.test.ts). lullCold went down, and the benchmark
 * bot must now win at least 5 of 8 (measured: 13-16 of 16). */
const MIN_WIN_SHARE = 0.625;
const BENCHMARK_MIN_WIN_SHARE = 0.625;
/** The smart bot's typical game earns at least one star and stays below three
 * stars plus this; the stars (campaign.ts) carry each country's own score
 * scale (France without coal scores about 20 points more, Denmark less). */
const ABOVE_THREE_STARS = 5;

afterAll(() => Geo.setCountry("de"));

/** All countries, or the ones named in BALANCE_COUNTRIES; a wrong name fails. */
function measured(): string[] {
  const all = COUNTRIES.map((c) => c.id as string);
  const ids = (import.meta.env as Record<string, string | undefined>).BALANCE_COUNTRIES?.split(",") ?? all;
  for (const id of ids) expect(all, "BALANCE_COUNTRIES").toContain(id);
  return ids;
}

describe("r9 · balance per country, measured", () => {
  it("parseSeeds reads ranges and lists, and falls back on nonsense", () => {
    expect(parseSeeds("1-4", [9])).toEqual([1, 2, 3, 4]);
    expect(parseSeeds("3,5", [9])).toEqual([3, 5]);
    expect(parseSeeds("", [9])).toEqual([9]);
    expect(parseSeeds(undefined, [9])).toEqual([9]);
    expect(parseSeeds("a,b", [9])).toEqual([9]);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });

  it("doing nothing loses by day 3 in every country", () => {
    for (const c of COUNTRIES) {
      for (const seed of [1, 2, 3]) {
        const r = playBot(c.id, seed, true);
        expect(r.won, `${c.id} seed ${seed}`).toBe(false);
        expect(r.day, `${c.id} seed ${seed}: ${r.reason}`).toBeLessThanOrEqual(IDLE_LOST_BY);
      }
    }
  }, 60000);

  it("the smart bot wins every country often, and its typical score fits the country's stars", () => {
    const env = import.meta.env as Record<string, string | undefined>;
    const rep = balanceReport(parseSeeds(env.BALANCE_SEEDS, [1, 2, 3, 4, 5, 6, 7, 8]), measured());
    const table = reportMarkdown(rep, GOAL);
    console.log(table);
    if (env.BALANCE_REPORT) writeFileSync(env.BALANCE_REPORT, table);
    for (const r of rep.rows) {
      const [one, , three] = thresholdsFor(r.id);
      expect(r.median, `${r.name}: median ${r.median}, one star from ${one}\n${table}`).toBeGreaterThanOrEqual(one);
      expect(r.median, `${r.name}: median ${r.median}, three stars from ${three}\n${table}`).toBeLessThanOrEqual(three + ABOVE_THREE_STARS);
      expect(r.wins, `${r.name}: ${r.wins} of ${r.games.length} won\n${table}`).toBeGreaterThanOrEqual(Math.ceil(r.games.length * MIN_WIN_SHARE));
    }
  }, 400000); // about 100 s for 7 × 8 games

  it("the benchmark bot (the first smart bot) still wins every country now and then", () => {
    const env = import.meta.env as Record<string, string | undefined>;
    const rep = balanceReport(parseSeeds(env.BALANCE_SEEDS, [1, 2, 3, 4, 5, 6, 7, 8]), measured(), playBenchmark);
    const table = reportMarkdown(rep, GOAL);
    console.log(table);
    for (const r of rep.rows) {
      expect(r.wins, `${r.name}: ${r.wins} of ${r.games.length} won\n${table}`).toBeGreaterThanOrEqual(Math.ceil(r.games.length * BENCHMARK_MIN_WIN_SHARE));
    }
  }, 400000);
});
