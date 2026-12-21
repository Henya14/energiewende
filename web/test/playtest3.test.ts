// Play-test 3 (feedback of 2026-12-16): abroad hint, Baltic zone, storage at
// sea, where the power comes from, the end rating and the local highscores.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";
import { Game } from "../src/game/game";
import { HIGHSCORE_KEY, MAX_ENTRIES, entryFor, loadHighscores, recordHighscore, type HighscoreEntry } from "../src/game/highscores";
import { coalExitShare, EXPORT_FULL_DAY_GWH, exportShare, score, scoreLabel, supplyShare, weekLasted } from "../src/game/score";
import { MapView } from "../src/map/map_view";
import { badgeFamilies } from "../src/game/achievements";
import { FakeStorage, seeded } from "./fakes";
import { add, check, emptySim, K, SMALL, gridHere } from "./gd_helpers";

function entry(id: string, points: number, at = 1000, country = "de"): HighscoreEntry {
  return { id, score: points, at, mode: Config.Mode.TOKENS, won: true, day: 7, country };
}

describe("placing outside Germany", () => {
  it("names abroad and sea instead of 'Nur an Land'", () => {
    const s = emptySim();
    const france = s.placePreview(K.SOLAR, Geo.project(6.3, 48.9));
    check(!france.ok, "no solar park in France");
    expect(france.reason).toBe("Ausland: gebaut wird nur in Deutschland");
    const northSea = Geo.project(4.0, 54.0); // sea, outside the offshore zone
    expect(s.placePreview(K.SOLAR, northSea).reason).toBe("Auf See gehen nur Windparks und Speicher (in den Offshore-Zonen)");
    expect(s.placePreview(K.WIND, northSea).reason).toBe("Auf See nur in den Offshore-Zonen");
  });

  it("Speicher may go into an offshore zone, not elsewhere at sea", () => {
    const s = emptySim();
    check(s.placePreview(K.BATTERY, Geo.project(7.0, 54.35)).ok, "storage in the North Sea zone");
    check(!s.placePreview(K.BATTERY, Geo.project(4.0, 54.0)).ok, "storage outside the zones stays refused");
    check(!s.placePreview(K.HUB, Geo.project(7.0, 54.35)).ok, "a hub still not at sea");
  });

  it("the Baltic zone is bigger but leaves Rügen on land alone", () => {
    check(Geo.inOffshoreZone(Geo.project(12.6, 54.95)), "west of the old zone");
    check(Geo.inOffshoreZone(Geo.project(14.0, 55.1)), "east of the old zone");
    check(!Geo.inOffshoreZone(Geo.project(13.4, 54.3)), "south Rügen is not offshore");
  });
});

describe("where the power comes from", () => {
  /** coal -> hub -> town, plus a second town fed by a wind park on its own line. */
  function grid(): { s: Sim; coal: number; hub: number; town: number; wind: number; other: number; lines: number[] } {
    const s = emptySim();
    const coal = add(s, K.COAL, 300);
    coal.rated = 5.0;
    const hub = add(s, K.HUB, 420);
    const town = add(s, K.INDUSTRY, 540, 1.0);
    const wind = add(s, K.WIND, 800, 0.0, 1.0);
    const other = add(s, K.INDUSTRY, 900, 0.5);
    const lines = [
      [coal.id, hub.id],
      [hub.id, town.id],
      [wind.id, other.id],
    ].map(([a, b]) => {
      const p = s.buildLine(a, b, SMALL);
      check(p.ok, `line built (${p.reason})`);
      return [...s.lines.keys()].at(-1)!;
    });
    s.advance(0.05);
    return { s, coal: coal.id, hub: hub.id, town: town.id, wind: wind.id, other: other.id, lines };
  }

  it("a town lists the plant behind the hub, with the same GW the plant shows", () => {
    const g = grid();
    const from = g.s.origins(g.town);
    expect(from.map((o) => o[0])).toContain(g.coal);
    const back = g.s.destinations(g.coal).find((d) => d[0] === g.town);
    expect(back).toBeDefined();
    expect(from.find((o) => o[0] === g.coal)![1]).toBeCloseTo(back![1], 6);
  });

  it("the town lights its corridor, not the unrelated wind line", () => {
    const g = grid();
    const links = g.s.flowLinks(g.town);
    expect([...links.lines].sort()).toEqual([g.lines[0], g.lines[1]].sort());
    expect(links.nodes.map((n) => n[0])).not.toContain(g.wind);
  });

  it("a plant lights the towns it feeds; a hub lights nothing", () => {
    const g = grid();
    const links = g.s.flowLinks(g.coal);
    expect(links.nodes.map((n) => n[0])).toContain(g.town);
    expect(links.lines.has(g.lines[2])).toBe(false);
    expect(g.s.flowLinks(g.hub).nodes).toEqual([]);
    expect(g.s.flowLinks(12345).nodes).toEqual([]);
  });
});

