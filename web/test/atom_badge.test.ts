// Sven, 2026-12-17: France gets an Atomausstieg badge instead of the hidden
// coal badge, and the week's last step is called "Weiter immer weiter".
import { afterEach, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";
import { achievementRows, achievementsInPlay, badgeFamilies } from "../src/game/achievements";
import { K } from "./gd_helpers";

function started(country: string): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, 4, country);
  return s;
}

afterEach(() => Geo.setCountry("de"));

describe("France: Atomausstieg", () => {
  it("the AKWs are the old plants; the family is called Atomausstieg", () => {
    const s = started("fr");
    const akw = [...s.nodes.values()].filter((n) => n.kind === K.NUCLEAR);
    expect(akw.length).toBeGreaterThan(0);
    expect(s.oldPlantsLeft()).toBe(akw.length);
    expect(achievementsInPlay(s).some((a) => a.family === "coal")).toBe(true);
    const fam = badgeFamilies(s).find((f) => f.id === "coal")!;
    expect(fam.title).toBe("Atomausstieg");
    expect(fam.steps[0].text).toBe("Ein AKW abschalten");
  });

  it("shutting an AKW down pays Strukturhilfe and counts for the badge, not for the coal score", () => {
    const s = started("fr");
    const akw = [...s.nodes.values()].find((n) => n.kind === K.NUCLEAR)!;
    const before = { ...s.inventory };
    expect(s.canShutDown(akw.id)).toBe(true);
    expect(s.shutdownCoal(akw.id)).toBe(true);
    expect(s.nodes.has(akw.id)).toBe(false);
    expect(s.nuclearShutdowns).toBe(1);
    expect(s.coalShutdowns).toBe(0);
    expect(s.achieved).toContain("coal_off");
    expect(Object.keys(Config.COAL_SHUTDOWN_REWARD).some((k) => (s.inventory[k] ?? 0) > (before[k] ?? 0))).toBe(true);
    expect(s.events.some((e) => e.text.startsWith("Atomausstieg Gold: alle AKW bis Ende Tag"))).toBe(true);
    // One plant per day, as with coal.
    const next = [...s.nodes.values()].find((n) => n.kind === K.NUCLEAR)!;
    expect(s.shutdownCoal(next.id)).toBe(false);
  });

  it("Germany keeps the coal badge; AKWs elsewhere cannot be shut down", () => {
    const s = started("de");
    expect(badgeFamilies(s).find((f) => f.id === "coal")!.title).toBe("Kohleausstieg");
    const akw = [...s.nodes.values()].find((n) => n.kind === K.NUCLEAR);
    if (akw !== undefined) expect(s.canShutDown(akw.id)).toBe(false);
  });
});

describe("Weiter immer weiter", () => {
  it("the week's gold step has its new name", () => {
    const s = started("de");
    expect(Config.ACHIEVEMENTS.find((a) => a.id === "week")!.title).toBe("Weiter immer weiter");
    expect(achievementRows(s).find((r) => r.id === "week")!.title).toBe("Weiter immer weiter");
  });
});
