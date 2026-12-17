// Play-test 6 (four agent testers on the harder start): shutting coal down on
// day 1 was free, the reward queue never emptied, and a handful of bugs.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Sim } from "../src/sim/sim";
import { incidentMessage, type Incident } from "../src/sim/incidents";
import { waitingRewardText } from "../src/game/achievements";
import { campaignState } from "../src/game/campaign";
import { entryFor, recordHighscore } from "../src/game/highscores";
import { mixName } from "../src/game/game";
import type { Score } from "../src/game/score";
import { add, BIG, emptySim, K } from "./gd_helpers";
import { FakeStorage } from "./fakes";

function started(country = "de"): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, 3, country);
  return s;
}

const oldCoal = (s: Sim) => [...s.nodes.values()].filter((n) => n.kind === K.COAL && !n.built);

describe("shutting coal down costs something", () => {
  it("one old plant per day: the second is refused and its card says why; the next day it goes", () => {
    const s = started();
    const [a, b] = oldCoal(s);
    expect(s.shutdownCoal(a.id)).toBe(true);
    const lines = s.inventory.line_small;
    expect(s.shutdownBlocked()).toContain("ab morgen");
    expect(s.shutdownCoal(b.id)).toBe(false);
    expect(s.nodes.has(b.id)).toBe(true); // refused: nothing changed
    expect(s.inventory.line_small).toBe(lines);
    expect(s.coalShutdowns).toBe(1);
    s.hourTotal += 24.0; // the next day
    expect(s.shutdownBlocked()).toBe("");
    expect(s.shutdownCoal(b.id)).toBe(true);
  });

  it("the map's own lines go with the plant; the player's lines still come back", () => {
    const s = started();
    const coal = oldCoal(s)[0];
    const map = [...s.lines.values()].filter((l) => (l.a === coal.id || l.b === coal.id) && l.prebuilt);
    expect(map.length).toBeGreaterThan(0);
    const town = [...s.nodes.values()].find((n) => n.kind === K.HOUSING || n.kind === K.INDUSTRY)!;
    s.inventory.line_big = 1;
    expect(s.buildLine(coal.id, town.id, BIG).ok).toBe(true);
    const before = { ...s.inventory };
    expect(s.shutdownCoal(coal.id)).toBe(true);
    const aid = (k: string) => Config.COAL_SHUTDOWN_REWARD[k] ?? 0;
    expect(s.inventory.line_big).toBe(before.line_big + 1 + aid("line_big")); // only the player's HGÜ
    expect(s.inventory.line_small).toBe(before.line_small + aid("line_small"));
    expect(s.inventory.line_medium ?? 0).toBe(before.line_medium ?? 0);
  });

  it("the classic rules keep the old shutdown: no daily limit, lines come back", () => {
    const s = started();
    s.classicRules = true;
    const [a, b] = oldCoal(s);
    const prebuiltBig = [...s.lines.values()].filter((l) => (l.a === a.id || l.b === a.id) && l.prebuilt && l.size === BIG).length;
    expect(prebuiltBig).toBeGreaterThan(0);
    const big = s.inventory.line_big;
    expect(s.shutdownCoal(a.id)).toBe(true);
    expect(s.inventory.line_big).toBe(big + prebuiltBig + (Config.COAL_SHUTDOWN_REWARD.line_big ?? 0));
    expect(s.shutdownCoal(b.id)).toBe(true);
  });

  it("the evening hint names the plant's busiest hour, not only its share", () => {
    const s = started();
    const coal = oldCoal(s)[0];
    for (const n of oldCoal(s)) n.dayProduced = 0.9 * Config.RATED[K.COAL] * 24; // all busy ...
    coal.dayProduced = 0.1 * Config.RATED[K.COAL] * 24; // ... but this one
    coal.dayPeak = 6.8;
    s.hourTotal = 24.0;
    s._endOfDay(2);
    expect(coal.lastDayPeak).toBeCloseTo(6.8, 9);
    expect(coal.dayPeak).toBe(0.0);
    const hint = s.events.find((e) => e.text.includes("lief heute nur"))!;
    expect(hint.text).toContain("am meisten 6.8 GW");
    expect(hint.text).toContain("Reserve fehlt dann");
  });
});

