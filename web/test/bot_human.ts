// Players like real ones (Henrik, 2026-12-18: "the robots should play like
// real players, not like machines: only with what they have in front of them;
// the forecasts they may see, what people see too"). bot_smart.ts tries moves
// on a copy of the game, 14 hours ahead; these bots cannot: they get the game
// only through screen(), which lets through what is drawn on the screen and
// throws on anything else (areas to come, incidents not announced, the wind
// past the 24-hour forecast, a copy, time running on).
//
// They look at the game every few hours, or when a town turns red, do a few
// things at most, and do not always find the best spot. Three kinds:
//   - "sven": like the games of the statistics (2026-12-18, seven long ones):
//     both old coal plants off on days 1 and 2, wind first, the electrolyser
//     at once, small lines traded up to HVDC all the time (7 on day 1), gas
//     only just before the lull, an own coal plant only in it and gone after,
//   - "careful": reads the weather report and the info cards: keeps the old
//     coal until the dark lull is over, collects gas and storage for it from
//     day 3, and uses the game's newer mechanics (KNOWS_ALL),
//   - "beginner": looks less often, no substations, takes any card, knows none
//     of these mechanics: whether newcomers can win shows here.
// None of them reckons with the one-time surprise in the lull (blessing.ts).
//
// Mistakes and second thoughts (Henrik, 2026-12-20: "humans cannot lay down
// the perfect system, so sometimes they make errors, and then they remove and
// re-put some stuff"; the beginner makes the most changes):
//   - a slip puts a park in any zone of its kind, not one of the best, or a
//     plant or storage next to the wrong town,
//   - every few hours a look back: a park on a poor spot or cut off from the
//     towns is moved; a line that has carried next to nothing for a day is
//     torn down when a town waits for one,
//   - without the upgrade button (beginner) a full line is torn down and laid
//     anew, thicker,
//   - gas and coal plants stay where they were built (Sim.staysPut): a slip
//     there is not put right, as for a player.
//
// Sven's own games (stats of 2026-12-19, newest version; Henrik: "maybe it's
// the playing style that he's doing that is different"):
//   - gas plants start switched off and are switched on by hand: he had 2 of
//     5 off when Munich went dark in the lull. Each gas plant is forgotten
//     with a chance and then stays off,
//   - some games are rebuild games: 13, 36, 90, 72 tear-downs, moves and
//     undos a day, the power price stuck at 52-60 ct, above the limit for
//     wind and sun. In such a game every look also rearranges a few things.
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import type { PowerLine } from "../src/sim/power_line";
import type { PowerNode } from "../src/sim/power_node";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";

const K = Config.Kind;
const { SMALL, MEDIUM, BIG } = Config.LineSize;

export type Persona = "sven" | "careful" | "beginner";
/** Mechanics a player may have understood (Henrik, 2026-12-18).
 *   price: near the limit, wind and sun first (they get blocked), storage and
 *     gas after (storage never is, gas is only wanted for the lull), and the better of wind and sun by forecast,
 *   imports: borders on the grid before the lull, counted with what they bring,
 *   trades: spare lines up, and down again when towns wait for one,
 *   mountains: Speicher in Austria's mountains, they hold twice as much,
 *   later: a finished research waits while neither use helps. */
export type Mechanic = "price" | "imports" | "trades" | "mountains" | "later" | "upgrade" | "shed";
/** upgrade: the upgrade button on a line (else tear it down and lay a thicker one),
 *  shed: Lastabwurf, a works switched off for a few hours. */
const KNOWS_ALL: readonly Mechanic[] = ["price", "imports", "trades", "mountains", "later", "upgrade", "shed"];
interface Habits {
  /** Hours between two looks when nothing is red. */
  every: number;
  /** Things done per look at most. */
  acts: number;
  hubs: boolean;
  /** How many of the best spots it cannot tell apart. */
  blur: number;
  coal: "early" | "late" | "never";
  /** From this day on gas and storage for the Dunkelflaute come first. */
  lullDay: number;
  knows: readonly Mechanic[];
  /** Chance to build wind before sun. */
  windFirst: number;
  /** The electrolyser at once, not only when green power is wasted. */
  h2Early: boolean;
  /** Own coal plants only in the Dunkelflaute (or as the last resort),
   * demolished after it. */
  coalInLull: boolean;
  /** Chance that a build goes to a worse spot. */
  slip: number;
  /** Hours between two looks back at mistakes; 0: never. */
  rethink: number;
  /** Chance that a gas plant is never switched on. */
  gasForget: number;
  /** Chance that a game is a rebuild game, and things rearranged per look in it. */
  tinkerGame: number;
  tinker: number;
}
export const HABITS: Readonly<Record<Persona, Habits>> = {
  sven: { every: 2, acts: 6, hubs: true, blur: 3, coal: "early", lullDay: 4, knows: ["trades", "upgrade", "shed"], windFirst: 0.85, h2Early: true, coalInLull: true, slip: 0.15, rethink: 12, gasForget: 0.4, tinkerGame: 0.35, tinker: 3 },
  careful: { every: 3, acts: 5, hubs: true, blur: 3, coal: "late", lullDay: 3, knows: KNOWS_ALL, windFirst: 0.6, h2Early: false, coalInLull: false, slip: 0.1, rethink: 24, gasForget: 0.1, tinkerGame: 0.0, tinker: 0 },
  beginner: { every: 5, acts: 3, hubs: false, blur: 8, coal: "never", lullDay: 9, knows: [], windFirst: 0.6, h2Early: false, coalInLull: false, slip: 0.35, rethink: 8, gasForget: 0.5, tinkerGame: 0.2, tinker: 2 },
};

