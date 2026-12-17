// Roadmap r9: a smarter player for measuring the balance of each country.
// test/bot.ts stays the simple one ("if it lasts, a person will too"); this
// one plays like a careful player, so the scores of the countries can be
// compared (test/balance_report.ts, test/roadmap_r9.test.ts). Each game hour:
//   1. connect places without a line, the short way first,
//   2. every 3 hours (and whenever a place is short) look 14 hours ahead on a
//      copy of the game, through the Dunkelflaute when it is near; if a place
//      would go short, try fixes there (upgrade a full line, one more line, a
//      gas plant or a Speicher next to it, if needed freeing a border line) and
//      keep the one that helps most for the tokens it costs,
//   3. wind and sun in the best free zone close to the towns (two lines stay
//      in stock for new towns), Speicher next to the parks (so they charge
//      without a line), gas only for a fix or the Dunkelflaute,
//   4. twice a day shut down an old coal plant when a copy of the game shows
//      the next 30 hours stay safe without it; before the Dunkelflaute only an
//      idle one (the game's evening hint) and only with firm power to spare,
//   5. in the evening a card that fits the map: storage and gas before the
//      Dunkelflaute, wind where there is good wind, a deal only when its catch
//      does not hurt (never the CO₂ deals).
// It looks ahead on a copy of the game (save.ts), which a person cannot, but
// only to judge its own moves; it never changes the sim's rules.
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import * as Rules from "../src/sim/rules";
import type { PowerNode } from "../src/sim/power_node";
import * as Save from "../src/sim/save";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";
import { score } from "../src/game/score";

const K = Config.Kind;
const SMALL = Config.LineSize.SMALL;
const BIG = Config.LineSize.BIG;
const MEDIUM = Config.LineSize.MEDIUM;

export interface SmartResult {
  country: string;
  seed: number;
  won: boolean;
  /** The day the game ended on (DAYS_TO_WIN when won). */
  day: number;
  /** "won", "blackout", "co2" or "other". */
  cause: string;
  reason: string;
  score: number;
  green: number;
  co2: number;
  shutdowns: number;
}

type Action = (s: Sim) => boolean;

// --- Small helpers --------------------------------------------------------------

function inv(s: Sim, key: string): number {
  return s.inventory[key] ?? 0;
}

function linked(s: Sim): Set<number> {
  const out = new Set<number>();
  for (const l of s.lines.values()) {
    out.add(l.a);
    out.add(l.b);
  }
  return out;
}

function consumers(s: Sim): PowerNode[] {
  return [...s.nodes.values()].filter((n) => n.isConsumer());
}

const SOURCES: ReadonlySet<number> = new Set<number>([K.COAL, K.GAS, K.NUCLEAR, K.WIND, K.SOLAR, K.BATTERY]);

/** Nodes in a part of the grid that has a power plant (border points last:
 * they bring only a little per day). */
function gridNodes(s: Sim, except: number): PowerNode[] {
  const powered = new Set<number>();
  const seen = new Set<number>();
  for (const n of s.nodes.values()) {
    if (seen.has(n.id)) continue;
    const part = component(s, n.id);
    for (const id of part) seen.add(id);
    if ([...part].some((id) => SOURCES.has(s.nodes.get(id)!.kind))) for (const id of part) powered.add(id);
  }
  return [...s.nodes.values()].filter((n) => n.id !== except && powered.has(n.id));
}

/** Nearest first; a border point counts as IMPORT_DETOUR px further away. */
const IMPORT_DETOUR = 150.0;
function nearest(nodes: PowerNode[], p: Vec2, count: number): PowerNode[] {
  const d = (n: PowerNode): number => n.pos.distanceTo(p) + (n.kind === K.IMPORT ? IMPORT_DETOUR : 0.0);
  return [...nodes].sort((a, b) => d(a) - d(b)).slice(0, count);
}