describe("an old coal plant cannot be cut off by demolishing (Henrik)", () => {
  /** Old coal -> Umspannwerk -> town, plus a second town on its own. */
  function chain() {
    const s = emptySim();
    s.classicRules = false;
    s.inventory.line_small = 5;
    s.inventory.hub = 1;
    const coal = add(s, K.COAL, 100);
    const hub = add(s, K.HUB, 300);
    const town = add(s, K.INDUSTRY, 500, 2.0);
    const other = add(s, K.INDUSTRY, 700, 1.0);
    const c1 = s.buildLine(coal.id, hub.id, Config.LineSize.SMALL);
    const c2 = s.buildLine(hub.id, town.id, Config.LineSize.SMALL);
    expect(c1.ok && c2.ok).toBe(true);
    const lineBetween = (a: number, b: number) => [...s.lines.values()].find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))!;
    return { s, coal, hub, town, other, first: lineBetween(coal.id, hub.id), second: lineBetween(hub.id, town.id) };
  }

  it("neither line of the chain goes, nor the Umspannwerk in it; nothing changes and the reason names the plant", () => {
    const { s, coal, hub, first, second } = chain();
    const tokens = s.inventory.line_small;
    const hubs = s.inventory.hub;
    for (const l of [first, second]) {
      expect(s.cutsOffCoal(l.id, -1)).toContain(coal.name);
      s.removeLine(l.id);
      expect(s.lines.has(l.id)).toBe(true);
    }
    expect(s.cutsOffCoal(-1, hub.id)).toContain("Abschalten statt abreißen");
    s.removeNode(hub.id);
    expect(s.nodes.has(hub.id)).toBe(true);
    expect(s.inventory.line_small).toBe(tokens);
    expect(s.inventory.hub).toBe(hubs); // no token came back
  });

  it("with a second way to a city, one line can go; a self-built plant and the classic rules are free", () => {
    const { s, coal, other, first } = chain();
    expect(s.buildLine(coal.id, other.id, Config.LineSize.SMALL).ok).toBe(true);
    s.removeLine(first.id);
    expect(s.lines.has(first.id)).toBe(false);
    const own = chain();
    own.coal.built = true;
    expect(own.s.cutsOffCoal(own.first.id, -1)).toBe("");
    const classic = chain();
    classic.s.classicRules = true;
    expect(classic.s.cutsOffCoal(classic.first.id, -1)).toBe("");
  });

  it("on the real map, the line from Lausitz to Berlin cannot be torn down, the game says why", () => {
    const s = started();
    const lausitz = [...s.nodes.values()].find((n) => n.name === "Lausitz")!;
    const its = [...s.lines.values()].filter((l) => l.a === lausitz.id || l.b === lausitz.id);
    expect(its.length).toBeGreaterThan(0);
    const blocked = its.filter((l) => s.cutsOffCoal(l.id, -1) !== "");
    if (its.length === 1) expect(blocked).toHaveLength(1);
    for (const l of blocked) {
      s.removeLine(l.id);
      expect(s.lines.has(l.id)).toBe(true);
    }
    // Shutting it down is still the way out.
    expect(s.shutdownCoal(lausitz.id)).toBe(true);
  });
});

