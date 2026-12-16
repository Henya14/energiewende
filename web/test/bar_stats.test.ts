// Play-test 4: the power box shows the week in one row on a laptop. Same
// numbers as the week tab of the statistics window, only shorter titles.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { barStats, weekRows } from "../src/game/stats";
import { Sim } from "../src/sim/sim";

describe("week row in the power box", () => {
  it("shows the week tab's values under short titles, in this order", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3);
    for (const n of s.nodes.values()) n.pressure = 0;
    s.advance(10);
    s.totalExport = 12.4;
    s.totalCurtailed = 5.6;
    const week = new Map(weekRows(s).map((r) => [r.title, r]));
    const bar = barStats(s);
    expect(bar.map((r) => r.title)).toEqual(["Ökostrom", "CO₂-Budget", "Export", "Abgeregelt", "Nicht geliefert", "Versorgt"]);
    expect(bar[0].value).toBe(week.get("Ökostrom bisher")!.value);
    expect(bar[1].value).toBe(week.get("CO₂-Budget verbraucht")!.value);
    expect(bar[2].value).toBe("12 GWh");
    expect(bar[3].value).toBe("6 GWh");
    expect(bar[4].value).toBe(week.get("Nicht geliefert")!.value);
    expect(bar[5].value).toBe(week.get("Gebiete versorgt")!.value.replace(" von ", "/"));
    // A warning in the window is a warning in the box.
    expect(bar[5].alert).toBe(week.get("Gebiete versorgt")!.alert);
  });
});