/** Builds the line a→b: the size that fits `gw` first, the others after. */
function lineTo(s: Sim, a: number, b: number, gw: number): boolean {
  let sizes = [SMALL, MEDIUM, BIG];
  if (gw > Config.LINE_CAPACITY[MEDIUM] - 0.3) sizes = [BIG, MEDIUM, SMALL];
  else if (gw > Config.SMALL_LINE_CAPACITY - 0.3) sizes = [MEDIUM, BIG, SMALL];
  for (const size of sizes) if (s.buildLine(a, b, size).ok) return true;
  return false;
}

/** Connects `n` to the nearest powered grid node a line can reach. */
function connect(s: Sim, n: PowerNode, gw: number): boolean {
  const part = component(s, n.id);
  for (const m of nearest(gridNodes(s, n.id).filter((x) => !part.has(x.id)), n.pos, 6)) {
    if (lineTo(s, n.id, m.id, gw)) return true;
  }
  return false;
}

/** Spots around p (rings), nearest first. */
function ring(p: Vec2, radii: number[]): Vec2[] {
  const out: Vec2[] = [];
  for (const r of radii) {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + r * 0.01;
      out.push(p.add(new Vec2(Math.cos(a), Math.sin(a)).mul(r)));
    }
  }
  return out;
}

/** Places `kind` at the first spot that works; returns the new node or null. */
function placeAt(s: Sim, kind: number, spots: Vec2[]): PowerNode | null {
  for (const p of spots) {
    if (!s.placePreview(kind, p).ok) continue;
    const r = s.place(kind, p);
    if (!r.ok || r.nodeId === undefined) continue;
    return s.nodes.get(r.nodeId) ?? null;
  }
  return null;
}

/** Ids reachable from `id` over lines. */
function component(s: Sim, id: number): Set<number> {
  const seen = new Set<number>([id]);
  const todo = [id];
  while (todo.length > 0) {
    const cur = todo.pop()!;
    for (const l of s.lines.values()) {
      if (l.a !== cur && l.b !== cur) continue;
      const o = l.other(cur);
      if (!seen.has(o)) {
        seen.add(o);
        todo.push(o);
      }
    }
  }
  return seen;
}

/** True when `id` reaches a consumer over lines. */
function reachesConsumer(s: Sim, id: number): boolean {
  for (const o of component(s, id)) if (s.nodes.get(o)?.isConsumer()) return true;
  return false;
}

// --- Looking ahead on a copy -------------------------------------------------------

function copy(s: Sim): Sim {
  const c = Save.fromJson(Save.toJson(s));
  if (c === null) throw new Error("bot_smart: save copy failed");
  return c;
}

interface Outlook {
  lost: boolean;
  unserved: number;
  co2: number;
  pressure: number;
  /** The place that went shortest, and the lines that were full then. */
  worst: number;
  full: number[];
  /** Tokens the move used, weighed by TOKEN_COST. */
  spent: number;
}

/** Plays `hours` on a copy without building; evenings take the first cards. */
const OUTLOOK_STEP = Config.TICK_HOURS * 16;
/** What a token is worth when a fix uses it, in GWh of missing power. */
const TOKEN_COST: Readonly<Record<string, number>> = { line_small: 1.0, line_medium: 1.7, line_big: 2.5, gas: 2.0, battery: 2.0, coal: 4.0, wind: 3.0, solar: 3.0, hub: 0.5 };

function outlook(s: Sim, hours: number, act?: Action): Outlook | null {
  const c = copy(s);
  if (act !== undefined && !act(c)) return null;
  let spent = 0.0;
  for (const key in TOKEN_COST) spent += Math.max(0, inv(s, key) - inv(c, key)) * TOKEN_COST[key];
  const until = c.hourTotal + hours;
  const unserved0 = c.totalUnserved;
  const co20 = c.co2Used;
  let pressure = 0.0;
  let worst = -1;
  let worstGap = 0.0;
  let full: number[] = [];
  while (c.hourTotal < until && (c.state === "running" || c.state === "upgrade")) {
    if (c.state === "upgrade") {
      c.chooseUpgrade(0, 0);
      continue;
    }
    // Coarse steps (half an hour): 8× faster, close enough to judge a move.
    const before = c.nodes.size;
    c._step(OUTLOOK_STEP);
    // A new town in the meantime gets its line, as the bot would do it.
    if (c.nodes.size !== before) {
      const on = linked(c);
      for (const n of consumers(c)) if (!on.has(n.id)) connect(c, n, n.demand);
    }
    for (const n of c.nodes.values()) {
      if (!n.isConsumer()) continue;
      pressure = Math.max(pressure, n.pressure);
      const gap = n.demand - n.delivered;
      if (gap > worstGap + 0.05) {
        worstGap = gap;
        worst = n.id;
        full = [...c.lines.values()].filter((l) => l.loadRatio() > 0.95).map((l) => l.id);
      }
    }
  }
  return { lost: c.state === "lost", unserved: c.totalUnserved - unserved0, co2: c.co2Used - co20, pressure, worst, full, spent };
}

