// Play-test 4: a Dunkelflaute as a curve ball, but planned, not luck: always
// day 5 from 6:00 (36 h, play-test 5: 24 h), told at the start and the evening before.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Sim } from "../src/sim/sim";

const FROM = (Config.LULL_DAY - 1) * 24 + Config.LULL_FROM_HOUR;

function game(classic = false, seed = 3): Sim {
  const s = new Sim();
  s.classicRules = classic;
  s.start(Config.Mode.TOKENS, seed);
  return s;
}

describe("Dunkelflaute", () => {
  it("is the same for every seed and told at the start", () => {
    for (const seed of [1, 2, 9]) {
      const s = game(false, seed);
      expect(s.lullFrom).toBe(FROM);
      expect(s.events.some((e) => e.text.startsWith(`Wetterbericht: Ab Tag ${Config.LULL_DAY}`))).toBe(true);
    }
  });

  it("wind and sun drop to their shares, only inside its hours", () => {
    const s = game();
    const calm = game(true); // same seed, no Dunkelflaute: the plain weather
    for (const h of [FROM - 1, FROM, FROM + 20, FROM + Config.LULL_HOURS - 0.5, FROM + Config.LULL_HOURS]) {
      const inside = h >= FROM && h < FROM + Config.LULL_HOURS;
      // Inside, the wind is even (luck fix 2026-12-17): LULL_WIND_EVEN, moved
      // only a little (LULL_WIND_WOBBLE) by the seed's weather.
      const w = calm.windAt(h);
      const wobble = ((w - Config.WIND_MIN) / (Config.WIND_MAX - Config.WIND_MIN)) * 2 - 1;
      expect(s.windAt(h)).toBeCloseTo(inside ? Config.LULL_WIND_EVEN + wobble * Config.LULL_WIND_WOBBLE : w, 12);
      if (inside) expect(Math.abs(s.windAt(h) - Config.LULL_WIND_EVEN)).toBeLessThanOrEqual(Config.LULL_WIND_WOBBLE + 1e-9);
    }
    s.hourTotal = FROM + 6; // 12:00 on day 5
    calm.hourTotal = FROM + 6;
    expect(s.sun()).toBeCloseTo(calm.sun() * Config.LULL_SUN, 12);
    expect(s.lullText()).toBe(`Dunkelflaute noch ${Config.LULL_HOURS - 6} h`);
  });

  it("the evening before and at its ends the game says so", () => {
    const s = game();
    for (const n of s.nodes.values()) n.pressure = 0;
    s.hourTotal = FROM - 7; // 23:00 the day before
    s.events.length = 0;
    // Lose no game here: only the messages matter.
    s._lose = () => {};
    s.advance(1.5);
    expect(s.events.map((e) => e.text).some((t) => t.startsWith("Heute ab 6 Uhr Dunkelflaute"))).toBe(true);
    expect(s.lullText()).toMatch(/^Dunkelflaute in \d+ h$/);
    if (s.state === "upgrade") s.chooseUpgrade(0, 0); // the evening card at midnight
    s.events.length = 0;
    s.advance(7);
    expect(s.events.map((e) => e.text)).toContain(`Dunkelflaute: ${Config.LULL_HOURS} Stunden wenig Wind und Sonne`);
    s.events.length = 0;
    for (let i = 0; i < Config.LULL_HOURS; i++) {
      s.advance(1.0);
      if (s.state === "upgrade") s.chooseUpgrade(0, 0); // midnight in between
    }
    expect(s.events.map((e) => e.text)).toContain("Die Dunkelflaute ist vorbei: Wind und Sonne kommen zurück");
    expect(s.lullText()).toBe("");
  });

  it("the Godot rules have none (golden traces)", () => {
    const s = game(true);
    expect(s.lullFrom).toBe(-1);
    expect(s.inLull(FROM + 1)).toBe(false);
    expect(s.lullText()).toBe("");
  });
});
