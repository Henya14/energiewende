// Roadmap Etappe 1 (Henrik, 2026-12-16: "Etappe 1 bauen"): four small changes
// that make each decision easier to see and feel.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Game } from "../src/game/game";
import { MapView } from "../src/map/map_view";
import { FakeStorage, seeded } from "./fakes";
import { Sim } from "../src/sim/sim";
import { K } from "./gd_helpers";

afterAll(() => Geo.setCountry("de"));

function sim(country = "de", seed = 5): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed, country);
  return s;
}
const oldCoal = (s: Sim) => [...s.nodes.values()].filter((n) => n.kind === K.COAL && !n.built);
const newGame = () => new Game(new MapView(), { storage: new FakeStorage(), channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });

describe("6 · coal phase-out you can see", () => {
  it("an old coal plant that hardly ran gets an evening hint; a busy one does not", () => {
    const s = sim();
    const [idle, busy] = oldCoal(s);
    idle.dayProduced = 0.1 * Config.RATED[K.COAL] * 24; // 10 % of its power
    busy.dayProduced = 0.8 * Config.RATED[K.COAL] * 24;
    const before = s.events.length;
    s._endOfDay(1);
    expect(idle.lastDayShare).toBeCloseTo(0.1, 5);
    expect(busy.lastDayShare).toBeCloseTo(0.8, 5);
    expect(idle.dayProduced).toBe(0); // counts again from midnight
    const hints = s.events.slice(before).filter((e) => e.text.includes("lief heute nur"));
    expect(hints).toHaveLength(1);
    expect(hints[0].text).toContain(idle.name);
    expect(hints[0].text).toContain("10 %");
  });

  it("the Godot rules (golden traces) get no hint", () => {
    const s = sim();
    s.classicRules = true;
    oldCoal(s)[0].dayProduced = 0;
    const before = s.events.length;
    s._endOfDay(1);
    expect(s.events.slice(before).some((e) => e.text.includes("lief heute nur"))).toBe(false);
  });

  it("a self-built coal plant gets no hint (no Strukturhilfe for it)", () => {
    const s = sim();
    for (const n of oldCoal(s)) {
      n.built = true;
      n.dayProduced = 0;
    }
    const before = s.events.length;
    s._endOfDay(1);
    expect(s.events.slice(before).some((e) => e.text.includes("lief heute nur"))).toBe(false);
  });

  it("the info card has an Abschalten button: it asks first, yes shuts down and pays", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    const coal = oldCoal(s)[0];
    coal.lastDayShare = 0.12;
    const lines = s.inventory.line_small ?? 0;
    g.pointerDown(coal.pos, 0);
    g.pointerUp(coal.pos, 0);
    expect(g.info.action?.label).toBe("Abschalten");
    expect(g.info.body).toContain("Gestern lief es zu 12 %");
    expect(g.info.body).toContain("Wird kaum gebraucht");
    g.infoAction();
    expect(g.overlay.kind).toBe("confirm");
    expect(s.nodes.has(coal.id)).toBe(true); // nothing happens before the yes
    g.confirm(true);
    expect(s.nodes.has(coal.id)).toBe(false);
    expect(s.coalShutdowns).toBe(1);
    expect(s.inventory.line_small ?? 0).toBeGreaterThanOrEqual(lines + Config.COAL_SHUTDOWN_REWARD.line_small);
  });

  it("No on the question keeps the plant", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    const coal = oldCoal(s)[0];
    g.pointerDown(coal.pos, 0);
    g.pointerUp(coal.pos, 0);
    g.infoAction();
    g.confirm(false);
    expect(s.nodes.has(coal.id)).toBe(true);
    expect(s.coalShutdowns).toBe(0);
  });
});
