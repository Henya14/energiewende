// Roadmap r9: the balance of the countries, measured. Plays every country with
// the smart bot (test/bot_smart.ts) for a list of seeds and builds a table:
// median score, days lasted, wins and how the games ended. The alarm test
// (test/roadmap_r9.test.ts) uses it; to write the table into a file:
//   BALANCE_REPORT=balance.md npx vitest run test/roadmap_r9.test.ts
// (BALANCE_SEEDS=1-16 for more seeds; the default is 1-8).
import { COUNTRIES } from "../src/sim/countries";
import * as Geo from "../src/sim/geo";
import { playSmart, type SmartResult } from "./bot_smart";

export interface CountryRow {
  id: string;
  name: string;
  games: SmartResult[];
  /** Median of the end scores (0..100). */
  median: number;
  /** Median day the game ended on (7 when won). */
  days: number;
  wins: number;
  /** How the games ended: won, blackout, co2, other. */
  causes: Record<string, number>;
}

export interface BalanceReport {
  seeds: number[];
  rows: CountryRow[];
  /** Median of the country medians: every country weighs the same. */
  overall: number;
  ms: number;
}

export function median(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** "1-8" or "1,2,5" -> [1..8] / [1,2,5]; empty or invalid -> the fallback. */
export function parseSeeds(text: string | undefined, fallback: number[]): number[] {
  if (text === undefined || text.trim() === "") return fallback;
  const range = /^(\d+)-(\d+)$/.exec(text.trim());
  if (range !== null) {
    const out: number[] = [];
    for (let i = Number(range[1]); i <= Number(range[2]); i++) out.push(i);
    return out.length > 0 ? out : fallback;
  }
  const list = text.split(",").map((x) => Number(x.trim()));
  return list.every((x) => Number.isInteger(x) && x > 0) ? list : fallback;
}

/** `play` is the smart bot by default; roadmap_r9 also runs the benchmark bot (bot_smart_v1). */
export function balanceReport(
  seeds: number[],
  countries: readonly string[] = COUNTRIES.map((c) => c.id),
  play: (country: string, seed: number) => SmartResult = playSmart,
): BalanceReport {
  const t0 = Date.now();
  const rows: CountryRow[] = [];
  try {
    for (const id of countries) {
      const games = seeds.map((seed) => play(id, seed));
      const causes: Record<string, number> = {};
      for (const g of games) causes[g.cause] = (causes[g.cause] ?? 0) + 1;
      rows.push({
        id,
        name: COUNTRIES.find((c) => c.id === id)?.name ?? id,
        games,
        median: median(games.map((g) => g.score)),
        days: median(games.map((g) => g.day)),
        wins: games.filter((g) => g.won).length,
        causes,
      });
    }
  } finally {
    Geo.setCountry("de"); // the other tests expect Germany
  }
  return { seeds, rows, overall: median(rows.map((r) => r.median)), ms: Date.now() - t0 };
}

const CAUSE_DE: Record<string, string> = { won: "geschafft", blackout: "Blackout", co2: "CO₂-Budget", other: "anderes" };

/** The table as Markdown (German, like the game). `tolerance` marks countries too far from the overall median. */
export function reportMarkdown(rep: BalanceReport, tolerance: number): string {
  const lines = [
    `# Balance je Land (Bot: test/bot_smart.ts)`,
    ``,
    `Seeds ${rep.seeds.join(", ")} · Median aller Länder: **${rep.overall}** · Ziel: jedes Land ±${tolerance} · ${Math.round(rep.ms / 1000)} s`,
    ``,
    `| Land | Median Punkte | Abstand | Tage (Median) | geschafft | Ende | Punkte je Seed |`,
    `|---|---|---|---|---|---|---|`,
  ];
  for (const r of rep.rows) {
    const off = r.median - rep.overall;
    const flag = Math.abs(off) > tolerance ? " ⚠" : "";
    const ends = Object.entries(r.causes)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${CAUSE_DE[k] ?? k} ${v}`)
      .join(", ");
    const per = r.games.map((g) => `${g.score}${g.won ? "" : `/T${g.day}`}`).join(" ");
    lines.push(`| ${r.name} | ${r.median} | ${off >= 0 ? "+" : ""}${off}${flag} | ${r.days} | ${r.wins}/${r.games.length} | ${ends} | ${per} |`);
  }
  lines.push("", "Punkte je Seed: Endwertung (game/score.ts); /T5 = verloren an Tag 5.");
  return lines.join("\n") + "\n";
}
