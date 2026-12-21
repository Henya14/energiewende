// The preview of new areas (Henrik, 2026-12-18): what it says is what comes.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { COUNTRIES } from "../src/sim/countries";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";

afterAll(() => Geo.setCountry("de"));
function game(country: string, seed = 4, classic = false): Sim {
  const s = new Sim();
  s.classicRules = classic;
  s.start(Config.Mode.TOKENS, seed, country);
  return s;
}
/** One step on; nobody loses here, evenings take the first cards. */
function step(s: Sim): void {
  for (const n of s.nodes.values()) n.pressure = 0;
  s.co2Used = 0;
  s.advance(Config.TICK_HOURS);
  if (s.state === "upgrade") s.chooseUpgrade(0, 0);
}

describe("areas ahead", () => {
  it("every evening names exactly the areas that come in the next 24 hours, with hour and demand, in every country", () => {
    for (const c of COUNTRIES) {
      const s = game(c.id);
      const said = new Map<string, number>();
      const came = new Map<string, number>();
      let known = new Set([...s.nodes.values()].map((n) => n.name));
      let nextLook = s.hourTotal;
      while (s.state === "running" && s.hourTotal < Config.DAYS_TO_WIN * 24 - 1) {
        if (s.hourTotal >= nextLook) {
          for (const a of s.areasAhead()) said.set(a.name, s.hourTotal + a.hours);
          nextLook += 24;
        }
        step(s);
        for (const n of s.nodes.values()) if (n.isConsumer() && !known.has(n.name)) came.set(n.name, s.hourTotal);
        known = new Set([...known, ...came.keys()]);
      }
      expect(came.size, c.id).toBeGreaterThan(4);
      for (const [name, at] of came) expect(Math.abs((said.get(name) ?? -99) - at), `${c.id} ${name}`).toBeLessThan(0.07);
    }
  }, 120000);

  it("areas come at night, in the morning, by day and in the evening; none in the dark lull", () => {
    const s = game("de");
    const hours: number[] = [];
    let n = s.spawnPool.length;
    while (s.state === "running" && s.hourTotal < Config.DAYS_TO_WIN * 24 - 1) {
      step(s);
      if (s.spawnPool.length < n) {
        n = s.spawnPool.length;
        expect(s.inLull(s.hourTotal)).toBe(false);
        hours.push(s.hourOfDay());
      }
    }
    for (const from of [0, 6, 12, 18]) expect(hours.some((h) => h >= from && h < from + 6), `${from}: ${hours}`).toBe(true);
  });

  it("a new area never lands on something: room is found when the player built on its spot", () => {
    for (const c of COUNTRIES) {
      const s = game(c.id);
      while (s.state === "running" && s.hourTotal < Config.DAYS_TO_WIN * 24 - 1) {
        // A wind farm right on the spot of the next area, one beside it.
        const next = s.areasAhead()[0];
        if (next !== undefined && next.hours < 0.07) {
          for (const [x, y] of [[0, 0], [30, 0]]) s._newNode(Config.Kind.WIND, next.pos.add(new Vec2(x, y)), "x");
        }
        const before = new Set(s.nodes.keys());
        step(s);
        for (const n of s.nodes.values()) {
          if (before.has(n.id) || !n.isConsumer()) continue;
          const gap = Math.min(...[...s.nodes.values()].filter((o) => o !== n).map((o) => o.pos.distanceTo(n.pos)));
          // 34 until 2026-12-21: now it stays near its real place with less room.
          expect(gap, `${c.id} ${n.name}`).toBeGreaterThan(Config.SPAWN_GAP_TIGHT);
        }
        const ahead = s.areasAhead();
        for (const a of ahead) for (const b of ahead) if (a !== b) expect(a.pos.distanceTo(b.pos), `${a.name} ${b.name}`).toBeGreaterThan(Config.SPAWN_GAP_TIGHT);
      }
    }
  }, 120000);

  it("the demand forecast counts an area from its hour on", () => {
    const s = game("de");
    const ahead = s.areasAhead();
    expect(ahead.length).toBeGreaterThan(0);
    const total = (h: number, a = ahead): number => Object.values(s.demandAtHour(h, a)).reduce((x, y) => x + y, 0);
    const at = s.hourTotal + ahead[0].hours;
    expect(total(at - 1)).toBeCloseTo(total(at - 1, []), 9);
    expect(total(at + 1)).toBeGreaterThan(total(at + 1, []));
  });

  it("classic rules keep their rhythm and only the 3-hour warning", () => {
    const s = game("de", 4, true);
    expect(s.areasAhead()).toEqual([]);
    const first = s.nextSpawnAt;
    while (s.hourTotal < first) step(s);
    expect(s.nextSpawnAt - s.hourTotal).toBeGreaterThanOrEqual(Config.SPAWN_INTERVAL_START);
  });
});
