// Play-test 5 (morning of 17 Dec): border labels, the offshore package, the
// shorter Dunkelflaute.
import { afterEach, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Sim } from "../src/sim/sim";
import { plateLines, setLangForTest } from "../src/i18n";
import { LabelLayout, PLATE_H, PLATE_LINE_H } from "../src/map/layout";
import { fakeMeasure } from "../src/map/map_view";

afterEach(() => setLangForTest("de"));

describe("border point labels", () => {
  it("read Import/Export above the country, in both languages", () => {
    expect(plateLines("Import Alpen")).toEqual(["Import/Export", "Alpen"]);
    expect(plateLines("Import Frankreich")).toEqual(["Import/Export", "Frankreich"]);
    setLangForTest("en");
    expect(plateLines("Import Frankreich")).toEqual(["Import/export", "France"]);
  });

  it("other names stay on one line", () => {
    expect(plateLines("Berlin")).toEqual(["Berlin"]);
  });

  it("a two-line plate is as wide as its longer line and one line taller", () => {
    const lay = new LabelLayout(fakeMeasure);
    const one = lay.rowSize({ text: "Import/Export", style: "plate" });
    const two = lay.rowSize({ text: "Import/Export Alpen", style: "plate", lines: ["Import/Export", "Alpen"] });
    expect(two.w).toBe(one.w);
    expect(two.h).toBe(PLATE_H + PLATE_LINE_H);
  });
});

describe("offshore package", () => {
  it("costs something: no HVDC line, two small lines go", () => {
    const deal = Config.UPGRADES.find((u) => u.id === "deal_offshore")!;
    expect(deal.give).toEqual({ wind: 3 });
    expect(deal.take).toEqual({ line_small: 2 });
  });

  it("taking it leaves the stock with 3 more wind farms, 2 fewer small lines and the same HVDC lines", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3);
    const deal = Config.UPGRADES.find((u) => u.id === "deal_offshore")!;
    const before = { ...s.inventory };
    s.state = "upgrade";
    s.upgradeChoices = [deal];
    s.supplyChoices = [{ title: "", give: {} } as never];
    s.chooseUpgrade(0, 0);
    expect(s.inventory.wind).toBe(before.wind + 3);
    expect(s.inventory.line_small).toBe(before.line_small - 2);
    expect(s.inventory.line_big ?? 0).toBe(before.line_big ?? 0);
  });
});

describe("Dunkelflaute", () => {
  it("lasts 24 hours and ends a day after it starts", () => {
    expect(Config.LULL_HOURS).toBe(24);
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3);
    const from = s.lullFrom;
    expect(s.inLull(from + 23.5)).toBe(true);
    expect(s.inLull(from + 24)).toBe(false);
    expect(s.events.some((e) => e.text.includes("Dunkelflaute, 24 Stunden"))).toBe(true);
  });
});
