// Roadmap r9: a smart player for measuring the balance of each country
// (test/bot.ts stays the simple one). Henrik, 2026-12-17: "make the robots
// smarter ... it should be for smart players"; rebuilt from three agents'
// diagnoses of France, Denmark and the general play. Each game hour:
//   1. a town without power gets connected: an Umspannwerk first (its links
//      are free; never over water or through mountains), else a line, else a
//      line taken back from where it carries least (look-ahead picks),
//   2. Lastabwurf (the game's own hint): a red town, or a loss in the look-
//      ahead around the Dunkelflaute evening, sheds an industry for 3 hours,
//   3. every 3 hours look 14 hours ahead on a copy of the game (through the
//      Dunkelflaute when it is near); a place that would go short gets the
//      best fix: line upgrade, one more line, gas / Speicher next to it, an
//      Umspannwerk joining its part of the grid, gas / Speicher at a hub,
//   4. wind, sun and Speicher from the stock; lines are kept for the next
//      new town (every 2nd one brings its own line; the rhythm is known),
//   5. twice a day shut down an old coal plant when the next 30 hours stay
//      safe; if not, rewire first (shutdown + the best fix, paid with the
//      Strukturhilfe). Before the Dunkelflaute only with firm power for its
//      evening peak (demand growth and the towns still to come counted),
//   6. evening cards: before the Dunkelflaute every pair of cards is played
//      out on a copy (the bot building as it would) through its end; else a
//      rule of thumb that keeps lines in stock for new towns.
// Stronger, still fair (agent s2, 2026-12-17), each measured against the
// version above on the same game rules:
//   - a Speicher goes where it needs no line: into a line next to a town,
//     next to any park of a powered cluster or an Umspannwerk (Speicher used
//     to wait in the stock for days), a mountain spot in Austria first,
//   - the look-ahead loses later rather than sooner (a Lastabwurf that held a
//     town three more hours used to look worse than doing nothing),
//   - the Dunkelflaute plan: the GW its evening will miss (peak with the cold
//     and the towns still to come, against plants, border points, a little
//     Speicher and its even wind) decides the gas cards and gas deals, an old
//     coal plant is shut down before it only when that evening stays covered,
//     and a coal plant from the stock is built the day before when it would go
//     short and the CO₂ budget has plenty of room; gas and coal from the stock
//     go next to an Umspannwerk (free link) before they need a line,
//   - twice a day, where green power is curtailed while lines are full, the
//     best line move on a copy: upgrade, a line beside it, an Umspannwerk
//     bridging a park cluster to a town (free links), a line from the cluster,
//   - the CO₂ budget: projected at the faster of the week's and yesterday's
//     pace; when it would run out, old coal is shut down from day 1, busy
//     plants too; near the end the look-ahead to the end of the week picks a
//     shutdown or a Lastabwurf that keeps the budget; a coal plant built as a
//     fix pays for its base load over the rest of the week,
//   - an Elektrolyseur next to the cluster that curtails most (hydrogen for
//     the gas plants, no CO₂),
//   - the even Dunkelflaute's wind is a rule of the game, so the copy uses it
//     past the 24-hour forecast,
//   - the card look-ahead tries the stock again only when it changed (half the
//     run time).
// Fair look-ahead: the copy knows only what a player has been told. Incidents
// not yet announced, towns not yet announced, heat waves / AKW revisions not
// yet announced, card offers to come and the wind past the 24-hour forecast
// are removed or replaced by a careful guess (copy()). It never changes the
// sim's rules.
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import * as Rules from "../src/sim/rules";
import type { PowerNode } from "../src/sim/power_node";
import * as Save from "../src/sim/save";
import * as Blackout from "../src/sim/blackout";
import { Sim } from "../src/sim/sim";
import { Geometry2D, Vec2 } from "../src/sim/vec2";
import { score } from "../src/game/score";
import { buildOrder, cardBonus, roomFor } from "./bot_price";
import { countryById } from "../src/sim/countries";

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

/** A try that did not work out: undone, so its ct go back too (demolishing
 * would leave them on the Strompreis until the day after tomorrow). */
function takeBack(s: Sim, id: number): void {
  const last = s.journal[s.journal.length - 1];
  if (last?.type === "place" && last.node?.id === id && s.undo().ok) return;
  s.removeNode(id);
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
  if (gw > Config.LINE_CAPACITY_NEW[MEDIUM] - 0.3) sizes = [BIG, MEDIUM, SMALL];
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

function lines(s: Sim): number {
  return inv(s, "line_small") + inv(s, "line_medium") + inv(s, "line_big");
}

/** Lines kept for new towns: the next one without the gift line needs one,
 * and one more for a storm or a short place (every 2nd new area brings a
 * line; a player learns the rhythm). */
function townReserve(s: Sim): number {
  if (!on(F.RESERVE)) return 0;
  const nextGift = s.areasSpawned % Config.NEW_AREA_GIFT_EVERY === 0;
  return s.spawnPool.length === 0 ? 0 : nextGift ? 1 : 2;
}

/** True when the part of the grid `id` is in has a power source. */
function powered(s: Sim, id: number): boolean {
  for (const o of component(s, id)) if (SOURCES.has(s.nodes.get(o)!.kind)) return true;
  return false;
}

const HUB_REACH = Config.HUB_LINK_PX - 2.0;
const PARK_REACH = Config.AUTO_LINK_PX - 2.0;
const TOWNLIKE = (n: PowerNode): boolean => n.isConsumer() || n.kind === K.GAS || n.kind === K.COAL;
const PARKLIKE = (n: PowerNode): boolean => n.kind === K.WIND || n.kind === K.SOLAR || n.kind === K.BATTERY || n.kind === K.ELECTROLYSER;

/** Spots for an Umspannwerk that reaches `p` (HUB_REACH) and a powered part
 * of the grid: a town or plant (HUB_REACH), a park or Speicher (PARK_REACH),
 * or a line it is put into. Best first: closest to p. */
function hubSpots(s: Sim, p: Vec2, except: Set<number>): Vec2[] {
  const out: { p: Vec2; v: number }[] = [];
  for (const m of s.nodes.values()) {
    if (except.has(m.id)) continue;
    const r = TOWNLIKE(m) ? HUB_REACH : PARKLIKE(m) ? PARK_REACH : 0.0;
    const d = m.pos.distanceTo(p);
    if (r === 0.0 || d > HUB_REACH + r || !powered(s, m.id)) continue;
    for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      const q = p.lerp(m.pos, t);
      if (q.distanceTo(p) <= HUB_REACH && q.distanceTo(m.pos) <= r && Geo.waterLength([q, m.pos]) <= 12.0 && Geo.routeBlockedBy([q, m.pos]) === "") out.push({ p: q, v: q.distanceTo(p) });
      // a little to the side, in case the straight spot is taken
      const side = m.pos.sub(p).normalized().rotated(Math.PI / 2).mul(14.0);
      for (const o of [side, side.neg()]) {
        const q2 = q.add(o);
        if (q2.distanceTo(p) <= HUB_REACH && q2.distanceTo(m.pos) <= r && Geo.waterLength([q2, m.pos]) <= 12.0 && Geo.routeBlockedBy([q2, m.pos]) === "") out.push({ p: q2, v: q2.distanceTo(p) + 5.0 });
      }
    }
  }
  for (const l of s.lines.values()) {
    if (l.auto || except.has(l.a) || except.has(l.b) || !powered(s, l.a)) continue;
    for (let i = 0; i < l.path.length - 1; i++) {
      const q = Geometry2D.getClosestPointToSegment(p, l.path[i], l.path[i + 1]);
      if (q.distanceTo(p) <= HUB_REACH) out.push({ p: q, v: q.distanceTo(p) + 2.0 });
    }
  }
  // No free link over water or through mountains: the game draws them
  // straight and does not check (a loophole a fair player leaves alone).
  const fair = (q: Vec2, x: Vec2): boolean => Geo.waterLength([q, x]) <= 12.0 && Geo.routeBlockedBy([q, x]) === "";
  return out
    .filter((x) => fair(x.p, p))
    .sort((a, b) => a.v - b.v)
    .map((x) => x.p);
}