describe("the map's start lines give no token back (Henrik)", () => {
  it("a second line to Lausitz frees its HGÜ for demolishing, but it gives nothing; shutting down then returns only the own line", () => {
    const s = started();
    const lausitz = oldCoal(s).find((n) => n.name === "Lausitz")!;
    const berlin = [...s.nodes.values()].find((n) => n.name === "Berlin")!;
    const map = [...s.lines.values()].find((l) => l.prebuilt && (l.a === lausitz.id || l.b === lausitz.id))!;
    s.inventory.line_small = (s.inventory.line_small ?? 0) + 1;
    expect(s.buildLine(lausitz.id, berlin.id, Config.LineSize.SMALL).ok).toBe(true);
    const start = { ...s.inventory };
    expect(s.cutsOffCoal(map.id, -1)).toBe(""); // a second way exists now
    s.removeLine(map.id);
    expect(s.lines.has(map.id)).toBe(false);
    expect(s.inventory).toEqual(start); // no HGÜ token
    expect(s.shutdownCoal(lausitz.id)).toBe(true);
    const aid = Config.COAL_SHUTDOWN_REWARD;
    expect(s.inventory.line_big).toBe(start.line_big + (aid.line_big ?? 0));
    expect(s.inventory.line_small).toBe(start.line_small + 1 + (aid.line_small ?? 0)); // the own line + aid
  });

  it("upgrading a start line pays the new size and returns nothing; the paid line comes back later; undo restores it", () => {
    const s = emptySim();
    s.classicRules = false;
    const a = add(s, K.INDUSTRY, 300, 1.0);
    const b = add(s, K.INDUSTRY, 500, 1.0);
    s.inventory.line_small = 1;
    s.inventory.line_medium = 1;
    expect(s.buildLine(a.id, b.id, Config.LineSize.SMALL).ok).toBe(true);
    const line = [...s.lines.values()][0];
    line.prebuilt = true; // as if the map had laid it
    s.inventory.line_small = 0;
    expect(s.upgradeLine(line.id, Config.LineSize.MEDIUM).ok).toBe(true);
    expect(s.inventory.line_small).toBe(0);
    expect(s.inventory.line_medium).toBe(0);
    expect(line.prebuilt).toBe(false);
    s.undo();
    expect(line.prebuilt).toBe(true);
    expect(line.size).toBe(Config.LineSize.SMALL);
    expect(s.inventory.line_medium).toBe(1);
    expect(s.upgradeLine(line.id, Config.LineSize.MEDIUM).ok).toBe(true);
    s.removeLine(line.id);
    expect(s.inventory.line_medium).toBe(1); // what was paid comes back
  });

  it("under the classic rules a demolished start line still gives its token (golden traces)", () => {
    const s = started();
    s.classicRules = true;
    const map = [...s.lines.values()].find((l) => l.prebuilt)!;
    const key = Sim.lineKey(map.size);
    const before = s.inventory[key] ?? 0;
    s.removeLine(map.id);
    expect(s.inventory[key]).toBe(before + 1);
  });

  it("a move that would drop the lines of a chain to an old coal plant is refused", () => {
    const s = emptySim();
    s.classicRules = false;
    s.inventory.line_small = 5;
    const coal = add(s, K.COAL, 100);
    const hub = add(s, K.HUB, 300);
    const town = add(s, K.INDUSTRY, 500, 2.0);
    expect(s.buildLine(coal.id, hub.id, Config.LineSize.SMALL).ok).toBe(true);
    expect(s.buildLine(hub.id, town.id, Config.LineSize.SMALL).ok).toBe(true);
    const both = [...s.lines.values()].map((l) => l.id);
    expect(s.cutsOffCoal(both, -1)).toContain(coal.name);
    expect(s.cutsOffCoal([both[1]], -1)).toContain(coal.name);
    expect(s.cutsOffCoal([], -1)).toBe("");
  });
});