/** Blackout first, then missing power, then CO₂ (about what the score weighs). */
function badness(o: Outlook): number {
  return (o.lost ? 1e6 : 0) + o.unserved + o.pressure * 5.0 + o.co2 * 0.2 + o.spent;
}

/** Of the actions, the one that makes the next `hours` best; null if none helps. */
function bestAction(s: Sim, base: Outlook, actions: Action[], hours: number): Action | null {
  let best: Action | null = null;
  let bestBad = badness(base) - 0.5; // must help a little at least
  for (const act of actions) {
    const o = outlook(s, hours, act);
    if (o === null) continue;
    const b = badness(o);
    if (b < bestBad) {
      bestBad = b;
      best = act;
    }
  }
  return best;
}

// --- Fixing a short place -------------------------------------------------------------

const DISPATCHABLE: ReadonlySet<number> = new Set<number>([K.COAL, K.GAS, K.NUCLEAR]);

function fixesFor(s: Sim, o: Outlook): Action[] {
  const out: Action[] = [];
  const n = s.nodes.get(o.worst);
  if (n === undefined) return out;
  const id = n.id;
  // Lines that were full when it went short: an HGÜ instead, or one more beside it.
  for (const lid of o.full.slice(0, 6)) {
    const l = s.lines.get(lid);
    if (l === undefined || l.auto) continue;
    if (l.size === SMALL && inv(s, "line_medium") > 0) out.push((c) => c.upgradeLine(lid, MEDIUM).ok);
    if (l.size !== BIG && inv(s, "line_big") > 0) out.push((c) => c.upgradeLine(lid).ok);
    if (inv(s, "line_small") > 0) out.push((c) => c.buildLine(l.a, l.b, SMALL).ok);
  }
  // One more line: to the nearest grid nodes, and towards the power plants.
  const targets = nearest(gridNodes(s, id), n.pos, 4);
  const plants = nearest([...s.nodes.values()].filter((x) => DISPATCHABLE.has(x.kind)), n.pos, 3);
  for (const p of plants) {
    targets.push(p);
    const town = nearest(consumers(s).filter((t) => t.id !== id), p.pos, 1);
    targets.push(...town);
  }
  const done = new Set<number>();
  for (const m of targets) {
    if (done.has(m.id) || m.id === id) continue;
    done.add(m.id);
    for (const size of [SMALL, MEDIUM, BIG]) {
      if (inv(s, Sim.lineKey(size)) <= 0) continue;
      out.push((c) => c.buildLine(id, m.id, size).ok);
    }
  }
  // A gas plant, a Speicher or (last) a coal plant right next to it.
  for (const kind of [K.GAS, K.BATTERY, K.COAL]) {
    const key = Sim.BUILD_KEYS[kind];
    if (key === undefined || inv(s, key) <= 0) continue;
    out.push((c) => {
      const p = placeAt(c, kind, ring(n.pos, [36, 48, 60]));
      if (p === null) return false;
      return linked(c).has(p.id) || lineTo(c, p.id, id, Config.RATED[kind]);
    });
  }
  return out;
}

/** Out of lines: the line to a border point that carries least right now
 * goes back into the stock first (a person would do the same). */
