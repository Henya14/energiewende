// Roadmap r9, "Balance je Land, gemessen": the smart bot (test/bot_smart.ts)
// plays every country with seeds 1-8. Alarm when a country's median score is
// further than TOLERANCE points from the median of all countries, when the
// bot wins a country less than half the time, or when doing nothing survives
// past day 3.
//
// After a merge, rerun the measurement and look at the table:
//   BALANCE_REPORT=balance.md npx vitest run test/roadmap_r9.test.ts
// More seeds: BALANCE_SEEDS=1-16. Tune only the `balance` blocks and place
// demands in src/sim/countries/*.ts (never Germany: the golden traces).
import { writeFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { COUNTRIES } from "../src/sim/countries";
import * as Geo from "../src/sim/geo";
import { balanceReport, median, parseSeeds, reportMarkdown } from "./balance_report";
import { playBot } from "./bot";

/** The goal is ±10 (the report marks it); the alarm is a little looser, so
 * gameplay changes in other branches do not trip it at once. */
const GOAL = 10;
const TOLERANCE = 12;
const IDLE_LOST_BY = 3;
/** The smart bot wins every country at least this often. */
const MIN_WIN_SHARE = 0.5;

afterAll(() => Geo.setCountry("de"));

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

  it(`every country's median score is within ±${TOLERANCE} of the overall median`, () => {
    const env = import.meta.env as Record<string, string | undefined>;
    const rep = balanceReport(parseSeeds(env.BALANCE_SEEDS, [1, 2, 3, 4, 5, 6, 7, 8]));
    const table = reportMarkdown(rep, GOAL);
    console.log(table);
    if (env.BALANCE_REPORT) writeFileSync(env.BALANCE_REPORT, table);
    for (const r of rep.rows) {
      expect(Math.abs(r.median - rep.overall), `${r.name}: median ${r.median}, all ${rep.overall}\n${table}`).toBeLessThanOrEqual(TOLERANCE);
      // Henrik, 2026-12-17: a smart player wins every country at least as
      // often as a coin flip; harder must mean more skill, not more luck.
      expect(r.wins, `${r.name}: ${r.wins} of ${r.games.length} won\n${table}`).toBeGreaterThanOrEqual(Math.ceil(r.games.length * MIN_WIN_SHARE));
    }
  }, 400000); // the smart bot looks ahead a lot: about 110 s for 7 × 8 games
});
