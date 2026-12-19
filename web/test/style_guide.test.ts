import { describe, expect, it } from "vitest";
import { Kind, LineSize } from "../src/sim/config";
import { guideSheets } from "../src/lab/style_guide_data";
import { makeStyleGuideFixture, setGuideIncident } from "../src/lab/style_guide_fixture";

describe("style guide", () => {
  it("prepares every map piece, line type, state and an upcoming area", () => {
    const { sim } = makeStyleGuideFixture();
    expect(new Set([...sim.nodes.values()].map((n) => n.kind))).toEqual(new Set(Object.values(Kind)));
    expect(new Set([...sim.lines.values()].map((line) => line.size))).toEqual(new Set(Object.values(LineSize)));
    const homes = [...sim.nodes.values()].filter((n) => n.kind === Kind.HOUSING);
    expect(homes.some((n) => n.rooftopPv > 0)).toBe(true);
    expect(homes.some((n) => n.demand > 0 && n.delivered === 0)).toBe(true);
    expect([...sim.nodes.values()].find((n) => n.kind === Kind.BATTERY)?.stored).toBe(20);
    expect(sim.h2Stored).toBe(30);
    expect(sim.areasAhead()).toHaveLength(1);
  });

  it("switches between isolated map incidents", () => {
    const { sim, targets } = makeStyleGuideFixture();
    for (const kind of ["storm", "outage", "spike"] as const) {
      setGuideIncident(sim, targets, kind);
      expect(sim.incidents).toHaveLength(1);
      expect(sim.incidents[0]).toMatchObject({ kind, target: targets[kind], phase: "on", endAt: sim.hourTotal + 3 });
    }
    setGuideIncident(sim, targets, "none");
    expect(sim.incidents).toEqual([]);
  });

  it("catalogues all seven sheets and their twelve cells", () => {
    const sheets = guideSheets();
    expect(sheets).toHaveLength(7);
    expect(sheets.every((sheet) => sheet.items.length === 12)).toBe(true);
    expect(new Set(sheets.map((sheet) => sheet.file)).size).toBe(7);
  });
});