/** An Umspannwerk that joins the part of the grid `id` is in to another
 * part with power (free links). */
function hubJoin(s: Sim, id: number): boolean {
  const n = s.nodes.get(id);
  if (n === undefined || inv(s, "hub") <= 0) return false;
  const part = component(s, id);
  for (const q of hubSpots(s, n.pos, part).slice(0, 12)) {
    if (!s.placePreview(K.HUB, q).ok) continue;
    const r = s.place(K.HUB, q);
    if (!r.ok || r.nodeId === undefined) continue;
    if (component(s, id).size > part.size + 1) return true;
    takeBack(s, r.nodeId);
  }
  return false;
}

/** A gas plant (links to a hub in HUB_LINK_PX) or a Speicher (in
 * AUTO_LINK_PX) next to an Umspannwerk in the part of the grid of `id`; with
 * a hub in stock, a new hub next to `id` first. */
function plantAtHub(s: Sim, id: number, kind: number): boolean {
  const n = s.nodes.get(id);
  const key = Sim.BUILD_KEYS[kind];
  if (n === undefined || inv(s, key) <= 0) return false;
  const reach = kind === K.GAS ? HUB_REACH : PARK_REACH;
  const part = component(s, id);
  let hubs = [...s.nodes.values()].filter((h) => h.kind === K.HUB && part.has(h.id) && h.pos.distanceTo(n.pos) < 160.0);
  if (hubs.length === 0 && inv(s, "hub") > 0) {
    const h = placeAt(s, K.HUB, ring(n.pos, [30, 42, 52]));
    if (h === null) return false;
    if (!component(s, id).has(h.id)) {
      takeBack(s, h.id);
      return false;
    }
    hubs = [h];
  }
  for (const h of hubs) {
    const p = placeAt(s, kind, ring(h.pos, [reach * 0.6, reach * 0.9]));
    if (p !== null && component(s, id).has(p.id)) return true;
    if (p !== null) takeBack(s, p.id);
  }
  return false;
}

/** Connects consumer `n` for free with an Umspannwerk (its links cost no
 * line). True when n is in a powered grid afterwards. */
function hubConnect(s: Sim, n: PowerNode): boolean {
  if (!on(F.HUBCONN) || inv(s, "hub") <= 0) return false;
  const part = component(s, n.id);
  let tries = 0;
  for (const q of hubSpots(s, n.pos, part)) {
    if (tries >= 8) break;
    if (!s.placePreview(K.HUB, q).ok) continue;
    tries += 1;
    const r = s.place(K.HUB, q);
    if (!r.ok || r.nodeId === undefined) continue;
    if (powered(s, n.id)) return true;
    takeBack(s, r.nodeId);
  }
  return false;
}

// --- Looking ahead on a copy -------------------------------------------------------

/** Hours of exact wind forecast a player sees (the left panel: 24 h). */
const FORECAST_HOURS = 24.0;
/** Wind assumed past the forecast: a bit under the average, as a careful player would. */
const WIND_GUESS = 0.45;
/** s2: the wind of the even Dunkelflaute (a rule, not the seed's weather);
 * undefined while the sim has no such rule. */
const LULL_EVEN: number | undefined = (Config as unknown as Record<string, number | undefined>).LULL_WIND_EVEN;
/** Fair look-ahead: the copy knows only what the player has been told. */
let FAIR = 63;
export function setFair(mask: number): void {
  FAIR = mask;
}

/** Improvements, one bit each (all on by default; the probes switch them). */
export const F = { HUBCONN: 1, RESERVE: 2, RECLAIM: 4, SHED: 8, LULL: 32, CARDS: 64, SHUTLULL: 512, HUBFIX: 1024, REWIRE: 2048 } as const;
let FEAT = 0xffff;
export function setFeatures(mask: number): void {
  FEAT = mask;
}
const on = (f: number): boolean => (FEAT & f) !== 0;
/** Tunable numbers (the probes set them). */
const P: Record<string, number> = { shutFirm: 1.1, lullWind: 1, shutGain: 4, cardHorizon: 60, cardW: 3, idleOnly: 1, rewireMargin: 10, stor2: 1, co2Max: 1.5, co2Slope: 3, improve: 1, co2Shut: 1, tightP: 0.6, firmHub: 1, lullCoal: 1, cutW: 0.1, fastRoll: 1, co2Pace: 1.15, coalCost: 1, co2Guard: 1, guardH: 30, h2: 1, lateLoss: 10000, lullPlan: 1, gasW: 1, dealCoal: 1, shutSlack: 0, townGw: 2.6, lullBat: 0.3, impH: 18, impMin: 2, lullEven: 1, storLine: 2, storCrowd: 0.7 };
export function setParams(text: string): void {
  for (const kv of text.split(",")) {
    const [k, v] = kv.split("=");
    if (k && v !== undefined) P[k.trim()] = Number(v);
  }
}

/** A copy of the game to try moves on. FAIR: it drops what a player cannot
 * know yet - incidents not announced (and the plans of later days), towns not
 * announced ("Bald", 3 h ahead), heat waves and AKW revisions not announced
 * (the evening before) and the wind past the 24-hour forecast. */
