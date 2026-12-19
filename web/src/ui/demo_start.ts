// ?scenario=... (map/demo.ts): the game starts on a prepared state, like
// Godot's screenshot mode. The prepared sim goes in through the save path
// (GameApi has no other way to take a sim) from a storage of its own, so a
// demo never touches the player's real save.
import { Game } from "../game/game";
import { SAVE_KEY, type StorageLike } from "../game/storage";
import { type Args, demoAutoconnect, find, keepAlive, runScenario } from "../map/demo";
import type { MapView } from "../map/map_view";
import { SPEEDS } from "../sim/config";
import * as Geo from "../sim/geo";
import { toJson } from "../sim/save";
import type { Sim } from "../sim/sim";

/** A storage that keeps everything in memory: demo runs never touch the real save. */
export function memoryStorage(seed: Record<string, string> = {}): StorageLike {
  const m = new Map(Object.entries(seed));
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

/** Speed factor from ?speed= -> index into SPEEDS (0 = pause). */
export function speedIndex(factor: number): number {
  const i = SPEEDS.findIndex((s) => s === factor);
  return i === -1 ? (factor > 0 ? SPEEDS.length - 1 : 0) : i;
}

/** The game for ?scenario=... (null sim scenarios: the start card, or credits). */
export function startDemo(args: Args, view: MapView): Game {
  const sim = runScenario(args, view);
  if (sim === null) {
    const game = new Game(view, { storage: memoryStorage(), channel: null });
    if (args.style) game.setStyle(args.style);
    if (args.scenario === "credits") game.showOverlay({ kind: "credits", back: "start" });
    return game;
  }
  const game = new Game(view, { storage: memoryStorage({ [SAVE_KEY]: toJson(sim) }), channel: null });
  if (args.style) game.setStyle(args.style);
  game.continueGame();
  const s = game.sim;
  if (s === null) return game;
  // The view fields the scenario set are reset when the game takes the sim:
  // set them again the way a player would.
  if (args.scenario === "build") {
    game.selectTool((args.tool ?? "wind") as never);
    if (!("place" in args)) game.pointerMove(Geo.project(parseFloat(args.lon ?? "8.6"), parseFloat(args.lat ?? "53.6")));
  }
  if ("drag" in args) {
    const from = find(s, "Rhein-Ruhr");
    const to = find(s, args.drag);
    if (from !== -1 && to !== -1) {
      game.selectTool("line_big");
      game.pointerMove(s.nodes.get(from)!.pos);
      game.pointerDown(s.nodes.get(from)!.pos, 0);
      game.pointerMove(s.nodes.get(to)!.pos);
    }
  }
  if ("numbers" in args) view.showAllNumbers = true;
  if ("pick" in args && find(s, args.pick) !== -1) game.selectFromStats(find(s, args.pick), -1);
  if ("pickline" in args) {
    const ends = args.pickline.split(",");
    const ia = find(s, ends[0]);
    const ib = ends.length > 1 ? find(s, ends[1]) : -1;
    for (const l of s.lines.values()) {
      if ((l.a === ia && (ib === -1 || l.b === ib)) || (l.b === ia && (ib === -1 || l.a === ib))) {
        game.selectFromStats(-1, l.id);
        break;
      }
    }
  }
  if ("stats" in args) {
    game.setStatsOpen(true);
    game.setStatsTab(parseInt(args.stats, 10) || 0);
  }
  game.selectSpeed(speedIndex(parseFloat(args.speed ?? "0") || 0));
  if ("menu" in args) game.openMenu();
  if ("feedback" in args) game.showOverlay({ kind: "feedback", back: "game" });
  if ("erfolge" in args) game.showOverlay({ kind: "achievements", back: "game" });
  return game;
}

/** Measuring runs (map/demo.ts advanceDemo): new areas get connected, the
 * evening pick takes the first card, and with &endless=1 nobody loses. */
export function demoFrame(game: Game, sim: Sim, nodesBefore: number, endless: boolean): void {
  if (endless) keepAlive(sim);
  if (sim.nodes.size !== nodesBefore) demoAutoconnect(sim);
  if (game.overlay.kind === "upgrade") game.chooseUpgrade(0, 0);
}
