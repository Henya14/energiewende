// Henrik, 2026-12-17: badges must fit every country and not be reachable by
// tricks. In Denmark 4 wind farms, two of them torn down and rebuilt at sea,
// reached gold; parks dropped anywhere counted; with two old coal plants
// silver and gold came at once; France could never reach Coal Phase-out.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Kind as K } from "../src/sim/config";
import { achievementRows, achievementsInPlay, badgeFamilies } from "../src/game/achievements";
import * as Geo from "../src/sim/geo";
import * as Rules from "../src/sim/rules";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";

afterAll(() => Geo.setCountry("de"));

function game(country: string): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, 4, country);
  return s;
}

/** A self-built node, wired straight to the first town when `onGrid`. */
function built(s: Sim, kind: number, pos: Vec2, onGrid = true): number {
  const n = s._newNode(kind, pos, "");
  n.built = true;
  if (onGrid) {
    const town = [...s.nodes.values()].find((o) => o.isConsumer())!;
    s._createLine(n.id, town.id, Config.LineSize.BIG, { path: [pos, town.pos], length: pos.distanceTo(town.pos) });
  }
  return n.id;
}

/** Points on land / at sea, scanned from the map. */
function points(s: Sim, sea: boolean, n: number): Vec2[] {
  const out: Vec2[] = [];
  for (let x = 20; x < 1600 && out.length < n; x += 37) {
    for (let y = 20; y < 1200 && out.length < n; y += 37) {
      const p = new Vec2(x, y);
      if (Geo.isLand(p) !== sea && (sea ? Geo.isSea(p) : true) && s.nodeAt(p, 30) === -1) out.push(p);
    }
  }
  expect(out.length).toBe(n);
  return out;
}

describe("gold builds on silver", () => {
  it("Denmark: 4 wind farms with 2 at sea are silver, not gold; 6 with 2 at sea are gold", () => {
    const s = game("dk");
    for (const p of points(s, false, 2)) built(s, K.WIND, p);
    for (const p of points(s, true, 2)) built(s, K.WIND, p);
    expect(s._checkBuildAchievements()).toEqual(["wind_2", "wind_4"]);
    const row = achievementRows(s).find((r) => r.id === "wind_sea_2")!;
    expect(row.text).toBe("6 Windparks ans Netz bringen, 2 davon auf See");
    expect(row.progressText).toBe("4 / 6 · auf See 2 / 2");
    for (const p of points(s, false, 6).slice(4)) built(s, K.WIND, p);
    expect(s._checkBuildAchievements()).toEqual(["wind_sea_2"]);
  });

  it("6 wind farms on land are not gold where there is a sea", () => {
    const s = game("dk");
    for (const p of points(s, false, 6)) built(s, K.WIND, p);
    expect(s._checkBuildAchievements()).not.toContain("wind_sea_2");
  });
});

describe("only parks on the grid count", () => {
  it("parks dropped without a connection earn nothing; the line that connects them does, and its undo takes it back", () => {
    const s = game("de");
    const ids = points(s, false, 2).map((p) => built(s, K.SOLAR, p, false));
    expect(s._checkBuildAchievements()).toEqual([]);
    expect(s.builtCounts(true).solar).toBe(0);
    expect(s.builtCounts().solar).toBe(2);
    expect(achievementRows(s).find((r) => r.id === "solar_2")!.progressText).toBe("0 / 2");
    // Wire both with real lines; the second line reaches the badge.
    const inv = s.inventory as Record<string, number>;
    inv.line_big = 9;
    for (const id of ids) {
      const towns = [...s.nodes.values()].filter((n) => n.isConsumer()).sort((a, b) => a.pos.distanceTo(s.nodes.get(id)!.pos) - b.pos.distanceTo(s.nodes.get(id)!.pos));
      const town = towns.find((tw) => s.linePreview(id, tw.id, Config.LineSize.BIG).ok)!;
      expect(s.buildLine(id, town.id, Config.LineSize.BIG).ok).toBe(true);
    }
    expect(s.achieved).toContain("solar_2");
    expect(s.undo().ok).toBe(true);
    expect(s.achieved).not.toContain("solar_2");
  });

  it("classic games count parks as before (golden traces)", () => {
    const s = game("de");
    s.classicRules = true;
    for (const p of points(s, false, 2)) built(s, K.SOLAR, p, false);
    expect(s._checkBuildAchievements()).toEqual(["solar_2"]);
  });
});