describe("rating", () => {
  it("a clean week is 100, the parts add up", () => {
    const s = emptySim();
    s.state = "won";
    s.totalDelivered = 100;
    s.totalGreen = 100;
    s.co2Used = 0;
    s.co2Budget = 50;
    s.totalUnserved = 0;
    s.hourTotal = Config.DAYS_TO_WIN * 24;
    s.totalExport = Config.EXPORT_DAY_GWH * Config.DAYS_TO_WIN;
    const r = score(s);
    expect(r.total).toBe(100);
    expect(r.parts.reduce((a, p) => a + p.points, 0)).toBe(r.total);
  });

  it("a lost game counts only the part of the week it lasted", () => {
    const s = emptySim(Config.Mode.TOKENS, Config.START_HOUR);
    s.totalDelivered = 100;
    s.totalGreen = 100;
    s.co2Budget = 50;
    s.state = "lost";
    const span = Config.DAYS_TO_WIN * 24 - Config.START_HOUR;
    s.hourTotal = Config.START_HOUR + span / 2;
    expect(weekLasted(s)).toBeCloseTo(0.5, 6);
    // Each part is rounded on its own (they add up on screen):
    // green 18 + CO₂ 10 + supply 10 + coal 5 (no plants on the map) + export 0 + week 5.
    expect(score(s).total).toBe(48);
  });

  it("shutting down old coal plants and exporting earn points", () => {
    const g = new Sim();
    g.start(Config.Mode.TOKENS, 3, "de");
    expect(g.oldCoalLeft()).toBe(2);
    expect(coalExitShare(g)).toBe(0);
    const coal = [...g.nodes.values()].find((n) => n.kind === K.COAL)!;
    expect(g.shutdownCoal(coal.id)).toBe(true);
    expect(coalExitShare(g)).toBe(0.5);
    g.hourTotal = Config.START_HOUR + 48;
    g.totalExport = EXPORT_FULL_DAY_GWH; // the full day's export in two days
    expect(exportShare(g)).toBeCloseTo(0.5, 6);
    const parts = Object.fromEntries(score(g).parts.map((p) => [p.title, p.max]));
    expect(parts["Kohleausstieg"]).toBe(10);
    expect(parts["Export"]).toBe(5);
  });

  it("supply hits zero at 5 % of the power missing (play-test 4: harder rating), and is full up to 0.5 % (2026-12-21)", () => {
    const s = emptySim();
    s.totalDelivered = 95;
    s.totalUnserved = 5;
    expect(supplyShare(s)).toBe(0);
    s.totalUnserved = 2.75; // half way from 0.5 % to 5 %
    s.totalDelivered = 97.25;
    expect(supplyShare(s)).toBeCloseTo(0.5, 9);
    s.totalUnserved = 0.5;
    s.totalDelivered = 99.5;
    expect(supplyShare(s)).toBe(1);
    s.totalUnserved = 0;
    expect(supplyShare(s)).toBe(1);
  });

  it("play-test 4: a good but not great week is no longer 'Profi', and every part says where full points start", () => {
    const s = emptySim();
    s.state = "won";
    s.hourTotal = Config.DAYS_TO_WIN * 24;
    // 66 % green, half the CO₂ budget used, 1 % missing, no export.
    s.totalDelivered = 99;
    s.totalUnserved = 1;
    s.totalGreen = 0.66 * 99;
    s.co2Budget = 100;
    s.co2Used = 50;
    const r = score(s);
    const pts = Object.fromEntries(r.parts.map((p) => [p.title, p.points]));
    expect(pts["Ökostrom-Anteil"]).toBe(Math.round(35 * 0.6)); // 60 % of the way from 30 % to 90 %
    expect(pts["CO₂-Budget übrig"]).toBe(Math.round(20 * 0.5)); // 50 % left: half way from 20 % to 80 %
    expect(pts["Versorgung"]).toBe(Math.round(20 * (1 - 0.5 / 4.5))); // 1 % missing: 0.5 of the 4.5 points from full to zero
    expect(r.label).not.toBe("Energiewende-Profi");
    expect(r.total).toBeLessThan(80);
    expect(r.parts.find((p) => p.title === "Ökostrom-Anteil")!.hint).toBe("66 % · Punkte ab 30 %, voll ab 90 %");
    for (const p of r.parts) expect(p.hint).not.toBe("");
  });

  it("the labels: Profi only from 92", () => {
    expect(scoreLabel(91)).toBe("Sehr gut");
    expect(scoreLabel(92)).toBe("Energiewende-Profi");
    expect(scoreLabel(79)).toBe("Gut");
    expect(scoreLabel(44)).toBe("Da geht noch was");
  });
});

