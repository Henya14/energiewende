// The human-like bots (bot_human.ts) play with what is on the screen and with
// nothing else (Henrik, 2026-12-18).
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";
import { HABITS, playHuman, screen, type Persona } from "./bot_human";

afterAll(() => Geo.setCountry("de"));

describe("screen", () => {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, 4, "de");
  const seen = screen(s);

  it("hides what is still to come, and time itself", () => {
    for (const key of ["spawnPool", "nextSpawnAt", "areasSpawned", "incidents", "rng", "advance", "_step", "solve"]) {
      expect(() => (seen as unknown as Record<string, unknown>)[key], key).toThrow("not on the screen");
    }
    expect(() => {
      seen.hourTotal = 99;
    }).toThrow("cannot set");
  });

  it("shows the weather for 24 hours, not further", () => {
    expect(seen.windAt(s.hourTotal + 24)).toBe(s.windAt(s.hourTotal + 24));
    expect(() => seen.windAt(s.hourTotal + 25)).toThrow("24-hour forecast");
    expect(() => seen.demandAtHour(s.hourTotal + 25)).toThrow("24-hour forecast");
  });
});

it("every kind of player gets through a game, the same way each time", () => {
  for (const p of Object.keys(HABITS) as Persona[]) {
    const a = playHuman("de", 3, p);
    const b = playHuman("de", 3, p);
    expect(["won", "lost"]).toContain(a.state);
    expect([a.state, a.hourTotal, a.co2Used, a.nodes.size]).toEqual([b.state, b.hourTotal, b.co2Used, b.nodes.size]);
  }
});

it("sven shuts the old coal down early, careful waits for the end of the lull", () => {
  const early: number[] = [];
  playHuman("de", 3, "careful", (s) => {
    if (s.hourTotal < s.lullFrom + Config.LULL_HOURS) early.push(s.coalShutdowns);
  });
  expect(Math.max(...early)).toBe(0);
  let byDay3 = 0;
  playHuman("de", 3, "sven", (s) => {
    if (s.day() <= 3) byDay3 = s.coalShutdowns;
  });
  expect(byDay3).toBeGreaterThan(0);
});
