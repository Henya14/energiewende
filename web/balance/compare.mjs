// The balance table of a pull request, from two files of measure.mjs:
//   node balance/compare.mjs before.json after.json > balance.md
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Any change shifts single games by luck; from this share of the games it is worth a look. */
const NOTABLE_SHARE = 0.2;
const COLUMNS = [
  ["Newcomer wins", "beginner", (g) => g.won],
  ["Careful wins", "careful", (g) => g.won],
  ["Sven bot wins", "sven", (g) => g.won],
  ["Hunter wins", "hunter", (g) => g.won],
  ["Hunter 95+", "hunter", (g) => g.won && g.score >= 95],
  ["Hunter ★★★", "hunter", (g) => g.stars === 3],
];

const count = (row, style, test) => row.styles[style].filter(test).length;

/** `before` is null when the old version could not be measured. */
export function balanceTable(before, after) {
  const old = new Map((before?.rows ?? []).map((r) => [r.country, r]));
  let changed = false;
  let notable = false;
  const lines = after.rows.map((row) => {
    const was = old.get(row.country);
    const cells = COLUMNS.map(([, style, test]) => {
      const now = count(row, style, test);
      if (was === undefined) return `${now}`;
      const then = count(was, style, test);
      if (then === now) return `${now}`;
      changed = true;
      const big = Math.abs(now / after.seeds - then / before.seeds) >= NOTABLE_SHARE;
      notable ||= big;
      return big ? `**${then} → ${now}** ⚠️` : `${then} → ${now}`;
    });
    // Scores can move without a win or a star changing.
    if (was !== undefined && JSON.stringify(was.styles) !== JSON.stringify(row.styles)) changed = true;
    return `| ${row.country}${was === undefined && before !== null ? " (new)" : ""} | ${cells.join(" | ")} |`;
  });
  const gone = [...old.keys()].filter((c) => !after.rows.some((r) => r.country === c));
  if (gone.length > 0 || (before !== null && old.size < after.rows.length)) changed = true;
  const verdict =
    before === null ? "No comparison: the old version could not be measured."
    : notable ? "**The balance moved clearly (⚠️). Was that the plan?**"
    : changed ? "Small shifts only, within the luck of single games."
    : "Unchanged: every bot game ends exactly as before.";
  return [
    "### Balance, before → after", "", verdict, "",
    `| Country | ${COLUMNS.map((c) => c[0]).join(" | ")} |`,
    `|---|${COLUMNS.map(() => "---").join("|")}|`,
    ...lines, "",
    ...(gone.length > 0 ? [`Gone: ${gone.join(", ")}`, ""] : []),
    `Out of ${after.seeds} games per play style, same games before and after. The hunter always goes for 100 points.`, "",
  ].join("\n");
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [before, after] = process.argv.slice(2);
  const read = (f) => JSON.parse(readFileSync(f, "utf8"));
  process.stdout.write(balanceTable(existsSync(before) ? read(before) : null, read(after)));
}
