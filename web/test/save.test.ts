// Port of the save/load tests in tests/meta_tests.gd, on the pure JSON part
// (src/sim/save.ts: toJson / fromJson). Files, settings, credits, sound and
// the menu come with later milestones: listed as it.todo.
import { describe, it } from "vitest";
import * as Config from "../src/sim/config";
import { formatFixed } from "../src/sim/gdmath";
import * as Geo from "../src/sim/geo";
import { fromJson, toJson } from "../src/sim/save";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";
import { check, K } from "./gd_helpers";

/** Array/Dictionary == in GDScript: compared by content. */
function deepEq(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  return ka.every((k) => k in rb && deepEq(ra[k], rb[k]));
}

function pathEq(a: readonly Vec2[], b: readonly Vec2[]): boolean {
  return a.length === b.length && a.every((p, i) => p.equals(b[i]));
}

/** A real game with player builds, spawns, an upgrade and a few hours played. */
function _playedSim(mode: number = Config.Mode.TOKENS): Sim {
  const s = new Sim();
  s.start(mode, 11);
  s.inventory.line_big = (s.inventory.line_big ?? 0) + 2;
  let ruhr = -1;
  for (const n of s.nodes.values()) {
    if (n.name === "Rhein-Ruhr") ruhr = n.id;
  }
  const w = s.place(K.WIND, Geo.project(8.3, 53.55));
  const w2 = s.place(K.WIND, Geo.project(8.3, 53.55).add(new Vec2(24, 4))); // close: auto link
  const hub = s.place(K.HUB, Geo.project(8.0, 52.4));
  if (w.ok && hub.ok) s.buildLine(w.nodeId!, hub.nodeId!, Config.LineSize.BIG);
  if (hub.ok) s.buildLine(hub.nodeId!, ruhr, Config.LineSize.SMALL);
  check(w.ok && w2.ok && hub.ok, "test setup builds parks and a hub");
  _play(s, 30.0);
  return s;
}

/** Advances in steps, takes an upgrade at each day end and connects new
 * areas to their nearest neighbour, like a (simple) player would. */
function _play(s: Sim, hours: number): void {
  const end = s.hourTotal + hours;
  let guard = 0;
  while (s.hourTotal < end && guard < 2000 && (s.state === "running" || s.state === "upgrade")) {
    // This player only connects areas and builds no supply; it is here to
    // test saving, not balance. Both copies are kept alive the same way.
    for (const n of s.nodes.values()) n.pressure = Math.min(n.pressure, 0.5);
    if (s.state === "upgrade") s.chooseUpgrade(0, 1);
    s.advance(0.37);
    _connectNewAreas(s);
    guard += 1;
  }
}

function _connectNewAreas(s: Sim): void {
  for (const n of [...s.nodes.values()]) {
    if (!n.isConsumer() || [...s.lines.values()].some((l) => l.a === n.id || l.b === n.id)) continue;
    let best = -1;
    let bestD = Infinity;
    for (const m of s.nodes.values()) {
      const d = m.pos.distanceTo(n.pos);
      if (m.id !== n.id && d < bestD && ["", "Kein Vorrat mehr: Upgrades bringen Nachschub"].includes(s.linePreview(n.id, m.id, Config.LineSize.BIG).reason)) {
        bestD = d;
        best = m.id;
      }
    }
    if (best !== -1) {
      s.inventory.line_big = (s.inventory.line_big ?? 0) + 1;
      s.buildLine(n.id, best, Config.LineSize.BIG);
    }
  }
}

