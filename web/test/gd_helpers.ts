// The helpers of tests/run_tests.gd, so the Godot tests port line by line.
// `check` and `near` count like the Godot runner and fail the vitest test with
// the same message.
import { expect } from "vitest";
import * as Config from "../src/sim/config";
import { Sim } from "../src/sim/sim";
import { Source } from "../src/sim/power_line";
import { PowerNode } from "../src/sim/power_node";
import { Vec2 } from "../src/sim/vec2";

export const K = Config.Kind;
export const SMALL = Config.LineSize.SMALL;
export const BIG = Config.LineSize.BIG;
export const MEDIUM = Config.LineSize.MEDIUM;
export const G = Source.GREEN;
export const ST = Source.STORAGE;
export const CO = Source.COAL;

export function check(cond: boolean, msg: string): void {
  expect(cond, msg).toBe(true);
}

export function near(a: number, b: number, msg: string, eps = 0.02): void {
  expect(Math.abs(a - b) <= eps, `${msg} (got ${a.toFixed(3)}, want ${b.toFixed(3)})`).toBe(true);
}

/** Empty sim without the map places, at hour h of day 1, growth = 1. */
export function emptySim(mode: number = Config.Mode.TOKENS, h = 7.0): Sim {
  const s = new Sim();
  s.mode = mode;
  s.inventory = { line_small: 5, line_big: 5, wind: 5, solar: 5, battery: 5, hub: 5, buerger_pv: 0 };
  s.hourTotal = h;
  s.noise.seed = 3;
  // These tests are ports of the Godot run_tests: its three achievements only.
  s.classicRules = true;
  return s;
}

export function add(s: Sim, kind: number, x: number, demand = 0.0, factor = 1.0): PowerNode {
  const n = s._newNode(kind, new Vec2(x, 400), `n${s._nextId}`);
  n.baseDemand = demand;
  n.siteFactor = factor;
  return n;
}

/** Test fixture (2026-12-17: badges count only parks on the grid): a built
 * Umspannwerk 30 px north of p, wired straight to the nearest town, so a park
 * placed at p links to it for free and is on the grid from the start. */
export function gridHere(s: Sim, p: Vec2): void {
  const hub = s._newNode(K.HUB, p.add(new Vec2(0, -30)), "Umspannwerk");
  hub.built = true;
  let towns = [...s.nodes.values()].filter((n) => n.isConsumer());
  if (towns.length === 0) towns = [s._newNode(K.INDUSTRY, hub.pos.add(new Vec2(0, 60)), "Werk")]; // emptySim
  const town = towns.reduce((a, b) => (a.pos.distanceTo(hub.pos) <= b.pos.distanceTo(hub.pos) ? a : b));
  s._createLine(hub.id, town.id, BIG, { path: [hub.pos, town.pos], length: hub.pos.distanceTo(town.pos) });
}