function copy(s: Sim): Sim {
  const c = Save.fromJson(Save.toJson(s));
  if (c === null) throw new Error("bot_smart: save copy failed");
  if (FAIR & 1) {
    c.incidents = c.incidents.filter((i) => i.phase !== "plan");
    c.incidentDay = 1 << 20; // no new day plans in the copy
  }
  // The evening offers to come are not known either: a fresh shuffle.
  if (FAIR & 32) c.rng.seed((Math.floor(s.hourTotal * 16) * 7919 + 12345) >>> 0);
  if (FAIR & 2) c.spawnPool = s.upcoming() !== null ? c.spawnPool.slice(0, 1) : [];
  const today = s.day();
  if (FAIR & 4) c.ruleDays = c.ruleDays.filter((d) => d <= today);
  if (FAIR & 8) for (const n of c.nodes.values()) if (n.offDay > today) n.offDay = 0;
  if (!(FAIR & 16)) return c;
  const known = Math.floor(s.hourTotal) + FORECAST_HOURS;
  const real = c.windAt.bind(c);
  c.windAt = (h: number): number => {
    if (h < known) return real(h);
    // s2: the even Dunkelflaute is a rule of the game (the same in every
    // game), so a player knows its wind; the seed's weather is not used.
    if (c.inLull(h) && P.lullEven !== 0 && LULL_EVEN !== undefined) return LULL_EVEN;
    const f = c.inLull(h) ? Config.LULL_WIND : c.dipAt(h) >= 0 ? Config.WIND_DIP : 1.0;
    return WIND_GUESS * f;
  };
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
  /** s2: lines that were full while green power was curtailed (steps). */
  jam: Map<number, number>;
  /** s2: hours of the look-ahead left when the game was lost (0 if not). */
  lostEarly: number;
  /** s2: lost because the CO₂ budget ran out. */
  co2Lost: boolean;
}

/** Plays `hours` on a copy without building; evenings take the first cards. */
const OUTLOOK_STEP = Config.TICK_HOURS * 16;
/** What a token is worth when a fix uses it, in GWh of missing power. */
const TOKEN_COST: Readonly<Record<string, number>> = { line_small: 1.0, line_medium: 1.7, line_big: 2.5, gas: 2.0, battery: 2.0, coal: 4.0, wind: 3.0, solar: 3.0, hub: 0.5 };