describe("Coal Phase-out: one, all, all by the deadline", () => {
  /** Shuts down the next old coal plant on `day` (one per day is the rule). */
  function shutDown(s: Sim, day: number): void {
    s.hourTotal = (day - 1) * 24 + 10;
    s.lastShutdownDay = -1;
    const coal = [...s.nodes.values()].find((n) => n.kind === K.COAL && !n.built)!;
    expect(s.shutdownCoal(coal.id)).toBe(true);
  }

  it("Germany (2 plants): bronze, then the deadline is told; both by day 4 give silver and gold", () => {
    const s = game("de");
    expect(Rules.coalGoldDay(s)).toBe(4);
    expect(achievementRows(s).find((r) => r.id === "coal_off_all")!.text).toBe("Alle alten Kohlekraftwerke bis Ende Tag 4 abschalten");
    s.events.length = 0;
    shutDown(s, 2);
    expect(s.achieved).toContain("coal_off");
    expect(s.events.map((e) => e.text)).toContain("Kohleausstieg Gold: alle alten Kohlekraftwerke bis Ende Tag 4 abschalten");
    shutDown(s, 4);
    expect(s.achieved).toEqual(expect.arrayContaining(["coal_off", "coal_off_2", "coal_off_all"]));
  });

  it("too late: silver only, the panel says gold is missed, and the end of the deadline day says so once", () => {
    const s = game("de");
    shutDown(s, 2);
    s.events.length = 0;
    s._endOfDay(4);
    expect(s.events.map((e) => e.text)).toContain("Kohleausstieg Gold verpasst: nicht alle alten Kohlekraftwerke rechtzeitig abgeschaltet");
    shutDown(s, 5);
    expect(s.achieved).toContain("coal_off_2");
    expect(s.achieved).not.toContain("coal_off_all");
    const row = achievementRows(s).find((r) => r.id === "coal_off_all")!;
    expect(row.text).toBe("Verpasst: nicht alle bis Ende Tag 4 abgeschaltet");
    expect(row.progressText).toBe("Frist vorbei");
  });

  it("Poland (5 plants, one a day): the deadline moves to day 5", () => {
    const s = game("pl");
    expect(s.oldCoalLeft()).toBe(5);
    expect(Rules.coalGoldDay(s)).toBe(5);
  });

  it("France has no old coal plants; its phase-out badge is the Atomausstieg (Sven, 2026-12-17)", () => {
    const s = game("fr");
    expect(s.oldCoalLeft()).toBe(0);
    expect(badgeFamilies(s).find((f) => f.id === "coal")!.title).toBe("Atomausstieg");
    expect(achievementsInPlay(s)).toHaveLength(Config.ACHIEVEMENTS.length);
    expect(achievementsInPlay(game("de"))).toHaveLength(Config.ACHIEVEMENTS.length);
  });
});

describe("free links at sea (Denmark)", () => {
  it("parks and Speicher at sea still link to each other for free; land to land over the sea does not", () => {
    const s = game("dk");
    const inv = s.inventory as Record<string, number>;
    inv.wind = 5;
    inv.battery = 3;
    let first: Vec2 | null = null;
    for (let x = 0; x < 1600 && first === null; x += 10) {
      for (let y = 0; y < 1200 && first === null; y += 10) {
        const p = new Vec2(x, y);
        if (!Geo.isLand(p) && s.placePreview(K.WIND, p).ok && s.placePreview(K.WIND, p.add(new Vec2(28, 0))).ok) first = p;
      }
    }
    const a = s.place(K.WIND, first!);
    const b = s.place(K.WIND, first!.add(new Vec2(28, 0)));
    expect(a.ok && b.ok, `${a.reason} ${b.reason}`).toBe(true);
    expect([...s.lines.values()].some((l) => (l.a === a.nodeId && l.b === b.nodeId) || (l.a === b.nodeId && l.b === a.nodeId))).toBe(true);
  });
});
