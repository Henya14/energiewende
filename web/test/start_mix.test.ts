// Play-test 4: "Startbauwerke abhängig von Land und Startbedingungen". Every
// country starts with as many pieces as Germany (Dänemark: +3 HGÜ for the
// islands), but in its own mix.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";

afterAll(() => Geo.setCountry("de"));

function start(country: string): Record<string, number> {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, 4, country);
  return s.inventory as Record<string, number>;
}
const total = (inv: Record<string, number>) => Object.values(inv).reduce((a, b) => a + b, 0);

describe("start mix per country", () => {
  const de = start("de");

  it("Germany keeps the basic mix (plus the gas plant and the Elektrolyseur every country gets)", () => {
    expect(de).toEqual({ ...Config.START_INVENTORY_TOKENS, gas: 1, electrolyser: Config.H2_START, line_small: Config.START_INVENTORY_TOKENS.line_small - Config.MEDIUM_START, line_medium: Config.MEDIUM_START });
  });

  for (const c of ["at", "dk", "fr", "it", "gb", "pl"]) {
    it(`${c}: as many pieces as Germany, nothing below zero`, () => {
      const inv = start(c);
      expect(total(inv)).toBe(total(de) + (c === "dk" ? 3 : 0));
      for (const v of Object.values(inv)) expect(v).toBeGreaterThanOrEqual(0);
    });
  }

  it("the mix fits the country", () => {
    expect(start("it").solar).toBeGreaterThan(de.solar);
    expect(start("at").battery).toBeGreaterThan(de.battery);
    expect(start("dk").wind).toBeGreaterThan(de.wind);
    expect(start("gb").wind).toBeGreaterThan(de.wind);
    expect(start("fr").coal).toBe(0);
    const pl = start("pl");
    expect(pl.coal).toBeGreaterThan(de.coal);
    expect(pl.wind + pl.solar).toBeLessThan(de.wind + de.solar);
  });
});
