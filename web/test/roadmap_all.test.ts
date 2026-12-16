// Review of feat/roadmap-all: where two roadmap features meet, or where the
// player sees a number that does not match what the game counts.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";
import { score, supplyShare, WEIGHTS } from "../src/game/score";
import { statsText } from "../src/game/game";

afterAll(() => Geo.setCountry("de"));

describe("Lastabwurf in the rating (r4 meets the score)", () => {
  it("the supply hint names the switched-off power that cost the points", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 5, "de");
    s.state = "won";
    s.totalDelivered = 1000.0;
    s.totalUnserved = 0.0;
    s.totalShed = 20.0; // 2 % of the asked power, switched off by Lastabwurf
    const part = score(s).parts.find((p) => p.title === "Versorgung")!;
    expect(supplyShare(s)).toBeLessThan(1.0);
    expect(part.points).toBeLessThan(WEIGHTS.supply);
    // Before: "0 % fehlte" next to fewer than full points.
    expect(part.hint).not.toMatch(/^0 % fehlte/);
    expect(part.hint).toContain("2,0 % fehlte");
    expect(part.hint).toContain("Lastabwurf");
  });

  it("without Lastabwurf the hint stays as it was", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 5, "de");
    s.state = "won";
    s.totalDelivered = 990.0;
    s.totalUnserved = 10.0;
    const part = score(s).parts.find((p) => p.title === "Versorgung")!;
    expect(part.hint).toBe("1,0 % fehlte · null Punkte ab 5 %");
  });

  it("the end screen numbers list the switched-off power", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 5, "de");
    expect(statsText(s)).not.toContain("Lastabwurf");
    s.totalShed = 12.4;
    expect(statsText(s)).toContain("\nLastabwurf: 12 GWh\n");
  });
});
