// Forschung (Ben and Henrik, 2026-12-18): an open list of goals beside the
// evening cards. Set one, it is done the next evening, then choose its use.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { NEWS } from "../src/game/news";
import { fromJson, toJson } from "../src/sim/save";
import { Sim } from "../src/sim/sim";

function evening(classic = false, day = 1): Sim {
  const s = new Sim();
  s.classicRules = classic;
  s.start(Config.Mode.TOKENS, 5);
  s.hourTotal = day * 24.0 - 0.25;
  for (const n of s.nodes.values()) n.pressure = 0;
  s.advance(0.5);
  expect(s.state).toBe("upgrade");
  return s;
}

/** Jumps to the end of the running day. */
function nextEvening(s: Sim): void {
  s.hourTotal = Math.floor(s.hourTotal / 24) * 24 + 23.75;
  for (const n of s.nodes.values()) n.pressure = 0;
  s.advance(0.5);
  expect(s.state).toBe("upgrade");
}

const stock = (s: Sim): string => JSON.stringify([s.inventory, s.research, s.researchReady, s.researchStarted, s.state, s.upgradeChoices.length]);

describe("Forschung", () => {
  it("shows every goal on the first evening, whatever the seed, and none of them among the cards", () => {
    const s = evening();
    expect(s.researchGoals().map((r) => r.id)).toEqual(Config.RESEARCH.map((r) => r.id));
    for (const u of s.upgradeChoices) expect(Config.RESEARCH.some((r) => r.id === u.id)).toBe(false);
  });

  it("is done the next evening and then becomes the use you pick", () => {
    const s = evening();
    s.chooseUpgrade(0, 0, "r_gas");
    expect(s.research).toBe("r_gas");
    expect(s.researchReady).toEqual([]);
    nextEvening(s);
    expect(s.research).toBe("");
    expect(s.researchReady).toEqual(["r_gas"]);
    expect(s.researchGoals().some((r) => r.id === "r_gas")).toBe(false); // once per game
    const gas = s.inventory.gas ?? 0;
    const card = s.upgradeChoices[0].give?.gas ?? 0;
    s.chooseUpgrade(0, 0, "r_battery", { r_gas: 0 });
    expect(s.inventory.gas).toBe(gas + card + 2);
    expect(s.researchReady).toEqual([]);
    expect(s.research).toBe("r_battery");
  });

  it("can wait for a later evening", () => {
    const s = evening();
    s.chooseUpgrade(0, 0, "wind_research");
    nextEvening(s);
    s.chooseUpgrade(0, 0, "cables");
    expect(s.researchReady).toEqual(["wind_research"]);
    nextEvening(s);
    expect(s.researchReady).toEqual(["wind_research", "cables"]);
  });

  it("a wrong pick changes nothing, a second click neither", () => {
    const s = evening();
    const before = stock(s);
    s.chooseUpgrade(0, 0, "nope");
    s.chooseUpgrade(0, 0, "", { r_gas: 0 }); // not finished
    expect(stock(s)).toBe(before);
    s.chooseUpgrade(0, 0, "r_gas");
    nextEvening(s);
    const ready = stock(s);
    s.chooseUpgrade(0, 0, "cables", { r_gas: 2 }); // no such use
    s.chooseUpgrade(0, 0, "r_gas", { r_gas: 0 }); // already researched
    expect(stock(s)).toBe(ready);
    s.chooseUpgrade(0, 0, "cables", { r_gas: 0 });
    const after = stock(s);
    s.chooseUpgrade(0, 0, "cables", { r_gas: 0 });
    expect(stock(s)).toBe(after);
  });

  it("offers no goal on the last evening, and none under the classic rules", () => {
    expect(evening(false, Config.DAYS_TO_WIN - 1).researchGoals()).toEqual([]);
    const c = evening(true);
    expect(c.researchGoals()).toEqual([]);
    const before = stock(c);
    c.chooseUpgrade(0, 0, "r_gas");
    expect(stock(c)).toBe(before);
  });

  it("survives saving; a save from before the research still loads", () => {
    const s = evening();
    s.chooseUpgrade(0, 0, "cables");
    const back = fromJson(toJson(s))!;
    expect([back.research, back.researchReady, back.researchStarted]).toEqual(["cables", [], ["cables"]]);
    const text = toJson(evening());
    const old = text.replace(/"research(Ready|Started)?":("[^"]*"|\[[^\]]*\]),?/g, "");
    expect(old).not.toBe(text);
    expect(old).not.toContain('"research');
    const o = fromJson(old)!;
    expect(o.researchGoals().length).toBe(Config.RESEARCH.length);
    o.chooseUpgrade(0, 0, "r_gas");
    expect(o.research).toBe("r_gas");
  });

  it("is in the release notes, and the surprise in the lull is not", () => {
    const text = JSON.stringify(NEWS);
    expect(text).toContain("Forschung statt Kartenglück");
    expect(text).not.toMatch(/schabi|segen|blessing/i);
  });
});