describe("meta_tests.gd: save and load", () => {
  it("test save round trip gives identical sim", () => {
    // save round trip
    const a = _playedSim();
    // Godot writes a file here (SaveGame.save_game / load_game); storage comes later.
    const b = fromJson(toJson(a));
    check(b !== null, "save loads");
    if (b === null) return;
    check(toJson(b) === toJson(a), "loaded sim serializes exactly like the original");
    // Spot checks that do not rely on the serializer itself.
    check(b.nodes.size === a.nodes.size && b.lines.size === a.lines.size, "same nodes and lines");
    check(b.hourTotal === a.hourTotal && b.co2Used === a.co2Used && b.money === a.money, "same time, CO2 and money");
    check(b.rng.getState() === a.rng.getState() && b.rng.getSeed() === a.rng.getSeed() && b.noise.seed === a.noise.seed, "same RNG state and noise seed");
    check(b.wind() === a.wind(), "same wind");
    check(deepEq(b.inventory, a.inventory) && Number.isInteger(b.inventory.line_small), "inventory keeps int counts");
    check(b._nextId === a._nextId && deepEq(b.spawnPool, a.spawnPool) && b.nextSpawnAt === a.nextSpawnAt, "same spawn plan and ids");
    for (const id of a.lines.keys()) {
      const la = a.lines.get(id)!;
      const lb = b.lines.get(id)!;
      check(
        pathEq(lb.path, la.path) && lb.auto === la.auto && lb.capacity === la.capacity && deepEq(lb.flowBySource, la.flowBySource),
        `line ${id} identical`,
      );
    }
    for (const id of a.nodes.keys()) {
      check(b.nodes.get(id)!.pos.equals(a.nodes.get(id)!.pos) && b.nodes.get(id)!.pressure === a.nodes.get(id)!.pressure, `node ${id} identical`);
    }
    check(b.journal.length === 0 && b.undoLabel() === "", "undo journal is not loaded");
  });

  it("test loaded game plays on identically", () => {
    // loaded game plays on identically
    for (const mode of [Config.Mode.TOKENS, Config.Mode.MONEY]) {
      const a = _playedSim(mode);
      const b = fromJson(toJson(a));
      check(b !== null, `mode ${mode} loads`);
      if (b === null) continue;
      _play(a, 50.0);
      _play(b, 50.0);
      check(a.hourTotal > 70.0, `the game got past day 3 (hour ${formatFixed(a.hourTotal, 1)})`);
      check(b.hourTotal === a.hourTotal && b.totalGreen === a.totalGreen && b.co2Used === a.co2Used, "same totals after 50 h");
      check(b.nodes.size === a.nodes.size && b.rng.getState() === a.rng.getState() && b.state === a.state, "same spawns and RNG after 50 h");
      check(toJson(b) === toJson(a), `whole state identical after 50 h (mode ${mode})`);
    }
  }, 60000);

  it("test save in upgrade state keeps the choices", () => {
    // save in upgrade state
    const a = _playedSim(Config.Mode.MONEY);
    let guard = 0;
    while (a.state === "running" && guard < 2000) {
      for (const n of a.nodes.values()) n.pressure = Math.min(n.pressure, 0.5); // see _play
      a.advance(0.25);
      _connectNewAreas(a);
      guard += 1;
    }
    check(a.state === "upgrade", "day end reached");
    const b = fromJson(toJson(a));
    check(
      b !== null && b.state === "upgrade" && deepEq(b.upgradeChoices, a.upgradeChoices) && deepEq(b.supplyChoices, a.supplyChoices),
      "upgrade choices survive",
    );
    if (b !== null) {
      a.chooseUpgrade(1, 0);
      b.chooseUpgrade(1, 0);
      check(b.state === "running" && toJson(b) === toJson(a), "same pick gives the same game");
    }
  });

  it("test corrupt or foreign saves are ignored", () => {
    // corrupt saves are ignored
    const good = toJson(_playedSim());
    // GDScript String.replace replaces every occurrence: replaceAll here.
    // The Godot save names a class by its script path (res://scripts/sim/power_node.gd);
    // the TS save names it "PowerNode", so the two script-path cases use the class name.
    const bad: Record<string, string> = {
      garbage: "§$%&/ nicht json",
      empty: "",
      truncated: good.substring(0, Math.trunc(good.length / 2)),
      "other version": good.replaceAll('"version":1', '"version":999'),
      "no version": good.replaceAll('"version":1,', ""),
      array: "[1,2,3]",
      "foreign script": good.replaceAll('"obj":"PowerNode"', '"obj":"Main"'),
      "path escape": good.replaceAll('"obj":"PowerNode"', '"obj":"../PowerNode"'),
      "engine class": good.replaceAll('"RandomNumberGenerator"', '"FileAccess"'),
      "wrong type": good.replaceAll('"state":"running"', '"state":{"int":"5"}'),
      "bad int": good.replaceAll('{"int":"', '{"int":"x'),
      "unknown state": good.replaceAll('"state":"running"', '"state":"party"'),
    };
    check(good.includes('"version":1,') && good.includes('"state":"running"'), "test strings match the format");
    check(good.includes('"obj":"PowerNode"'), "test strings match the format (class names)");
    for (const name in bad) {
      check(fromJson(bad[name]) === null, `${name} is ignored`);
      // Godot also writes each one to a file and loads it (storage milestone).
    }
    // A field the current code does not know (save from a newer build of the
    // same version) is skipped, the rest loads.
    const extra = good.replaceAll('"props":{', '"props":{"from_the_future":1.5,');
    check(fromJson(extra) !== null, "unknown fields are skipped");
  });

  // Later milestones (file storage via localStorage, settings, credits, sound, menu).
  it.todo("test atomic write replaces old file and leaves no temp");
  it.todo("test failed write keeps the old save");
  it.todo("test settings round trip and defaults");
  it.todo("test credits card and credits md agree");
  it.todo("test sounds are built and effects follow the sim");
  it.todo("test menu flow pauses saves and resumes");
});

// Deferred to the map/UI milestone (here: the file storage milestone):
// - meta_tests.gd:108 save round trip: "save written" (SaveGame.save_game to a file); the
//   round trip uses toJson/fromJson instead of save_game/load_game (meta_tests.gd:109)
// - meta_tests.gd:181-182 corrupt saves: each bad text written to a file is ignored by load_game
// - meta_tests.gd:183 corrupt saves: a missing file gives no game
// - meta_tests.gd:189-317 atomic write, failed write, settings, credits, sounds, menu flow: it.todo above
