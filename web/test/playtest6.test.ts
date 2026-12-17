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
import { add, BIG, K } from "./gd_helpers";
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
