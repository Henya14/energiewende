// Port of the save/load tests in tests/meta_tests.gd: the JSON part
// (src/sim/save.ts: toJson / fromJson), the storage in localStorage
// (src/game/storage.ts, a fake storage here), settings, credits and the menu
// flow through the Game API. Sound: the generated samples (src/audio/synth.ts)
// and the effect decisions (src/audio/director.ts) with a fake output.
import { NEWS, NEWS_KEY } from "../src/game/news";
import { describe, it } from "vitest";
import { CREDITS } from "../src/game/credits";
import { AUTOSAVE_SECONDS, Game } from "../src/game/game";
import { DEFAULT_SETTINGS, SAVE_KEY, SETTINGS_KEY, loadGame, loadSettings, saveGame, saveSettings, writeText } from "../src/game/storage";
import { MapView } from "../src/map/map_view";
import creditsMd from "../../CREDITS.md?raw";
import * as Config from "../src/sim/config";
import { formatFixed } from "../src/sim/gdmath";
import * as Geo from "../src/sim/geo";
import { fromJson, toJson } from "../src/sim/save";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";
import { SOUND_NAMES, make } from "../src/audio/synth";
import { SoundDirector } from "../src/audio/director";
import { FakeStorage, fakeOutput, seeded } from "./fakes";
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
    // Godot writes a file (SaveGame.save_game / load_game); here localStorage.
    const storage = new FakeStorage();
    check(saveGame(storage, a), "save written");
    const b = loadGame(storage);
    check(b !== null, "save loads");
    if (b === null) return;
    check(toJson(b) === toJson(a), "loaded sim serializes exactly like the original");
    // Spot checks that do not rely on the serializer itself.
    check(b.nodes.size === a.nodes.size && b.lines.size === a.lines.size, "same nodes and lines");
    check(b.hourTotal === a.hourTotal && b.co2Used === a.co2Used, "same time and CO2");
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
    for (const mode of [Config.Mode.TOKENS]) {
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
    const a = _playedSim(Config.Mode.TOKENS);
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
      const storage = new FakeStorage();
      storage.setItem(SAVE_KEY, bad[name]);
      check(loadGame(storage) === null, `${name} file is ignored`);
    }
    check(loadGame(new FakeStorage()) === null, "missing file gives no game");
    // A field the current code does not know (save from a newer build of the
    // same version) is skipped, the rest loads.
    const extra = good.replaceAll('"props":{', '"props":{"from_the_future":1.5,');
    check(fromJson(extra) !== null, "unknown fields are skipped");
  });

  // One localStorage.setItem replaces the whole value: there is no temp file.
  it("test atomic write replaces old file and leaves no temp", () => {
    // atomic write
    const storage = new FakeStorage();
    check(writeText(storage, SAVE_KEY, "alt"), "first write");
    check(writeText(storage, SAVE_KEY, "neu"), "second write");
    check(storage.getItem(SAVE_KEY) === "neu", "new content replaced the old");
    check(storage.map.size === 1, "no temp file left");
  });

  // A write the browser refuses (quota, private mode) throws: the save itself is untouched.
  it("test failed write keeps the old save", () => {
    // failed write keeps the old save
    const s = _playedSim();
    const storage = new FakeStorage();
    check(saveGame(storage, s), "save written");
    const before = storage.getItem(SAVE_KEY)!;
    storage.failing = true;
    s.advance(1.0);
    check(!saveGame(storage, s), "a refused write fails");
    check(!writeText(null, SAVE_KEY, before), "no storage: the write fails");
    check(storage.getItem(SAVE_KEY) === before, "old save unchanged");
    storage.failing = false;
    check(loadGame(storage) !== null, "old save still loads");
  });

  it("test settings round trip and defaults", () => {
    // settings
    const storage = new FakeStorage();
    check(loadSettings(storage).sound === true, "sound on by default");
    check(saveSettings(storage, { sound: false, details: true, country: "de", style: "pixel", styleChosen: true }), "settings written");
    check(loadSettings(storage).sound === false, "sound off remembered");
    storage.setItem(SETTINGS_KEY, '{"sound": "kaputt"');
    check(loadSettings(storage).sound === true, "broken settings fall back to defaults");
    storage.setItem(SETTINGS_KEY, '{"sound": "kaputt"}');
    check(loadSettings(storage).sound === true, "a value of the wrong type falls back to its default");
    check(loadSettings(null).sound === DEFAULT_SETTINGS.sound, "no storage: defaults");
    // Through the game: the setting is kept apart from the save.
    const g = new Game(new MapView(), { storage, channel: null, random: seeded(1) });
    g.setSound(false);
    check(new Game(new MapView(), { storage, channel: null, random: seeded(2) }).settings.sound === false, "a new tab reads the setting");
    check(storage.getItem(SAVE_KEY) === null, "settings do not touch the save");
  });

  // The web build credits Preact and Vite instead of the Godot Engine;
  // CREDITS.md (the Godot build's file) still has to agree on the rest.
  it("test credits card and credits md agree", () => {
    // credits in sync
    const md = creditsMd;
    const onCard = (name: string): boolean => CREDITS.some((section) => section.lines.some((line) => line.includes(name)));
    for (const name of ["Fraunces", "Nunito", "SIL Open Font License", "Google Fonts", "MIT", "im Spiel erzeugt", "Henrik Élő", "Sven Schäfer", "Google Gemini"]) {
      check(onCard(name), `credits card names ${name}`);
      check(md.includes(name), `CREDITS.md names ${name}`);
    }
    for (const name of ["Preact", "Vite"]) check(onCard(name), `credits card names ${name}`);
    check(!onCard("Godot"), "the web build does not credit the Godot Engine");
  });

  it("test sounds are built and effects follow the sim", () => {
    // sounds
    for (const sound of SOUND_NAMES) {
      const w = make(sound, seeded(7));
      check(w.samples.length > 1000, `${sound} has samples`);
      let peak = 0;
      for (const v of w.samples) {
        check(Number.isFinite(v), `${sound}: every sample is a number`);
        peak = Math.max(peak, Math.abs(v));
      }
      // Godot: 16 bit peak > 3000 and < 32767 (32767 = clamped, clipping).
      check(peak > 3000 / 32767 && peak < 1.0, `${sound} is audible and does not clip (peak ${formatFixed(peak, 3)})`);
    }
    check(make("pad").loop, "pad loops");
    const effects: string[] = [];
    const a = new SoundDirector(fakeOutput(effects), seeded(1));
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3);
    a.observe(s);
    check(a.lastEffect === "", "a new game is only the baseline");
    const w = s.place(K.WIND, Geo.project(8.3, 53.55));
    a.observe(s);
    check(a.lastEffect === "place", "placing a park knocks");
    const any = [...s.nodes.keys()].filter((id) => s.nodes.get(id)!.isConsumer())[0];
    s.buildLine(w.nodeId!, any, Config.LineSize.SMALL);
    a.lastEffect = "";
    a.observe(s);
    check(a.lastEffect === "line", "building a line plucks");
    s.removeNode(w.nodeId!);
    a.observe(s);
    check(a.lastEffect === "demolish", "demolishing thuds");
    a.lastEffect = "";
    s.nodes.get(any)!.pressure = 0.5;
    a.observe(s);
    check(a.lastEffect === "warning", "a consumer near blackout warns");
    a.lastEffect = "";
    a.observe(s);
    check(a.lastEffect === "", "it warns once, not every frame");
    check(!a.unlocked, "nothing is unlocked without user input");
    check(effects.length === 0, "and nothing was played");
  });

  // The menu driven like a player would, through the Game API.
  it("test menu flow pauses saves and resumes", () => {
    // menu flow
    const storage = new FakeStorage();
    storage.setItem(NEWS_KEY, NEWS[0].id); // "Was ist neu" already seen (news.test.ts)
    const saved = _playedSim();
    storage.setItem(SAVE_KEY, toJson(saved));
    const g = new Game(new MapView(), { storage, channel: null, random: seeded(3) });
    g.autosave = false;
    check(g.overlay.kind === "start" && g.overlay.canContinue, "start menu offers the saved game");
    check(g.continueGame(), "Weiterspielen");
    check(g.sim !== null && g.sim.hourTotal === saved.hourTotal && g.overlay.kind === "none" && g.speed === 0, "Weiterspielen loads the save, paused");
    g.selectSpeed(2);
    g.openMenu();
    check(g.overlay.kind === "menu" && g.speed === 0, "Menü pauses the game");
    storage.removeItem(SAVE_KEY);
    check(g.saveNow() === "saved", "Speichern");
    check(loadGame(storage) !== null, "Speichern writes a loadable save");
    g.resume();
    check(g.overlay.kind === "none" && g.speed === 2, "Weiterspielen resumes at the old speed");
    g.showOverlay({ kind: "credits", back: "game" });
    check(g.overlay.kind === "credits" && g.speed === 0, "Credits during play pause too");
    g.escape();
    check(g.overlay.kind === "none" && g.speed === 2, "Zurück from credits resumes");
    g.openMenu();
    g.showOverlay({ kind: "start", canContinue: false, saveText: "" });
    check(g.overlay.kind === "start", "mode choice is part of the menu");
    g.startGame(Config.Mode.TOKENS);
    const sim = g.sim!;
    check(g.overlay.kind === "none" && sim.mode === Config.Mode.TOKENS && sim.hourTotal === Config.START_HOUR, "choosing a mode starts a new game");
    storage.removeItem(SAVE_KEY);
    g.autosave = true;
    g.tick(0.1); // state seen for the first time: saved at once
    const first = loadGame(storage);
    check(first !== null && first.mode === Config.Mode.TOKENS, "autosave writes the new game");
    sim.advance(3.0);
    g.tick(AUTOSAVE_SECONDS * 0.5);
    check(loadGame(storage)!.hourTotal === first!.hourTotal, "no autosave before the interval");
    g.tick(AUTOSAVE_SECONDS * 0.6);
    check(loadGame(storage)!.hourTotal === sim.hourTotal, "autosave after the interval");
    check(AUTOSAVE_SECONDS <= 2.0, "saves every 2 s (play-test 2: a reload after a hang lost too much)");
    // Play-test 2: "a deleted solar park was still there". Build, delete and
    // undo are saved in the same frame, not up to 2 s later.
    sim.inventory.solar = 1;
    const zone = Geo.zones().filter((z) => z.kind === Config.Kind.SOLAR)[0];
    const built = sim.place(Config.Kind.SOLAR, zone.center);
    check(built.ok, "a solar park is built");
    g.tick(0.01);
    check(loadGame(storage)!.nodes.has(built.nodeId!), "saved at once after building");
    sim.removeNode(built.nodeId!);
    g.tick(0.01);
    check(!loadGame(storage)!.nodes.has(built.nodeId!), "a reload right after deleting does not bring the park back");
    sim.undo();
    g.tick(0.01);
    check(loadGame(storage)!.nodes.has(built.nodeId!), "undo is saved at once too");
  });
});

// Godot's save file and temp file are one localStorage key here (one setItem
// is the atomic write), so "no temp file left" checks that only one key exists.