function withReclaim(s: Sim, o: Outlook, fixes: Action[]): Action[] {
  if (inv(s, "line_small") > 0) return fixes;
  const spare = [...s.lines.values()]
    .filter((l) => !l.auto && l.size === SMALL && l.refundToken && (s.nodes.get(l.a)?.kind === K.IMPORT || s.nodes.get(l.b)?.kind === K.IMPORT))
    .sort((a, b) => Math.abs(a.flow) - Math.abs(b.flow));
  if (spare.length === 0) return fixes;
  const id = spare[0].id;
  const freed = copy(s);
  freed.removeLine(id);
  const out = [...fixes];
  for (const f of fixesFor(freed, o)) {
    out.push((c) => {
      c.removeLine(id);
      return f(c);
    });
  }
  return out;
}

/** Looks `hours` ahead; while a place would go short, applies the best fix. */
function prevent(s: Sim, hours: number, rounds: number): void {
  for (let i = 0; i < rounds; i++) {
    const base = outlook(s, hours);
    if (base === null || (!base.lost && base.pressure < 0.3 && base.unserved < 1.0)) return;
    const act = bestAction(s, base, withReclaim(s, base, fixesFor(s, base)), hours);
    if (act === null || !act(s)) return;
  }
}

// --- Building parks, storage and gas ------------------------------------------------------

/** Best spot for a park: zone factor, minus a bit for the way to the next town. */
function parkSpots(s: Sim, kind: number): Vec2[] {
  const towns = consumers(s);
  const scored: { p: Vec2; v: number }[] = [];
  for (const z of Geo.zones()) {
    if (z.kind !== kind) continue;
    for (const p of [z.center, ...ring(z.center, [z.radius * 0.35, z.radius * 0.7])]) {
      const pv = s.placePreview(kind, p);
      if (!pv.ok) continue;
      const d = Math.min(...towns.map((t) => t.pos.distanceTo(pv.pos)));
      scored.push({ p, v: pv.factor - d / 400.0 });
    }
  }
  // Without a free zone: next to a town (a weak site still helps).
  for (const t of towns) for (const p of ring(t.pos, [34, 46])) scored.push({ p, v: Geo.siteFactor(kind, p) - 0.4 });
  return scored.sort((a, b) => b.v - a.v).map((x) => x.p);
}

/** The parks and Speicher joined to `id` by free auto lines. */
function cluster(s: Sim, id: number): Set<number> {
  const out = new Set<number>([id]);
  const todo = [id];
  while (todo.length > 0) {
    const cur = todo.pop()!;
    for (const l of s.lines.values()) {
      if (!l.auto || (l.a !== cur && l.b !== cur)) continue;
      const o = l.other(cur);
      if (!out.has(o) && !s.nodes.get(o)!.isConsumer()) {
        out.add(o);
        todo.push(o);
      }
    }
  }
  return out;
}

/** GW a cluster makes at best, and what its own lines carry away. */
function clusterBalance(s: Sim, group: Set<number>): { gw: number; out: number } {
  let gw = 0.0;
  for (const c of group) {
    const n = s.nodes.get(c)!;
    if (n.kind === K.WIND || n.kind === K.SOLAR) gw += Config.RATED[n.kind] * n.siteFactor * 0.8;
  }
  let out = 0.0;
  for (const l of s.lines.values()) {
    if (group.has(l.a) !== group.has(l.b)) out += l.capacity;
  }
  return { gw, out };
}

const LINE_RESERVE = 2;

/** Links a new producer (or its cluster) to the towns. A cluster that makes
 * more than its lines carry gets one more line, if the stock can spare it
 * (one small line stays for the next new town). */
function hookUp(s: Sim, n: PowerNode): boolean {
  const group = cluster(s, n.id);
  const { gw, out } = clusterBalance(s, group);
  if (out > 0.0 && reachesConsumer(s, n.id)) {
    if (out >= gw * 0.5 || inv(s, "line_small") + inv(s, "line_medium") + inv(s, "line_big") <= 2) return true;
  }
  // A new group needs its own line: only while two lines stay for the towns.
  if (out <= 0.0 && inv(s, "line_small") + inv(s, "line_medium") + inv(s, "line_big") < 1 + LINE_RESERVE) return false;
  const targets = nearest(
    gridNodes(s, n.id).filter((x) => !group.has(x.id) && x.kind !== K.IMPORT && x.kind !== K.WIND && x.kind !== K.SOLAR),
    n.pos,
    5,
  );
  for (const t of targets) if (lineTo(s, n.id, t.id, Math.max(gw - out, 1.0))) return true;
  return reachesConsumer(s, n.id);
}

