// Play-test 4 balance: a weaker Dunkelflaute plus small wind dips, the free
// line only for every second new area, a grace hour for new areas.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Sim } from "../src/sim/sim";

function game(classic = false, seed = 3): Sim {
  const s = new Sim();
  s.classicRules = classic;
  s.start(Config.Mode.TOKENS, seed);
  return s;
}

describe("small wind dips", () => {
  it("cut the wind to WIND_DIP inside each dip only, sun untouched, and say so when they start", () => {
    const s = game();
    const calm = game(true);
    Config.WIND_DIPS.forEach((d, i) => {
      const from = (d.day - 1) * 24 + d.from;
      expect(s.dipsFrom[i]).toBe(from);
      for (const h of [from - 0.5, from, from + d.hours - 0.5, from + d.hours]) {
        const inside = h >= from && h < from + d.hours;
        expect(s.windAt(h)).toBeCloseTo(calm.windAt(h) * (inside ? Config.WIND_DIP : 1), 12);
        expect(s.sunAtHour(h)).toBeCloseTo(calm.sunAtHour(h), 12);
      }
    });
    // Not inside the Dunkelflaute, and the weather report names them.
    for (const from of s.dipsFrom) expect(s.inLull(from)).toBe(false);
    expect(s.events.some((e) => e.text.includes("Windflauten an Tag 3 und 6"))).toBe(true);
    const first = Config.WIND_DIPS[0];
    s.hourTotal = (first.day - 1) * 24 + first.from - Config.TICK_HOURS / 2;
    s.events.length = 0;
    s._step(Config.TICK_HOURS);
    expect(s.events.map((e) => e.text)).toContain(`Windflaute: ${first.hours} Stunden wenig Wind`);
  });

  it("classic games have none", () => {
    expect(game(true).dipsFrom).toEqual([]);
  });
});

describe("new areas", () => {
  it("bring a small line every third time (new rules, Config.NEW_AREA_GIFT_EVERY), every time in classic games", () => {
    for (const classic of [false, true]) {
      const s = game(classic);
      const gifts: number[] = [];
      for (let i = 0; i < 6 && s.spawnPool.length > 0; i++) {
        const before = s.inventory.line_small ?? 0;
        s._spawnNext();
        gifts.push((s.inventory.line_small ?? 0) - before);
      }
      expect(Config.NEW_AREA_GIFT_EVERY).toBe(3);
      expect(gifts).toEqual(classic ? [1, 1, 1, 1, 1, 1] : [1, 0, 0, 1, 0, 0]);
    }
  });

  it("get a grace hour: not counted short, no pressure; afterwards both count", () => {
    const s = game();
    for (const n of s.nodes.values()) n.pressure = 0;
    s._spawnNext();
    const n = [...s.nodes.values()].at(-1)!;
    expect(n.isConsumer()).toBe(true);
    expect(n.graceUntil).toBeCloseTo(s.hourTotal + Config.NEW_PLACE_GRACE_HOURS, 9);
    // Cut it off: nothing reaches it.
    for (const [id, l] of [...s.lines]) if (l.a === n.id || l.b === n.id) s.lines.delete(id);
    s.solve(Config.TICK_HOURS);
    expect(n.delivered).toBe(0);
    expect(s.nowUnserved).toBe(0);
    expect(n.pressure).toBe(0);
    s.hourTotal = n.graceUntil;
    s.solve(Config.TICK_HOURS);
    expect(s.nowUnserved).toBeGreaterThan(0);
    expect(n.pressure).toBeGreaterThan(0);
  });

  it("classic games have no grace hour", () => {
    const s = game(true);
    s._spawnNext();
    expect([...s.nodes.values()].at(-1)!.graceUntil).toBe(-1);
  });
});
