// Play-test 4 (Austria): the gold wind and storage badges asked for the sea.
// Without a sea zone they ask for 6 wind farms and a Pumpspeicher in the
// mountains; with a sea zone (Germany) 6 wind farms with 2 at sea. Since
// 2026-12-17 gold builds on silver and only parks on the grid count.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Kind as K } from "../src/sim/config";
import { achievementRows } from "../src/game/achievements";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";

afterAll(() => Geo.setCountry("de"));

function game(country: string): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, 4, country);
  return s;
}

/** A self-built park on the grid: a line straight to the first town. */
function built(s: Sim, kind: number, pos: Vec2): void {
  const n = s._newNode(kind, pos, "");
  n.built = true;
  const town = [...s.nodes.values()].find((o) => o.isConsumer())!;
  s._createLine(n.id, town.id, Config.LineSize.BIG, { path: [pos, town.pos], length: pos.distanceTo(town.pos) });
}

/** A point inside the first mountain range of the country. */
function inMountains(): Vec2 {
  const poly = Geo.mountains()[0].poly;
  let x = 0;
  let y = 0;
  for (const p of poly) {
    x += p.x;
    y += p.y;
  }
  const c = new Vec2(x / poly.length, y / poly.length);
  expect(Geo.mountainAt(c)).not.toBe("");
  return c;
}

describe("gold badges without a sea", () => {
  it("Austria: a storage in the mountains is gold storage; the goal says so", () => {
    const s = game("at");
    const row = achievementRows(s).find((r) => r.id === "battery_sea")!;
    expect(row.text).toContain("Gebirge");
    expect(row.text).not.toContain("See");
    built(s, K.BATTERY, inMountains());
    // Gold builds on silver: one in the mountains is not enough alone.
    expect(s._checkBuildAchievements()).not.toContain("battery_sea");
    for (let i = 0; i < 3; i++) built(s, K.BATTERY, new Vec2(100 + i * 40, 900));
    expect(s._checkBuildAchievements()).toContain("battery_sea");
  });

  it("Austria: 6 wind farms are gold wind, 5 are not", () => {
    const s = game("at");
    const row = achievementRows(s).find((r) => r.id === "wind_sea_2")!;
    expect(row.text).toBe("6 Windparks ans Netz bringen");
    for (let i = 0; i < 5; i++) built(s, K.WIND, new Vec2(100 + i * 40, 900));
    expect(s._checkBuildAchievements()).not.toContain("wind_sea_2");
    built(s, K.WIND, new Vec2(320, 900));
    expect(s._checkBuildAchievements()).toContain("wind_sea_2");
  });

  it("Germany keeps the sea goals: 6 wind farms on land are not gold", () => {
    const s = game("de");
    expect(achievementRows(s).find((r) => r.id === "wind_sea_2")!.text).toBe("6 Windparks ans Netz bringen, 2 davon auf See");
    for (let i = 0; i < 6; i++) built(s, K.WIND, Geo.project(10.0 + i * 0.3, 50.5));
    expect(s._checkBuildAchievements()).not.toContain("wind_sea_2");
  });
});