function buildPark(s: Sim, kind: number): boolean {
  const n = placeAt(s, kind, parkSpots(s, kind));
  if (n === null) return false;
  if (hookUp(s, n)) return true;
  s.removeNode(n.id); // no way to the towns: back into the stock
  return false;
}

/** A Speicher next to a park group (charges there without a line) or, else,
 * next to the biggest town. In the Alps (AT) a mountain spot holds 3×. */
function buildStorage(s: Sim): boolean {
  const spots: Vec2[] = [];
  const parks = [...s.nodes.values()].filter((n) => (n.kind === K.WIND || n.kind === K.SOLAR) && reachesConsumer(s, n.id));
  const hasStorage = (p: PowerNode): boolean => [...s.nodes.values()].some((b) => b.kind === K.BATTERY && b.pos.distanceTo(p.pos) <= Config.AUTO_LINK_PX);
  for (const p of parks.filter((x) => !hasStorage(x)).sort((a, b) => b.siteFactor - a.siteFactor)) spots.push(...ring(p.pos, [26, 34]));
  for (const t of consumers(s).sort((a, b) => b.baseDemand - a.baseDemand)) spots.push(...ring(t.pos, [30, 42]));
  const n = placeAt(s, K.BATTERY, spots);
  if (n === null) return false;
  if (hookUp(s, n)) return true;
  s.removeNode(n.id);
  return false;
}

/** Gas next to the big town that is furthest from a coal or gas plant. */
function buildGas(s: Sim): boolean {
  const plants = [...s.nodes.values()].filter((n) => n.kind === K.COAL || n.kind === K.GAS || n.kind === K.NUCLEAR);
  const towns = consumers(s)
    .filter((t) => linked(s).has(t.id))
    .sort((a, b) => {
      const da = Math.min(999, ...plants.map((p) => p.pos.distanceTo(a.pos)));
      const db = Math.min(999, ...plants.map((p) => p.pos.distanceTo(b.pos)));
      return db * b.baseDemand - da * a.baseDemand;
    });
  for (const t of towns.slice(0, 4)) {
    const n = placeAt(s, K.GAS, ring(t.pos, [38, 50]));
    if (n === null) continue;
    if (lineTo(s, n.id, t.id, Config.RATED[K.GAS])) return true;
    s.removeNode(n.id);
  }
  return false;
}

function useRooftops(s: Sim): void {
  const homes = consumers(s).filter((n) => n.kind === K.HOUSING).sort((a, b) => b.baseDemand - a.baseDemand);
  while (inv(s, "buerger_pv") > 0 && homes.length > 0) {
    if (!s.applyBuergerPv(homes[0].id).ok) break;
  }
}

/** A spare HGÜ: upgrade the busiest small line. */
function spareBig(s: Sim): void {
  if (inv(s, "line_big") <= 1) return;
  const busy = [...s.lines.values()].filter((l) => l.size === SMALL && !l.auto && l.loadRatio() > 0.8).sort((a, b) => b.loadRatio() - a.loadRatio());
  if (busy.length > 0) s.upgradeLine(busy[0].id);
}

// --- Coal exit --------------------------------------------------------------------

/** Power that runs without wind and sun: plants, Speicher, border points. */
function firmGw(s: Sim): number {
  let gw = 0.0;
  for (const n of s.nodes.values()) {
    if (n.kind === K.COAL) gw += n.rated > 0.0 ? n.rated : Config.RATED[K.COAL];
    else if (n.kind === K.GAS || n.kind === K.BATTERY || n.kind === K.IMPORT || n.kind === K.NUCLEAR) gw += Config.RATED[n.kind];
  }
  return gw;
}

/** The evening peak of all towns today (housing at its highest hour). */
function peakGw(s: Sim): number {
  const top = Math.max(...Config.HOUSING_CURVE);
  let gw = 0.0;
  for (const n of consumers(s)) gw += n.baseDemand * s.growth() * (n.kind === K.HOUSING ? top : 1.0);
  return gw;
}

