// The balance alarm: npm run balance. First the strong bots (test/roadmap_r9.test.ts,
// one process per country, so it uses all cores), then the people-like bots
// against limits.mjs. Fails when one country fails in either.
//   node balance/gate.mjs strong                     only the strong bots
//   node balance/gate.mjs people --out after.json    only the people-like ones, keeps the numbers
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { countryIds, pool, runNode } from "./lib.mjs";
import { brokenLimits } from "./limits.mjs";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" } } });
const part = positionals[0] ?? "all";
if (!["all", "strong", "people"].includes(part)) throw new Error(`strong, people or nothing, not ${part}`);
const root = fileURLToPath(new URL("..", import.meta.url));

/** true when every country holds. */
async function strongBots() {
  const countries = await countryIds(root);
  const results = await pool(countries, availableParallelism(), async (id) => {
    const r = await runNode(["node_modules/vitest/vitest.mjs", "run", "test/roadmap_r9.test.ts"], {
      cwd: root,
      env: { ...process.env, BALANCE_COUNTRIES: id },
    });
    console.log(`${r.code === 0 ? "ok  " : "FAIL"} ${id}`);
    return { id, ...r };
  });
  const failed = results.filter((r) => r.code !== 0);
  for (const r of failed) console.log(`\n=== ${r.id}\n${r.out}`);
  console.log(failed.length === 0 ? `strong bots: fine in all ${countries.length} countries` : `strong bots: broken in ${failed.map((r) => r.id).join(", ")}`);
  return failed.length === 0;
}

async function peopleLikeBots() {
  const dir = mkdtempSync(join(tmpdir(), "ew-gate-"));
  let broken;
  try {
    const file = values.out ?? join(dir, "people.json");
    const r = await runNode([fileURLToPath(new URL("measure.mjs", import.meta.url)), "--root", root, "--out", file]);
    // Not measured is not balanced: red, never silently green.
    broken = r.code === 0 ? brokenLimits(JSON.parse(readFileSync(file, "utf8"))) : [`could not be measured:\n${r.out}`];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(broken.length === 0 ? "people-like bots: fine in all countries" : `people-like bots:\n${broken.map((b) => `FAIL ${b}`).join("\n")}`);
  return broken.length === 0;
}

const strong = part === "people" || (await strongBots());
const people = part === "strong" || (await peopleLikeBots());
process.exit(strong && people ? 0 : 1);
