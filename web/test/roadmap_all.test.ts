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
import { BIG, K, add, emptySim } from "./gd_helpers";
import { fromJson, toJson } from "../src/sim/save";
import { shownLayers } from "../src/ui/day_review";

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
    expect(part.hint).toBe("1,0 % fehlte · voll bis 0,5 %, null ab 5 %");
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
    // A storm never cuts a town's only line (Henrik, luck): at the start every
    // line is one, so two towns get a line between them first.
    const towns = [...s.nodes.values()].filter((n) => n.isConsumer()).sort((a, b) => b.baseDemand - a.baseDemand);
    const inv = s.inventory as Record<string, number>;
    inv.line_big = (inv.line_big ?? 0) + 1;
    expect(s.buildLine(towns[0].id, towns[1].id, Config.LineSize.BIG).ok).toBe(true);
    const h = s.hourTotal;
    const inc: Incident = { kind: "storm", phase: "plan", announceAt: h + 0.01, startAt: h + 1.0, endAt: h + 3.0, target: -1, factor: 1.0, roll: 0 };
    s.incidents.push(inc);
    for (let i = 0; i < 200 && inc.phase !== "on" && inc.phase !== "done"; i++) tick(s);
    expect(inc.phase).toBe("on");
    const line = s.lines.get(inc.target)!;
    expect(line.capacity).toBe(0);
    const info = (g as unknown as { _lineInfo(l: PowerLine): Info })._lineInfo(line);
    expect(info.body).not.toContain("−100 %");
    const normal = Math.round((1.0 - s.lineEfficiency(line.size, line.lengthPx, s.endsAtHub(line.a, line.b))) * 100);
    expect(info.body).toContain(`(−${normal} % Verlust`);
    expect(info.body).toContain("Sturm: gekappt bis");
  });
});

describe("hydrogen (r3) in the day review", () => {
  /** A town fed only by a gas plant, with hydrogen in the store. */
  function gasTown(h2: number): Sim {
    const s = emptySim();
    s.classicRules = false;
    const town = add(s, K.INDUSTRY, 500, 2.0);
    const gas = add(s, K.GAS, 300);
    expect(s.buildLine(gas.id, town.id, BIG).ok).toBe(true);
    s.h2Stored = h2;
    return s;
  }

  it("logs burned hydrogen as its own layer, not as gas", () => {
    const s = gasTown(1.0); // 1 GWh: half an hour at 2 GW, then fossil gas
    for (let i = 0; i < 16; i++) s.solve(Config.TICK_HOURS);
    const sum = (a: number[] | undefined) => (a ?? []).reduce((x, y) => x + y, 0.0);
    expect(sum(s.dayLog.h2)).toBeCloseTo(1.0, 6);
    expect(sum(s.dayLog.gas)).toBeCloseTo(2.0 - 1.0, 6);
    expect(sum(s.dayLog.h2) + sum(s.dayLog.gas)).toBeCloseTo(s.totalGas, 6);
  });

  it("the review chart names hydrogen in its legend", () => {
    const s = gasTown(1.0);
    for (let i = 0; i < 16; i++) s.solve(Config.TICK_HOURS);
    expect(shownLayers(s.dayLog).map((l) => l.de)).toEqual(["Gas", "Wasserstoff"]);
  });

  it("a save whose day log has no hydrogen row loads and plays on", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 4, "de");
    const data = JSON.parse(toJson(s));
    const props = data.sim.props as Record<string, { rec: [string, unknown][] }>;
    props.dayLog.rec = props.dayLog.rec.filter(([k]) => k !== "h2");
    const back = fromJson(JSON.stringify(data))!;
    expect(back).not.toBeNull();
    expect(back.dayLog.h2).toBeUndefined();
    back.h2Stored = 5.0;
    for (let i = 0; i < 32; i++) back.advance(Config.TICK_HOURS);
    expect(back.state).toBe("running");
    expect(shownLayers(back.dayLog).map((l) => l.de)).not.toContain("Wasserstoff");
  });
});