describe("the reward queue empties", () => {
  it("a CO₂-budget reward comes at once and does not wait", () => {
    const s = started();
    const budget = s.co2Budget;
    s._unlock("eco_day");
    expect(s.pendingRewards).toEqual([]);
    expect(s.co2Budget).toBeCloseTo(budget + Config.ACHIEVEMENTS.find((a) => a.id === "eco_day")!.co2Budget!, 9);
    expect(s.events[s.events.length - 1].text).not.toContain("kommt am Abend");
  });

  it("stock still waits; once the game is over a reward comes at once", () => {
    const s = started();
    s._unlock("wind_2");
    expect(s.pendingRewards).toEqual(["wind_2"]);
    s.state = "won";
    const solar = s.inventory.solar;
    s._unlock("solar_2");
    expect(s.pendingRewards).toEqual(["wind_2"]);
    expect(s.inventory.solar).toBe(solar + 1);
  });

  it("the achievements sheet lists what waits", () => {
    const s = started();
    expect(waitingRewardText(s)).toBe("");
    s._unlock("wind_2");
    s._unlock("battery_2");
    expect(waitingRewardText(s)).toBe("Wartet auf den Abend: +1 Windpark (Rückenwind), +1 kleine Trasse (Speicherkraft).");
  });
});

describe("bugs", () => {
  it("the town mix names gas and nuclear, not only Kohle", () => {
    const de = started("de");
    expect(mixName(de, 2)).toBe("Kohle"); // only coal on the map at the start
    add(de, K.GAS, 300);
    expect(mixName(de, 2)).toBe("Kraftwerke (Kohle, Gas)");
    const fr = started("fr");
    expect(mixName(fr, 2)).toContain("Atom");
    expect(mixName(fr, 2)).not.toBe("Kohle");
    expect(mixName(fr, 0)).toContain("Ökostrom");
  });

  it("a lost game gives no campaign stars; a won one does", () => {
    const st = new FakeStorage();
    const score = (total: number) => ({ total }) as Score;
    recordHighscore(st, entryFor("lost", score(84), 1, Config.Mode.TOKENS, false, 7, "de"));
    expect(campaignState(st).countries.find((c) => c.country === "de")!.stars).toBe(0);
    recordHighscore(st, entryFor("won", score(70), 2, Config.Mode.TOKENS, true, 7, "de"));
    const de = campaignState(st).countries.find((c) => c.country === "de")!;
    expect(de.best).toBe(70);
    expect(de.stars).toBeGreaterThan(0);
  });

  it("after the day ends the Öko meter shows the last day, not 0 %", () => {
    const s = started();
    s.dayDelivered = 10.0;
    s.dayGreen = 8.0;
    expect(s.greenShareShown()).toBeCloseTo(0.8, 9);
    s._endOfDay(1);
    expect(s.state).toBe("upgrade");
    expect(s.greenShareShown()).toBeCloseTo(0.8, 9);
  });

  it("the Dunkelflaute is announced at noon the day before, while the sun can fill storage", () => {
    const s = started();
    for (const n of s.nodes.values()) n.pressure = 0;
    s._lose = () => {};
    s.hourTotal = s.lullFrom - Config.LULL_WARN_HOURS - 0.5;
    s.events.length = 0;
    s.advance(1.0);
    const warn = s.events.find((e) => e.text.startsWith("Morgen ab 6 Uhr Dunkelflaute"));
    expect(warn?.text).toContain("heute Nachmittag");
    expect((s.lullFrom - Config.LULL_WARN_HOURS) % 24).toBe(12);
  });

  it("no hot day during the Dunkelflaute: a demand spike there is a football match", () => {
    const s = started();
    const town = [...s.nodes.values()].find((n) => n.kind === K.HOUSING)!;
    const spike = (startAt: number): Incident =>
      ({ kind: "spike", phase: "soon", announceAt: startAt - 3, startAt, endAt: startAt + 3, target: town.id, factor: 1.3, roll: 1 }) as Incident;
    s.hourTotal = s.lullFrom - 2;
    expect(incidentMessage(s, spike(s.lullFrom + 2), "soon")).toContain("Fußballspiel");
    s.hourTotal = 24 + 8;
    expect(incidentMessage(s, spike(24 + 11), "soon")).toContain("Hitzetag"); // odd roll, no lull
  });
});
