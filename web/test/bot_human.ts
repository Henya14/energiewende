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
//   - "sven": like the games of the statistics (2026-12-18): both old coal
//     plants off on days 1 and 2, green cards, gas only just before the lull,
//   - "careful": reads the weather report: keeps the old coal until the dark
//     lull is over and collects gas and storage for it from day 3,
//   - "beginner": looks less often, no substations, takes any card.
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import type { PowerLine } from "../src/sim/power_line";
import type { PowerNode } from "../src/sim/power_node";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";

const K = Config.Kind;
const { SMALL, MEDIUM, BIG } = Config.LineSize;

export type Persona = "sven" | "careful" | "beginner";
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
}
export const HABITS: Readonly<Record<Persona, Habits>> = {
  sven: { every: 2, acts: 6, hubs: true, blur: 3, coal: "early", lullDay: 4 },
  careful: { every: 3, acts: 5, hubs: true, blur: 3, coal: "late", lullDay: 3 },
  beginner: { every: 5, acts: 3, hubs: false, blur: 8, coal: "never", lullDay: 9 },
};

// --- The screen ---------------------------------------------------------------------

/** What is drawn (map, panels, cards) and what can be clicked. */
const ON_SCREEN: ReadonlySet<string> = new Set([
  "nodes", "lines", "inventory", "state", "country", "classicRules", "hourTotal", "day", "hourOfDay",
  "lullFrom", "inLull", "windAt", "sunAtHour", "demandAtHour", "co2Share", "greenShare", "nowCurtailed", "h2Stored",
  "upgradeChoices", "supplyChoices", "researchGoals", "researchReady", "price", "priceRoom", "canShutDown", "shutdownBlocked", "coalShutdowns", "oldCoalLeft",
  "placePreview", "linePreview", "upgradePreview",
  "place", "buildLine", "upgradeLine", "removeNode", "undo", "shutdownCoal", "toggleGas", "shedLoad", "tradeLines", "applyBuergerPv", "chooseUpgrade",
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
const MAKES: ReadonlySet<number> = new Set<number>([...FIRM, K.WIND, K.SOLAR, K.BATTERY]);

export class HumanPlayer {
  private readonly s: Sim;
  private readonly h: Habits;
  private x: number;
  private left = 0;
  private nextLook = 0;

  constructor(sim: Sim, persona: Persona, seed: number) {
    this.s = screen(sim);
    this.h = HABITS[persona];
    this.x = (seed * 7919 + 17) % 2147483647;
  }

  private rnd(): number {
    this.x = (this.x * 48271) % 2147483647;
    return this.x / 2147483647;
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
    const alarm = this.towns().some((n) => n.pressure > 0.02 || !this.powered(n.id));
    if (!alarm && s.hourTotal < this.nextLook) return;
    this.nextLook = s.hourTotal + this.h.every;
    this.left = this.h.acts;
    this.connectTowns();
    this.helpShort();
    this.gasSwitch();
    this.coalExit();
    this.buildStock();
    this.moreLines();
  }

  /** A line from a to b: the size that fits, what is in stock, else a trade. */
  private line(a: number, b: number, gw: number): boolean {
    const s = this.s;
    const sizes = gw > 5.5 ? [BIG, MEDIUM, SMALL] : gw > 2.7 ? [MEDIUM, BIG, SMALL] : [SMALL, MEDIUM, BIG];
    for (const size of sizes) if (s.buildLine(a, b, size).ok) return true;
    if (this.have("line_small") + this.have("line_medium") === 0 && this.have("line_big") > 0) s.tradeLines("big_medium");
    for (const size of sizes) if (s.buildLine(a, b, size).ok) return true;
    return false;
  }
  private near(p: Vec2, from: PowerNode[]): PowerNode[] {
    return [...from].sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p));
  }

  private connectTowns(): void {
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
      const gas = this.all(K.GAS).find((g) => !g.gasOn);
      if (gas !== undefined && this.did(s.toggleGas(gas.id).ok)) continue;
      if (this.did(this.plant(K.GAS, n)) || this.did(this.storage(n)) || this.did(this.plant(K.COAL, n))) continue;
      const border = this.near(n.pos, this.all(K.IMPORT).filter((b) => this.linesAt(b.id).length === 0));
      if (border.length > 0 && this.did(this.line(n.id, border[0].id, Config.RATED[K.IMPORT]))) continue;
      if (n.pressure > 0.4) {
        const works = this.all(K.INDUSTRY).filter((m) => m.id !== n.id && part.has(m.id)).sort((a, b) => b.demand - a.demand)[0] ?? (n.kind === K.INDUSTRY ? n : undefined);
        if (works !== undefined) this.did(s.shedLoad(works.id).ok);
      }
    }
  }
  private away(l: PowerLine, n: PowerNode): number {
    return Math.min(...l.path.map((p) => p.distanceTo(n.pos)));
  }
  private widen(l: PowerLine): boolean {
    for (const to of [MEDIUM, BIG]) if (this.s.upgradeLine(l.id, to).ok) return true;
    return this.line(l.a, l.b, 3.0);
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
    for (const z of this.pick([...zones].sort((a, b) => worth(b) - worth(a)))) {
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
  /** Gas or coal next to a town, or next to a substation (free link). */
  private plant(kind: number, town: PowerNode): boolean {
    if (this.have(Sim.BUILD_KEYS[kind]) <= 0) return false;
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
    const border = this.all(K.IMPORT).filter((b) => this.linesAt(b.id).length > 0).length * 0.6;
    let peak = 0.0;
    for (let i = 0; i < 24; i++) {
      const d = s.demandAtHour(s.hourTotal + i);
      peak = Math.max(peak, d.homes + d.industry);
    }
    return peak - firm - storage - border;
  }
  /** Getting ready for the announced Dunkelflaute, or in it. */
  private lullComes(): boolean {
    const s = this.s;
    return s.lullFrom >= 0.0 && s.day() >= this.h.lullDay && s.hourTotal < s.lullFrom + Config.LULL_HOURS;
  }

  private buildStock(): void {
    const s = this.s;
    const biggest = (): PowerNode[] => this.pick(this.towns().filter((t) => this.powered(t.id)).sort((a, b) => b.baseDemand - a.baseDemand));
    if (this.lullComes() || s.inLull(s.hourTotal)) {
      for (const t of biggest().slice(0, 3)) if (this.left > 0 && this.did(this.plant(K.GAS, t))) break;
      if (this.left > 0) this.did(this.storage());
      if (s.inLull(s.hourTotal + 12.0) && this.missing() > 3.0) for (const t of biggest().slice(0, 2)) if (this.left > 0 && this.did(this.plant(K.COAL, t))) break;
    }
    // Two lines stay for the next town, as everyone learns on day 2.
    const lines = (): number => this.have("line_small") + this.have("line_medium") + this.have("line_big");
    for (const kind of this.rnd() < 0.6 ? [K.WIND, K.SOLAR] : [K.SOLAR, K.WIND]) if (this.left > 0 && lines() > 1) this.did(this.park(kind));
    if (this.left > 0) this.did(this.storage());
    if (this.left > 0 && this.have("electrolyser") > 0 && s.nowCurtailed > 2.0) {
      const p = this.all(K.WIND, K.SOLAR).sort((a, b) => b.curtailed - a.curtailed)[0];
      if (p !== undefined) this.did(this.put(K.ELECTROLYSER, this.ring(p.pos, 28)) !== null);
    }
    const home = this.all(K.HOUSING).sort((a, b) => b.baseDemand - a.baseDemand)[0];
    if (this.left > 0 && home !== undefined && this.have("buerger_pv") > 0) this.did(s.applyBuergerPv(home.id).ok);
    for (const b of this.all(K.IMPORT)) {
      if (this.left <= 0 || lines() < 3) break;
      if (this.linesAt(b.id).length === 0) this.did(this.line(b.id, this.near(b.pos, this.towns())[0].id, 2.0));
    }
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
    for (const g of this.all(K.GAS)) if (g.gasOn !== want && (want || !this.towns().some((t) => this.short(t)))) s.toggleGas(g.id);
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

  /** A better park or line pays off with many of them, else the piece. */
  private useOf(id: string): number {
    const many: Readonly<Record<string, number>> = { wind_research: this.all(K.WIND).length / 7, solar_research: this.all(K.SOLAR).length / 5,
      superconductor: [...this.s.lines.values()].filter((l) => l.size === BIG).length / 3, cables: [...this.s.lines.values()].filter((l) => l.size !== BIG && !l.auto).length / 4 };
    return id in many ? (many[id] >= 1 ? 0 : 1) : this.rnd() < 0.7 ? 0 : 1;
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
    for (const id of s.researchReady) uses[id] = this.useOf(id);
    s.chooseUpgrade(best(s.upgradeChoices.map((u) => u.id), like), best(s.supplyChoices.map((x) => x.id), supply), ids.length > 0 ? ids[best(ids, goals)] : "", uses);
  }
}

/** One game of `persona`; returns the sim at its end. */
export function playHuman(country: string, seed: number, persona: Persona, onHour?: (s: Sim) => void, setup?: (s: Sim) => void): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed, country);
  setup?.(s);
  const player = new HumanPlayer(s, persona, seed);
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
