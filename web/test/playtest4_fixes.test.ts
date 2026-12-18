// Play-test 4 (evening of 16 Dec): the bugs fixed without a design decision.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Game } from "../src/game/game";
import { cardText, cardTitle, toolHelp, windWhere } from "../src/game/hud_text";
import { MapView } from "../src/map/map_view";
import * as Geo from "../src/sim/geo";
import { setLangForTest } from "../src/i18n";
import { FakeStorage, seeded } from "./fakes";

afterAll(() => {
  Geo.setCountry("de");
  setLangForTest("de");
});

function game(country: string): Game {
  const g = new Game(new MapView(), { storage: new FakeStorage(), channel: null, random: seeded(7) });
  g.startGame(Config.Mode.TOKENS, 5, country);
  return g;
}

describe("the power beads follow the game speed", () => {
  // "When you speed the game up, the power does not flow faster, that confuses."
  it("1× flows at normal speed, 2× twice as fast, 0.5× half as fast", () => {
    const g = game("de");
    const at = (speed: number): number => {
      g.selectSpeed(speed);
      return g.flowRate;
    };
    expect(at(2)).toBe(1.0);
    expect(at(3)).toBe(2.0);
    expect(at(1)).toBe(0.5);
  });

  it("paused: the beads stand still", () => {
    const g = game("de");
    g.selectSpeed(0);
    expect(g.flowRate).toBe(0.0);
  });
});

describe("texts and cards per country", () => {
  setLangForTest("de");

  it("the wind cards say where wind is strong in this country", () => {
    Geo.setCountry("de");
    expect(windWhere()).toBe("Stark im Norden und auf See.");
    Geo.setCountry("it");
    expect(windWhere()).toBe("Stark im Süden und auf See.");
    Geo.setCountry("at");
    expect(windWhere()).toBe("Stark im Norden.");
    expect(cardText("wind", "x")).toBe("Stark im Norden.");
    expect(cardText("s_wind", "x")).toBe("Stark im Norden.");
    expect(cardText("solar", "Stark im Süden, nachts nichts.")).toBe("Stark im Süden, nachts nichts.");
  });

  it("Austria (no sea): no sea in the wind help, the offshore package is a wind package", () => {
    Geo.setCountry("at");
    expect(toolHelp("wind").text).not.toContain("See");
    expect(cardTitle("deal_offshore", "Offshore-Paket")).toBe("Wind-Paket");
    Geo.setCountry("de");
    expect(toolHelp("wind").text).toContain("Offshore-Zonen");
    expect(cardTitle("deal_offshore", "Offshore-Paket")).toBe("Offshore-Paket");
  });

  it("the HVDC help no longer speaks of Germany's north-south way", () => {
    expect(toolHelp("line_big").text).not.toContain("Nord nach Süd");
  });

  it("the electrolyser help says the hydrogen store is shared and grows with each one", () => {
    expect(toolHelp("electrolyser").text).toContain("jeder weitere macht ihn größer");
  });
});
