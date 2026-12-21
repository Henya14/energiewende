import { expect, it } from "vitest";
import { balanceTable } from "./compare.mjs";

const games = (wins, score = 80) => Array.from({ length: 16 }, (_, i) => ({ won: i < wins, score, stars: 0 }));
const run = (wins, { country = "de", score = 80 } = {}) => ({
  seeds: 16,
  rows: [{ country, styles: { beginner: games(wins, score), careful: games(16), sven: games(10), hunter: games(12) } }],
});

it("says so when nothing changed", () => {
  const t = balanceTable(run(14), run(14));
  expect(t).toContain("Unchanged");
  expect(t).toContain("| de | 14 | 16 | 10 | 12 | 0 | 0 |");
});

it("a small shift is shown without alarm, a big one with", () => {
  expect(balanceTable(run(14), run(12))).toContain("| de | 14 → 12 |");
  expect(balanceTable(run(14), run(12))).toContain("Small shifts");
  expect(balanceTable(run(14), run(10))).toContain("**14 → 10** ⚠️");
  expect(balanceTable(run(14), run(10))).toContain("Was that the plan?");
});

it("scores alone count as a change", () => {
  expect(balanceTable(run(14), run(14, { score: 81 }))).not.toContain("Unchanged");
});

it("works without an old version, and names new and missing countries", () => {
  expect(balanceTable(null, run(14))).toContain("No comparison");
  const t = balanceTable(run(14), run(14, { country: "xx" }));
  expect(t).toContain("| xx (new) | 14 |");
  expect(t).toContain("Gone: de");
  expect(t).not.toContain("Unchanged");
});
