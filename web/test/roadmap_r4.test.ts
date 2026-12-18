// Roadmap r4: Blackout in Stufen + Lastabwurf. A short city first warns in
// yellow, then turns red with a countdown that matches the real loss time;
// Lastabwurf takes an industry off the grid for SHED_HOURS so its power
// reaches the city, at a visible cost and with a cooldown.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import * as Blackout from "../src/sim/blackout";
import { Sim } from "../src/sim/sim";
import { fromJson, toJson } from "../src/sim/save";
import { supplyShare } from "../src/game/score";
import { LabelLayout, type LayoutState } from "../src/map/layout";
import { Game } from "../src/game/game";
import { MapView } from "../src/map/map_view";
import { FakeStorage, seeded } from "./fakes";
import { BIG, K, add, emptySim } from "./gd_helpers";

// These tests time a blackout at a steady demand, with the curves of before
// 2026-12-18; the new ones are tested in price.test.ts.
beforeAll(() => {
  vi.spyOn(Sim.prototype, "industryCurve").mockReturnValue(1.0);
  vi.spyOn(Sim.prototype, "homeCurve").mockImplementation((h) => Sim.housingCurve(h));
});
afterAll(() => {
  vi.restoreAllMocks();
  Geo.setCountry("de");
});

const DT = Config.TICK_HOURS;

/** Empty sim with the new rules (emptySim is set up for the Godot rules). */
function newRules(): Sim {
  const s = emptySim();
  s.classicRules = false;
  return s;
}

/** Ticks until `stop` is true (or the game ends); returns the game hours run. */
function runUntil(s: Sim, stop: () => boolean, maxHours = 48): number {
  const from = s.hourTotal;
  while (!stop() && s.state === "running" && s.hourTotal - from < maxHours) s.advance(DT);
  return s.hourTotal - from;
}

/** A town without any supply: it gets 0 % the whole time. */
function lonelyTown(s: Sim) {
  return add(s, K.HOUSING, 400, 2.0);
}

/** Coal (4 GW) -> industry (3 GW) -> town (2 GW base). The shortest path
 * serves the industry first, so the town is the one that goes short. */
function chain(s: Sim) {
  const coal = add(s, K.COAL, 300);
  coal.rated = 4.0;
  const ind = add(s, K.INDUSTRY, 360, 3.0);
  const town = add(s, K.HOUSING, 420, 2.0);
  expect(s.buildLine(coal.id, ind.id, BIG).ok).toBe(true);
  expect(s.buildLine(ind.id, town.id, BIG).ok).toBe(true);
  s.solve(0.0);
  return { coal, ind, town };
}

describe("r4 · Blackout in Stufen", () => {
  it("a town without power: yellow after one step, red after 3 h, lost after 6 h", () => {
    const s = newRules();
    const town = lonelyTown(s);
    s.solve(0.0);
    expect(town.blackoutStage).toBe(Blackout.STAGE_OK);
    s.advance(DT);
    expect(town.blackoutStage).toBe(Blackout.STAGE_YELLOW);
    const toRed = DT + runUntil(s, () => town.blackoutStage === Blackout.STAGE_RED);
    // 50 % pressure at 1/6 per hour of full outage: 3 h (to the step, float sums).
    expect(toRed).toBeGreaterThanOrEqual(3.0 - 1e-9);
    expect(toRed).toBeLessThanOrEqual(3.0 + DT + 1e-9);
    const toLoss = toRed + runUntil(s, () => false);
    expect(s.state).toBe("lost");
    expect(toLoss).toBeGreaterThanOrEqual(Config.FAIL_HOURS - 1e-9);
    expect(toLoss).toBeLessThanOrEqual(Config.FAIL_HOURS + DT + 1e-9);
  });

  it("going red shows one toast with the countdown, and it names Lastabwurf", () => {
    const s = newRules();
    const town = lonelyTown(s);
    s.solve(0.0);
    runUntil(s, () => town.blackoutStage === Blackout.STAGE_RED);
    const reds = s.events.filter((e) => e.text.startsWith("Blackout droht"));
    expect(reds).toHaveLength(1);
    expect(reds[0].text).toContain(town.name);
    expect(reds[0].text).toContain("Lastabwurf");
    expect(reds[0].text).toMatch(/noch 3\.0 h|noch 2\.9 h/);
    expect(reds[0].pos).toBe(town.pos);
    s.advance(DT * 4);
    expect(s.events.filter((e) => e.text.startsWith("Blackout droht"))).toHaveLength(1); // once, not every step
  });

  it("the countdown matches the real loss time (no supply and half supply)", () => {
    for (const [rated, want] of [[0.0, 3.0], [1.5, 6.0]] as const) {
      const s = newRules();
      const coal = add(s, K.COAL, 300);
      coal.rated = rated > 0 ? rated : 0.0001; // 0 means "default" for rated
      const ind = add(s, K.INDUSTRY, 360, 3.0);
      expect(s.buildLine(coal.id, ind.id, BIG).ok).toBe(true);
      s.solve(0.0);
      runUntil(s, () => ind.blackoutStage === Blackout.STAGE_RED);
      const shown = Blackout.hoursToBlackout(ind);
      const real = runUntil(s, () => false);
      expect(s.state, `rated ${rated}`).toBe("lost");
      // Demand grows a little over the hours, so the real time is a bit shorter.
      expect(Math.abs(real - shown), `rated ${rated}: shown ${shown}, real ${real}`).toBeLessThanOrEqual(0.15);
      expect(shown).toBeGreaterThan(want - 0.3);
      expect(shown).toBeLessThan(want + 0.3);
    }
  });

  it("the map shows the countdown at the red town", () => {
    const s = newRules();
    const town = lonelyTown(s);
    s.solve(0.0);
    const v: LayoutState = { sim: s, hoverNode: -1, selectedNode: -1, infoLine: -1, hoverLine: -1, showAllNumbers: false, showZoneKind: -1 };
    s.advance(DT * 8);
    expect(LabelLayout.nodeRows(v, town)[0].text).toMatch(/^fehlt/); // yellow: the old badge
    runUntil(s, () => town.blackoutStage === Blackout.STAGE_RED);
    const row = LabelLayout.nodeRows(v, town)[0];
    expect(row.style).toBe("badge");
    expect(row.text).toMatch(/^Blackout in (3\.0|2\.9) h/);
  });

  it("supply coming back walks the stage back: red -> yellow -> ok", () => {
    const s = newRules();
    const { coal, ind, town } = chain(s);
    ind.baseDemand = 4.0; // takes all the coal: the town gets nothing
    s.solve(0.0);
    runUntil(s, () => town.blackoutStage === Blackout.STAGE_RED);
    expect(s.state).toBe("running");
    coal.rated = 9.0; // enough for both now
    s.advance(DT);
    expect(town.servedRatio()).toBe(1.0);
    expect(town.blackoutStage).toBe(Blackout.STAGE_YELLOW);
    const back = DT + runUntil(s, () => town.blackoutStage === Blackout.STAGE_OK);
    // From 50 % at 1/RECOVER_HOURS per hour: 5 h.
    expect(back).toBeGreaterThanOrEqual(5.0 - DT - 1e-9);
    expect(back).toBeLessThanOrEqual(5.0 + DT + 1e-9);
  });
});

