// Roadmap r1: Zwischenfälle am Tag (src/sim/incidents.ts). From day 2 a storm
// cuts a line, a plant fails or a city needs more power, announced 1-2 hours
// ahead on the map and by a toast (since 2026-12-17 Config.INCIDENT_EXTRA_LEAD
// hours more, and none in the dark lull: incidents.ts fairPlan).
import { afterAll, describe, expect, it, vi } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { type Incident, fairPlan, incidentText, incidentNote, planDay } from "../src/sim/incidents";
import { fromJson, toJson } from "../src/sim/save";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";
import { add, emptySim, K } from "./gd_helpers";
import { playBot } from "./bot";
import { Game } from "../src/game/game";
import { MapView } from "../src/map/map_view";
import { drawIncidents } from "../src/map/incidents_draw";
import { FakeStorage, seeded } from "./fakes";

afterAll(() => Geo.setCountry("de"));

function sim(seed = 5, country = "de"): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed, country);
  s.co2Budget = 1e9; // these tests are about incidents, not about losing
  return s;
}

interface Logged {
  hour: number;
  text: string;
}

/** One tick; the game never ends by a blackout here (pressure reset), the
 * evening pick is always the first card. Returns the toasts of the tick. */
function tick(s: Sim): Logged[] {
  if (s.state === "upgrade") s.chooseUpgrade(0, 0);
  for (const n of s.nodes.values()) n.pressure = 0.0;
  s.advance(Config.TICK_HOURS);
  const out = s.events.map((e) => ({ hour: s.hourTotal, text: e.text }));
  s.events.length = 0;
  return out;
}

function runUntil(s: Sim, done: (s: Sim) => boolean, log: Logged[] = [], maxHours = 24 * 8): Logged[] {
  const stop = Config.START_HOUR + maxHours;
  while (!done(s) && s.hourTotal < stop && (s.state === "running" || s.state === "upgrade")) log.push(...tick(s));
  return log;
}

const INCIDENT_TOAST = /Sturmwarnung|Sturm:|Sturm vorbei|Störung:|Ausfall:|läuft wieder|Fußballspiel|Hitzetag|Bedarfsspitze|wieder normal/;

/** A big line between the two biggest towns. A storm never cuts a town's only
 * line (luck fix 2026-12-17), and at the start every line is one. */
function meshTwoTowns(s: Sim): void {
  const towns = [...s.nodes.values()].filter((n) => n.isConsumer()).sort((a, b) => b.baseDemand - a.baseDemand);
  const inv = s.inventory as Record<string, number>;
  inv.line_big = (inv.line_big ?? 0) + 1;
  expect(s.buildLine(towns[0].id, towns[1].id, Config.LineSize.BIG).ok).toBe(true);
}

/** A hand-made incident on the running day (planning of the day is done). */
function inject(s: Sim, kind: Incident["kind"], startIn = 1.0, hours = 2.0, factor = 1.4): Incident {
  if (kind === "storm") meshTwoTowns(s);
  s.incidentDay = s.day();
  const h = s.hourTotal;
  const inc: Incident = { kind, phase: "plan", announceAt: h + 0.01, startAt: h + startIn, endAt: h + startIn + hours, target: -1, factor, roll: 0 };
  s.incidents.push(inc);
  return inc;
}

