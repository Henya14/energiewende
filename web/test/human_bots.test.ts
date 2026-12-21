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

// Mistakes and second thoughts (Henrik, 2026-12-20): people tear down, move and
// lay anew; the beginner most of all, and without the upgrade button.
describe("second thoughts", () => {
  /** Counts what actually happened on the played game (not on previews). */
  function changes(persona: Persona, seeds: number[]): { torn: number; moved: number; upgraded: number } {
    const c = { torn: 0, moved: 0, upgraded: 0 };
    let real: Sim | null = null;
    const proto = Sim.prototype;
    const { removeLine, moveNode, upgradeLine } = proto;
    proto.removeLine = function (this: Sim, id: number) {
      const had = this.lines.has(id);
      removeLine.call(this, id);
      if (this === real && had && !this.lines.has(id)) c.torn++;
    };
    proto.moveNode = function (this: Sim, ...a: Parameters<Sim["moveNode"]>) {
      const r = moveNode.apply(this, a);
      if (this === real && r.ok) c.moved++;
      return r;
    };
    proto.upgradeLine = function (this: Sim, ...a: Parameters<Sim["upgradeLine"]>) {
      const r = upgradeLine.apply(this, a);
      if (this === real && r.ok) c.upgraded++;
      return r;
    };
    try {
      for (const seed of seeds) playHuman("de", seed, persona, undefined, (s) => (real = s));
    } finally {
      Object.assign(proto, { removeLine, moveNode, upgradeLine });
    }
    return c;
  }

  it("the beginner changes the most and never finds the upgrade button", () => {
    const seeds = [1, 2, 3, 4];
    const beginner = changes("beginner", seeds);
    const careful = changes("careful", seeds);
    expect(beginner.upgraded).toBe(0);
    expect(beginner.torn + beginner.moved).toBeGreaterThan(careful.torn + careful.moved);
    expect(beginner.moved).toBeGreaterThan(0);
    expect(careful.upgraded).toBeGreaterThan(0);
  });

  it("a torn-down line never leaves a town dark that had power", () => {
    for (const seed of [1, 2, 3]) {
      let before = new Set<number>();
      playHuman("de", seed, "beginner", (s) => {
        const lit = new Set([...s.nodes.values()].filter((n) => n.isConsumer() && n.delivered > 0).map((n) => n.id));
        // A town lit an hour ago and still standing has a line to something now.
        for (const id of before) {
          if (!s.nodes.has(id)) continue;
          expect([...s.lines.values()].some((l) => l.a === id || l.b === id), `town ${id} day ${s.day()}`).toBe(true);
        }
        before = lit;
      });
    }
  });
});

// Sven's own games of 2026-12-19: gas plants left off in the lull, and games
// with dozens of tear-downs a day.
describe("Sven's habits", () => {
  it("sven leaves more gas plants on standby in the dark lull than careful", () => {
    /** Share of all gas plants that are on standby six hours into the lull. */
    const offInLull = (persona: Persona, seeds: number[]): number => {
      let off = 0;
      let all = 0;
      for (const seed of seeds) {
        let seen = false;
        playHuman("de", seed, persona, (s) => {
          if (seen || !s.inLull(s.hourTotal) || s.hourTotal < s.lullFrom + 6) return;
          seen = true;
          const gas = [...s.nodes.values()].filter((n) => n.kind === Config.Kind.GAS);
          all += gas.length;
          off += gas.filter((n) => !n.gasOn).length;
        });
      }
      return all === 0 ? 0 : off / all;
    };
    // careful forgets one now and then (10 %), sven often (40 %).
    const seeds = [1, 2, 3, 4, 5, 6];
    expect(offInLull("sven", seeds)).toBeGreaterThan(offInLull("careful", seeds));
  });

  it("a rebuild game tears down a lot on day 1, a normal one hardly", () => {
    const day1 = (seed: number): number => {
      let real: Sim | null = null;
      let n = 0;
      const { removeLine, moveNode } = Sim.prototype;
      Sim.prototype.removeLine = function (this: Sim, id: number) {
        if (this === real) n++;
        removeLine.call(this, id);
      };
      Sim.prototype.moveNode = function (this: Sim, ...a: Parameters<Sim["moveNode"]>) {
        const r = moveNode.apply(this, a);
        if (this === real && r.ok) n++;
        return r;
      };
      try {
        playHuman("de", seed, "sven", (s) => {
          if (s.day() > 1) real = null;
        }, (s) => (real = s));
      } finally {
        Object.assign(Sim.prototype, { removeLine, moveNode });
      }
      return n;
    };
    expect(day1(1)).toBeGreaterThan(10); // seed 1 is a rebuild game
    expect(day1(2)).toBeLessThan(3);
  });
});
