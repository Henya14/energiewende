// Exportweltmeister (Henrik: "wenn du ganz viel exportierst, bist du Exporter"):
// a day with at least half of the country's export limit sent abroad is an
// Exporttag; 1, 3 and 5 of them are bronze, silver and gold.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { achievementRows } from "../src/game/achievements";
import { Sim } from "../src/sim/sim";

const K = Config.Kind;

function borders(s: Sim) {
  return [...s.nodes.values()].filter((n) => n.kind === K.IMPORT);
}

/** Ends a day where `share` of every border point's export limit went abroad.
 * Always "day 1", so the Durchhalten achievements (also +1 kleine Trasse) stay out. */
function day(s: Sim, share: number, _d: number): void {
  for (const n of borders(s)) n.exportLeft = s.exportDayGwh() * (1.0 - share);
  s._endOfDay(1);
}

describe("Exportweltmeister", () => {
  it("counts days with half the limit, and gives bronze, silver and gold", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3, "de");
    const small = s.inventory.line_small;
    day(s, 0.49, 1);
    expect(s.exportDays).toBe(0);
    expect(s.achieved).not.toContain("export_1");
    day(s, 0.5, 2);
    expect(s.exportDays).toBe(1);
    expect(s.achieved).toContain("export_1");
    expect(s.inventory.line_small).toBe(small + 1);
    day(s, 1.0, 3);
    day(s, 0.8, 4);
    expect(s.achieved).toContain("export_3");
    day(s, 0.6, 5);
    expect(s.achieved).not.toContain("export_5");
    day(s, 0.7, 6);
    expect(s.exportDays).toBe(5);
    expect(s.achieved).toContain("export_5");
    // The borders are full again for the next day.
    for (const n of borders(s)) expect(n.exportLeft).toBe(s.exportDayGwh());
  });

  it("the whole country's limit counts: one full border of four is not enough in Germany", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3, "de");
    const [first, ...rest] = borders(s);
    expect(rest.length).toBeGreaterThan(0);
    first.exportLeft = 0.0;
    for (const n of rest) n.exportLeft = s.exportDayGwh();
    s._endOfDay(1);
    expect(s.exportDays).toBe(0);
  });

  it("the achievement card shows the count, and Godot rules know none of it", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3, "de");
    day(s, 1.0, 1);
    const row = achievementRows(s).find((r) => r.id === "export_3")!;
    expect(row.progressText).toBe("1 / 3");
    const classic = new Sim();
    classic.classicRules = true;
    classic.start(Config.Mode.TOKENS, 3, "de");
    day(classic, 1.0, 1);
    expect(classic.exportDays).toBe(0);
    expect(classic.achieved).toEqual([]);
  });
});
