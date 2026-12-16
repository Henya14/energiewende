// Review of feat/roadmap-all: where two roadmap features meet, or where the
// player sees a number that does not match what the game counts.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { type Incident } from "../src/sim/incidents";
import { Sim } from "../src/sim/sim";
import { score, supplyShare, WEIGHTS } from "../src/game/score";
import { Game, statsText } from "../src/game/game";
import type { Info } from "../src/game/api";
import type { PowerLine } from "../src/sim/power_line";
import { MapView } from "../src/map/map_view";
import { FakeStorage, seeded } from "./fakes";

afterAll(() => Geo.setCountry("de"));

function newGame(): Game {
  return new Game(new MapView(), { storage: new FakeStorage(), channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });
}

/** One tick without losing (pressure reset), the evening pick is the first card. */
function tick(s: Sim): void {
  if (s.state === "upgrade") s.chooseUpgrade(0, 0);
  for (const n of s.nodes.values()) n.pressure = 0.0;
  s.advance(Config.TICK_HOURS);
  s.events.length = 0;
}

describe("Lastabwurf in the rating (r4 meets the score)", () => {
  it("the supply hint names the switched-off power that cost the points", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 5, "de");
    s.state = "won";
    s.totalDelivered = 1000.0;
    s.totalUnserved = 0.0;
    s.totalShed = 20.0; // 2 % of the asked power, switched off by Lastabwurf
    const part = score(s).parts.find((p) => p.title === "Versorgung")!;
    expect(supplyShare(s)).toBeLessThan(1.0);
    expect(part.points).toBeLessThan(WEIGHTS.supply);
    // Before: "0 % fehlte" next to fewer than full points.
    expect(part.hint).not.toMatch(/^0 % fehlte/);
    expect(part.hint).toContain("2,0 % fehlte");
    expect(part.hint).toContain("Lastabwurf");
  });

  it("without Lastabwurf the hint stays as it was", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 5, "de");
    s.state = "won";
    s.totalDelivered = 990.0;
    s.totalUnserved = 10.0;
    const part = score(s).parts.find((p) => p.title === "Versorgung")!;
    expect(part.hint).toBe("1,0 % fehlte · null Punkte ab 5 %");
  });

  it("the end screen numbers list the switched-off power", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 5, "de");
    expect(statsText(s)).not.toContain("Lastabwurf");
    s.totalShed = 12.4;
    expect(statsText(s)).toContain("\nLastabwurf: 12 GWh\n");
  });
});

describe("storm on a line (r1) in the line's info card", () => {
  it("shows the line's normal loss, not −100 %, and says it carries nothing", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    s.co2Budget = 1e9;
    while (s.hourTotal < 10) tick(s);
    s.incidentDay = s.day();
    const h = s.hourTotal;
    const inc: Incident = { kind: "storm", phase: "plan", announceAt: h + 0.01, startAt: h + 1.0, endAt: h + 3.0, target: -1, factor: 1.0, roll: 0 };
    s.incidents.push(inc);
    while (inc.phase !== "on") tick(s);
    const line = s.lines.get(inc.target)!;
    expect(line.capacity).toBe(0);
    const info = (g as unknown as { _lineInfo(l: PowerLine): Info })._lineInfo(line);
    expect(info.body).not.toContain("−100 %");
    const normal = Math.round((1.0 - s.lineEfficiency(line.size, line.lengthPx, s.endsAtHub(line.a, line.b))) * 100);
    expect(info.body).toContain(`(−${normal} % Verlust`);
    expect(info.body).toContain("Sturm: gekappt bis");
  });
});