describe("r1 · Zwischenfälle am Tag", () => {
  it("the plan of a day comes from the seed: same seed, same incidents; day 1 has none", () => {
    for (const seed of [1, 2, 3, 42]) {
      expect(planDay(seed, 1)).toEqual([]);
      for (let day = 2; day <= Config.DAYS_TO_WIN; day++) {
        const a = planDay(seed, day);
        expect(a).toEqual(planDay(seed, day));
        expect(a.length).toBeGreaterThanOrEqual(1);
        expect(a.length).toBeLessThanOrEqual(day === 2 ? 1 : Config.INCIDENT_MAX_PER_DAY);
        expect(new Set(a.map((i) => i.kind)).size).toBe(a.length);
        for (const i of a) {
          const lead = i.startAt - i.announceAt;
          expect(lead).toBeGreaterThanOrEqual(1);
          expect(lead).toBeLessThanOrEqual(2);
          expect(i.announceAt).toBeGreaterThanOrEqual((day - 1) * 24); // same day
          expect(i.endAt).toBeLessThan(Config.DAYS_TO_WIN * 24 - 1); // never on the last hour
          if (i.kind === "spike") {
            expect(i.factor).toBeGreaterThanOrEqual(1.3);
            expect(i.factor).toBeLessThanOrEqual(1.5);
          }
        }
      }
    }
    // Different seeds give different days somewhere.
    const all = (seed: number) => JSON.stringify([2, 3, 4, 5, 6, 7].map((d) => planDay(seed, d)));
    expect(all(1)).not.toBe(all(2));
  });

  it("two games with the same seed get the same incidents at the same places; the main rng is untouched", () => {
    const a = sim(7);
    const b = sim(7);
    const logA = runUntil(a, (s) => s.day() >= 4);
    const logB = runUntil(b, (s) => s.day() >= 4);
    expect(a.incidents).toEqual(b.incidents);
    const toastsA = logA.filter((e) => INCIDENT_TOAST.test(e.text));
    expect(toastsA.length).toBeGreaterThan(0);
    expect(toastsA).toEqual(logB.filter((e) => INCIDENT_TOAST.test(e.text)));
    // The main rng stream is the same as in a game without incidents: spawns
    // and evening offers do not move.
    const c = sim(7);
    c.incidentDay = 1e9; // never plans a day
    runUntil(c, (s) => s.day() >= 4);
    expect(c.incidents).toEqual([]);
    expect(c.rng.getState()).toBe(a.rng.getState());
  });

  it("each incident is announced 1-2 h ahead with its place, then starts and ends with a toast", () => {
    const s = sim(3);
    const log = runUntil(s, (x) => x.day() >= 6);
    const seen = new Set<string>();
    for (const day of [2, 3, 4, 5]) {
      // The game plays the fair plan: nothing in the dark lull, warned earlier.
      for (const inc of fairPlan(s, planDay(s.rng.getSeed(), day))) {
        const warn = log.find((e) => e.hour >= inc.announceAt && e.hour < inc.announceAt + Config.TICK_HOURS + 1e-9 && /Sturmwarnung|Störung:|Fußballspiel|Hitzetag/.test(e.text));
        if (warn === undefined) continue; // no target fitted (e.g. no line yet)
        const start = log.find((e) => e.hour >= inc.startAt && e.hour < inc.startAt + Config.TICK_HOURS + 1e-9 && /Sturm:|Ausfall:|Bedarfsspitze/.test(e.text));
        const end = log.find((e) => e.hour >= inc.endAt && e.hour < inc.endAt + Config.TICK_HOURS + 1e-9 && /Sturm vorbei|läuft wieder|wieder normal/.test(e.text));
        expect(start, `start of ${inc.kind} on day ${day}`).toBeDefined();
        expect(end, `end of ${inc.kind} on day ${day}`).toBeDefined();
        expect(start!.hour - warn.hour).toBeGreaterThanOrEqual(1 + Config.INCIDENT_EXTRA_LEAD - 1e-9);
        expect(start!.hour - warn.hour).toBeLessThanOrEqual(2 + Config.INCIDENT_EXTRA_LEAD + 1e-9);
        seen.add(inc.kind);
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(2);
  });

  it("the warning toast points at the place on the map", () => {
    const s = sim();
    runUntil(s, (x) => x.hourTotal >= 9);
    const plant = [...s.nodes.values()].find((n) => n.kind === K.COAL)!;
    inject(s, "outage");
    s.incidents[0].roll = 0;
    s.advance(Config.TICK_HOURS);
    const warn = s.events.find((e) => e.text.startsWith("Störung:"));
    expect(warn).toBeDefined();
    const target = s.nodes.get(s.incidents[0].target)!;
    expect([K.COAL, K.GAS]).toContain(target.kind);
    expect(warn!.pos).toEqual(target.pos);
    expect(warn!.text).toContain(target.name);
    expect(plant).toBeDefined();
  });

  it("storm: the line carries nothing while it lasts and comes back afterwards", () => {
    const s = sim();
    runUntil(s, (x) => x.hourTotal >= 10);
    const inc = inject(s, "storm", 1.0, 2.0);
    tick(s);
    const line = s.lines.get(inc.target)!;
    expect(line).toBeDefined();
    const before = line.capacity;
    expect(before).toBeGreaterThan(0);
    expect(incidentNote(s, line.id, true)).toContain("Sturmwarnung");
    runUntil(s, () => inc.phase === "on");
    expect(line.capacity).toBe(0);
    expect(Math.abs(line.flow)).toBe(0);
    expect(incidentText(s)).toContain("Sturm");
    // A build action in between (solve with dt = 0) keeps the cut.
    s.solve(0.0);
    expect(line.capacity).toBe(0);
    runUntil(s, () => inc.phase === "done");
    expect(line.capacity).toBeCloseTo(before, 9);
    expect(incidentText(s)).toBe("");
  });

  it("Sven, 2026-12-17: a storm-cut line (and its ends) cannot be torn down until the storm is over", () => {
    const s = sim();
    runUntil(s, (x) => x.hourTotal >= 10);
    const inc = inject(s, "storm", 1.0, 2.0);
    tick(s);
    // The storm on the new town-to-town line (no coal plant hangs on it).
    const towns = [...s.nodes.values()].filter((n) => n.isConsumer()).sort((a, b) => b.baseDemand - a.baseDemand);
    const mesh = [...s.lines.values()].find((l) => (l.a === towns[0].id && l.b === towns[1].id) || (l.b === towns[0].id && l.a === towns[1].id))!;
    inc.target = mesh.id;
    runUntil(s, () => inc.phase === "on");
    const line = s.lines.get(inc.target)!;
    expect(s.demolishBlocked(line.id, -1)).toContain("Sturm");
    s.removeLine(line.id);
    expect(s.lines.has(line.id)).toBe(true);
    expect(s.demolishBlocked(-1, line.a)).toContain("Sturm");
    runUntil(s, () => inc.phase === "done");
    expect(s.demolishBlocked(line.id, -1)).not.toContain("Sturm");
  });

  describe("feedback 2026-12-18: an announced storm cannot be dodged by getting rid of its line", () => {
    /** A storm of this phase on a fresh line hub - hub, far from the rest. */
    function stormLine(phase: "soon" | "on") {
      const s = emptySim();
      s.classicRules = false;
      s.incidentDay = s.day();
      Object.assign(s.inventory, { line_big: 2, hub: 2, battery: 2 });
      const a = add(s, K.HUB, 520);
      const b = add(s, K.HUB, 720);
      a.built = b.built = true;
      const line = s.lines.get(s.buildLine(a.id, b.id, Config.LineSize.BIG).lineId!)!;
      const h = s.hourTotal;
      const inc: Incident = { kind: "storm", phase, announceAt: h - 1, startAt: phase === "on" ? h - 0.5 : h + 1, endAt: h + 3, target: line.id, factor: 1, roll: 0 };
      s.incidents = [inc];
      return { s, a, b, line, inc };
    }
    const unchanged = (s: Sim, act: () => void) => {
      const stock = { ...s.inventory };
      const lines = [...s.lines.keys()];
      const nodes = [...s.nodes.keys()];
      act();
      expect({ ...s.inventory }).toEqual(stock);
      expect([...s.lines.keys()]).toEqual(lines);
      expect([...s.nodes.keys()]).toEqual(nodes);
    };

    for (const phase of ["soon", "on"] as const) {
      it(`${phase}: demolishing the line or one of its ends is refused`, () => {
        const { s, a, line, inc } = stormLine(phase);
        expect(s.demolishBlocked(line.id, -1)).toContain("Sturm");
        expect(s.demolishBlocked(-1, a.id)).toContain("Sturm");
        unchanged(s, () => {
          s.removeLine(line.id);
          s.removeNode(a.id);
        });
        inc.phase = "done";
        s.removeLine(line.id);
        expect(s.lines.has(line.id)).toBe(false);
      });

      it(`${phase}: undo does not take the line away`, () => {
        const { s, line, inc } = stormLine(phase);
        unchanged(s, () => expect(s.undo()).toMatchObject({ ok: false, reason: expect.stringContaining("Sturm") }));
        inc.phase = "done";
        expect(s.undo().ok).toBe(true);
        expect(s.lines.has(line.id)).toBe(false);
      });

      it(`${phase}: undoing a building does not take the line at it away`, () => {
        const { s, a, line, inc } = stormLine(phase);
        s.journal.length = 0;
        s._record("place", "x", s._wallet(), { node: a });
        unchanged(s, () => expect(s.undo()).toMatchObject({ ok: false, reason: expect.stringContaining("Sturm") }));
        inc.phase = "done";
        expect(s.undo().ok).toBe(true);
        expect(s.lines.has(line.id)).toBe(false);
      });

      it(`${phase}: no building is put into the line (both halves would be new lines)`, () => {
        const { s, a, b, inc } = stormLine(phase);
        const mid = a.pos.add(b.pos).div(2.0);
        expect(s.splitTarget(K.HUB, mid)).not.toBeNull();
        unchanged(s, () => expect(s.place(K.HUB, mid)).toMatchObject({ ok: false, reason: expect.stringContaining("Sturm") }));
        inc.phase = "done";
        expect(s.place(K.HUB, mid)).toMatchObject({ ok: true, reason: "" });
      });
    }

    it("moving an end keeps the storm on the line; a move that would drop the line is refused", () => {
      const { s, a, line, inc } = stormLine("soon");
      const to = a.pos.add(new Vec2(-30, 0));
      expect(s.moveNode(a.id, to).ok).toBe(true);
      expect(s.lines.has(inc.target)).toBe(true);
      // A route over a mountain: the move would give the line back.
      const route = vi.spyOn(Geo, "route").mockReturnValue({ path: [], length: 0, blockedBy: "Harz", passesNode: false });
      try {
        unchanged(s, () => expect(s.moveNode(a.id, to.add(new Vec2(-30, 0)))).toMatchObject({ ok: false, reason: expect.stringContaining("Sturm") }));
        inc.phase = "done";
        expect(s.moveNode(a.id, to.add(new Vec2(-30, 0))).ok).toBe(true);
        expect(s.lines.has(line.id)).toBe(false);
      } finally {
        route.mockRestore();
      }
    });

    it("other lines stay free", () => {
      const { s, a, b } = stormLine("soon");
      const second = s.buildLine(a.id, b.id, Config.LineSize.BIG).lineId!;
      expect(s.demolishBlocked(second, -1)).toBe("");
      s.removeLine(second);
      expect(s.lines.has(second)).toBe(false);
    });
  });

  it("outage: the plant offers no power for its hours, then runs again", () => {
    const s = sim();
    runUntil(s, (x) => x.hourTotal >= 10);
    const inc = inject(s, "outage", 1.5, 3.0);
    tick(s);
    const plant = s.nodes.get(inc.target)!;
    expect(plant.available).toBeGreaterThan(0);
    runUntil(s, () => inc.phase === "on");
    expect(plant.available).toBe(0);
    expect(plant.produced).toBe(0);
    expect(incidentNote(s, plant.id, false)).toContain("Ausgefallen");
    runUntil(s, () => inc.phase === "done");
    expect(plant.available).toBeGreaterThan(0);
  });

  it("spike: the city needs `factor` times its demand, then normal again", () => {
    const s = sim();
    runUntil(s, (x) => x.hourTotal >= 10);
    const inc = inject(s, "spike", 1.0, 2.0, 1.4);
    tick(s);
    const city = s.nodes.get(inc.target)!;
    expect(city.isConsumer()).toBe(true);
    runUntil(s, () => inc.phase === "on");
    // Twin without the incident, same moment: the demand differs by the factor.
    const twin = fromJson(toJson(s))!;
    twin.incidents = [];
    s.solve(0.0);
    twin.solve(0.0);
    const base = twin.nodes.get(city.id)!.demand;
    expect(base).toBeGreaterThan(0);
    expect(city.demand).toBeCloseTo(base * 1.4, 9);
    runUntil(s, () => inc.phase === "done");
    s.solve(0.0);
    const again = fromJson(toJson(s))!;
    again.incidents = [];
    again.solve(0.0);
    expect(city.demand).toBeCloseTo(again.nodes.get(city.id)!.demand, 9);
  });

  it("never two incidents at the same place", () => {
    const s = sim();
    runUntil(s, (x) => x.hourTotal >= 10);
    const storm = inject(s, "storm", 1.0, 3.0);
    tick(s);
    const line = s.lines.get(storm.target)!;
    // Only the two ends of the storm line are towns or plants: nothing else fits.
    for (const n of s.nodes.values()) if (n.id !== line.a && n.id !== line.b && (n.isConsumer() || n.kind === K.COAL || n.kind === K.GAS)) s.nodes.delete(n.id);
    for (const l of [...s.lines.values()]) if (!s.nodes.has(l.a) || !s.nodes.has(l.b)) s.lines.delete(l.id);
    const spike = inject(s, "spike");
    const outage = inject(s, "outage");
    tick(s);
    expect(spike.phase).toBe("done");
    expect(outage.phase).toBe("done");
  });

  it("the Godot rules (classicRules) have no incidents", () => {
    const s = sim(3);
    s.classicRules = true;
    const log = runUntil(s, (x) => x.day() >= 5);
    expect(s.incidents).toEqual([]);
    expect(log.filter((e) => INCIDENT_TOAST.test(e.text))).toEqual([]);
  });

  it("save and load in the middle of a storm: it goes on and ends as without the save", () => {
    const s = sim();
    runUntil(s, (x) => x.hourTotal >= 10);
    const inc = inject(s, "storm", 1.0, 3.0);
    runUntil(s, () => inc.phase === "on");
    runUntil(s, (x) => x.hourTotal >= inc.startAt + 1.0);
    const loaded = fromJson(toJson(s))!;
    expect(loaded).not.toBeNull();
    expect(loaded.incidents).toEqual(s.incidents);
    expect(loaded.incidentDay).toBe(s.incidentDay);
    expect(loaded.lines.get(inc.target)!.capacity).toBe(0);
    const logA = runUntil(s, () => inc.phase === "done");
    const logB = runUntil(loaded, (x) => x.incidents[0].phase === "done");
    expect(logB).toEqual(logA);
    expect(loaded.lines.get(inc.target)!.capacity).toBeCloseTo(s.lines.get(inc.target)!.capacity, 9);
    expect(loaded.lines.get(inc.target)!.capacity).toBeGreaterThan(0);
  });

  it("a save from before the incidents loads: the fields default and the day is planned", () => {
    const s = sim();
    runUntil(s, (x) => x.day() >= 2 && x.hourTotal >= 24 + 6);
    const data = JSON.parse(toJson(s));
    delete data.sim.props.incidents;
    delete data.sim.props.incidentDay;
    const old = fromJson(JSON.stringify(data))!;
    expect(old).not.toBeNull();
    expect(old.incidents).toEqual([]);
    expect(old.incidentDay).toBe(0);
    tick(old);
    expect(old.incidentDay).toBe(2);
    expect(old.incidents.length).toBe(1);
  });

  it("a demolished target ends the incident quietly", () => {
    const s = sim();
    runUntil(s, (x) => x.hourTotal >= 10);
    // Since 2026-12-18 an announced storm keeps its line from being demolished;
    // shutting the coal plant at its end down for good still takes it away.
    const coal = [...s.nodes.values()].find((x) => s.canShutDown(x.id))!.id;
    const inc = inject(s, "storm", 1.0, 2.0);
    tick(s);
    inc.target = [...s.lines.values()].find((l) => !l.auto && (l.a === coal || l.b === coal))!.id;
    expect(s.shutdownCoal(coal)).toBe(true);
    expect(s.lines.has(inc.target)).toBe(false);
    const log = runUntil(s, (x) => x.hourTotal >= inc.endAt + 1);
    expect(inc.phase).toBe("done");
    expect(log.filter((e) => /Sturm/.test(e.text))).toEqual([]);
  });

  it("a whole week: at most two incidents a day, none in the game's last hour, the bot still plays through", () => {
    const s = sim(11);
    const log = runUntil(s, () => false);
    expect(s.state).toBe("won");
    const starts = log.filter((e) => /^(Sturm:|Ausfall:|Bedarfsspitze)/.test(e.text));
    expect(starts.length).toBeGreaterThan(3);
    const perDay = new Map<number, number>();
    for (const e of starts) perDay.set(Math.floor(e.hour / 24), (perDay.get(Math.floor(e.hour / 24)) ?? 0) + 1);
    for (const n of perDay.values()) expect(n).toBeLessThanOrEqual(2);
    expect(perDay.has(0)).toBe(false); // nothing on day 1
    for (const e of log) if (INCIDENT_TOAST.test(e.text)) expect(e.hour).toBeLessThan(Config.DAYS_TO_WIN * 24 - 1);
    for (const seed of [1, 2]) {
      const r = playBot("de", seed);
      expect(r.day).toBeGreaterThanOrEqual(1);
      expect(r.day).toBeLessThanOrEqual(Config.DAYS_TO_WIN);
    }
  }, 60000);

  it("the info card of a failed plant says it and until when", () => {
    const g = new Game(new MapView(), { storage: new FakeStorage(), channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    s.co2Budget = 1e9;
    runUntil(s, (x) => x.hourTotal >= 10);
    const inc = inject(s, "outage", 1.0, 3.0);
    runUntil(s, () => inc.phase === "on");
    const plant = s.nodes.get(inc.target)!;
    g.pointerDown(plant.pos, 0);
    g.pointerUp(plant.pos, 0);
    expect(g.info.body).toContain("Ausgefallen bis 14 Uhr");
  });

  it("the map draws the warnings, the cut line and the greyed plant, each with a tag", () => {
    const s = sim();
    runUntil(s, (x) => x.hourTotal >= 10);
    const storm = inject(s, "storm", 1.0, 3.0);
    const out = inject(s, "outage", 2.0, 3.0);
    tick(s);
    const calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, key) => (key === "canvas" ? { width: 100, height: 100 } : (..._a: unknown[]) => calls.push(String(key))),
      set: () => true,
    }) as unknown as CanvasRenderingContext2D;
    const paths = new Map([...s.lines.values()].map((l) => [l.id, [s.nodes.get(l.a)!.pos, s.nodes.get(l.b)!.pos]]));
    const tags: string[] = [];
    drawIncidents(ctx, s, paths, 1.0, (_x, _y, t) => tags.push(t));
    expect(tags).toEqual(["Sturm in 1 h", "Ausfall in 2 h"]);
    runUntil(s, () => out.phase === "on");
    tags.length = 0;
    calls.length = 0;
    drawIncidents(ctx, s, paths, 1.0, (_x, _y, t) => tags.push(t));
    expect(storm.phase).toBe("on");
    expect(tags).toEqual(["Sturm · noch 2 h", "Aus · noch 3 h"]);
    expect(calls.length).toBeGreaterThan(0);
  });
});