// --- The screen ---------------------------------------------------------------------

/** What is drawn (map, panels, cards) and what can be clicked. */
const ON_SCREEN: ReadonlySet<string> = new Set([
  "nodes", "lines", "inventory", "state", "country", "classicRules", "hourTotal", "day", "hourOfDay",
  "lullFrom", "inLull", "windAt", "sunAtHour", "demandAtHour", "co2Share", "greenShare", "nowCurtailed", "h2Stored",
  "upgradeChoices", "supplyChoices", "researchGoals", "researchReady", "price", "priceRoom", "importDayGwh", "canShutDown", "shutdownBlocked", "coalShutdowns", "oldCoalLeft",
  "placePreview", "linePreview", "upgradePreview",
  "canMoveNode", "movePreview", "place", "buildLine", "upgradeLine", "removeLine", "removeNode", "moveNode", "undo", "shutdownCoal", "toggleGas", "shedLoad", "tradeLines", "applyBuergerPv", "chooseUpgrade",
]);
const FORECAST_HOURS = 24.0;

/** The game as a player sees it. Reading anything else throws. */
export function screen(s: Sim): Sim {
  return new Proxy(s, {
    get(real, key) {
      if (typeof key !== "string" || !ON_SCREEN.has(key)) throw new Error(`not on the screen: ${String(key)}`);
      const v = Reflect.get(real, key, real) as unknown;
      if (typeof v !== "function") return v;
      return (...args: unknown[]): unknown => {
        if ((key === "windAt" || key === "sunAtHour" || key === "demandAtHour") && (args[0] as number) > real.hourTotal + FORECAST_HOURS) {
          throw new Error(`past the 24-hour forecast: ${key}`);
        }
        return (v as (...a: unknown[]) => unknown).apply(real, args);
      };
    },
    set(_, key) {
      throw new Error(`a player cannot set ${String(key)}`);
    },
  });
}

// --- A player -----------------------------------------------------------------------

const FIRM: readonly number[] = [K.COAL, K.GAS, K.NUCLEAR];
const LATER = -1;
const KEEP_SMALL = 4;
/** Share of the way to a blackout where even sven builds coal before the lull. */
const LAST_RESORT = 0.25;
const MAKES: ReadonlySet<number> = new Set<number>([...FIRM, K.WIND, K.SOLAR, K.BATTERY]);

export class HumanPlayer {
  private readonly s: Sim;
  private readonly h: Habits;
  private x: number;
  private left = 0;
  private nextLook = 0;
  private nextRethink = 24;
  /** Gas plants this player never thinks of switching on (decided once each). */
  private readonly forgot = new Map<number, boolean>();
  private readonly rebuildGame: boolean;
  /** How much a line has carried lately, as its colour shows it (about a day). */
  private readonly carried = new Map<number, number>();
  /** How much each own park has made lately, as share of its size (about a day),
   * and since when it is watched. */
  private readonly made = new Map<number, { share: number; since: number }>();

  /** `seed` only drives this player's own choices (slips, taste, rebuild
   * games): the same game can be played in many styles. */
  constructor(sim: Sim, persona: Persona, seed: number) {
    this.s = screen(sim);
    this.h = HABITS[persona];
    this.x = (seed * 7919 + 17) % 2147483647;
    this.rebuildGame = this.rnd() < this.h.tinkerGame;
  }

  private rnd(): number {
    this.x = (this.x * 48271) % 2147483647;
    return this.x / 2147483647;
  }
  private knows(m: Mechanic): boolean {
    return this.h.knows.includes(m);
  }
  private have(key: string): number {
    return this.s.inventory[key] ?? 0;
  }
  private all(...kinds: number[]): PowerNode[] {
    return [...this.s.nodes.values()].filter((n) => kinds.includes(n.kind));
  }
  private towns(): PowerNode[] {
    return this.all(K.HOUSING, K.INDUSTRY);
  }
  private linesAt(id: number): PowerLine[] {
    return [...this.s.lines.values()].filter((l) => l.a === id || l.b === id);
  }
  /** The part of the grid `id` is in, as one sees it on the map. */
  private part(id: number): Set<number> {
    const seen = new Set([id]);
    for (const cur of seen) for (const l of this.linesAt(cur)) seen.add(l.other(cur));
    return seen;
  }
  private powered(id: number): boolean {
    return [...this.part(id)].some((o) => MAKES.has(this.s.nodes.get(o)!.kind));
  }
  private short(n: PowerNode): boolean {
    return n.servedRatio() < Config.SERVED_RATIO;
  }
  /** One of the good spots, not always the best. */
  private pick<T>(best: T[]): T[] {
    const top = best.slice(0, this.h.blur);
    for (let i = top.length - 1; i > 0; i--) {
      const j = Math.floor(this.rnd() * (i + 1));
      [top[i], top[j]] = [top[j], top[i]];
    }
    return [...top, ...best.slice(this.h.blur)];
  }
  private did(ok: boolean): boolean {
    if (ok) this.left -= 1;
    return ok;
  }