describe("r4 · Lastabwurf", () => {
  it("frees the industry's power for the town, and a town that would be lost survives", () => {
    // Without Lastabwurf: the town blacks out.
    const base = newRules();
    const b = chain(base);
    runUntil(base, () => b.town.blackoutStage === Blackout.STAGE_RED);
    const redAt = base.hourTotal;
    runUntil(base, () => false);
    expect(base.state).toBe("lost");
    const lostAt = base.hourTotal;

    // Same grid, Lastabwurf when the town turns red.
    const s = newRules();
    const { ind, town } = chain(s);
    runUntil(s, () => town.blackoutStage === Blackout.STAGE_RED);
    expect(s.hourTotal).toBe(redAt);
    const before = town.delivered;
    const r = s.shedLoad(ind.id);
    expect(r.ok).toBe(true);
    expect(r.label).toContain("Lastabwurf");
    expect(ind.demand).toBe(0);
    expect(ind.shedGw).toBeGreaterThan(2.9);
    expect(town.delivered).toBeGreaterThan(before + 0.5); // the freed power arrives at once
    expect(town.servedRatio()).toBe(1.0);
    runUntil(s, () => s.hourTotal >= lostAt);
    expect(s.state).toBe("running"); // past the hour the other game was lost
    expect(town.pressure).toBeLessThan(0.5);
  });

  it("lasts SHED_HOURS, counts as not delivered, and has a cooldown", () => {
    const s = newRules();
    const { ind } = chain(s);
    const start = s.hourTotal;
    expect(s.shedLoad(ind.id).ok).toBe(true);
    // A double click: the second one changes nothing.
    const again = s.shedLoad(ind.id);
    expect(again.ok).toBe(false);
    expect(again.reason).toContain("schon vom Netz");
    expect(ind.shedUntil).toBe(start + Config.SHED_HOURS);
    runUntil(s, () => !Blackout.isShed(s, ind));
    expect(s.hourTotal - start).toBeCloseTo(Config.SHED_HOURS + DT, 9);
    expect(ind.demand).toBeGreaterThan(2.9); // back on the grid
    // Cost: SHED_HOURS of its demand, booked as switched off.
    expect(s.totalShed).toBeGreaterThan(3.0 * Config.SHED_HOURS * 0.99);
    expect(s.totalShed).toBeLessThan(3.0 * Config.SHED_HOURS * 1.02);
    const share = supplyShare(s);
    const saved = s.totalShed;
    s.totalShed = 0.0;
    expect(supplyShare(s)).toBeGreaterThan(share);
    s.totalShed = saved;
    // Cooldown: refused until SHED_COOLDOWN_HOURS after it came back.
    const wait = s.shedLoad(ind.id);
    expect(wait.ok).toBe(false);
    expect(wait.reason).toContain("erst in");
    expect(Blackout.cooldownLeft(s, ind)).toBeCloseTo(Config.SHED_COOLDOWN_HOURS - DT, 9);
    runUntil(s, () => Blackout.cooldownLeft(s, ind) === 0.0);
    expect(s.hourTotal).toBeCloseTo(start + Config.SHED_HOURS + Config.SHED_COOLDOWN_HOURS, 9);
    expect(s.shedLoad(ind.id).ok).toBe(true);
  });

  it("only industry can be shed, and only while the game runs", () => {
    const s = newRules();
    const { coal, town, ind } = chain(s);
    expect(s.shedLoad(town.id).ok).toBe(false);
    expect(s.shedLoad(coal.id).ok).toBe(false);
    expect(s.shedLoad(9999).ok).toBe(false);
    s.state = "upgrade";
    expect(s.shedLoad(ind.id).ok).toBe(false);
    expect(ind.shedUntil).toBe(0);
  });

  it("the info card of an industry has the Lastabwurf button; pressing it sheds", () => {
    const g = new Game(new MapView(), { storage: new FakeStorage(), channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    const ind = [...s.nodes.values()].find((n) => n.kind === K.INDUSTRY)!;
    g.pointerDown(ind.pos, 0);
    g.pointerUp(ind.pos, 0);
    expect(g.info.action?.label).toBe("Lastabwurf");
    expect(g.info.body).toContain("Notbremse");
    g.infoAction();
    expect(Blackout.isShed(s, ind)).toBe(true);
    expect(g.info.action?.label).toMatch(/^Vom Netz · noch 3\.0 h/);
    expect(g.info.body).toContain("zählen aber als nicht geliefert");
    expect(g.toasts.some((t) => t.text.startsWith("Lastabwurf:"))).toBe(true);
  });
});

describe("r4 · Godot rules and saves", () => {
  it("classic rules: no stages, no toast, no Lastabwurf, same loss time", () => {
    const s = emptySim(); // classicRules = true
    const town = lonelyTown(s);
    const ind = add(s, K.INDUSTRY, 500, 1.0);
    s.solve(0.0);
    expect(s.shedLoad(ind.id).ok).toBe(false);
    ind.shedUntil = s.hourTotal + 3.0; // even set by hand it does nothing
    s.solve(0.0);
    expect(ind.demand).toBeGreaterThan(0.9);
    const hours = runUntil(s, () => false);
    expect(s.state).toBe("lost");
    expect(hours).toBeGreaterThanOrEqual(Config.FAIL_HOURS - 1e-9);
    expect(hours).toBeLessThanOrEqual(Config.FAIL_HOURS + DT + 1e-9);
    expect(town.blackoutStage).toBe(0);
    expect(s.events.some((e) => e.text.startsWith("Blackout droht"))).toBe(false);
    expect(s.totalShed).toBe(0);
  });

  it("save and load mid-countdown and mid-shed: the game goes on the same way", () => {
    const s = newRules();
    const { ind } = chain(s);
    const lonely = add(s, K.HOUSING, 700, 2.0); // far away, no line
    runUntil(s, () => lonely.blackoutStage === Blackout.STAGE_RED);
    expect(s.shedLoad(ind.id).ok).toBe(true);
    s.advance(DT * 5);
    const loaded = fromJson(toJson(s))!;
    expect(loaded).not.toBeNull();
    const l2 = loaded.nodes.get(lonely.id)!;
    const i2 = loaded.nodes.get(ind.id)!;
    expect(l2.blackoutStage).toBe(Blackout.STAGE_RED);
    expect(l2.pressure).toBe(lonely.pressure);
    expect(i2.shedUntil).toBe(ind.shedUntil);
    expect(i2.shedReadyAt).toBe(ind.shedReadyAt);
    expect(loaded.totalShed).toBe(s.totalShed);
    loaded.solve(0.0);
    expect(Blackout.hoursToBlackout(l2)).toBeCloseTo(Blackout.hoursToBlackout(lonely), 9);
    expect(i2.demand).toBe(0);
    const a = runUntil(s, () => false);
    const b = runUntil(loaded, () => false);
    expect(s.state).toBe("lost");
    expect(loaded.state).toBe("lost");
    expect(b).toBeCloseTo(a, 9);
    expect(loaded.totalShed).toBeCloseTo(s.totalShed, 9);
  });

  it("an old save without the new fields loads with everything at rest", () => {
    const s = newRules();
    chain(s);
    const data = JSON.parse(toJson(s));
    const strip = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(strip);
      else if (v !== null && typeof v === "object") {
        for (const k of ["blackoutStage", "shedUntil", "shedReadyAt", "shedGw", "totalShed"]) delete (v as Record<string, unknown>)[k];
        Object.values(v).forEach(strip);
      }
    };
    strip(data);
    const loaded = fromJson(JSON.stringify(data))!;
    expect(loaded).not.toBeNull();
    expect(loaded.totalShed).toBe(0);
    for (const n of loaded.nodes.values()) {
      expect(n.blackoutStage).toBe(0);
      expect(n.shedUntil).toBe(0);
    }
  });
});