describe("local highscores", () => {
  it("keeps the best ten, best first, and says the place", () => {
    const st = new FakeStorage();
    for (let i = 0; i < MAX_ENTRIES; i++) recordHighscore(st, entry(`e${i}`, 10 + i, i));
    const r = recordHighscore(st, entry("new", 15, 99));
    // 19, 18, 17, 16, then the older 15 before the new one (equal: earlier first).
    expect(r.rank).toBe(6);
    const list = loadHighscores(st);
    expect(list.length).toBe(MAX_ENTRIES);
    expect(list[0].score).toBe(19);
    expect(list.map((e) => e.id)).not.toContain("e0"); // the worst dropped out
  });

  it("a score below the top ten writes nothing", () => {
    const st = new FakeStorage();
    for (let i = 0; i < MAX_ENTRIES; i++) recordHighscore(st, entry(`e${i}`, 50, i));
    const writes = st.writes;
    const r = recordHighscore(st, entry("low", 3));
    expect(r).toMatchObject({ rank: 0, saved: true });
    expect(st.writes).toBe(writes);
  });

  it("the same id twice adds it once", () => {
    const st = new FakeStorage();
    const e = entry("same", 70);
    const a = recordHighscore(st, e);
    const b = recordHighscore(st, e);
    expect(a.rank).toBe(1);
    expect(b.rank).toBe(1);
    expect(loadHighscores(st).length).toBe(1);
  });

  it("a refused write keeps the old list and says it was not saved", () => {
    const st = new FakeStorage();
    recordHighscore(st, entry("old", 40));
    st.failing = true;
    const r = recordHighscore(st, entry("new", 90));
    expect(r).toMatchObject({ rank: 0, saved: false });
    st.failing = false;
    expect(loadHighscores(st).map((e) => e.id)).toEqual(["old"]);
  });

  it("broken stored entries are dropped, good ones kept", () => {
    const st = new FakeStorage();
    st.setItem(HIGHSCORE_KEY, JSON.stringify([entry("ok", 60), { id: "bad", score: 500 }, null, entry("ok", 61)]));
    expect(loadHighscores(st).map((e) => e.id)).toEqual(["ok"]);
    st.setItem(HIGHSCORE_KEY, "{not json");
    expect(loadHighscores(st)).toEqual([]);
  });

  it("the game records an ended game once, even when the end shows again", () => {
    const st = new FakeStorage();
    const g = new Game(new MapView(), { storage: st, channel: null, random: seeded(3) });
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    s.state = "lost";
    s.endReason = "Blackout";
    g.tick(0.016);
    const o = g.overlay;
    expect(o.kind).toBe("end");
    if (o.kind !== "end") return;
    expect(o.record.saved).toBe(true);
    // Feedback from the end screen and back: the end is shown again.
    g.showOverlay({ kind: "feedback", back: "end" });
    g.escape();
    g.tick(0.016);
    expect(loadHighscores(st).length).toBe(1);
    expect(g.highscores().length).toBe(1);
  });

  it("entryFor keeps the day inside the week", () => {
    const s = emptySim();
    s.state = "won";
    expect(entryFor("x", score(s), 1, 0, true, 8).day).toBe(Config.DAYS_TO_WIN);
  });
});

