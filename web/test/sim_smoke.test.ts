import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { fromJson, toJson } from "../src/sim/save";
import { Sim } from "../src/sim/sim";

function playDay(seed: number): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed);
  for (let i = 0; i < 24 * 4; i++) {
    if (s.state === "upgrade") s.chooseUpgrade(0);
    s.advance(0.25);
  }
  return s;
}

describe("sim smoke test", () => {
  it("plays 24 game hours (tokens, seed 3) without throwing, with plausible totals", () => {
    const s = playDay(3);
    // Nobody builds anything, so the start grid runs into a blackout on day 2
    // (Godot does the same: lost at 25.0625 h); until then time runs on.
    expect(["running", "upgrade", "lost"]).toContain(s.state);
    if (s.state === "lost") {
      expect(s.endReason).toMatch(/^Blackout in .+! Das Gebiet war zu lange unterversorgt\.$/);
      expect(s.hourTotal).toBeGreaterThan(Config.START_HOUR + 12);
    } else {
      expect(s.hourTotal).toBeCloseTo(Config.START_HOUR + 24, 9);
    }
    const totals = [s.totalDelivered, s.totalGreen, s.totalCoal, s.totalUnserved, s.totalCurtailed, s.co2Used, s.money];
    for (const t of totals) {
      expect(Number.isFinite(t)).toBe(true);
      expect(t).toBeGreaterThanOrEqual(0);
    }
    // The start grid: two coal regions and two consumers (6 + 3 GW at growth 1).
    const hours = s.hourTotal - Config.START_HOUR;
    expect(s.totalDelivered).toBeGreaterThan(hours * 3);
    expect(s.totalDelivered).toBeLessThan(hours * 20);
    expect(s.totalCoal).toBeLessThanOrEqual(s.totalDelivered + 1e-9);
    expect(s.co2Used).toBeCloseTo(s.totalCoal, 9);
    // New areas appeared on schedule (every 12 h at first) and were announced.
    expect(s.nodes.size).toBeGreaterThan(6);
    expect(s.events.some((e) => e.text.startsWith("Neu: "))).toBe(true);
    expect(s.events.some((e) => e.text.startsWith("Bald: "))).toBe(true);
    for (const n of s.nodes.values()) {
      expect(n.pressure).toBeGreaterThanOrEqual(0);
      expect(n.pressure).toBeLessThanOrEqual(1);
      expect(Number.isFinite(n.pos.x) && Number.isFinite(n.pos.y)).toBe(true);
    }
  });

  it("is deterministic: the same seed plays the same game, another seed differs", () => {
    expect(toJson(playDay(3))).toBe(toJson(playDay(3)));
    expect(toJson(playDay(4))).not.toBe(toJson(playDay(3)));
  });

  it("a saved game loads and plays on identically", () => {
    const a = new Sim();
    a.start(Config.Mode.TOKENS, 3);
    for (let i = 0; i < 12 * 4; i++) a.advance(0.25); // mid-game, still running
    expect(a.state).toBe("running");
    const b = fromJson(toJson(a));
    expect(b).not.toBeNull();
    for (let i = 0; i < 40; i++) {
      for (const s of [a, b!]) {
        if (s.state === "upgrade") s.chooseUpgrade(0);
        s.advance(0.25);
      }
    }
    expect(toJson(b!)).toBe(toJson(a));
  });

  it("refuses broken saves", () => {
    expect(fromJson("not json")).toBeNull();
    expect(fromJson(JSON.stringify({ version: 2, sim: null }))).toBeNull();
    const text = toJson(playDay(3));
    expect(fromJson(text.replace(/"state":"[a-z]+"/, '"state":"nonsense"'))).toBeNull();
    expect(fromJson(text.replace('"obj":"PowerLine"', '"obj":"Evil"'))).toBeNull();
  });
});
