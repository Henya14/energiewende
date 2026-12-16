// Balance per country with the simple bot (test/bot.ts). Germany is the
// reference (measured 2026-12-16): idle loses on day 2 in every seed, the bot
// reaches day 3 in the median. The other countries must be as hard: idle never
// gets far but survives day 1, and the bot gets at least as far as in Germany
// minus one day.
import { afterAll, describe, expect, it } from "vitest";
import { COUNTRIES } from "../src/sim/countries";
import * as Geo from "../src/sim/geo";
import { playBot } from "./bot";

const SEEDS = [1, 2, 3, 4, 5];
const IDLE_LOST_BY = 3;
const DE_BOT_MEDIAN = 3;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

afterAll(() => Geo.setCountry("de"));

describe("balance per country (bot)", () => {
  for (const c of COUNTRIES) {
    it(`${c.name}: doing nothing loses early, the bot lasts like in Germany`, () => {
      for (const seed of SEEDS.slice(0, 3)) {
        const r = playBot(c.id, seed, true);
        expect(r.won, `idle seed ${seed}`).toBe(false);
        expect(r.day, `idle seed ${seed}: ${r.reason}`).toBeLessThanOrEqual(IDLE_LOST_BY);
        // The start map alone carries the first day: nobody loses before they could build.
        expect(r.day, `idle seed ${seed} lost on day 1: ${r.reason}`).toBeGreaterThanOrEqual(2);
      }
      const days = SEEDS.map((seed) => playBot(c.id, seed).day);
      expect(median(days), `bot days ${days.join(",")}`).toBeGreaterThanOrEqual(DE_BOT_MEDIAN - 1);
    }, 120000);
  }
});
