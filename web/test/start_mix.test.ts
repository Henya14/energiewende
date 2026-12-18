// Play-test 4: "Startbauwerke abhängig von Land und Startbedingungen". Every
// country starts with as many pieces as Germany (Dänemark: +3 HGÜ for the
// islands), but in its own mix. Balance 2026-12-17: on top, the new rules take
// a few pieces per country (balance.newRulesInventory) to set its difficulty.
import { countryById } from "../src/sim/countries";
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
const total = (inv: Partial<Record<string, number>>) => Object.values(inv).reduce((a: number, b) => a + (b ?? 0), 0);
/** The pieces the new rules add or take in this country (difficulty). */
const tuned = (c: string) => total(countryById(c)?.balance?.newRulesInventory ?? {});

describe("start mix per country", () => {
  const de = start("de");

  it("Germany keeps the basic mix (plus the Elektrolyseur every country gets, minus its difficulty pieces)", () => {
    const plus = countryById("de")?.balance?.newRulesInventory ?? {};
    const basic: Record<string, number> = { ...Config.START_INVENTORY_TOKENS, gas: Config.START_GAS, electrolyser: Config.H2_START, line_small: Config.START_INVENTORY_TOKENS.line_small - Config.MEDIUM_START, line_medium: Config.MEDIUM_START };
    for (const [k, v] of Object.entries(Config.START_LESS)) basic[k] -= v; // the Strompreis release: less at the start
    for (const [k, v] of Object.entries(plus)) basic[k] = Math.max(0, (basic[k] ?? 0) + (v ?? 0));
    expect(de).toEqual(basic);
  });

  for (const c of ["at", "dk", "fr", "it", "gb", "pl"]) {
    it(`${c}: as many pieces as Germany, nothing below zero`, () => {
      const inv = start(c);
      expect(total(inv) - tuned(c)).toBe(total(de) - tuned("de") + (c === "dk" ? 3 : 0));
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
