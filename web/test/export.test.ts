// Export: green power left after the storage goes to the border points.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { add, BIG, emptySim, K } from "./gd_helpers";

/** A wind park at full wind, one border point, nothing else to feed. */
function surplus(classic: boolean) {
  const s = emptySim();
  s.classicRules = classic;
  const w = add(s, K.WIND, 300);
  w.rated = 4.0;
  const b = add(s, K.IMPORT, 360);
  b.stored = Config.IMPORT_DAY_GWH;
  b.exportLeft = Config.EXPORT_DAY_GWH;
  expect(s.buildLine(w.id, b.id, BIG).ok).toBe(true);
  // Fixed yield, so the test does not depend on the weather.
  s._updatePowerValues = () => {
    for (const n of s.nodes.values()) {
      n.available = n.kind === K.WIND ? 4.0 : n.kind === K.IMPORT ? Config.RATED[K.IMPORT] : 0.0;
      n.demand = 0.0;
    }
  };
  return { s, w, b };
}

describe("export", () => {
  it("surplus goes abroad instead of being curtailed", () => {
    const { s, w, b } = surplus(false);
    s.solve(1.0);
    expect(s.nowExport).toBeCloseTo(Config.RATED[K.IMPORT], 3);
    expect(b.exported).toBeCloseTo(Config.RATED[K.IMPORT], 3);
    expect(w.curtailed).toBeCloseTo(4.0 - Config.RATED[K.IMPORT], 3);
    expect(s.totalExport).toBeCloseTo(Config.RATED[K.IMPORT], 3);
    expect(b.exportLeft).toBeCloseTo(Config.EXPORT_DAY_GWH - Config.RATED[K.IMPORT], 3);
    // The border point is a destination of the park (the map highlights it).
    expect(s.destinations(w.id).map(([id]) => id)).toContain(b.id);
  });

  it("the daily limit holds and midnight refills it", () => {
    const { s, b } = surplus(false);
    for (let i = 0; i < 40; i++) s.solve(1.0);
    expect(s.totalExport).toBeCloseTo(Config.EXPORT_DAY_GWH, 3);
    expect(b.exportLeft).toBe(0);
    expect(s.nowExport).toBe(0);
    s._endOfDay(1);
    expect(b.exportLeft).toBe(Config.EXPORT_DAY_GWH);
  });

  it("the Godot rules export nothing (golden traces)", () => {
    const { s, w } = surplus(true);
    s.solve(1.0);
    expect(s.nowExport).toBe(0);
    expect(s.totalExport).toBe(0);
    expect(w.curtailed).toBeCloseTo(4.0, 3);
  });
});