export function tryShutdown(s: Sim): void {
  // Not on the eve of the Dunkelflaute or during it; else 30 hours ahead (never past the week).
  const lullEnd = s.lullFrom >= 0.0 ? s.lullFrom + Config.LULL_HOURS : 0.0;
  if (s.hourTotal > s.lullFrom - 36.0 && s.hourTotal < lullEnd) return;
  const hours = Math.min(Config.DAYS_TO_WIN * 24.0 - s.hourTotal, 30.0);
  // Before the Dunkelflaute only plants the game itself calls idle (the evening hint).
  const afterLull = s.hourTotal >= lullEnd;
  const old = [...s.nodes.values()]
    .filter((n) => n.kind === K.COAL && !n.built && (afterLull || n.lastDayShare < Rules.coalIdleShare(s)))
    .sort((a, b) => a.lastDayShare - b.lastDayShare);
  if (old.length === 0 || hours <= 0.0) return;
  const base = outlook(s, hours);
  // Only from a safe grid: when the next hours go wrong anyway, a copy that
  // loses earlier would look "better" (less time to miss power).
  if (base === null || base.lost || base.pressure > 0.4) return;
  for (const n of old) {
    if (!afterLull && firmGw(s) - (n.rated > 0.0 ? n.rated : Config.RATED[K.COAL]) < 1.1 * peakGw(s)) continue;
    const without = outlook(s, hours, (c) => c.shutdownCoal(n.id));
    if (without === null || without.lost) continue;
    if (without.unserved > base.unserved + 0.5 || without.pressure > Math.max(0.4, base.pressure + 0.1)) continue;
    s.shutdownCoal(n.id);
    return; // one at a time: the grid settles first
  }
}

// --- Evening cards ------------------------------------------------------------------

function freeZoneSlots(s: Sim, kind: number): number {
  let free = 0;
  for (const z of Geo.zones()) {
    if (z.kind !== kind) continue;
    free += Math.max(0, Config.ZONE_SLOTS - s.zoneSlots(kind, z.center).used);
  }
  return free;
}

function count(s: Sim, kind: number): number {
  let n = 0;
  for (const x of s.nodes.values()) if (x.kind === kind) n += 1;
  return n;
}

function upgradeValue(s: Sim, u: Config.Upgrade): number {
  const lullSoon = s.day() >= Config.LULL_DAY - 2 && s.day() <= Config.LULL_DAY;
  const windRoom = freeZoneSlots(s, K.WIND);
  const sunRoom = freeZoneSlots(s, K.SOLAR);
  const offshore = Geo.zones().some((z) => z.kind === K.WIND && z.offshore === true);
  const storage = count(s, K.BATTERY) + inv(s, "battery");
  const parks = count(s, K.WIND) + count(s, K.SOLAR) + inv(s, "wind") + inv(s, "solar");
  switch (u.id) {
    case "wind":
      return windRoom >= 2 ? 6 : 3;
    case "solar":
      return sunRoom >= 2 ? 5 : 2.5;
    case "battery":
      return (lullSoon ? 7 : 4) + (storage * 2 < parks ? 1.5 : 0);
    case "big_line":
      return 3.5;
    case "gas":
      return lullSoon ? 5 : 2;
    case "wind_research":
      return count(s, K.WIND) >= 3 ? 4.5 : 1.5;
    case "solar_research":
      return count(s, K.SOLAR) >= 3 ? 4 : 1.5;
    case "cables":
      return 2.5;
    case "superconductor":
      return 2;
    case "hubs":
      return 1;
    case "buerger_pv":
      return 2;
    case "deal_offshore":
      return offshore && windRoom >= 3 ? 7 : windRoom >= 3 ? 5 : 2;
    case "deal_lease":
      return lullSoon ? 7.5 : 5;
    case "deal_modules":
      return sunRoom >= 3 ? 5.5 : 2;
    case "deal_permit":
      return 3;
    case "deal_gas":
    case "deal_coal":
      return 0; // the CO₂ budget is the score: never worth it for this bot
    default:
      return 1;
  }
}

