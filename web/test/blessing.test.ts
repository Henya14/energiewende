// The one-time gag in the Dunkelflaute (game/blessing.ts).
import { describe, expect, it } from "vitest";
import { BLESSING_KEY, BOOM, LENGTH, SPEED, bless, blessingDue, storageShare } from "../src/game/blessing";
import { Game } from "../src/game/game";
import { MapView } from "../src/map/map_view";
import { Kind, LULL_HOURS, Mode } from "../src/sim/config";
import { batteryCapacity } from "../src/sim/rules";
import { fromJson, toJson } from "../src/sim/save";
import { Sim } from "../src/sim/sim";
import config from "../vite.config.ts?raw";

const storages = (s: Sim) => [...s.nodes.values()].filter((n) => n.kind === Kind.BATTERY);

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };

function store(mem = new Map<string, string>()): Store {
  return { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) };
}

/** A running game with `count` storages, `into` hours into the lull. */
function inLull(into: number, fill: number, count = 2, storage: Store | null = store()): { g: Game; s: Sim } {
  const g = new Game(new MapView(), { storage, channel: null, fetch: (() => new Promise(() => {})) as unknown as typeof fetch, feedbackUrl: "https://example.workers.dev" });
  g.startGame(Mode.TOKENS, 3);
  const s = g.sim!;
  const homes = [...s.nodes.values()].slice(0, count);
  for (const n of homes) n.kind = Kind.BATTERY;
  for (const n of homes) n.stored = batteryCapacity(n) * fill;
  s.hourTotal = s.lullFrom + into;
  s.events.length = 0;
  g.overlay = { kind: "none" };
  g.blessingOn = true;
  g.speed = 1;
  return { g, s };
}

describe("blessing", () => {
  it("is switched on in the published game", () => {
    expect(config).toContain("const BLESSING_LIVE = true;");
  });

  it("comes only in the lull, with storage, once it runs low or late", () => {
    expect(blessingDue(inLull(-1, 0.1).s)).toBe(false);
    expect(blessingDue(inLull(3, 0.1).s)).toBe(false);
    expect(blessingDue(inLull(7, 0.1).s)).toBe(true);
    expect(blessingDue(inLull(7, 0.9).s)).toBe(false);
    expect(blessingDue(inLull(15, 0.9).s)).toBe(true);
    expect(blessingDue(inLull(LULL_HOURS + 1, 0.1).s)).toBe(false);
    expect(blessingDue(inLull(7, 0.1, 0).s)).toBe(false);
  });

  it("never comes while switched off", () => {
    const { g, s } = inLull(7, 0.1);
    g.blessingOn = false;
    g.tick(0.01);
    expect(g.blessing).toBeNull();
    expect(s.blessed).toBe(false);
  });

  it("stops the clock, fills the storage at the explosion, and comes once", () => {
    const { g, s } = inLull(7, 0.1);
    g.tick(0.01);
    expect(g.blessing).not.toBeNull();
    const hour = s.hourTotal;
    g.tick((BOOM - 0.5) / SPEED);
    expect(storageShare(s)).toBeLessThan(0.2);
    g.tick(1 / SPEED);
    expect(storageShare(s)).toBe(1);
    expect(s.hourTotal).toBe(hour);
    g.tick(LENGTH / SPEED);
    expect(g.blessing).toBeNull();
    for (const n of storages(s)) n.stored = 0;
    g.tick(0.01);
    expect(g.blessing).toBeNull();
    expect(storageShare(s)).toBeLessThan(0.1);
    g.startBlessing();
    expect(g.blessing).toBeNull();
  });

  it("Esc gives the gift at once; other keys do nothing", () => {
    const { g, s } = inLull(7, 0.1);
    g.tick(0.01);
    expect(g.key(" ")).toBe(false);
    g.openMenu();
    expect(g.overlay.kind).toBe("none");
    expect(g.key("Escape")).toBe(true);
    expect(g.blessing).toBeNull();
    expect(storageShare(s)).toBe(1);
    expect(s.blessed).toBe(true);
  });

  it("a reload before the explosion repeats it, after it never", () => {
    const { s } = inLull(7, 0.1);
    expect(blessingDue(fromJson(toJson(s))!)).toBe(true);
    bless(s);
    const again = fromJson(toJson(s))!;
    expect(again.blessed).toBe(true);
    expect(storageShare(again)).toBe(1);
    for (const n of storages(again)) n.stored = 0;
    expect(blessingDue(again)).toBe(false);
    bless(again);
    expect(storageShare(again)).toBe(0);
  });

  it("a new game ends a running one", () => {
    const { g } = inLull(7, 0.1);
    g.tick(0.01);
    g.startGame(Mode.TOKENS, 4);
    expect(g.blessing).toBeNull();
  });

  it("comes once per player: not in a second game, not in another country", () => {
    const shared = store();
    const first = inLull(7, 0.1, 2, shared);
    first.g.tick(0.01);
    expect(shared.getItem(BLESSING_KEY)).toBeNull();
    first.g.tick(BOOM / SPEED);
    expect(shared.getItem(BLESSING_KEY)).toBe("1");
    const second = inLull(7, 0.1, 2, shared);
    second.s.country = "fr";
    second.g.tick(0.01);
    expect(second.s.blessed).toBe(false);
    expect(second.g.blessing).toBeNull();
    expect(storageShare(second.s)).toBeLessThan(0.2);
    // ?schabi on a local server shows it all the same.
    second.g.blessingAgain = true;
    second.g.tick(0.01);
    expect(second.g.blessing).not.toBeNull();
  });

  it("sees what another tab did after this game began", () => {
    const shared = store();
    const a = inLull(7, 0.1, 2, shared);
    const b = inLull(7, 0.1, 2, shared);
    a.g.tick(0.01);
    a.g.skipBlessing();
    b.g.tick(0.01);
    expect(b.g.blessing).toBeNull();
  });

  it("a reload before the explosion shows it again, after it the save has the gift", () => {
    const shared = store();
    const a = inLull(7, 0.1, 2, shared);
    a.g.tick(0.01);
    const b = inLull(7, 0.1, 2, shared);
    b.g.tick(0.01);
    expect(b.g.blessing).not.toBeNull();
    b.g.tick(BOOM / SPEED);
    const saved = fromJson(shared.getItem("energiewende.save.v3")!)!;
    expect(saved.blessed).toBe(true);
    expect(storageShare(saved)).toBe(1);
  });

  it("works without storage: once a game, no crash", () => {
    const refuse = (): never => {
      throw new Error("blocked");
    };
    for (const st of [null, { getItem: refuse, setItem: refuse, removeItem: refuse }]) {
      const { g, s } = inLull(7, 0.1, 2, st);
      g.tick(0.01);
      expect(g.blessing).not.toBeNull();
      g.skipBlessing();
      expect(storageShare(s)).toBe(1);
      for (const n of storages(s)) n.stored = 0;
      g.tick(0.01);
      expect(g.blessing).toBeNull();
    }
  });
});
