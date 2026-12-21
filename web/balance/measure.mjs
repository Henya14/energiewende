// Plays every country with the people-like bots (test/bot_human.ts) and writes
// the numbers as JSON; compare.mjs turns two of them into the table in a pull
// request.
//   node balance/measure.mjs --out after.json [--root ../../other/web] [--seeds 32]
// Same seeds, same game: two runs of the same code give the same numbers.
import { writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { countryIds, openGame, pool, runNode } from "./lib.mjs";

const { values } = parseArgs({
  options: { root: { type: "string" }, out: { type: "string" }, seeds: { type: "string", default: "32" }, country: { type: "string" } },
});
const root = resolve(values.root ?? fileURLToPath(new URL("..", import.meta.url)));
const seeds = Number(values.seeds);
if (!Number.isInteger(seeds) || seeds < 1) throw new Error(`--seeds must be a whole number from 1, not ${values.seeds}`);

/** hunter: plays like Sven but never rebuilds for its own sake, always after 100 points. */
const STYLES = ["beginner", "careful", "sven", "hunter"];

async function measureCountry(country) {
  const game = await openGame(root);
  try {
    const { HABITS, playHuman } = await game.ssrLoadModule("/test/bot_human.ts");
    const { score } = await game.ssrLoadModule("/src/game/score.ts");
    const { starsFor } = await game.ssrLoadModule("/src/game/campaign.ts");
    const sven = HABITS.sven;
    const styles = {};
    for (const style of STYLES) {
      HABITS.sven = style === "hunter" ? { ...sven, tinkerGame: 0 } : sven;
      const games = [];
      for (let seed = 1; seed <= seeds; seed++) {
        const s = playHuman(country, seed, style === "hunter" ? "sven" : style);
        const total = score(s).total;
        const won = s.state === "won";
        games.push({ won, score: total, stars: won ? starsFor(country, total) : 0 });
      }
      styles[style] = games;
    }
    return { country, styles };
  } finally {
    await game.close();
  }
}

if (values.country !== undefined) {
  console.log(`RESULT ${JSON.stringify(await measureCountry(values.country))}`);
} else {
  if (values.out === undefined) throw new Error("--out is missing");
  const self = fileURLToPath(import.meta.url);
  const rows = await pool(await countryIds(root), availableParallelism(), async (country) => {
    const r = await runNode([self, "--root", root, "--seeds", String(seeds), "--country", country]);
    const line = r.out.split("\n").find((l) => l.startsWith("RESULT "));
    if (r.code !== 0 || line === undefined) throw new Error(`${country} could not be measured:\n${r.out}`);
    return JSON.parse(line.slice("RESULT ".length));
  });
  writeFileSync(values.out, JSON.stringify({ seeds, rows }));
  console.log(`${rows.length} countries, ${seeds} games per play style: ${values.out}`);
}