describe("badges: bronze, silver, gold", () => {
  function tiered(): Sim {
    const s = emptySim();
    s.classicRules = false;
    s.inventory = { line_small: 9, line_big: 9, wind: 9, solar: 9, battery: 9, hub: 9, buerger_pv: 0 };
    return s;
  }

  it("every family has exactly one bronze, silver and gold, ids unique", () => {
    const ids = new Set(Config.ACHIEVEMENTS.map((a) => a.id));
    expect(ids.size).toBe(Config.ACHIEVEMENTS.length);
    for (const f of Config.ACHIEVEMENT_FAMILIES) {
      expect(Config.ACHIEVEMENTS.filter((a) => a.family === f.id).map((a) => a.tier).sort()).toEqual([1, 2, 3]);
    }
  });

  it("four solar parks give bronze and silver, each reward once; undo takes silver back", () => {
    const s = tiered();
    const spots = [[11.0, 48.4], [11.6, 48.6], [12.2, 48.7], [10.6, 48.9]];
    for (const [lon, lat] of spots) {
      gridHere(s, Geo.project(lon, lat)); // badges count parks on the grid only
      check(s.place(K.SOLAR, Geo.project(lon, lat)).ok, `solar at ${lon}`);
    }
    expect(s.achieved).toContain("solar_2");
    expect(s.achieved).toContain("solar_4");
    expect(s.achieved).not.toContain("solar_6");
    const sun = badgeFamilies(s).find((f) => f.id === "sun")!;
    expect(sun.reached).toBe(2);
    expect(s.undo().ok).toBe(true);
    expect(s.achieved).not.toContain("solar_4");
    expect(s.achieved).toContain("solar_2");
  });

  it("gold storage builds on silver: 4 Speicher on the grid, one at sea; the big badge shows it", () => {
    const s = tiered();
    const sea = Geo.project(7.0, 54.35);
    gridHere(s, sea);
    check(s.place(K.BATTERY, sea).ok, "storage at sea");
    // Henrik, 2026-12-17: one at sea alone is no longer gold.
    expect(s.achieved).not.toContain("battery_sea");
    for (const [lon, lat] of [[11.0, 48.4], [11.6, 48.6], [12.2, 48.7]]) {
      gridHere(s, Geo.project(lon, lat));
      check(s.place(K.BATTERY, Geo.project(lon, lat)).ok, `storage at ${lon}`);
    }
    expect(s.achieved).toEqual(expect.arrayContaining(["battery_2", "battery_4", "battery_sea"]));
    expect(badgeFamilies(s).find((f) => f.id === "storage")!.reached).toBe(3);
  });

  it("classic rules (Godot, golden traces) never unlock the new ones", () => {
    const s = emptySim(); // classic
    s.inventory = { line_small: 9, line_big: 9, wind: 9, solar: 9, battery: 9, hub: 9, buerger_pv: 0 };
    for (const [lon, lat] of [[11.0, 48.4], [11.6, 48.6], [12.2, 48.7], [10.6, 48.9]]) s.place(K.SOLAR, Geo.project(lon, lat));
    expect(s.achieved).toEqual(["solar_2"]);
  });

  it("the end of a day unlocks the day steps and the green tiers by share", () => {
    const s = tiered();
    s.dayDelivered = 10;
    s.dayGreen = 9; // 90 %
    s._endOfDay(2);
    expect(s.achieved).toEqual(expect.arrayContaining(["eco_day", "eco_day_70", "eco_day_85", "day_3"]));
    expect(s.achieved).not.toContain("day_5");
  });
});
