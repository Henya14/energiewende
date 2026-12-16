// A simple player for balancing the countries (plan step 6). Each game hour:
// 1. connect places that lack power to the nearest piece of the grid,
// 2. build wind and solar in the best zone close to the grid, and a Speicher,
// 3. in the evening take the first upgrade and the first supply.
// Not clever on purpose: if this bot lasts the week, a person will too; if it
// fails early, the country is too hard.
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import type { PowerNode } from "../src/sim/power_node";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";

const K = Config.Kind;
const SMALL = Config.LineSize.SMALL;
const BIG = Config.LineSize.BIG;

export interface BotResult {
  country: string;
  seed: number;
  won: boolean;
  day: number;
  reason: string;
  green: number;
  co2: number;
}

function gridNodes(s: Sim, except: number): PowerNode[] {
  const linked = new Set<number>();
  for (const l of s.lines.values()) {
    linked.add(l.a);
    linked.add(l.b);
  }
  return [...s.nodes.values()].filter((n) => n.id !== except && (linked.has(n.id) || n.kind === K.COAL || n.kind === K.NUCLEAR || n.kind === K.IMPORT));
}

/** Connect `n` to the nearest grid piece that a line can reach. */
function connect(s: Sim, n: PowerNode): boolean {
  const near = gridNodes(s, n.id).sort((a, b) => a.pos.distanceTo(n.pos) - b.pos.distanceTo(n.pos)).slice(0, 6);
  for (const m of near) {
    for (const size of n.demand > 2.5 ? [BIG, SMALL] : [SMALL, BIG]) {
      if (s.buildLine(n.id, m.id, size).ok) return true;
    }
  }
  return false;
}

function linkedIds(s: Sim): Set<number> {
  const out = new Set<number>();
  for (const l of s.lines.values()) {
    out.add(l.a);
    out.add(l.b);
  }
  return out;
}

/** Build a park of `kind` in its best zone (or near the grid) and connect it. */
function buildPark(s: Sim, kind: number): boolean {
  const zones = Geo.zones().filter((z) => z.kind === kind).sort((a, b) => b.factor - a.factor);
  const spots: Vec2[] = [];
  for (const z of zones) {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      spots.push(z.center.add(new Vec2(Math.cos(a), Math.sin(a)).mul(z.radius * 0.45)));
    }
    spots.push(z.center);
  }
  for (const n of s.nodes.values()) if (n.isConsumer()) spots.push(n.pos.add(new Vec2(30, 26)), n.pos.add(new Vec2(-30, 26)));
  for (const p of spots) {
    const pv = s.placePreview(kind, p);
    if (!pv.ok) continue;
    const before = new Set(s.nodes.keys());
    s.place(kind, p);
    const n = [...s.nodes.values()].find((x) => !before.has(x.id));
    if (n === undefined) continue;
    if (linkedIds(s).has(n.id) || connect(s, n)) return true;
    s.removeNode(n.id); // nothing to connect to: back into the inventory
  }
  return false;
}

function botHour(s: Sim): void {
  const consumers = [...s.nodes.values()].filter((n) => n.isConsumer()).sort((a, b) => a.servedRatio() - b.servedRatio());
  const linked = linkedIds(s);
  for (const n of consumers) {
    if (!linked.has(n.id) || n.servedRatio() < 0.9) connect(s, n);
  }
  if ((s.inventory.wind ?? 0) > 0) buildPark(s, K.WIND);
  if ((s.inventory.solar ?? 0) > 0) buildPark(s, K.SOLAR);
  if ((s.inventory.battery ?? 0) > 0) buildPark(s, K.BATTERY);
  // A border point nobody uses yet: connect it (import at night, export by day).
  for (const b of [...s.nodes.values()].filter((n) => n.kind === K.IMPORT && !linkedIds(s).has(n.id))) connect(s, b);
}

/** Plays one game. `idle`: build nothing, only pick upgrades. */
export function playBot(country: string, seed: number, idle = false): BotResult {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed, country);
  let hour = -1;
  while (s.state === "running" || s.state === "upgrade") {
    if (s.state === "upgrade") {
      s.chooseUpgrade(0, 0);
      continue;
    }
    const h = Math.floor(s.hourTotal);
    if (!idle && h !== hour) {
      hour = h;
      botHour(s);
    }
    s.advance(Config.TICK_HOURS);
  }
  return { country, seed, won: s.state === "won", day: Math.min(s.day(), Config.DAYS_TO_WIN), reason: s.endReason, green: s.greenShare(), co2: s.co2Share() };
}