export function chooseEvening(s: Sim): void {
  let best = 0;
  let bestV = -1;
  s.upgradeChoices.forEach((u, i) => {
    const v = upgradeValue(s, u);
    if (v > bestV) {
      bestV = v;
      best = i;
    }
  });
  const want = (id: string): number => s.supplyChoices.findIndex((x) => x.id === id);
  const lullSoon = s.day() >= Config.LULL_DAY - 2 && s.day() <= Config.LULL_DAY;
  let sup = -1;
  if (inv(s, "line_small") < 2) sup = want("s_lines");
  else if (lullSoon || count(s, K.BATTERY) * 2 < count(s, K.WIND) + count(s, K.SOLAR)) sup = want("s_battery");
  else if (freeZoneSlots(s, K.WIND) > 0) sup = want("s_wind");
  else sup = want("s_solar");
  s.chooseUpgrade(best, Math.max(0, sup));
}

// --- One hour -------------------------------------------------------------------

export function smartHour(s: Sim): void {
  // 1. Places without a line.
  const on = linked(s);
  for (const n of consumers(s)) if (!on.has(n.id)) connect(s, n, n.demand);
  // 2. Look ahead: if a place would go short, the best fix on a copy.
  const shortNow = consumers(s).some((n) => n.servedRatio() < Config.SERVED_RATIO || n.pressure > 0.1);
  if (shortNow || Math.floor(s.hourTotal) % 3 === 0) {
    // The Dunkelflaute ahead (the weather report announces it): look through it.
    const toLull = s.lullFrom - s.hourTotal;
    if (toLull > 0.0 && toLull < 20.0) prevent(s, toLull + Config.LULL_HOURS, 2);
    else prevent(s, 14, 2);
  }
  // 3. Build what is in stock.
  for (let i = 0; i < 3 && inv(s, "wind") > 0; i++) if (!buildPark(s, K.WIND)) break;
  for (let i = 0; i < 3 && inv(s, "solar") > 0; i++) if (!buildPark(s, K.SOLAR)) break;
  for (let i = 0; i < 2 && inv(s, "battery") > 0; i++) if (!buildStorage(s)) break;
  // Gas waits in stock for a short place (fixes) or the Dunkelflaute.
  if (inv(s, "gas") > 0 && s.day() >= Config.LULL_DAY - 1) buildGas(s);
  useRooftops(s);
  spareBig(s);
  // A border point nobody uses yet: connect it (import at night, export by day).
  // Only with lines to spare: one brings little, the towns come first.
  for (const b of [...s.nodes.values()].filter((n) => n.kind === K.IMPORT && !linked(s).has(n.id))) {
    if (inv(s, "line_small") >= 3) connect(s, b, Config.RATED[K.IMPORT]);
  }
}

/** Plays one game of `country` with `seed`. */
export function playSmart(country: string, seed: number): SmartResult {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed, country);
  let hour = -1;
  let shutdownSlot = -1;
  while (s.state === "running" || s.state === "upgrade") {
    if (s.state === "upgrade") {
      chooseEvening(s);
      continue;
    }
    const h = Math.floor(s.hourTotal);
    if (h !== hour) {
      hour = h;
      smartHour(s);
      // Twice a day: in the morning and after the evening peak.
      const slot = s.day() * 2 + (s.hourOfDay() >= 20 ? 1 : 0);
      if (s.day() >= 2 && s.hourOfDay() >= 9 && slot !== shutdownSlot) {
        shutdownSlot = slot;
        tryShutdown(s);
      }
    }
    s.advance(Config.TICK_HOURS);
  }
  const won = s.state === "won";
  const cause = won ? "won" : s.endReason.startsWith("Blackout") ? "blackout" : s.endReason.includes("CO₂") ? "co2" : "other";
  return {
    country,
    seed,
    won,
    day: Math.min(s.day(), Config.DAYS_TO_WIN),
    cause,
    reason: s.endReason,
    score: score(s).total,
    green: s.greenShare(),
    co2: s.co2Share(),
    shutdowns: s.coalShutdowns,
  };
}