  /** Once a game hour: a look at the screen when it is time, or when a town is red. */
  hour(): void {
    const s = this.s;
    this.watch();
    if (this.h.rethink > 0 && s.hourTotal >= this.nextRethink) {
      this.nextRethink = s.hourTotal + this.h.rethink;
      this.left = 2;
      this.rethink();
    }
    const alarm = this.towns().some((n) => n.pressure > 0.02 || !this.powered(n.id));
    if (!alarm && s.hourTotal < this.nextLook) return;
    this.nextLook = s.hourTotal + this.h.every;
    this.left = this.h.acts;
    this.connectTowns();
    this.helpShort();
    this.gasSwitch();
    this.coalExit();
    this.coalAway();
    this.buildStock();
    this.moreLines();
    if (this.rebuildGame && !alarm) this.tinkerAround();
  }

  /** A line from a to b: the size that fits, what is in stock, else a trade. */
  private line(a: number, b: number, gw: number): boolean {
    const s = this.s;
    if (this.knows("trades")) this.tradeUp();
    let sizes = gw > 5.5 ? [BIG, MEDIUM, SMALL] : gw > 2.7 ? [MEDIUM, BIG, SMALL] : [SMALL, MEDIUM, BIG];
    if (this.bigForSea(a, b)) sizes = sizes.filter((size) => size !== BIG);
    for (const size of sizes) if (s.buildLine(a, b, size).ok) return true;
    if (sizes.includes(BIG) && this.have("line_small") + this.have("line_medium") === 0 && this.have("line_big") > 0) s.tradeLines("big_medium");
    for (const size of sizes) if (s.buildLine(a, b, size).ok) return true;
    return false;
  }
  /** Spain's country card says on which day an island asks for power and that only
   * HVDC gets there: a player who read it keeps the last HVDC line for it. A
   * beginner reads it too, but only acts on it once the island is there. */
  private seaTowns(): string[] {
    return Geo.country().places.filter((p) => p.fromDay !== undefined).map((p) => p.name).filter((name) => {
      const n = [...this.s.nodes.values()].find((x) => x.name === name);
      return n === undefined ? this.h.lullDay < 9 : !this.powered(n.id);
    });
  }
  private bigForSea(a: number, b: number): boolean {
    const waiting = this.seaTowns();
    if (waiting.length === 0 || waiting.includes(this.s.nodes.get(a)!.name) || waiting.includes(this.s.nodes.get(b)!.name)) return false;
    return this.have("line_big") <= 1; // one is kept, not one per island
  }
  /** Small to middle to HVDC, but only what is left over: KEEP_SMALL stay for
   * the next towns. */
  private tradeUp(): void {
    if (this.have("line_small") >= KEEP_SMALL + 2) this.s.tradeLines("small_medium");
    // An island waits: every line that is left becomes the sea cable.
    if (this.seaTowns().length > 0 && this.have("line_big") === 0 && this.s.day() >= 5) {
      while (this.have("line_medium") < 2 && this.s.tradeLines("small_medium").ok);
      this.s.tradeLines("medium_big");
    }
    if (this.have("line_big") === 0 && this.have("line_medium") >= 3) this.s.tradeLines("medium_big");
  }
  private near(p: Vec2, from: PowerNode[]): PowerNode[] {
    return [...from].sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p));
  }

  /** More towns wait than lines are there: one thick line becomes two. */
  private tradeDown(): void {
    const waiting = this.towns().filter((n) => !this.powered(n.id)).length;
    if (waiting <= this.have("line_small") + this.have("line_medium") + this.have("line_big")) return;
    if (this.have("line_medium") > 0) this.s.tradeLines("medium_small");
    else if (this.have("line_big") > Math.min(1, this.seaTowns().length)) this.s.tradeLines("big_medium");
  }

  private connectTowns(): void {
    if (this.knows("trades")) this.tradeDown();
    for (const n of this.towns()) {
      if (this.left <= 0) return;
      if (this.powered(n.id)) continue;
      const others = [...this.s.nodes.values()].filter((m) => m.id !== n.id && m.kind !== K.IMPORT && this.powered(m.id));
      if (this.h.hubs && this.have("hub") > 0 && this.hubBetween(n, others)) continue;
      for (const m of this.near(n.pos, others).slice(0, 4)) if (this.did(this.line(n.id, m.id, n.baseDemand * 1.3))) break;
    }
  }
  /** A substation between a new town and something close: its links are free. */
  private hubBetween(n: PowerNode, others: PowerNode[]): boolean {
    for (const m of this.near(n.pos, others).slice(0, 3)) {
      if (m.pos.distanceTo(n.pos) > Config.HUB_LINK_PX * 1.9) return false;
      const r = this.s.place(K.HUB, n.pos.lerp(m.pos, 0.5));
      if (!r.ok) continue;
      if (this.powered(n.id)) return this.did(true);
      this.s.undo();
    }
    return false;
  }

  /** A town is short: is its line full, or is there not enough power? */
  private helpShort(): void {
    const s = this.s;
    for (const n of this.towns().filter((t) => this.short(t)).sort((a, b) => b.pressure - a.pressure)) {
      if (this.left <= 0) return;
      const part = this.part(n.id);
      const spare = [...part].map((id) => s.nodes.get(id)!).filter((m) => MAKES.has(m.kind) && m.available - m.produced > 0.5);
      const full = [...s.lines.values()].filter((l) => !l.auto && part.has(l.a) && l.loadRatio() > 0.95).sort((a, b) => this.away(a, n) - this.away(b, n));
      if (spare.length > 0 && full.length > 0) {
        if (this.did(this.widen(full[0]))) continue;
        if (this.did(this.line(n.id, this.near(n.pos, spare)[0].id, n.demand - n.delivered))) continue;
      }
      // Another part of the grid may have power left.
      const apart = this.near(n.pos, this.all(...MAKES).filter((m) => !part.has(m.id) && m.available - m.produced > 0.5));
      if (apart.length > 0 && this.did(this.line(n.id, apart[0].id, n.demand - n.delivered))) continue;
      const gas = this.all(K.GAS).find((g) => !g.gasOn && !this.forgets(g));
      if (gas !== undefined && this.did(s.toggleGas(gas.id).ok)) continue;
      if (this.did(this.plant(K.GAS, n)) || this.did(this.storage(n)) || ((!this.h.coalInLull || s.inLull(s.hourTotal) || n.pressure > LAST_RESORT) && this.did(this.plant(K.COAL, n)))) continue;
      const border = this.near(n.pos, this.all(K.IMPORT).filter((b) => this.linesAt(b.id).length === 0));
      if (border.length > 0 && this.did(this.line(n.id, border[0].id, Config.RATED[K.IMPORT]))) continue;
      if (this.knows("shed") && n.pressure > 0.4) {
        const works = this.all(K.INDUSTRY).filter((m) => m.id !== n.id && part.has(m.id)).sort((a, b) => b.demand - a.demand)[0] ?? (n.kind === K.INDUSTRY ? n : undefined);
        if (works !== undefined) this.did(s.shedLoad(works.id).ok);
      }
    }
  }
  private away(l: PowerLine, n: PowerNode): number {
    return Math.min(...l.path.map((p) => p.distanceTo(n.pos)));
  }
  private widen(l: PowerLine): boolean {
    if (!this.knows("upgrade")) return this.relay(l) || this.line(l.a, l.b, 3.0);
    for (const to of [MEDIUM, BIG]) if (this.s.upgradeLine(l.id, to).ok) return true;
    return this.line(l.a, l.b, 3.0);
  }
  /** No upgrade button known: tear the full line down and lay a thicker one
   * between the same two points; if none fits, the old one comes back. */
  private relay(l: PowerLine): boolean {
    const thicker = [MEDIUM, BIG].filter((size) => size > l.size && this.have(Sim.lineKey(size)) > 0);
    if (thicker.length === 0 || l.prebuilt) return false;
    const { a, b } = l;
    this.s.removeLine(l.id);
    if (this.s.lines.has(l.id)) return false;
    for (const size of thicker) if (this.s.buildLine(a, b, size).ok) return true;
    this.s.undo();
    return false;
  }

  // --- Building from the stock ---------------------------------------------------------

  private ring(p: Vec2, r: number): Vec2[] {
    const turn = this.rnd() * Math.PI;
    return Array.from({ length: 8 }, (_, i) => p.add(new Vec2(Math.cos(turn + (i * Math.PI) / 4), Math.sin(turn + (i * Math.PI) / 4)).mul(r)));
  }
  private put(kind: number, spots: Vec2[]): PowerNode | null {
    for (const p of spots) {
      if (!this.s.placePreview(kind, p).ok) continue;
      const r = this.s.place(kind, p);
      if (r.ok && r.nodeId !== undefined) return this.s.nodes.get(r.nodeId)!;
    }
    return null;
  }
  private feedsTown(id: number): boolean {
    return [...this.part(id)].some((o) => this.s.nodes.get(o)!.isConsumer());
  }

  /** Wind or sun into a coloured zone close to the towns, with a line. */
  private park(kind: number): boolean {
    if (this.have(Sim.BUILD_KEYS[kind]) <= 0) return false;
    const towns = this.towns().filter((t) => this.powered(t.id));
    const zones = Geo.zones().filter((z) => z.kind === kind);
    const worth = (z: Geo.Zone): number => z.factor - Math.min(...towns.map((t) => t.pos.distanceTo(z.center))) / 400.0;
    const order = this.slips() ? this.shuffle([...zones]) : this.pick([...zones].sort((a, b) => worth(b) - worth(a)));
    for (const z of order) {
      const n = this.put(kind, [...this.ring(z.center, z.radius * 0.45), z.center]);
      if (n === null) continue;
      if (this.feedsTown(n.id)) return true;
      const goal = this.near(n.pos, [...towns, ...this.all(K.HUB).filter((x) => this.feedsTown(x.id))]);
      if (goal.slice(0, 3).some((t) => this.line(n.id, t.id, 4.0))) return true;
      this.s.undo();
      return false;
    }
    return false;
  }
  /** Storage next to a park (free link), or next to the town that needs it. */
  private storage(town?: PowerNode): boolean {
    if (this.have("battery") <= 0) return false;
    if (town !== undefined && this.slips()) town = this.wrongTown(town);
    if (this.knows("mountains") && (this.s.country === "at" || this.s.country === "es") && this.pumped()) return true;
    const parks = this.all(K.WIND, K.SOLAR).filter((p) => this.feedsTown(p.id)).sort((a, b) => b.curtailed - a.curtailed);
    const spots = town !== undefined ? this.ring(town.pos, 34) : this.pick(parks).flatMap((p) => this.ring(p.pos, 30));
    const n = this.put(K.BATTERY, spots);
    if (n === null) return false;
    if (this.feedsTown(n.id)) return true;
    const t = town ?? this.near(n.pos, this.towns())[0];
    if (t !== undefined && this.line(n.id, t.id, Config.RATED[K.BATTERY])) return true;
    this.s.undo();
    return false;
  }
  /** Storage on a mountain near the grid; it needs a line of its own, so
   * only with lines to spare (with 3 in stock the next town stayed dark). */
  private pumped(): boolean {
    if (this.have("line_small") + this.have("line_medium") + this.have("line_big") < 6) return false;
    const grid = [...this.towns(), ...this.all(K.HUB)].filter((t) => this.powered(t.id));
    const spots = grid.flatMap((t) => [50, 75, 100].flatMap((r) => this.ring(t.pos, r).map((p) => ({ p, t, r })))).filter((x) => Geo.mountainAt(x.p) !== "").sort((a, b) => a.r - b.r);
    for (const { p, t } of spots.slice(0, 8)) {
      const n = this.put(K.BATTERY, [p]);
      if (n === null) continue;
      if (this.feedsTown(n.id) || this.line(n.id, t.id, Config.RATED[K.BATTERY])) return true;
      this.s.undo();
    }
    return false;
  }
  /** Gas or coal next to a town, or next to a substation (free link). */
  private plant(kind: number, town: PowerNode): boolean {
    if (this.have(Sim.BUILD_KEYS[kind]) <= 0) return false;
    if (this.slips()) town = this.wrongTown(town);
    const hubs = this.h.hubs ? this.near(town.pos, this.all(K.HUB).filter((x) => this.feedsTown(x.id) && x.pos.distanceTo(town.pos) < 100.0)) : [];
    for (const at of [...hubs.slice(0, 2), town]) {
      const n = this.put(kind, this.ring(at.pos, at === town ? 42 : 36));
      if (n === null) continue;
      if (this.feedsTown(n.id) || this.line(n.id, town.id, Config.RATED[kind])) return true;
      this.s.undo();
    }
    return false;
  }

  /** GW missing in the worst hour of the next 24, as the panel shows them
   * (demand chart, weather strip), or for the lull a guess from today. */
  missing(): number {
    const s = this.s;
    let firm = 0.0;
    for (const n of this.all(...FIRM)) firm += n.rated > 0.0 ? n.rated : Config.RATED[n.kind];
    const storage = this.all(K.BATTERY).length * Config.RATED[K.BATTERY] * 0.4;
    const border = this.all(K.IMPORT).filter((b) => this.linesAt(b.id).length > 0).length * this.perBorder();
    let peak = 0.0;
    for (let i = 0; i < 24; i++) {
      const d = s.demandAtHour(s.hourTotal + i);
      peak = Math.max(peak, d.homes + d.industry);
    }
    return peak - firm - storage - border;
  }
  /** GW a border is worth in a bad hour: a flat guess, or its info card read
   * ("heute ... GWh"), used up over two thirds of a day. */
  private perBorder(): number {
    return this.knows("imports") ? Math.min(Config.RATED[K.IMPORT], this.s.importDayGwh() / 16.0) : 0.6;
  }
  /** Borders onto the grid while `keep` lines stay in stock. */
  private borders(keep: number): void {
    const lines = (): number => this.have("line_small") + this.have("line_medium") + this.have("line_big");
    for (const b of this.all(K.IMPORT)) {
      if (this.left <= 0 || lines() < keep) break;
      if (this.linesAt(b.id).length === 0) this.did(this.line(b.id, this.near(b.pos, this.towns())[0].id, 2.0));
    }
  }
  /** Wind or sun: which brings more over the next 24 hours, per ct. */
  private windBetter(): boolean {
    const s = this.s;
    let wind = 0.0;
    let sun = 0.0;
    for (let i = 0; i < 24; i++) {
      wind += s.windAt(s.hourTotal + i);
      sun += s.sunAtHour(s.hourTotal + i);
    }
    return (wind * Config.RATED[K.WIND]) / Config.PRICE_CT.wind >= (sun * Config.RATED[K.SOLAR]) / Config.PRICE_CT.solar;
  }

  /** Getting ready for the announced Dunkelflaute, or in it. */
  private lullComes(): boolean {
    const s = this.s;
    return s.lullFrom >= 0.0 && s.day() >= this.h.lullDay && s.hourTotal < s.lullFrom + Config.LULL_HOURS;
  }

  private buildStock(): void {
    const s = this.s;
    const biggest = (): PowerNode[] => this.pick(this.towns().filter((t) => this.powered(t.id)).sort((a, b) => b.baseDemand - a.baseDemand));
    const lines = (): number => this.have("line_small") + this.have("line_medium") + this.have("line_big");
    // Wind and sun are blocked at the price limit, storage never: so they go
    // first, unless the lull is close (gas, blocked too, then matters more).
    const parksFirst = this.knows("price") && !s.inLull(s.hourTotal + 12.0) && s.priceRoom() >= Config.PRICE_CT.solar;
    if (parksFirst) for (const kind of this.windBetter() ? [K.WIND, K.SOLAR] : [K.SOLAR, K.WIND]) if (this.left > 1 && lines() > 1) this.did(this.park(kind));
    if (this.lullComes() || s.inLull(s.hourTotal)) {
      if (this.knows("imports")) this.borders(2);
      for (const t of biggest().slice(0, 3)) if (this.left > 0 && this.did(this.plant(K.GAS, t))) break;
      if (this.left > 0) this.did(this.storage());
      if (s.inLull(s.hourTotal + 12.0) && this.missing() > 3.0) for (const t of biggest().slice(0, 2)) if (this.left > 0 && this.did(this.plant(K.COAL, t))) break;
    }
    // Two lines stay for the next town, as everyone learns on day 2.
    for (const kind of this.rnd() < this.h.windFirst ? [K.WIND, K.SOLAR] : [K.SOLAR, K.WIND]) if (this.left > 0 && lines() > 1) this.did(this.park(kind));
    if (this.left > 0) this.did(this.storage());
    if (this.left > 0 && this.have("electrolyser") > 0 && (this.h.h2Early || s.nowCurtailed > 2.0)) {
      const p = this.all(K.WIND, K.SOLAR).sort((a, b) => b.curtailed - a.curtailed)[0];
      if (p !== undefined) this.did(this.put(K.ELECTROLYSER, this.ring(p.pos, 28)) !== null);
    }
    const home = this.all(K.HOUSING).sort((a, b) => b.baseDemand - a.baseDemand)[0];
    if (this.left > 0 && home !== undefined && this.have("buerger_pv") > 0) this.did(s.applyBuergerPv(home.id).ok);
    this.borders(3);
  }
  /** "Ökostrom verpufft" and a red line: make it thicker. */
  private moreLines(): void {
    if (this.left <= 0 || this.s.nowCurtailed < 2.0) return;
    const full = [...this.s.lines.values()].filter((l) => !l.auto && l.loadRatio() > 0.95).sort((a, b) => b.flow - a.flow);
    const keep = this.have("line_small") + this.have("line_medium") + this.have("line_big") > 2;
    if (full.length > 0 && keep) this.did(this.widen(this.pick(full)[0]));
  }

  private gasSwitch(): void {
    const s = this.s;
    const want = s.inLull(s.hourTotal) || s.inLull(s.hourTotal + 3.0);
    for (const g of this.all(K.GAS)) {
      if (want && this.forgets(g)) continue;
      if (g.gasOn !== want && (want || !this.towns().some((t) => this.short(t)))) s.toggleGas(g.id);
    }
  }
  private forgets(g: PowerNode): boolean {
    if (!this.forgot.has(g.id)) this.forgot.set(g.id, this.rnd() < this.h.gasForget);
    return this.forgot.get(g.id)!;
  }

  /** A rebuild game: a laid line goes to another end, or a park or storage to
   * another spot nearby, without a red town asking for it. Each costs price
   * (a tear-down gives back only half), so the price climbs. */
  private tinkerAround(): void {
    const s = this.s;
    for (let i = 0; i < this.h.tinker; i++) {
      if (this.rnd() < 0.5) {
        // Never a town's only line: that town would go dark at once.
        const onlyLine = (id: number): boolean => s.nodes.get(id)!.isConsumer() && this.linesAt(id).length === 1;
        const own = [...s.lines.values()].filter((l) => !l.auto && !l.prebuilt && !onlyLine(l.a) && !onlyLine(l.b));
        if (own.length === 0) continue;
        const l = own[Math.floor(this.rnd() * own.length)];
        const from = this.rnd() < 0.5 ? l.a : l.b;
        const keep = s.nodes.get(from)!;
        const { size } = l;
        s.removeLine(l.id);
        if (s.lines.has(l.id)) continue;
        // The same size straight away (its piece is back in stock), so a
        // failed try is one undo: the removal itself.
        const to = this.near(keep.pos, [...s.nodes.values()].filter((n) => n.id !== from && n.id !== l.other(from) && n.kind !== K.IMPORT && this.powered(n.id))).slice(0, 4);
        if (!to.some((n) => s.buildLine(from, n.id, size).ok)) s.undo();
      } else {
        const own = this.all(K.WIND, K.SOLAR, K.BATTERY).filter((n) => s.canMoveNode(n.id));
        if (own.length === 0) continue;
        const n = own[Math.floor(this.rnd() * own.length)];
        for (const p of this.ring(n.pos, 40)) {
          if (!s.movePreview(n.id, p).ok) continue;
          if (s.moveNode(n.id, p).ok && !this.feedsTown(n.id)) s.undo();
          break;
        }
      }
    }
  }

  /** The old coal: when, is a matter of character; only while the rest of the
   * power on the screen covers the demand right now. */
  private coalExit(): void {
    const s = this.s;
    if (this.left <= 0 || this.h.coal === "never" || s.shutdownBlocked() !== "") return;
    const lullEnd = s.lullFrom + Config.LULL_HOURS;
    if (this.h.coal === "late" ? s.hourTotal < lullEnd + 3.0 : s.lullFrom >= 0.0 && s.hourTotal > s.lullFrom - 12.0 && s.hourTotal < lullEnd) return;
    if (this.towns().some((t) => this.short(t))) return;
    const old = this.all(K.COAL).filter((n) => !n.built && s.canShutDown(n.id)).sort((a, b) => a.produced - b.produced)[0];
    if (old === undefined) return;
    let rest = 0.0;
    for (const n of this.s.nodes.values()) if (n.id !== old.id && MAKES.has(n.kind)) rest += n.available - n.produced;
    if (rest > old.produced * 1.3) this.did(s.shutdownCoal(old.id));
  }

  /** After the lull the own coal plant goes again (four of the seven games). */
  private coalAway(): void {
    const s = this.s;
    if (!this.h.coalInLull || this.left <= 0 || s.lullFrom < 0.0 || s.hourTotal < s.lullFrom + Config.LULL_HOURS + 2.0) return;
    if (this.towns().some((t) => this.short(t))) return;
    const own = this.all(K.COAL).find((n) => n.built);
    if (own === undefined) return;
    s.removeNode(own.id);
    this.did(!s.nodes.has(own.id));
  }

  // --- Mistakes and second thoughts ------------------------------------------------------

  private slips(): boolean {
    return this.rnd() < this.h.slip;
  }
  private shuffle<T>(xs: T[]): T[] {
    for (let i = xs.length - 1; i > 0; i--) {
      const j = Math.floor(this.rnd() * (i + 1));
      [xs[i], xs[j]] = [xs[j], xs[i]];
    }
    return xs;
  }
  /** Another powered town than the one meant, a far one as likely as a near one. */
  private wrongTown(meant: PowerNode): PowerNode {
    const others = this.towns().filter((t) => t.id !== meant.id && this.powered(t.id));
    return others.length > 0 ? others[Math.floor(this.rnd() * others.length)] : meant;
  }

  /** Once an hour: how full each laid line has been (its colour on the map). */
  private watch(): void {
    const a = 1.0 / 24.0;
    for (const l of this.s.lines.values()) {
      if (l.auto || l.prebuilt) continue;
      this.carried.set(l.id, (this.carried.get(l.id) ?? 0.5) * (1.0 - a) + l.loadRatio() * a);
    }
    for (const id of [...this.carried.keys()]) if (!this.s.lines.has(id)) this.carried.delete(id);
    for (const n of this.all(K.WIND, K.SOLAR)) {
      if (!n.built) continue;
      const m = this.made.get(n.id) ?? { share: 0.0, since: this.s.hourTotal };
      const now = n.produced / Config.RATED[n.kind]; // n.rated stays 0 for built parks
      m.share = this.s.hourTotal - m.since < 1.0 ? now : m.share * (1.0 - a) + now * a;
      this.made.set(n.id, m);
    }
    for (const id of [...this.made.keys()]) if (!this.s.nodes.has(id)) this.made.delete(id);
  }
  /** A park watched for a day that made less than half of what its kind makes
   * as a rule: what a player sees comparing the numbers on the map. */
  private weak(n: PowerNode): boolean {
    const m = this.made.get(n.id);
    if (m === undefined || this.s.hourTotal - m.since < 24.0) return false;
    const same = [...this.made.entries()].filter(([id]) => this.s.nodes.get(id)?.kind === n.kind).map(([, x]) => x.share).sort((x, y) => x - y);
    return same.length >= 3 && m.share < 0.5 * same[Math.floor(same.length / 2)];
  }

  /** A look back at what was built: put right what plainly went wrong. */
  private rethink(): void {
    this.idleLine();
    for (const n of this.all(K.WIND, K.SOLAR, K.BATTERY)) {
      if (this.left <= 0) return;
      if (!this.s.canMoveNode(n.id)) continue;
      if (!this.feedsTown(n.id) || (n.kind !== K.BATTERY && this.weak(n))) {
        if (this.did(this.moveBetter(n))) this.made.delete(n.id);
      }
    }
  }

  /** A line that has carried next to nothing for a day goes when a town waits
   * for a line and the stock has none; never when that cuts a town off. */
  private idleLine(): void {
    const s = this.s;
    if (this.left <= 0 || this.have("line_small") + this.have("line_medium") + this.have("line_big") > 0) return;
    if (!this.towns().some((t) => !this.powered(t.id))) return;
    const idle = [...s.lines.values()].filter((l) => !l.auto && !l.prebuilt && (this.carried.get(l.id) ?? 1.0) < 0.03);
    for (const l of idle) {
      const dark = this.towns().filter((t) => !this.powered(t.id)).length;
      s.removeLine(l.id);
      if (s.lines.has(l.id)) continue;
      if (this.towns().filter((t) => !this.powered(t.id)).length > dark) {
        s.undo();
        continue;
      }
      this.did(true);
      this.connectTowns();
      return;
    }
  }

  /** A park to a good spot of its kind near the towns, storage next to a town;
   * its lines follow where they fit. Taken back when it feeds no town after. */
  private moveBetter(n: PowerNode): boolean {
    const s = this.s;
    const towns = this.towns().filter((t) => this.powered(t.id));
    if (towns.length === 0) return false;
    let spots: Vec2[];
    if (n.kind === K.BATTERY) spots = this.near(n.pos, towns).slice(0, 2).flatMap((t) => this.ring(t.pos, 34));
    else {
      const worth = (z: Geo.Zone): number => z.factor - Math.min(...towns.map((t) => t.pos.distanceTo(z.center))) / 400.0;
      const zones = Geo.zones().filter((z) => z.kind === n.kind && z.center.distanceTo(n.pos) > z.radius).sort((a, b) => worth(b) - worth(a));
      spots = zones.slice(0, 3).flatMap((z) => [...this.ring(z.center, z.radius * 0.45), z.center]);
    }
    for (const p of spots) {
      if (!s.movePreview(n.id, p).ok) continue;
      if (!s.moveNode(n.id, p).ok) continue;
      if (this.feedsTown(n.id)) return true;
      const goal = this.near(p, [...towns, ...this.all(K.HUB).filter((x) => this.feedsTown(x.id))]);
      if (goal.slice(0, 3).some((t) => this.line(n.id, t.id, 4.0))) return true;
      s.undo();
      return false;
    }
    return false;
  }

  /** A better park or line pays off with many of them, else the piece. */
  private useOf(id: string): number {
    if (this.knows("later") && this.s.day() < Config.DAYS_TO_WIN && this.useless(id)) return LATER;
    const many: Readonly<Record<string, number>> = { wind_research: this.all(K.WIND).length / 7, solar_research: this.all(K.SOLAR).length / 5,
      superconductor: [...this.s.lines.values()].filter((l) => l.size === BIG).length / 3, cables: [...this.s.lines.values()].filter((l) => l.size !== BIG && !l.auto).length / 4 };
    return id in many ? (many[id] >= 1 ? 0 : 1) : this.rnd() < 0.7 ? 0 : 1;
  }

  /** Too few parks or lines for the better ones, and pieces in stock anyway. */
  private useless(id: string): boolean {
    const lines = [...this.s.lines.values()].filter((l) => !l.auto);
    switch (id) {
      case "wind_research": return this.all(K.WIND).length < 5 && this.have("wind") >= 1;
      case "solar_research": return this.all(K.SOLAR).length < 4 && this.have("solar") >= 1;
      case "superconductor": return lines.filter((l) => l.size === BIG).length < 3 && this.have("line_big") >= 1;
      case "cables": return lines.filter((l) => l.size !== BIG).length < 4 && this.have("line_medium") >= 1;
      default: return false;
    }
  }

  /** The evening cards: what looks good, with the weather report in mind. */
  evening(): void {
    const s = this.s;
    const lull = this.lullComes();
    const thin = this.have("line_small") + this.have("line_medium") + this.have("line_big") < 3;
    const like: Readonly<Record<string, number>> = {
      wind: 5, solar: 4.5, battery: 5, gas: lull ? 8 : 2, deal_gas: lull ? 8 : 1, deal_lease: lull ? 6 : 4, wind_research: 4, solar_research: 3,
      cables: 4, superconductor: 4, mid_lines: thin ? 5 : 3, big_line: thin ? 5 : 3, hubs: 3, deal_offshore: 4, deal_modules: 3.5, deal_permit: 3, buerger_pv: 2, deal_coal: lull ? 3 : 0.5,
    };
    const supply: Readonly<Record<string, number>> = { s_lines: thin ? 7 : 3, s_battery: lull ? 6 : 4.5, s_wind: 4, s_solar: 3.5, s_h2: 2 };
    const taste = this.h.blur; // a beginner takes nearly anything
    const best = (ids: string[], v: Readonly<Record<string, number>>): number => {
      const w = ids.map((id) => (v[id] ?? 2) + this.rnd() * taste);
      return w.indexOf(Math.max(...w));
    };
    // Research: what the weather report asks for first, then a matter of taste.
    const goals: Readonly<Record<string, number>> = { r_gas: lull ? 9 : 4, r_battery: lull ? 6 : 4.5, superconductor: 3, cables: 4, wind_research: 4, solar_research: 3 };
    const ids = s.researchGoals().map((r) => r.id);
    const uses: Record<string, number> = {};
    for (const id of s.researchReady) {
      const use = this.useOf(id);
      if (use !== LATER) uses[id] = use;
    }
    s.chooseUpgrade(best(s.upgradeChoices.map((u) => u.id), like), best(s.supplyChoices.map((x) => x.id), supply), ids.length > 0 ? ids[best(ids, goals)] : "", uses);
  }
}

/** One game of `persona`; returns the sim at its end. `style` gives the same
 * game (map, weather, towns of `seed`) to another way of playing; by default
 * the player's choices follow the game's seed. */
export function playHuman(country: string, seed: number, persona: Persona, onHour?: (s: Sim) => void, setup?: (s: Sim) => void, style: number = seed): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed, country);
  setup?.(s);
  const player = new HumanPlayer(s, persona, style);
  let hour = -1;
  while (s.state === "running" || s.state === "upgrade") {
    if (s.state === "upgrade") {
      player.evening();
      continue;
    }
    const h = Math.floor(s.hourTotal);
    if (h !== hour) {
      hour = h;
      player.hour();
      onHour?.(s);
    }
    s.advance(Config.TICK_HOURS);
  }
  return s;
}