function outlook(s: Sim, hours: number, act?: Action, build = false): Outlook | null {
  const c = copy(s);
  if (act !== undefined && !act(c)) return null;
  let spent = 0.0;
  let hour = Math.floor(c.hourTotal);
  for (const key in TOKEN_COST) spent += Math.max(0, inv(s, key) - inv(c, key)) * TOKEN_COST[key];
  // s2: a coal plant built burns its base load for the rest of the week.
  if (P.coalCost !== 0 && inv(c, "coal") < inv(s, "coal")) {
    const rest = Math.max(0.0, Config.DAYS_TO_WIN * 24.0 - c.hourTotal - hours);
    spent += (inv(s, "coal") - inv(c, "coal")) * Config.NEW_COAL_RATED * Config.COAL_BASE_SHARE * rest * co2Weight(s);
  }
  // A line the next town will need is worth much more than its plain cost.
  const reserve = townReserve(s);
  if (on(F.RESERVE) && lines(c) < reserve && lines(c) < lines(s)) spent += (Math.min(lines(s), reserve) - lines(c)) * 4.0;
  const shed0 = c.totalShed;
  const until = c.hourTotal + hours;
  const unserved0 = c.totalUnserved;
  const co20 = c.co2Used;
  let pressure = 0.0;
  let worst = -1;
  let worstGap = 0.0;
  let full: number[] = [];
  const jam = new Map<number, number>();
  let stockSig = "";
  while (c.hourTotal < until && (c.state === "running" || c.state === "upgrade")) {
    if (c.state === "upgrade") {
      if (build) chooseEveningPlain(c);
      else c.chooseUpgrade(0, 0, ...research(c));
      continue;
    }
    // A card rollout plays the bot's own building (no look-ahead inside).
    if (build && Math.floor(c.hourTotal) !== hour) {
      hour = Math.floor(c.hourTotal);
      for (const n of consumers(c)) if (!powered(c, n.id)) connectTown(c, n, false);
      // s2: the stock is only tried again when it changed or every few hours
      // (a placement that failed fails again on the same grid; saves time).
      const sig = JSON.stringify(c.inventory) + c.nodes.size;
      if (P.fastRoll === 0 || sig !== stockSig || hour % 6 === 0) {
        buildStock(c);
        stockSig = JSON.stringify(c.inventory) + c.nodes.size;
      }
    }
    // Coarse steps (half an hour): 8× faster, close enough to judge a move.
    const before = c.nodes.size;
    c._step(OUTLOOK_STEP);
    // A new town in the meantime gets its line, as the bot would do it.
    if (c.nodes.size !== before) {
      const tied = linked(c);
      for (const n of consumers(c)) if (!tied.has(n.id)) connect(c, n, n.demand);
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
    if (c.nowCurtailed > 1.0) for (const l of c.lines.values()) if (l.loadRatio() > 0.95) jam.set(l.id, (jam.get(l.id) ?? 0) + 1);
  }
  if (build) spent = 0.0;
  return { lost: c.state === "lost", unserved: c.totalUnserved - unserved0 + (c.totalShed - shed0), co2: c.co2Used - co20, pressure, worst, full, spent, jam, lostEarly: c.state === "lost" ? Math.max(0.0, until - c.hourTotal) : 0.0, co2Lost: c.state === "lost" && c.co2Used > c.co2Budget };
}

/** Blackout first, then missing power, then CO₂ (about what the score weighs). */
function badness(o: Outlook): number {
  // s2: a loss later is better than a loss sooner (it was the other way round:
  // a later loss had more hours of missing power, so a Lastabwurf that held a
  // town for three more hours looked worse than doing nothing).
  return (o.lost ? 1e6 + o.lostEarly * P.lateLoss : 0) + o.unserved + o.pressure * 5.0 + o.co2 * CO2W + o.spent;
}
/** s2: what a GWh of CO₂ weighs in badness: 0.2 while the budget is used
 * slower than the week goes by, more when it runs ahead (set per decision). */
let CO2W = 0.2;
function co2Weight(s: Sim): number {
  const time = Math.max(0.05, (s.hourTotal - Config.START_HOUR) / (Config.DAYS_TO_WIN * 24.0 - Config.START_HOUR));
  const used = s.co2Used / Math.max(1.0, s.co2Budget);
  return Math.min(P.co2Max, 0.2 + P.co2Slope * Math.max(0.0, used - 0.7 * time));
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
  // Umspannwerk moves (free links): join its part of the grid to a powered
  // one, or put a gas plant / Speicher next to a hub that reaches it.
  if (on(F.HUBFIX)) {
    if (inv(s, "hub") > 0) out.push((c) => hubJoin(c, id));
    for (const kind of [K.GAS, K.BATTERY]) {
      const key = Sim.BUILD_KEYS[kind];
      if (inv(s, key) <= 0) continue;
      out.push((c) => plantAtHub(c, id, kind));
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

// --- s2: getting curtailed green power to the towns ----------------------------------

/** Spots for an Umspannwerk next to park `p` (its free link reaches parks
 * within AUTO_LINK_PX) that also reach town `t` (HUB_LINK_PX): free links. */
function hubBridgeSpots(p: PowerNode, t: PowerNode): Vec2[] {
  const out: Vec2[] = [];
  const d = p.pos.distanceTo(t.pos);
  if (d > PARK_REACH + HUB_REACH) return out;
  for (const x of [PARK_REACH * 0.5, PARK_REACH * 0.75, PARK_REACH * 0.95, d * 0.5]) {
    if (x > PARK_REACH || d - x > HUB_REACH) continue;
    const q = p.pos.lerp(t.pos, x / d);
    const side = t.pos.sub(p.pos).normalized().rotated(Math.PI / 2).mul(10.0);
    for (const q2 of [q, q.add(side), q.sub(side)]) {
      if (q2.distanceTo(p.pos) > PARK_REACH || q2.distanceTo(t.pos) > HUB_REACH) continue;
      const fair = (a: Vec2, b: Vec2): boolean => Geo.waterLength([a, b]) <= 12.0 && Geo.routeBlockedBy([a, b]) === "";
      if (fair(q2, p.pos) && fair(q2, t.pos)) out.push(q2);
    }
  }
  return out;
}

/** s2: twice a day, look ahead; where green power is curtailed while lines
 * are full (or a park cluster makes more than its lines carry), try the line
 * moves on a copy and keep the best: an upgrade, a line beside the full one,
 * an Umspannwerk joining the cluster to a town (free links) or a new line
 * from the cluster. CO₂ weighs more when the budget runs ahead of the week. */
function improve(s: Sim): void {
  if (P.improve === 0) return;
  CO2W = co2Weight(s);
  try {
    const base = outlook(s, P.impH);
    if (base === null || base.lost) return;
    const acts: Action[] = [];
    const jams = [...base.jam.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    for (const [lid, steps] of jams) {
      const l = s.lines.get(lid);
      if (l === undefined || steps < 2) continue;
      if (!l.auto) {
        if (l.size === SMALL && inv(s, "line_medium") > 0) acts.push((c) => c.upgradeLine(lid, MEDIUM).ok);
        if (l.size !== BIG && inv(s, "line_big") > 0) acts.push((c) => c.upgradeLine(lid).ok);
      }
      for (const size of [SMALL, MEDIUM, BIG]) if (inv(s, Sim.lineKey(size)) > 0) acts.push((c) => c.buildLine(l.a, l.b, size).ok);
    }
    // Park clusters that make more than their lines carry away.
    const seen = new Set<number>();
    const groups: { ids: Set<number>; excess: number }[] = [];
    for (const n of s.nodes.values()) {
      if ((n.kind !== K.WIND && n.kind !== K.SOLAR) || seen.has(n.id)) continue;
      const g = cluster(s, n.id);
      for (const id of g) seen.add(id);
      if (!reachesConsumer(s, n.id)) continue;
      const { gw, out } = clusterBalance(s, g);
      if (gw - out > 2.0) groups.push({ ids: g, excess: gw - out });
    }
    groups.sort((a, b) => b.excess - a.excess);
    const towns = consumers(s).filter((t) => powered(s, t.id));
    for (const g of groups.slice(0, 2)) {
      const parks = [...g.ids].map((id) => s.nodes.get(id)!).filter((n) => n.kind === K.WIND || n.kind === K.SOLAR);
      if (inv(s, "hub") > 0) {
        let k = 0;
        for (const p of parks) {
          for (const t of nearest(towns, p.pos, 3)) {
            for (const q of hubBridgeSpots(p, t).slice(0, 2)) {
              if (k >= 4) break;
              k += 1;
              acts.push((c) => {
                if (!c.placePreview(K.HUB, q).ok) return false;
                return c.place(K.HUB, q).ok;
              });
            }
          }
        }
      }
      const big = parks.sort((a, b) => b.siteFactor - a.siteFactor)[0];
      if (big === undefined) continue;
      const tied = new Set<number>();
      for (const l of s.lines.values()) if (g.ids.has(l.a) || g.ids.has(l.b)) tied.add(g.ids.has(l.a) ? l.b : l.a);
      for (const t of nearest(towns.filter((x) => !tied.has(x.id)), big.pos, 2)) {
        for (const size of [MEDIUM, BIG, SMALL]) if (inv(s, Sim.lineKey(size)) > 0) acts.push((c) => c.buildLine(big.id, t.id, size).ok);
      }
    }
    if (acts.length === 0) return;
    let best: Action | null = null;
    let bestBad = badness(base) - P.impMin;
    for (const act of acts) {
      const o = outlook(s, P.impH, act);
      if (o === null) continue;
      const b = badness(o);
      if (b < bestBad) {
        bestBad = b;
        best = act;
      }
    }
    if (best !== null) best(s);
  } finally {
    CO2W = 0.2;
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

/** s2: an Elektrolyseur next to the park cluster that makes most beyond what
 * its lines carry (free link): green power that would be curtailed becomes
 * hydrogen, and the gas plants burn it first (no CO₂, counts as green). */
function buildElectrolyser(s: Sim): boolean {
  if (P.h2 === 0 || inv(s, "electrolyser") <= 0) return false;
  let best: { n: PowerNode; v: number } | null = null;
  const seen = new Set<number>();
  for (const n of s.nodes.values()) {
    if ((n.kind !== K.WIND && n.kind !== K.SOLAR) || seen.has(n.id) || !reachesConsumer(s, n.id)) continue;
    const g = cluster(s, n.id);
    for (const id of g) seen.add(id);
    if ([...g].some((id) => s.nodes.get(id)!.kind === K.ELECTROLYSER)) continue;
    const { gw, out } = clusterBalance(s, g);
    if (gw - out > 1.5 && (best === null || gw - out > best.v)) best = { n, v: gw - out };
  }
  if (best === null) return false;
  for (const id of cluster(s, best.n.id)) {
    const park = s.nodes.get(id)!;
    if (park.kind !== K.WIND && park.kind !== K.SOLAR) continue;
    const e = placeAt(s, K.ELECTROLYSER, ring(park.pos, [24, 32]));
    if (e === null) continue;
    if (linked(s).has(e.id)) return true;
    takeBack(s, e.id);
  }
  return false;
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
  takeBack(s, n.id); // no way to the towns: back into the stock
  return false;
}

/** s2: a Speicher that needs no line token: put into a line next to a town
 * (a Speicher within SPLIT_SNAP_PX of a line goes into it), next to any park
 * of a powered cluster, or next to an Umspannwerk. The old version looked
 * only at parks without a Speicher and else needed a line, so Speicher stayed
 * in the stock for days (FR seed 3: 7 unbuilt in the Dunkelflaute). Spread
 * out (each Speicher nearby costs), a mountain spot in AT (3×) first. */
function buildStorage2(s: Sim): boolean {
  const cand: { p: Vec2; v: number }[] = [];
  const bats = [...s.nodes.values()].filter((b) => b.kind === K.BATTERY);
  const crowd = (p: Vec2): number => bats.filter((b) => b.pos.distanceTo(p) < 70.0).length;
  for (const l of s.lines.values()) {
    if (l.auto || l.path.length < 2) continue;
    const a = s.nodes.get(l.a)!;
    const b = s.nodes.get(l.b)!;
    for (const [town, from] of [
      [a, 0],
      [b, 1],
    ] as [PowerNode, number][]) {
      if (!town.isConsumer() || !powered(s, town.id)) continue;
      // walk along the path from the town's end
      const path = from === 0 ? l.path : [...l.path].reverse();
      for (const want of [26, 36, 50]) {
        let left = want;
        for (let i = 0; i < path.length - 1; i++) {
          const seg = path[i].distanceTo(path[i + 1]);
          if (seg >= left) {
            cand.push({ p: path[i].lerp(path[i + 1], left / seg), v: P.storLine + town.baseDemand / 8.0 - want / 100.0 });
            break;
          }
          left -= seg;
        }
      }
    }
  }
  for (const n of s.nodes.values()) {
    if ((n.kind === K.WIND || n.kind === K.SOLAR) && reachesConsumer(s, n.id)) {
      // a cluster that makes more than its lines carry: its surplus charges here
      const { gw, out } = clusterBalance(s, cluster(s, n.id));
      const v = 3.0 + Math.min(3.0, Math.max(0.0, gw - out) / 2.0) + n.siteFactor * 0.5;
      for (const p of ring(n.pos, [26, 34])) cand.push({ p, v });
    }
    if (n.kind === K.HUB && reachesConsumer(s, n.id)) for (const p of ring(n.pos, [PARK_REACH * 0.6, PARK_REACH * 0.9])) cand.push({ p, v: 2.5 });
  }
  for (const c of cand) {
    c.v -= crowd(c.p) * P.storCrowd;
    if (Rules.batteryCapacityAt(s, c.p) > 0.0) c.v += 4.0;
  }
  cand.sort((x, y) => y.v - x.v);
  let tries = 0;
  for (const c of cand) {
    if (tries >= 12) break;
    if (!s.placePreview(K.BATTERY, c.p).ok) continue;
    tries += 1;
    const r = s.place(K.BATTERY, c.p);
    if (!r.ok || r.nodeId === undefined) continue;
    if (reachesConsumer(s, r.nodeId)) return true;
    takeBack(s, r.nodeId);
  }
  return false;
}

/** A Speicher next to a park group (charges there without a line) or, else,
 * next to the biggest town. In the Alps (AT) a mountain spot holds 3×. */
function buildStorage(s: Sim): boolean {
  if (P.stor2 !== 0 && buildStorage2(s)) return true;
  const spots: Vec2[] = [];
  const parks = [...s.nodes.values()].filter((n) => (n.kind === K.WIND || n.kind === K.SOLAR) && reachesConsumer(s, n.id));
  const hasStorage = (p: PowerNode): boolean => [...s.nodes.values()].some((b) => b.kind === K.BATTERY && b.pos.distanceTo(p.pos) <= Config.AUTO_LINK_PX);
  for (const p of parks.filter((x) => !hasStorage(x)).sort((a, b) => b.siteFactor - a.siteFactor)) spots.push(...ring(p.pos, [26, 34]));
  for (const t of consumers(s).sort((a, b) => b.baseDemand - a.baseDemand)) spots.push(...ring(t.pos, [30, 42]));
  const n = placeAt(s, K.BATTERY, spots);
  if (n === null) return false;
  if (hookUp(s, n)) return true;
  takeBack(s, n.id);
  return false;
}

/** Gas next to the big town that is furthest from a coal or gas plant. */
function buildGas(s: Sim, kind: number = K.GAS): boolean {
  const plants = [...s.nodes.values()].filter((n) => n.kind === K.COAL || n.kind === K.GAS || n.kind === K.NUCLEAR);
  const towns = consumers(s)
    .filter((t) => linked(s).has(t.id))
    .sort((a, b) => {
      const da = Math.min(999, ...plants.map((p) => p.pos.distanceTo(a.pos)));
      const db = Math.min(999, ...plants.map((p) => p.pos.distanceTo(b.pos)));
      return db * b.baseDemand - da * a.baseDemand;
    });
  // s2: next to an Umspannwerk of the grid first (the plant links to it for
  // free), so a plant does not wait in the stock for a line.
  if (P.firmHub !== 0) {
    for (const t of towns.slice(0, 4)) {
      for (const h of [...s.nodes.values()].filter((x) => x.kind === K.HUB && reachesConsumer(s, x.id) && x.pos.distanceTo(t.pos) < 90.0)) {
        const n = placeAt(s, kind, ring(h.pos, [HUB_REACH * 0.6, HUB_REACH * 0.85]));
        if (n === null) continue;
        if (reachesConsumer(s, n.id)) return true;
        takeBack(s, n.id);
      }
    }
  }
  for (const t of towns.slice(0, 4)) {
    const n = placeAt(s, kind, ring(t.pos, [38, 50]));
    if (n === null) continue;
    if (lineTo(s, n.id, t.id, Config.RATED[kind])) return true;
    takeBack(s, n.id);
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
  // Homes and industry peak at different hours: the highest hour of both together.
  let top = 0.0;
  for (let h = 0; h < 24; h++) {
    let gw = 0.0;
    for (const n of consumers(s)) gw += n.baseDemand * s.growth() * (n.kind === K.HOUSING ? s.homeCurve(h) : s.industryCurve(h));
    top = Math.max(top, gw);
  }
  return top;
}

/** How much more the evening peak of the Dunkelflaute day will be than today's:
 * demand growth plus the towns still to come by then (about 2.5 GW each; the
 * rhythm of new areas is known). 1 without LULL. */
function lullGrowth(s: Sim): number {
  if (!on(F.SHUTLULL) || s.lullFrom < 0.0 || s.hourTotal >= s.lullFrom) return 1.0;
  const lullEvening = s.lullFrom + 14.0;
  const g = 1.0 + (Config.DEMAND_GROWTH_PER_DAY * (lullEvening - Config.START_HOUR)) / 24.0;
  const towns = Math.max(0, Math.floor((lullEvening - s.nextSpawnAt) / 13.0) + 1);
  const now = peakGw(s);
  return (now * (g / s.growth()) + towns * 2.5 * 1.3) / Math.max(1.0, now);
}

/** Evenings (cards) left before the Dunkelflaute starts. */
function eveningsToLull(s: Sim): number {
  if (s.lullFrom < 0.0 || s.hourTotal >= s.lullFrom) return 0;
  return Math.max(0, Math.floor(s.lullFrom / 24.0) - Math.floor(s.hourTotal / 24.0));
}

/** Wind GW to count on at the evening peak of the Dunkelflaute (a careful guess). */
function lullWind(s: Sim): number {
  if (!on(F.SHUTLULL) || P.lullWind === 0) return 0.0;
  let gw = 0.0;
  for (const n of s.nodes.values()) if (n.kind === K.WIND) gw += Config.RATED[K.WIND] * n.siteFactor * s.windMult * WIND_GUESS * Config.LULL_WIND;
  return gw * P.lullWind;
}

// --- s2: the Dunkelflaute plan ----------------------------------------------------

/** Homes need this much more in the (cold) Dunkelflaute: the country's rule. */
function lullCold(s: Sim): number {
  const b = countryById(s.country)?.balance as Record<string, unknown> | undefined;
  const c = b?.lullCold ?? (Config as unknown as Record<string, unknown>).LULL_COLD;
  return typeof c === "number" ? c : 1.0;
}

/** New areas still to come before the Dunkelflaute evening (the rhythm is
 * known; none comes during it). */
function townsBeforeLull(s: Sim): number {
  if (s.lullFrom < 0.0 || s.spawnPool.length === 0 || s.nextSpawnAt >= s.lullFrom) return 0;
  return Math.min(s.spawnPool.length, Math.floor((s.lullFrom - s.nextSpawnAt) / 13.0) + 1);
}

/** GW the towns ask for at the Dunkelflaute evening (20:00), the towns still
 * to come counted at an average size. */
function lullPeak(s: Sim): number {
  const at = s.lullFrom + 14.0;
  const g = 1.0 + (Config.DEMAND_GROWTH_PER_DAY * (at - Config.START_HOUR)) / 24.0;
  const house = s.homeCurve(19) * lullCold(s);
  let gw = 0.0;
  for (const n of consumers(s)) gw += n.baseDemand * g * (n.kind === K.HOUSING ? house : s.industryCurve(19));
  return gw + townsBeforeLull(s) * P.townGw * g;
}

/** Power to count on at the Dunkelflaute evening: plants (gas in stock too),
 * a share of the border points' day, a little of the Speicher (they run dry
 * in the night before) and the lull's wind. */
function lullFirm(s: Sim): number {
  let gw = 0.0;
  let borders = 0;
  for (const n of s.nodes.values()) {
    if (n.kind === K.COAL) gw += n.rated > 0.0 ? n.rated : Config.RATED[K.COAL];
    else if (n.kind === K.GAS) gw += Config.RATED[K.GAS];
    else if (n.kind === K.NUCLEAR) gw += Rules.nuclearRated(n);
    else if (n.kind === K.BATTERY) gw += Config.RATED[K.BATTERY] * P.lullBat;
    else if (n.kind === K.IMPORT && linked(s).has(n.id)) borders += 1;
    else if (n.kind === K.WIND) gw += Config.RATED[K.WIND] * n.siteFactor * s.windMult * (LULL_EVEN ?? WIND_GUESS * Config.LULL_WIND);
  }
  gw += inv(s, "gas") * Config.RATED[K.GAS] + inv(s, "battery") * Config.RATED[K.BATTERY] * P.lullBat;
  gw += Math.min(borders * Config.RATED[K.IMPORT], (s.importDayGwh() * borders) / 5.0);
  return gw;
}

/** CO₂ (GWh of coal) left at the end of the week at today's pace. */
function co2Room(s: Sim): number {
  const played = Math.max(6.0, s.hourTotal - Config.START_HOUR);
  const left = Math.max(0.0, Config.DAYS_TO_WIN * 24.0 - s.hourTotal);
  // s2: the faster of the week's pace and yesterday's (demand grows), with a margin.
  const yesterday = s.day() >= 2 ? (s.ecoCo2 * s.co2Budget) / Config.DAYS_TO_WIN / 24.0 : 0.0;
  const pace = Math.max(s.co2Used / played, yesterday) * P.co2Pace;
  return s.co2Budget - s.co2Used - pace * left;
}

/** GW missing at the Dunkelflaute evening (0 when it is over or covered). */
function lullGap(s: Sim): number {
  if (s.lullFrom < 0.0 || s.hourTotal >= s.lullFrom + Config.LULL_HOURS) return 0.0;
  return Math.max(0.0, lullPeak(s) * 1.05 - lullFirm(s));
}

export function tryShutdown(s: Sim): void {
  if (s.shutdownBlocked() !== "") return;
  // Not on the eve of the Dunkelflaute or during it; else 30 hours ahead (never past the week).
  const lullEnd = s.lullFrom >= 0.0 ? s.lullFrom + Config.LULL_HOURS : 0.0;
  if (s.hourTotal > s.lullFrom - 36.0 && s.hourTotal < lullEnd) return;
  const hours = Math.min(Config.DAYS_TO_WIN * 24.0 - s.hourTotal, 30.0);
  // Before the Dunkelflaute only plants the game itself calls idle (the evening hint).
  const afterLull = s.hourTotal >= lullEnd;
  // s2: a CO₂ budget that runs out at today's pace: busy plants too, from
  // day 1, and a little missing power is accepted (a blackout is not).
  const tight = P.co2Shut !== 0 && co2Room(s) < 0.0;
  const old = [...s.nodes.values()]
    .filter((n) => n.kind === K.COAL && !n.built && (afterLull || tight || P.idleOnly === 0 || n.lastDayShare < Rules.coalIdleShare(s)))
    .sort((a, b) => a.lastDayShare - b.lastDayShare);
  if (old.length === 0 || hours <= 0.0) return;
  const base = outlook(s, hours);
  // Only from a safe grid: when the next hours go wrong anyway, a copy that
  // loses earlier would look "better" (less time to miss power).
  if (base === null || base.lost || base.pressure > 0.4) return;
  const safe = (o: Outlook | null): boolean =>
    o !== null && !o.lost && (tight ? o.pressure <= P.tightP : o.unserved <= base.unserved + 0.5 && o.pressure <= Math.max(0.4, base.pressure + 0.1));
  for (const n of old) {
    const id = n.id;
    const margin = firmGw(s) + eveningsToLull(s) * P.shutGain - (n.rated > 0.0 ? n.rated : Config.RATED[K.COAL]) - (P.shutFirm * peakGw(s) * lullGrowth(s) - lullWind(s));
    if (P.lullPlan !== 0 && !afterLull) {
      // s2: before the Dunkelflaute only when its evening stays covered
      // without the plant, or when the CO₂ budget would run out otherwise.
      const rated = n.rated > 0.0 ? n.rated : Config.RATED[K.COAL];
      const covered = lullPeak(s) * 1.05 - (lullFirm(s) - rated) <= P.shutSlack;
      if (!covered && co2Room(s) > 0.0) continue;
    } else if (!afterLull && margin < 0.0) continue;
    const without = outlook(s, hours, (c) => c.shutdownCoal(id));
    if (safe(without)) {
      s.shutdownCoal(id);
      return; // one at a time: the grid settles first
    }
    // A player rewires first: shut it down and fix the place that goes short
    // (with the Strukturhilfe it pays), if that keeps the next hours safe.
    if (!on(F.REWIRE) || without === null || (!afterLull && margin < P.rewireMargin)) continue;
    const after = copy(s);
    if (!after.shutdownCoal(id)) continue;
    let best: Action | null = null;
    let bestBad = Infinity;
    for (const fix of withReclaim(after, without, fixesFor(after, without))) {
      const act: Action = (c) => c.shutdownCoal(id) && fix(c);
      const o = outlook(s, hours, act);
      if (!safe(o)) continue;
      const b = badness(o!);
      if (b < bestBad) {
        bestBad = b;
        best = act;
      }
    }
    if (best !== null && best(s)) return;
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
  const gap = s.hourTotal < s.lullFrom ? lullGap(s) : 0.0;
  const room = co2Room(s);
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
      if (P.lullPlan !== 0 && gap > 0.5) return 4 + Math.min(gap, 6.0) * P.gasW;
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
      if (on(F.RESERVE) && lines(s) - 2 < townReserve(s) + 1) return 0;
      return offshore && windRoom >= 3 ? 7 : windRoom >= 3 ? 5 : 2;
    case "deal_lease":
      return lullSoon ? 7.5 : 5;
    case "deal_modules":
      return sunRoom >= 3 ? 5.5 : 2;
    case "deal_permit":
      return 3;
    case "deal_gas":
      // s2: two gas plants for a Dunkelflaute that would go short, while the
      // CO₂ budget has room for the cut (gas burns little).
      if (P.lullPlan !== 0 && gap > 2.0 && room > s.co2Budget * 0.2) return 2 + Math.min(gap, 8.0) * P.gasW;
      return 0;
    case "deal_coal":
      if (P.lullPlan !== 0 && P.dealCoal !== 0 && gap > 4.0 && room > s.co2Budget * 0.3) return 1 + Math.min(gap, 8.0) * 0.6;
      return 0; // the CO₂ budget is the score
    default:
      return 1;
  }
}

/** Forschung: gas and storage before the lull, then the lasting ones. */
function research(s: Sim): [string, Record<string, number>] {
  const open = s.researchGoals().map((r) => r.id);
  const goal = ["r_gas", "r_battery", "wind_research", "cables", "solar_research", "superconductor"].find((id) => open.includes(id)) ?? "";
  return [goal, Object.fromEntries(s.researchReady.map((id) => [id, 0]))];
}

/** The evening pick by rule of thumb: [upgrade, supply]. */
function plainPick(s: Sim): [number, number] {
  let best = 0;
  let bestV = -1;
  s.upgradeChoices.forEach((u, i) => {
    const v = upgradeValue(s, u) + cardBonus(s, u);
    if (v > bestV) {
      bestV = v;
      best = i;
    }
  });
  const want = (id: string): number => s.supplyChoices.findIndex((x) => x.id === id);
  const lullSoon = s.day() >= Config.LULL_DAY - 2 && s.day() <= Config.LULL_DAY;
  let sup = -1;
  if (inv(s, "line_small") < 2 || (on(F.RESERVE) && lines(s) < 3 + townReserve(s))) sup = want("s_lines");
  else if (lullSoon || count(s, K.BATTERY) * 2 < count(s, K.WIND) + count(s, K.SOLAR)) sup = want("s_battery");
  else if (freeZoneSlots(s, K.WIND) > 0) sup = want("s_wind");
  else sup = want("s_solar");
  return [best, Math.max(0, sup)];
}

function chooseEveningPlain(s: Sim): void {
  const [u, sup] = plainPick(s);
  s.chooseUpgrade(u, sup, ...research(s));
}

/** Rough worth of a supply card, in the units of upgradeValue. */
function supplyValue(s: Sim, id: string): number {
  if (id === "s_lines") return lines(s) < 3 + townReserve(s) ? 5 : 2.5;
  if (id === "s_battery") return 4;
  if (id === "s_wind") return freeZoneSlots(s, K.WIND) > 0 ? 3.5 : 1.5;
  if (id === "s_solar") return freeZoneSlots(s, K.SOLAR) > 0 ? 3 : 1.5;
  return 1;
}

/** Before the Dunkelflaute (it is announced from the start) every pair of
 * cards is played out on a copy, the bot building as it would, through the
 * end of the Dunkelflaute; the pair that comes through best wins, the rule
 * of thumb breaks ties. Other evenings: the rule of thumb. */
export function chooseEvening(s: Sim): void {
  const plain = plainPick(s);
  const toLull = s.lullFrom - s.hourTotal;
  if (!on(F.CARDS) || s.lullFrom < 0.0 || toLull <= 0.0 || toLull > P.cardHorizon) {
    s.chooseUpgrade(plain[0], plain[1], ...research(s));
    return;
  }
  const hours = toLull + Config.LULL_HOURS + 1.0;
  let best = plain;
  let bestB = Infinity;
  for (let i = 0; i < s.upgradeChoices.length; i++) {
    for (let j = 0; j < s.supplyChoices.length; j++) {
      const u = s.upgradeChoices[i];
      const o = outlook(s, hours, (c) => {
        c.chooseUpgrade(i, j, ...research(c));
        return c.state === "running";
      }, true);
      if (o === null) continue;
      // s2: a budget cut weighs less while the budget has room at today's pace.
      const cut = (u.co2BudgetCut ?? 0) * s.co2Budget * (co2Room(s) > s.co2Budget * 0.3 ? P.cutW : 0.25);
      const b = badness(o) + cut - P.cardW * (upgradeValue(s, u) + supplyValue(s, s.supplyChoices[j].id)) + (i === plain[0] && j === plain[1] ? -0.01 : 0);
      if (b < bestB) {
        bestB = b;
        best = [i, j];
      }
    }
  }
  s.chooseUpgrade(best[0], best[1], ...research(s));
}

// --- New towns and short towns --------------------------------------------------------

/** A town without power: an Umspannwerk (free), else a line, else a line
 * taken back from where it helps least. */
function connectTown(s: Sim, n: PowerNode, reclaim = true): boolean {
  if (hubConnect(s, n)) return true;
  if (connect(s, n, n.demand) && powered(s, n.id)) return true;
  if (reclaim && on(F.RECLAIM)) return reclaimConnect(s, n);
  return false;
}

/** Out of lines: take one back (the one that carries least and whose loss
 * leaves every town powered) and connect the town with it. The look-ahead
 * picks the best of a few. */
function reclaimConnect(s: Sim, n: PowerNode): boolean {
  const id = n.id;
  const cands = [...s.lines.values()]
    .filter((l) => !l.auto && l.refundToken && !l.prebuilt && l.a !== id && l.b !== id)
    .sort((a, b) => Math.abs(a.flow) / a.capacity - Math.abs(b.flow) / b.capacity)
    .slice(0, 6);
  const acts: Action[] = [];
  for (const l of cands) {
    acts.push((c) => {
      const before = lines(c);
      c.removeLine(l.id);
      if (lines(c) <= before) return false;
      // every town that had power keeps it
      for (const t of consumers(c)) if (t.id !== id && powered(s, t.id) && !powered(c, t.id)) return false;
      const m = c.nodes.get(id)!;
      return connect(c, m, m.demand) && powered(c, id);
    });
  }
  const base = outlook(s, 10);
  if (base === null) return false;
  let best: Action | null = null;
  let bestBad = Infinity;
  for (const act of acts) {
    const o = outlook(s, 10, act);
    if (o === null) continue;
    const b = badness(o);
    if (b < bestBad) {
      bestBad = b;
      best = act;
    }
  }
  return best !== null && bestBad < badness(base) && best(s);
}

/** Lastabwurf (the game's own hint when a town turns red): an industry off
 * the grid for 3 hours, the dying one itself or one next to a dying town,
 * when the look-ahead shows it helps. */
function shedHour(s: Sim): void {
  if (!on(F.SHED)) return;
  const red = consumers(s).some((n) => n.pressure >= 0.3 && n.servedRatio() < Config.SERVED_RATIO);
  const lullEvening = on(F.LULL) && (s.inLull(s.hourTotal) || s.inLull(s.hourTotal + 6)) && consumers(s).some((n) => n.pressure > 0.05);
  if (!red && !lullEvening) return;
  // Greedy: one industry at a time while the look-ahead still improves, at
  // most three an hour. Before a town is red, only when the outlook is a loss.
  for (let k = 0; k < 3; k++) {
    const base = outlook(s, 8);
    if (base === null) return;
    if (!red && !base.lost) return;
    const cands = consumers(s).filter((m) => m.kind === K.INDUSTRY && Blackout.shedRefusal(s, m.id) === "");
    if (cands.length === 0) return;
    const best = bestAction(s, base, cands.map((m) => (c: Sim) => c.shedLoad(m.id).ok), 8);
    if (best === null || !best(s)) return;
  }
}

/** s2: the CO₂ budget would run out before the week ends: shut down an old
 * coal plant or take an industry off the grid (Lastabwurf), whatever the
 * look-ahead to the end of the week shows as best; a town may go short then,
 * as long as no blackout comes before the end. */
function co2Guard(s: Sim): void {
  if (P.co2Guard === 0) return;
  const left = Config.DAYS_TO_WIN * 24.0 - s.hourTotal;
  if (left > P.guardH || co2Room(s) > s.co2Budget * 0.05) return;
  for (let k = 0; k < 3; k++) {
    const hours = Math.min(left, P.guardH);
    const base = outlook(s, hours);
    if (base === null || !base.co2Lost) return;
    const acts: Action[] = [];
    if (s.shutdownBlocked() === "") {
      for (const n of s.nodes.values()) if (n.kind === K.COAL && !n.built) acts.push((c) => c.shutdownCoal(n.id));
    }
    for (const m of consumers(s)) if (m.kind === K.INDUSTRY && Blackout.shedRefusal(s, m.id) === "") acts.push((c) => c.shedLoad(m.id).ok);
    const best = bestAction(s, base, acts, hours);
    if (best === null || !best(s)) return;
  }
}

// --- One hour -------------------------------------------------------------------

export function smartHour(s: Sim): void {
  // 1. Places without a line (or in a part of the grid without power).
  for (const n of consumers(s)) if (!powered(s, n.id)) connectTown(s, n);
  shedHour(s);
  // 2. Look ahead: if a place would go short, the best fix on a copy.
  const shortNow = consumers(s).some((n) => n.servedRatio() < Config.SERVED_RATIO || n.pressure > 0.1);
  if (shortNow || Math.floor(s.hourTotal) % 3 === 0) {
    // The Dunkelflaute ahead (the weather report announces it): look through it.
    const toLull = s.lullFrom - s.hourTotal;
    if (toLull > 0.0 && toLull < 20.0) prevent(s, toLull + Config.LULL_HOURS, 2);
    else prevent(s, 14, 2);
  }
  // s2: the CO₂ budget near its end.
  co2Guard(s);
  // s2: curtailed green power while lines are full: a line move.
  const hod = Math.floor(s.hourOfDay());
  if (hod === 8 || hod === 12) improve(s);
  // 3. Build what is in stock.
  buildStock(s);
}

/** Wind, sun, Speicher (and gas before the Dunkelflaute) from the stock. */
function buildStock(s: Sim): void {
  // The Strompreis allows only so much a day: the most useful first (bot_price.ts).
  for (const kind of buildOrder(s)) {
    for (let i = 0; i < 3 && inv(s, Sim.BUILD_KEYS[kind]) > 0 && roomFor(s, kind); i++) {
      if (!(kind === K.BATTERY ? buildStorage(s) : kind === K.GAS ? buildGas(s) : buildPark(s, kind))) break;
    }
  }
  // Gas waits in stock for a short place (fixes) or the Dunkelflaute.
  if (inv(s, "gas") > 0 && s.day() >= Config.LULL_DAY - 1 && roomFor(s, K.GAS)) buildGas(s);
  // s2: a coal plant from the stock for a Dunkelflaute evening that would go
  // short, the day before it, while the CO₂ budget has plenty of room.
  if (P.lullCoal !== 0 && inv(s, "coal") > 0 && s.lullFrom - s.hourTotal > 0.0 && s.lullFrom - s.hourTotal < 30.0) {
    if (lullGap(s) > 3.0 && co2Room(s) > s.co2Budget * 0.3) buildGas(s, K.COAL);
  }
  useRooftops(s);
  if (roomFor(s, K.ELECTROLYSER)) buildElectrolyser(s);
  spareBig(s);
  // A border point nobody uses yet: connect it (import at night, export by day).
  // Only with lines to spare: one brings little, the towns come first.
  for (const b of [...s.nodes.values()].filter((n) => n.kind === K.IMPORT && !linked(s).has(n.id))) {
    if (inv(s, "line_small") >= 3) connect(s, b, Config.RATED[K.IMPORT]);
  }
}

/** Plays one game of `country` with `seed`. */
export function playSmart(country: string, seed: number): SmartResult {
  return resultOf(country, seed, playSim(country, seed));
}

/** Plays one game and returns the sim at its end; `onHour` sees it each hour. */
export function playSim(country: string, seed: number, onHour?: (s: Sim) => void, setup?: (s: Sim) => void): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed, country);
  if (setup !== undefined) setup(s); // probes: swap one source of chance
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
      if ((s.day() >= 2 || (P.co2Shut !== 0 && co2Room(s) < 0.0)) && s.hourOfDay() >= 9 && slot !== shutdownSlot) {
        shutdownSlot = slot;
        tryShutdown(s);
      }
    }
    if (onHour !== undefined && Math.floor(s.hourTotal + Config.TICK_HOURS) !== Math.floor(s.hourTotal)) onHour(s);
    s.advance(Config.TICK_HOURS);
  }
  return s;
}

export function resultOf(country: string, seed: number, s: Sim): SmartResult {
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
