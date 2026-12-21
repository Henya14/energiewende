import { expect, it } from "vitest";
import { brokenLimits } from "./limits.mjs";

const games = (wins, { score = 80, high = 0, stars = 0 } = {}) =>
  Array.from({ length: 32 }, (_, i) => ({ won: i < wins, score: i < high ? 96 : score, stars: i < stars ? 3 : 0 }));
const good = { beginner: games(28), careful: games(32), sven: games(20), hunter: games(28, { high: 14 }) };
const run = (country, styles = {}) => ({ seeds: 32, rows: [{ country, styles: { ...good, ...styles } }] });

it("a balanced country passes", () => {
  expect(brokenLimits(run("de"))).toEqual([]);
});

it("too hard and too easy are both named with their numbers", () => {
  expect(brokenLimits(run("dk", { hunter: games(17, { high: 4 }) }))).toEqual([
    "dk: the hunter for 100 points wins in 17 of 32 games, should be at least 20",
    "dk: the hunter gets 95 points or more in 4 of 32 games, should be at least 7",
  ]);
  expect(brokenLimits(run("dk", { hunter: games(32, { high: 30 }) }))[0]).toContain("at most 27");
});

it("newcomers must win level 1, not the finale", () => {
  expect(brokenLimits(run("de", { beginner: games(10) }))).toHaveLength(1);
  expect(brokenLimits(run("es", { beginner: games(3) }))).toEqual([]);
});

it("one safe game with three stars is one too many, except in France", () => {
  expect(brokenLimits(run("de", { careful: games(32, { stars: 1 }) }))).toHaveLength(1);
  expect(brokenLimits(run("fr", { careful: games(32, { stars: 5 }) }))).toEqual([]);
});
