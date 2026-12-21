// Port of scripts/sim/sim.gd.
// The whole game state and rules. No rendering, so it runs headless in tests.
// The view reads from here, the input calls the build functions.
//
// Port notes:
// - nodes and lines are Maps: GDScript Dictionaries iterate in insertion
//   order, and erase + set moves a key to the end in both.
// - Names are camelCase; GDScript's "private" members keep their leading
//   underscore and stay public, so tests can call them as in Godot.
// - Result dictionaries are typed objects with camelCase keys
//   (uses_token -> usesToken). A GDScript `{}` meaning "nothing" is null.
// - Positions are Vec2 (float32 like Vector2); every other number is a
//   double like a GDScript float.
import * as Config from "./config";
import type { Achievement, Inventory, SupplyItem, Upgrade } from "./config";
import { EcoTier, Kind as K, LineSize, Mode } from "./config";
import * as Blackout from "./blackout";
import * as FlowSolver from "./flow_solver";
import {
  PI,
  TAU,
  ceili,
  clampf,
  fmod,
  formatFixed,
  intMod,
  lerpf,
  maxf,
  maxi,
  minf,
  roundi,
  sortCustom,
  toInt,
} from "./gdmath";
import * as Geo from "./geo";
import type { Place, Route } from "./geo";
import { GodotNoise } from "./noise";
import { PowerLine, Source } from "./power_line";
import { PowerNode } from "./power_node";
import { Rng } from "./random";
import * as Rules from "./rules";
import * as Incidents from "./incidents";
import type { Incident } from "./incidents";
import { startBonus, startBonusText } from "./start_bonus";
import { countryById } from "./countries";
import { L, placeName } from "../i18n";
import { Geometry2D, Vec2 } from "./vec2";

export { PowerLine, PowerNode };

/** English labels only: a place the player built by its kind in lower case
 * ("Build wind farm"), any other place by the name shown on the map. */
function lowerName(n: PowerNode): string {
  return n.name === Config.KIND_NAMES[n.kind] ? Config.KIND_NAMES_EN[n.kind].toLowerCase() : placeName(n.name);
}

/** Messages for the UI. */
export interface SimEvent {
  text: string;
  pos: Vec2 | null;
  /** Set when an achievement was reached: its id (the UI shows a medal for it). */
  achievement?: string;
}

/** The next area if it is announced already. */
export interface Upcoming {
  name: string;
  kind: number;
  pos: Vec2;
  demand: number;
  hours: number;
}

/** Everything is built from the inventory (mode B with money is gone). */
interface Payable {
  ok: boolean;
  reason: string;
  usesToken: boolean;
  /** ct this adds to the Strompreis (new rules; 0 when it costs nothing). */
  ct?: number;
}

export interface LinePreview extends Payable {
  path: Vec2[];
  km: number;
  capacity: number;
  efficiency: number;
  /** The loss is halved: one end is an Umspannwerk (shown on the drag tag). */
  viaHub?: boolean;
  lineId?: number;
}

export type UpgradePreview = Payable;

export interface ZoneSlots {
  name: string;
  used: number;
}

export interface PlacePreview extends Payable {
  factor: number;
  pos: Vec2;
  splitsLine?: number;
  splitSegment?: number;
  zone?: ZoneSlots;
  nodeId?: number;
}

/** Moving a built node (play-test 4): where it would go and what happens to
 * its lines. `keep` are the lines that follow it (with their new path), `drop`
 * the ones that no longer fit there and go back to the inventory. */
export interface MovePreview extends PlacePreview {
  keep: { id: number; path: Vec2[]; length: number; ct: number }[];
  drop: number[];  label?: string;
}

export interface SplitTarget {
  line: number;
  pos: Vec2;
  segment: number;
}

export interface SplitResult {
  old: PowerLine;
  halves: [PowerLine, PowerLine];
}

export interface ActionResult {
  ok: boolean;
  reason: string;
  label?: string;
}

export interface Wallet {
  /** Pieces of split lines that give nothing back (see _giveBack). */
  free: PowerLine[];
  inventory: Inventory;
  ct: number;
}

export type JournalType = "build_line" | "remove_line" | "place" | "remove_node" | "buerger_pv" | "remove_buerger_pv" | "upgrade_line" | "trade_lines" | "move_node";

/** One undoable action: { type, label, at, tokens: {key: delta}, ... }. */
export interface JournalEntry {
  type: JournalType;
  label: string;
  at: number;
  tokens: Inventory;
  /** ct it added to the Strompreis. The journal is cleared every evening,
   * so an undo always gives them back to the day they were added on. */
  ct?: number;
  /** Pieces of split lines that gave nothing back before this action. */
  free: PowerLine[];
  line?: PowerLine;
  node?: PowerNode;
  /** "place": the line it was put into, or null. */
  split?: SplitResult | null;
  achieved?: string[];
  /** "remove_node": the lines it had. */
  lines?: PowerLine[];
  oldRefundToken?: boolean;
  /** "upgrade_line": whether it was one of the map's start lines. */
  oldPrebuilt?: boolean;
  /** "upgrade_line": the size before. */
  oldSize?: number;
  oldPiece?: number;
  /** "upgrade_line", "buerger_pv", "remove_buerger_pv": paidCt before. */
  oldPaidCt?: number;
  /** "move_node": where it stood, and what depended on the spot. */
  from?: MovedFrom;
}

interface MovedFrom {
  pos: Vec2;
  siteFactor: number;
  capacity: number;
  stored: number;
}

interface JournalData {
  line?: PowerLine;
  node?: PowerNode;
  split?: SplitResult | null;
  achieved?: string[];
  lines?: PowerLine[];
  oldRefundToken?: boolean;
  oldPrebuilt?: boolean;
  oldSize?: number;
  oldPiece?: number;
  oldPaidCt?: number;
  from?: MovedFrom;
}

/** running | upgrade | lost | won */
export type SimState = "running" | "upgrade" | "lost" | "won";

/** sun_at(k / 16.0) where Math.sin differs from Godot's sin in the last bit. */
const SIN_TICK_FIX = new Map<number, number>([
  [139, 0.6469561525348574],
  [145, 0.7185816177796981],
  [146, 0.7298640726978356],
  [150, 0.773010453362737],
  [209, 0.9615617976829619],
  [238, 0.7298640726978356],
]);

function get(inv: Inventory, key: string): number {
  return inv[key] ?? 0;
}

/** GWh per hour of one day, per kind of power (roadmap 10). */
export interface DayLog {
  demand: number[];
  green: number[];
  storage: number[];
  import: number[];
  nuclear: number[];
  /** Fossil gas only: the hydrogen part is in h2. */
  gas: number[];
  coal: number[];
  unserved: number[];
  curtailed: number[];
  export: number[];
  /** Roadmap r3: hydrogen burned in gas plants (green, CO₂-free). Missing in
   * saves from before it: _book adds it, the review reads it as empty. */
  h2?: number[];
}

export function emptyDayLog(): DayLog {
  const z = () => new Array<number>(24).fill(0.0);
  return { demand: z(), green: z(), storage: z(), import: z(), nuclear: z(), gas: z(), coal: z(), unserved: z(), curtailed: z(), export: z(), h2: z() };
}

/** The GWh of one day, summed over its hours. */
export type DaySums = { day: number } & Record<Exclude<keyof DayLog, "h2">, number> & { h2: number };

export function daySums(day: number, log: DayLog): DaySums {
  const sum = (xs: readonly number[] | undefined): number => (xs ?? []).reduce((a, b) => a + b, 0.0);
  return {
    day, demand: sum(log.demand), green: sum(log.green), storage: sum(log.storage), import: sum(log.import), nuclear: sum(log.nuclear),
    gas: sum(log.gas), h2: sum(log.h2), coal: sum(log.coal), unserved: sum(log.unserved), curtailed: sum(log.curtailed), export: sum(log.export),
  };
}

export class Sim {
  static readonly K = K;
  static readonly PowerNode = PowerNode;
  static readonly PowerLine = PowerLine;

  mode: number = Mode.TOKENS;
  rng = new Rng();
  noise = new GodotNoise();

  nodes = new Map<number, PowerNode>();
  lines = new Map<number, PowerLine>();
  _nextId = 1;

  inventory: Inventory = {};
  hourTotal = 0.0;
  co2Used = 0.0;
  solarMult = 1.0;
  windMult = 1.0;
  smallBonus = 0.0;
  /** "Supraleiter": extra capacity of every HGÜ line (GW). */
  bigBonus = 0.0;
  /** Raised by the "Grüner Tag" achievement. */
  co2Budget: number = Config.CO2_BUDGET_GWH;
  /** Ids from Config.ACHIEVEMENTS, in the order they were reached. */
  /** Countries id (countries/index.ts); saved, so a loaded game knows its map. */
  country = "de";
  /** Days a country rule hits (Italy: the two Hitzewelle days). */
  ruleDays: number[] = [];
  achieved: string[] = [];
  /** Achievements whose reward still waits for an evening, oldest first
   * (play-test 5, new rules). */
  pendingRewards: string[] = [];
  /** Day of the last coal shutdown (play-test 6: one per day, new rules). */
  lastShutdownDay = 0;
  /** The rewards this evening delivered, for the evening card. */
  eveningRewards: string[] = [];
  /** Old coal plants shut down this game (coal_off_2). */
  coalShutdowns = 0;
  /** Play statistics (game/telemetry.ts): told of every player action, e.g.
   * "place:wind", "build_line:line_big", "gas_on". Not saved (save.ts SKIP). */
  onAction: ((what: string) => void) | null = null;
  /** France (Sven, 2026-12-17): AKWs shut down for the Atomausstieg badge. */
  nuclearShutdowns = 0;
  /** Only the three original achievements (Godot rules): the golden traces use it. */
  classicRules = false;

  spawnPool: Place[] = [];
  nextSpawnAt = 0.0;
  /** Name of the place whose warning was already announced. */
  _announced = "";

  /** running | upgrade | lost | won */
  state: SimState = "running";
  endReason = "";
  upgradeChoices: Upgrade[] = [];
  /** The small daily pick (always all of Config.DAILY_SUPPLY). */
  supplyChoices: SupplyItem[] = [];
  /** Forschung (Config.RESEARCH), by id: the goal in work today ("" = none),
   * finished ones waiting for a decision, and every goal ever started. */
  research = "";
  researchReady: string[] = [];
  researchStarted: string[] = [];
  /** Messages for the UI: { "text": String, "pos": Vector2 or null }. */
  events: SimEvent[] = [];

  // Current power picture (GW), from the last solve.
  nowDemand = 0.0;
  nowGreen = 0.0;
  nowImport = 0.0;
  /** Green GW sent abroad now, and GWh in all (countries: export). */
  nowExport = 0.0;
  totalExport = 0.0;
  /** Days with at least EXPORT_DAY_SHARE of the country's export limit sent abroad (achievement). */
  exportDays = 0;
  /** Counts flow solves (every tick and every build action). The map view
   * compares it to know when the grid looks different. */
  revision = 0;
  nowStorage = 0.0;
  nowCoal = 0.0;
  /** Gas plants (play-test 4), GW now and GWh so far. */
  nowGas = 0.0;
  totalGas = 0.0;
  /** AKW power delivered now (France): CO₂-free, but not Ökostrom. */
  nowNuclear = 0.0;
  nowUnserved = 0.0;
  nowCurtailed = 0.0;
  /** Coal capacity that is not needed right now (GW). */
  nowCoalReserve = 0.0;
  /** The gas part of nowCoalReserve. */
  nowGasReserve = 0.0;

  // Energy totals (GWh).
  totalDelivered = 0.0;
  totalGreen = 0.0;
  totalCoal = 0.0;
  totalUnserved = 0.0;
  totalCurtailed = 0.0;
  // Today's energy (GWh), for the Öko-Korridor. Reset at midnight.
  dayDelivered = 0.0;
  dayGreen = 0.0;
  dayCo2 = 0.0;
  /** Roadmap 10, Tagesrückblick: GWh per hour of the running day (index =
   * hour of day), and the finished day for the evening card. */
  dayLog: DayLog = emptyDayLog();
  /** Sven, 2026-12-17 (statistics at the end): one sum per finished day. */
  weekLog: DaySums[] = [];
  /** GWh wind and sun could have given so far (used or curtailed). */
  totalGreenMade = 0.0;
  lastDayLog: DayLog | null = null;
  // Roadmap r1: Zwischenfälle am Tag (incidents.ts). Plain records, saved, so a
  // game loaded mid-incident goes on with it. incidentDay: last day planned.
  incidents: Incident[] = [];
  incidentDay = 0;
  // Roadmap r3: Wasserstoff aus Überschuss (Elektrolyseur, new rules only).
  /** GWh in the country-wide hydrogen store (power the gas plants get back). */
  h2Stored = 0.0;
  /** Surplus green GW the Elektrolyseure take now (all of them). */
  nowH2In = 0.0;
  /** The part of nowGas that burns hydrogen now: green and CO₂-free. */
  nowH2Out = 0.0;
  /** GWh of surplus taken in, and GWh of power made from hydrogen, so far. */
  totalH2In = 0.0;
  totalH2Out = 0.0;
  // Roadmap r4
  /** GWh switched off by Lastabwurf (blackout.ts); counts as not delivered in the score. */
  totalShed = 0.0;
  // Roadmap r7
  /** "YYYY-MM-DD" when this game is the Herausforderung des Tages
   * (game/daily.ts), "" otherwise. Set by the game after start(); the sim
   * itself never reads the clock and plays exactly like with this seed. */
  dailyDate = "";
  // Roadmap r8
  /** Kampagne mit Sternen: the stars of all countries when this game started
   * (game/campaign.ts sets it before start). New rules turn them into a small
   * start bonus (start_bonus.ts); 0 = none. Saved, so a loaded game knows it. */
  campaignStars = 0;
  /** Result of the last finished day: Config.EcoTier, its green share and its
   * CO₂ as a share of one day's budget (1.0 = exactly the daily share). */
  ecoTier: number = EcoTier.NORMAL;
  ecoShare = 0.0;
  ecoCo2 = 0.0;

  /** Strompreis: ct above the base price right now. Saved. */
  priceUp = 0.0;

  _tickAcc = 0.0;
  _spawnPosCache: { key: string; pos: Map<string, Vec2> } | null = null;

  // --- Undo -------------------------------------------------------------------
  // Every build or demolish action writes one entry: what it changed in the
  // inventory and the objects needed to reverse it. Undo checks
  // everything first and only then changes state, so a refused undo leaves the
  // game exactly as it was. Only the newest entry can be undone (a stack), so
  // an entry never refers to something a later action changed.

  /** Newest last. { type, label, at, tokens: {key: delta}, ... } */
  journal: JournalEntry[] = [];

  // --- Setup -------------------------------------------------------------------

  start(pMode: number, seedValue = 1, countryId = "de"): void {
    // An unknown id keeps the active country; the sim records what it really plays.
    Geo.setCountry(countryId);
    this.country = Geo.countryId();
    this.mode = pMode;
    this.rng.seed(seedValue);
    this.noise.seed = seedValue;
    this.noise.noiseType = GodotNoise.TYPE_SIMPLEX_SMOOTH;
    this.noise.frequency = Config.WIND_NOISE_FREQUENCY;
    this.inventory = { ...Config.START_INVENTORY_TOKENS };
    this.hourTotal = Config.START_HOUR;
    this.state = "running";

    const byName = new Map<string, number>();
    const tiers = new Map<number, Place[]>();
    for (const place of Geo.PLACES) {
      if (place.tier === 0) {
        const n = this._addPlace(place);
        byName.set(place.name, n.id);
      } else {
        if (!tiers.has(place.tier)) tiers.set(place.tier, []);
        tiers.get(place.tier)!.push(place);
      }
    }
    this.spawnPool = this._spawnOrder(tiers);
    this.addMissingImports();

    for (const sl of Geo.START_LINES) {
      const r = this.routeBetween(byName.get(sl[0])!, byName.get(sl[1])!);
      const line = this._createLine(byName.get(sl[0])!, byName.get(sl[1])!, sl[2], r);
      line.prebuilt = true;
    }

    this.nextSpawnAt = this.hourTotal + Config.SPAWN_INTERVAL_START;
    if (!this.classicRules) this._fixedPlaces();
    this._announced = "";
    this._startRules();
    this.solve(0.0);
  }

  /** Country balance and special rule at the start (rules.ts). Uses the rng only
   * where a rule needs it, so Germany's games stay as they were. */
  _startRules(): void {
    const c = countryById(this.country);
    for (const [key, more] of Object.entries(c?.balance?.startInventory ?? {})) {
      if (this.mode === Mode.TOKENS) this.inventory[key] = get(this.inventory, key) + (more ?? 0);
    }
    this.co2Budget = (c?.balance?.co2Budget ?? Config.CO2_BUDGET_GWH) * Rules.co2BudgetFactor(this);
    this.ruleDays = Rules.pickRuleDays(this, (lo, hi) => this.rng.randiRange(lo, hi));
    const offDays: number[] = [];
    const fixedOff = c?.offDays;
    for (const n of this.nodes.values()) {
      if (n.kind !== K.NUCLEAR) continue;
      n.level = Rules.NUCLEAR_START_LEVEL;
      if (fixedOff !== undefined) {
        n.offDay = fixedOff[n.name] ?? 0;
        continue;
      }
      // One revision day per AKW, never two on the same day, never day 1.
      let d = this.rng.randiRange(2, Config.DAYS_TO_WIN);
      for (let i = 0; i < 10 && offDays.includes(d); i++) d = this.rng.randiRange(2, Config.DAYS_TO_WIN);
      // Henrik, 2026-12-17 (luck): never on the Dunkelflaute day. It moves to
      // the next free day without a new draw, so the rest of the game (towns,
      // cards, weather) stays the same. Only France has AKWs.
      if (d === Config.LULL_DAY) d = Sim._freeOffDay(d, offDays);
      n.offDay = d;
      offDays.push(d);
    }
    const text = Rules.startEvent(this);
    if (text !== "") this.events.push({ text, pos: null });
    if (!this.classicRules) {
      // One gas plant to start with (play-test 4); more from the evening card.
      if (this.mode === Mode.TOKENS) this.inventory.gas = get(this.inventory, "gas") + Config.START_GAS;
      // Henrik, 2026-12-17: keeping all coal through the week must cost
      // something; a tighter CO₂ budget per country (types.ts co2NewRules).
      this.co2Budget *= c?.balance?.co2NewRules ?? 1.0;
      // The difficulty for a smart player, per country (types.ts newRulesInventory).
      for (const [key, more] of Object.entries(c?.balance?.newRulesInventory ?? {})) {
        if (this.mode === Mode.TOKENS) this.inventory[key] = Math.max(0, get(this.inventory, key) + (more ?? 0));
      }
      // Roadmap r3: one Elektrolyseur to start with, in every country.
      if (this.mode === Mode.TOKENS) this.inventory.electrolyser = get(this.inventory, "electrolyser") + Config.H2_START;
      // Play-test 4: the middle line. Two to start with, in place of two small
      // ones, so the start does not get easier on top of it.
      if (this.mode === Mode.TOKENS) {
        this.inventory.line_medium = get(this.inventory, "line_medium") + Config.MEDIUM_START;
        this.inventory.line_small = Math.max(0, get(this.inventory, "line_small") - Config.MEDIUM_START);
      }
      // The Strompreis slows the start down; the pieces come day by day instead.
      if (this.mode === Mode.TOKENS) {
        for (const key in Config.START_LESS) this.inventory[key] = Math.max(0, get(this.inventory, key) - Config.START_LESS[key]);
      }
      // Kampagne (roadmap r8): stars from earlier games bring a few extra tokens.
      const bonus = this.mode === Mode.TOKENS ? startBonus(this.campaignStars) : {};
      for (const [key, more] of Object.entries(bonus)) this.inventory[key] = get(this.inventory, key) + more;
      const bonusText = startBonusText(bonus);
      if (bonusText !== "") {
        this.events.push({
          text: L(
            `Kampagne: Deine ${this.campaignStars} Sterne bringen ${bonusText} zum Start.`,
            `Campaign: your ${this.campaignStars} stars give you ${bonusText} to start.`,
          ),
          pos: null,
        });
      }
      this.lullFrom = (Config.LULL_DAY - 1) * 24.0 + Config.LULL_FROM_HOUR;
      this.dipsFrom = Config.WIND_DIPS.map((d) => (d.day - 1) * 24.0 + d.from);
      const dipDays = Config.WIND_DIPS.map((d) => d.day).join(L(" und ", " and "));
      this.events.push({
        text: L(
          `Wetterbericht: Ab Tag ${Config.LULL_DAY}, ${Config.LULL_FROM_HOUR} Uhr kommt eine Dunkelflaute, ${Config.LULL_HOURS} Stunden wenig Wind und Sonne, und Wohngebiete brauchen ${this.lullColdPct()} % mehr Strom. Dazu kurze Windflauten an Tag ${dipDays}. Speicher und Reserven einplanen!`,
          `Weather report: from day ${Config.LULL_DAY}, ${Config.LULL_FROM_HOUR}:00 a dark lull arrives, ${Config.LULL_HOURS} hours of little wind or sun, and residential areas need ${this.lullColdPct()} % more power. Short wind dips on day ${dipDays} too. Plan storage and reserves!`,
        ),
        pos: null,
      });
      // Play-test 5: the old plants keep a base load (rules.ts coalBase).
      if (this.oldCoalLeft() > 0) {
        const share = Rules.coalBaseText();
        this.events.push({
          text: L(
            `Jedes alte Kohlekraftwerk liefert zuerst ${share} seiner Leistung, erst danach kommen Wind und Sonne zum Zug. Das endet erst, wenn du es abschaltest.`,
            `Every old coal plant supplies ${share} of its power first; only then do wind and sun get their turn. That only ends when you shut it down.`,
          ),
          pos: null,
        });
      }
    }
  }

  /** GWh a border point takes abroad per day (country balance). */
  exportDayGwh(): number {
    return (countryById(this.country)?.balance?.exportDayGwh ?? Config.EXPORT_DAY_GWH) * this._borderShare();
  }

  /** GWh one border point brings today. */
  importDayGwh(): number {
    const more = this.classicRules ? 0.0 : Config.IMPORT_DAY_MORE * (this.day() - 1);
    return (Config.IMPORT_DAY_GWH + more) * this._borderShare();
  }

  /** The border points of this game: the Godot rules know the old ones only. */
  activeBorders(): readonly Geo.ImportPoint[] {
    return Geo.IMPORTS.filter((b) => !b.newRules || !this.classicRules);
  }

  /** Play-test 4: a country with more border points shares the daily amount
   * of `sharedDayPoints` points among all of them. */
  _borderShare(): number {
    const shared = countryById(this.country)?.balance?.sharedDayPoints;
    return shared === undefined ? 1.0 : shared / this.activeBorders().length;
  }

  /** Tiers stay in order (the learning curve). Inside a tier the next place is
   * one from the region that came up least recently, so north, middle and
   * south take turns (play-test: early games had only northern towns). The
   * shuffle decides between equal choices, so every seed plays differently. */
  _spawnOrder(tiers: Map<number, Place[]>): Place[] {
    const lastUsed: Record<string, number> = { north: -1, middle: -1, south: -1 };
    const out: Place[] = [];
    const tierKeys = [...tiers.keys()].sort((x, y) => x - y);
    for (const t of tierKeys) {
      const group = [...tiers.get(t)!];
      this._shuffle(group);
      while (group.length > 0) {
        let best = 0;
        for (let i = 0; i < group.length; i++) {
          if (lastUsed[Geo.region(group[i])] < lastUsed[Geo.region(group[best])]) best = i;
        }
        const place = group.splice(best, 1)[0];
        lastUsed[Geo.region(place)] = out.length;
        out.push(place);
      }
    }
    return out;
  }

  /** Puts a place with a fixed day (types.ts fromDay) where the first new place
   * of that day stands. The hours do not depend on the player, so it is exact. */
  private _fixedPlaces(): void {
    for (const place of this.spawnPool.filter((p) => p.fromDay !== undefined)) {
      const rest = this.spawnPool.filter((p) => p !== place);
      const from = (place.fromDay! - 1) * 24.0;
      let t = this.nextSpawnAt;
      let i = 0;
      for (; i < rest.length && t < from; i++) t = this._spawnAfter(Math.ceil(t / Config.TICK_HOURS) * Config.TICK_HOURS, i + 1);
      rest.splice(i, 0, place);
      this.spawnPool = rest;
    }
  }

  _shuffle<T>(arr: T[]): void {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.rng.randiRange(0, i);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  }

  _newNode(kind: number, pos: Vec2, nodeName = ""): PowerNode {
    const n = new PowerNode();
    n.id = this._nextId;
    this._nextId += 1;
    n.kind = kind;
    n.pos = pos;
    n.name = nodeName;
    n.spawnedAt = this.hourTotal;
    this.nodes.set(n.id, n);
    return n;
  }

  _addPlace(place: Place): PowerNode {
    const n = this._newNode(place.kind, Geo.project(place.lon, place.lat), place.name);
    n.baseDemand = place.demand ?? 0.0;
    n.labelSide = place.label ?? "below";
    return n;
  }

  // --- Time and weather ----------------------------------------------------------

  day(): number {
    return toInt(this.hourTotal / 24.0) + 1;
  }

  hourOfDay(): number {
    return fmod(this.hourTotal, 24.0);
  }

  static sunAt(h: number): number {
    if (h <= 6.0 || h >= 18.0) return 0.0;
    const x = (PI * (h - 6.0)) / 12.0;
    // Godot calls the C library's sin (macOS libm: correctly rounded here);
    // V8's Math.sin is one bit off for 6 of the 191 tick hours of a day.
    // Those come from Godot 4.8 (sun_at(k / 16.0)), keyed by k = h * 16.
    const k = h * 16;
    if (Number.isInteger(k)) {
      const exact = SIN_TICK_FIX.get(k);
      if (exact !== undefined) return exact;
    }
    return Math.sin(x);
  }

  sun(): number {
    return Sim.sunAt(this.hourOfDay()) * (this.inLull(this.hourTotal) ? Config.LULL_SUN : 1.0);
  }

  /** Sun at any game hour (the forecast; the weather is fixed by the seed). */
  sunAtHour(h: number): number {
    return Sim.sunAt(fmod(h, 24.0)) * (this.inLull(h) ? Config.LULL_SUN : 1.0);
  }

  /** Game hour the Dunkelflaute starts (-1: none, the Godot rules). */
  lullFrom = -1.0;
  /** The one-time gift of game/blessing.ts was given in this game. */
  blessed = false;
  /** Game hours the small wind dips start (Config.WIND_DIPS; empty: none). */
  dipsFrom: number[] = [];
  /** New areas so far (every NEW_AREA_GIFT_EVERY-th brings a line). */
  areasSpawned = 0;

  inLull(h: number): boolean {
    return this.lullFrom >= 0.0 && h >= this.lullFrom && h < this.lullFrom + Config.LULL_HOURS;
  }

  /** Henrik, 2026-12-17 ("harder, until the smart bot wins 6 of 8"): the
   * Dunkelflaute is cold, homes need more power while it lasts. New rules
   * only; Config.LULL_COLD, per country balance.lullCold. */
  lullCold(): number {
    if (this.classicRules || !this.inLull(this.hourTotal)) return 1.0;
    return countryById(this.country)?.balance?.lullCold ?? Config.LULL_COLD;
  }

  /** How much more homes need in the Dunkelflaute, in percent (35). */
  lullColdPct(): number {
    return roundi(((countryById(this.country)?.balance?.lullCold ?? Config.LULL_COLD) - 1.0) * 100.0);
  }

  /** Demand at a game hour to come, of the areas on the map now and of those in
   * `ahead` (areasAhead) that are there by then: homes and industry in GW (the forecast, Sven 2026-12-18). Includes the cold of the
   * Dunkelflaute; what rooftops give is taken off, as in _updatePowerValues. */
  demandAtHour(h: number, ahead: readonly Upcoming[] = []): { homes: number; industry: number } {
    const g = 1.0 + (Config.DEMAND_GROWTH_PER_DAY * (h - Config.START_HOUR)) / 24.0;
    const hour = fmod(h, 24.0);
    const then = { country: this.country, classicRules: this.classicRules, ruleDays: this.ruleDays, day: () => toInt(h / 24.0) + 1 };
    const cold = !this.classicRules && this.inLull(h) ? 1.0 + this.lullColdPct() / 100.0 : 1.0;
    const rule = Rules.demandFactor(then, K.HOUSING, hour);
    const out = { homes: 0.0, industry: 0.0 };
    for (const n of this.nodes.values()) {
      if (n.kind === K.INDUSTRY) out.industry += n.baseDemand * g * this.industryCurve(hour);
      else if (n.kind === K.HOUSING) {
        out.homes += maxf(0.0, n.baseDemand * g * this.homeCurve(hour) * rule * cold - n.rooftopPv * this.sunAtHour(h) * this.solarMult);
      }
    }
    for (const a of ahead) {
      if (this.hourTotal + a.hours > h) continue;
      if (a.kind === K.INDUSTRY) out.industry += a.demand * g * this.industryCurve(hour);
      else out.homes += a.demand * g * this.homeCurve(hour) * rule * cold;
    }
    return out;
  }

  /** Index of the small wind dip at hour h, or -1. */
  dipAt(h: number): number {
    return this.dipsFrom.findIndex((from, i) => h >= from && h < from + Config.WIND_DIPS[i].hours);
  }

  /** "Dunkelflaute noch 12 h", "Dunkelflaute in 5 h" (a day ahead), or "". */
  lullText(): string {
    if (this.lullFrom < 0.0) return "";
    const h = this.hourTotal;
    if (this.inLull(h)) return L(`Dunkelflaute noch ${ceili(this.lullFrom + Config.LULL_HOURS - h)} h`, `Dark lull: ${ceili(this.lullFrom + Config.LULL_HOURS - h)} h left`);
    if (h < this.lullFrom && this.lullFrom - h <= 24.0) return L(`Dunkelflaute in ${ceili(this.lullFrom - h)} h`, `Dark lull in ${ceili(this.lullFrom - h)} h`);
    return "";
  }

  /** 0 at noon, 1 deep in the night. For the night tint. */
  darkness(): number {
    const h = this.hourOfDay();
    return clampf(1.0 - Sim.sunAt(h) * 3.0 - (h > 5.0 && h < 19.0 ? 0.4 : 0.0), 0.0, 1.0);
  }

  wind(): number {
    return this.windAt(this.hourTotal);
  }

  /** Wind at any game hour; the weather is fixed by the seed, so this is also
   * the forecast. */
  windAt(h: number): number {
    const v = this.noise.getNoise1d(h);
    const w = clampf(0.5 + v * Config.WIND_SWING, Config.WIND_MIN, Config.WIND_MAX);
    if (this.inLull(h)) {
      if (this.classicRules) return w * Config.LULL_WIND;
      // Even lull (Config.LULL_WIND_EVEN): the same hardship in every game.
      const wobble = ((w - Config.WIND_MIN) / (Config.WIND_MAX - Config.WIND_MIN)) * 2.0 - 1.0;
      return Config.LULL_WIND_EVEN + wobble * Config.LULL_WIND_WOBBLE;
    }
    return this.dipAt(h) >= 0 ? w * Config.WIND_DIP : w;
  }

  static curveAt(curve: readonly number[], h: number): number {
    const i = intMod(toInt(Math.floor(h)), 24);
    const j = intMod(i + 1, 24);
    return lerpf(curve[i], curve[j], h - Math.floor(h));
  }

  static housingCurve(h: number): number {
    return Sim.curveAt(Config.HOUSING_CURVE, h);
  }

  /** Homes' demand at this hour of the day, as a factor on their base. */
  homeCurve(h: number): number {
    return this.classicRules ? Sim.housingCurve(h) : Sim.curveAt(Config.HOUSING_CURVE_NEW, h);
  }

  /** Industry's demand at this hour of the day (always 1 under classic rules). */
  industryCurve(h: number): number {
    return this.classicRules ? 1.0 : Sim.curveAt(Config.INDUSTRY_CURVE_NEW, h);
  }

  growth(): number {
    return 1.0 + (Config.DEMAND_GROWTH_PER_DAY * (this.hourTotal - Config.START_HOUR)) / 24.0;
  }

  // --- Simulation ----------------------------------------------------------------

  advance(dtHours: number): void {
    if (this.state !== "running") return;
    this._tickAcc += dtHours;
    while (this._tickAcc >= Config.TICK_HOURS && this.state === "running") {
      this._tickAcc -= Config.TICK_HOURS;
      this._step(Config.TICK_HOURS);
    }
  }

  _step(dt: number): void {
    const dayBefore = this.day();
    const lullBefore = this.inLull(this.hourTotal);
    this.hourTotal += dt;
    const lullNow = this.inLull(this.hourTotal);
    if (lullNow && !lullBefore) this.events.push({ text: L(`Dunkelflaute: ${Config.LULL_HOURS} Stunden wenig Wind und Sonne`, `Dark lull: ${Config.LULL_HOURS} hours of little wind or sun`), pos: null });
    const dipNow = this.dipAt(this.hourTotal);
    if (dipNow >= 0 && this.dipAt(this.hourTotal - dt) !== dipNow) {
      const hrs = Config.WIND_DIPS[dipNow].hours;
      this.events.push({ text: L(`Windflaute: ${hrs} Stunden wenig Wind`, `Wind dip: ${hrs} hours of little wind`), pos: null });
    }
    // Play-test 6: a warning at midnight came when storage could no longer be
    // filled; the first one comes at noon the day before.
    const warnAt = this.lullFrom - Config.LULL_WARN_HOURS;
    if (this.lullFrom >= 0.0 && this.hourTotal - dt < warnAt && this.hourTotal >= warnAt) {
      this.events.push({
        text: L(
          `Morgen ab ${Config.LULL_FROM_HOUR} Uhr Dunkelflaute, Wohngebiete brauchen ${this.lullColdPct()} % mehr: Speicher heute Nachmittag voll machen, Reserven bereithalten`,
          `Dark lull tomorrow from ${Config.LULL_FROM_HOUR}:00, residential areas need ${this.lullColdPct()} % more: fill your storage this afternoon, keep reserves ready`,
        ),
        pos: null,
      });
    }
    if (!lullNow && lullBefore) this.events.push({ text: L("Die Dunkelflaute ist vorbei: Wind und Sonne kommen zurück", "The dark lull is over: wind and sun are back"), pos: null });
    Incidents.incidentTick(this); // Roadmap r1 (new rules only)
    if (!this.classicRules) this.priceUp = maxf(0.0, this.priceUp - this.priceFall() * dt);
    this.solve(dt);
    if (this.state !== "running") return;
    if (this.hourTotal >= this.nextSpawnAt && this.spawnPool.length > 0) this._spawnNext();
    const soon = this.upcoming();
    if (soon !== null && soon.name !== this._announced) {
      this._announced = soon.name;
      this.events.push({
        text: L(`Bald: ${soon.name} (${Config.KIND_NAMES[soon.kind]}) in ${ceili(soon.hours)} h`, `Soon: ${placeName(soon.name)} (${Config.KIND_NAMES_EN[soon.kind]}) in ${ceili(soon.hours)} h`),
        pos: soon.pos,
      });
    }
    if (this.day() > dayBefore) this._endOfDay(dayBefore);
  }

  _updatePowerValues(): void {
    const h = this.hourOfDay();
    const s = this.sun();
    const w = this.wind();
    const g = this.growth();
    for (const n of this.nodes.values()) {
      n.demand = 0.0;
      n.available = 0.0;
      switch (n.kind) {
        case K.INDUSTRY:
          n.demand = n.baseDemand * g * this.industryCurve(h);
          break;
        case K.HOUSING: {
          const net = n.baseDemand * g * this.homeCurve(h) * Rules.demandFactor(this, K.HOUSING, h) * this.lullCold() - n.rooftopPv * s * this.solarMult;
          n.demand = maxf(0.0, net);
          n.available = maxf(0.0, -net);
          break;
        }
        case K.COAL:
          n.available = n.rated > 0.0 ? n.rated : Config.RATED[K.COAL];
          break;
        case K.WIND:
          n.available = Config.RATED[K.WIND] * n.siteFactor * w * this.windMult;
          break;
        case K.SOLAR:
          n.available = Config.RATED[K.SOLAR] * n.siteFactor * s * this.solarMult;
          break;
        case K.BATTERY:
          n.available = minf(Config.RATED[K.BATTERY], n.stored / Config.TICK_HOURS);
          break;
        case K.IMPORT:
          n.available = minf(Config.RATED[K.IMPORT], n.stored / Config.TICK_HOURS);
          break;
        case K.NUCLEAR:
          n.available = Rules.nuclearWindow(this, n)[1];
          break;
        case K.GAS:
          n.available = Config.RATED[K.GAS];
          break;
      }
      if (this.incidents.length > 0) Incidents.applyNode(this, n); // Roadmap r1: outage, spike
      Blackout.applyShed(this, n); // Lastabwurf (new rules): a shed industry takes nothing
    }
  }

  /** The border points of Geo.IMPORTS that are not on the map yet (new game,
   * or a save from before imports existed). */
  addMissingImports(): void {
    for (const imp of this.activeBorders()) {
      if ([...this.nodes.values()].some((n) => n.kind === K.IMPORT && n.name === imp.name)) continue;
      const m = this._newNode(K.IMPORT, Geo.project(imp.lon, imp.lat), imp.name);
      m.labelSide = imp.label ?? "below";
      m.stored = this.importDayGwh(); // what is left of today's import
      m.exportLeft = this.exportDayGwh();
    }
  }

  /** Distributes power for the current hour. With dt > 0 it also books energy,
   * CO2 and the pressure rings; with dt = 0 it only refreshes the flows
   * (after a build action). */
  solve(dt: number): void {
    this.revision += 1; // the map redraws its grid only when this changes
    this._updatePowerValues();
    for (const line of this.lines.values()) line.resetFlow();
    if (this.incidents.length > 0) Incidents.applyStorms(this); // Roadmap r1: storm lines carry 0 GW
    FlowSolver.resetDelivered(this.nodes);

    const green = new Map<number, number>();
    const storage = new Map<number, number>();
    const coal = new Map<number, number>();
    const gas = new Map<number, number>();
    const imports = new Map<number, number>();
    const gasOn = new Map<number, number>();
    const h2Room = new Map<number, number>();
    const need = new Map<number, number>();
    const room = new Map<number, number>();
    // AKWs (France): the must-run part runs before wind and sun, the rest after
    // the storage (rules.ts nuclearWindow).
    const must = new Map<number, number>();
    const flex = new Map<number, number>();
    // Old coal: the base load runs before wind and sun (rules.ts coalBase).
    const coalBase = new Map<number, number>();
    for (const n of this.nodes.values()) {
      switch (n.kind) {
        case K.NUCLEAR: {
          const [lo, hi] = Rules.nuclearWindow(this, n);
          if (lo > 0.0) must.set(n.id, lo);
          if (hi > lo) flex.set(n.id, hi - lo);
          break;
        }
        case K.WIND:
        case K.SOLAR:
        case K.HOUSING:
          if (n.available > 0.0) green.set(n.id, n.available);
          break;
        case K.BATTERY:
          storage.set(n.id, n.available);
          room.set(n.id, minf(Config.RATED[K.BATTERY], (Rules.batteryCapacity(n) - n.stored) / Config.TICK_HOURS));
          break;
        case K.COAL: {
          const base = Rules.coalBase(this, n);
          if (base > 0.0) coalBase.set(n.id, base);
          coal.set(n.id, n.available - base);
          break;
        }
        case K.GAS:
          if (n.gasOn && !this.classicRules) gasOn.set(n.id, n.available);
          else gas.set(n.id, n.available);
          break;
        case K.IMPORT:
          if (n.available > 0.0) imports.set(n.id, n.available);
          break;
        case K.ELECTROLYSER:
          if (!this.classicRules) h2Room.set(n.id, Config.RATED[K.ELECTROLYSER]);
          break;
      }
      if (n.isConsumer() && n.demand > 0.0) need.set(n.id, n.demand);
    }

    // Merit order: renewables first, then storage, then imports, then coal.
    // Leftover renewables charge the storage; the rest is curtailed.
    const roomBefore = new Map(room);
    const storageBefore = new Map(storage);
    const mustBefore = new Map(must);
    const flexBefore = new Map(flex);
    this.nowNuclear = must.size > 0 ? FlowSolver.push(this.nodes, this.lines, must, need, Source.COAL) : 0.0;
    // Base load nobody can take (no line, demand met) is simply not burned.
    const coalBaseBefore = new Map(coalBase);
    const baseCoal = coalBase.size > 0 ? FlowSolver.push(this.nodes, this.lines, coalBase, need, Source.COAL) : 0.0;
    this.nowGreen = FlowSolver.push(this.nodes, this.lines, green, need, Source.GREEN);
    // Imported power is green (wind and water); it never charges the storage.
    const importsBefore = new Map(imports);
    // Sven, 2026-12-17: import before the storage, and gas plants switched on
    // before it too, so the storage is spared for the evening (new rules).
    // Classic games keep the Godot order (golden traces).
    if (!this.classicRules) this.nowImport = FlowSolver.push(this.nodes, this.lines, imports, need, Source.GREEN);
    const gasOnBefore = new Map(gasOn);
    this.nowGas = gasOn.size > 0 ? FlowSolver.push(this.nodes, this.lines, gasOn, need, Source.COAL) : 0.0;
    this.nowStorage = FlowSolver.push(this.nodes, this.lines, storage, need, Source.STORAGE);
    if (flex.size > 0) this.nowNuclear += FlowSolver.push(this.nodes, this.lines, flex, need, Source.COAL);
    if (this.classicRules) this.nowImport = FlowSolver.push(this.nodes, this.lines, imports, need, Source.GREEN);
    // Gas before coal: it burns less CO₂ (play-test 4). Fossil, so it flows as coal does.
    this.nowGas += gas.size > 0 ? FlowSolver.push(this.nodes, this.lines, gas, need, Source.COAL) : 0.0;
    this.nowCoal = baseCoal + FlowSolver.push(this.nodes, this.lines, coal, need, Source.COAL);
    FlowSolver.push(this.nodes, this.lines, green, room, Source.GREEN);
    // Must-run AKW power nobody needs charges the storage too (it cannot stop).
    if (must.size > 0) FlowSolver.push(this.nodes, this.lines, must, room, Source.COAL);
    // Export: what is still left goes abroad instead of being curtailed. Not to
    // a border point that imports right now (power would go out and in at once),
    // and not with the Godot rules (golden traces).
    const exportRoom = new Map<number, number>();
    if (!this.classicRules) {
      for (const n of this.nodes.values()) {
        if (n.kind !== K.IMPORT || n.exportLeft <= 0.0) continue;
        if (importsBefore.get(n.id) !== undefined && importsBefore.get(n.id)! - imports.get(n.id)! > 0.0001) continue;
        exportRoom.set(n.id, minf(Config.RATED[K.IMPORT], n.exportLeft / Config.TICK_HOURS));
      }
    }
    const exportBefore = new Map(exportRoom);
    this.nowExport = exportRoom.size > 0 ? FlowSolver.push(this.nodes, this.lines, green, exportRoom, Source.GREEN) : 0.0;
    if (exportRoom.size > 0 && must.size > 0) this.nowExport += FlowSolver.push(this.nodes, this.lines, must, exportRoom, Source.COAL);
    // Roadmap r3: green power that would still be curtailed makes hydrogen,
    // at most RATED per Elektrolyseur and only while the store has room. The
    // room is shared in proportion, so the store never goes over its cap.
    const h2Before = new Map<number, number>();
    const h2Cap = Rules.h2Cap(this);
    if (h2Room.size > 0) {
      const fits = maxf(0.0, (h2Cap - this.h2Stored) / (Config.H2_EFFICIENCY * Config.TICK_HOURS));
      const want = Config.RATED[K.ELECTROLYSER] * h2Room.size;
      const share = want > fits ? fits / want : 1.0;
      for (const id of h2Room.keys()) {
        h2Room.set(id, Config.RATED[K.ELECTROLYSER] * share);
        h2Before.set(id, h2Room.get(id)!);
      }
    }
    this.nowH2In = h2Room.size > 0 && h2Cap - this.h2Stored > 0.0001 ? FlowSolver.push(this.nodes, this.lines, green, h2Room, Source.GREEN) : 0.0;

    this.nowDemand = 0.0;
    this.nowUnserved = 0.0;
    this.nowCurtailed = 0.0;
    this.nowCoalReserve = 0.0;
    this.nowGasReserve = 0.0;
    for (const n of this.nodes.values()) {
      n.delivered = 0.0;
      n.produced = 0.0;
      n.curtailed = 0.0;
      n.batteryFlow = 0.0;
      n.exported = exportBefore.has(n.id) ? exportBefore.get(n.id)! - exportRoom.get(n.id)! : 0.0;
      n.h2In = h2Before.has(n.id) ? h2Before.get(n.id)! - h2Room.get(n.id)! : 0.0;
      if (n.isConsumer()) {
        n.delivered = n.demand - (need.get(n.id) ?? 0.0);
        // A new area in its grace hour counts only with what it gets (the
        // score's "delivered" stays true, nothing is counted short).
        const grace = this.inGrace(n);
        this.nowDemand += grace ? n.delivered : n.demand;
        if (!grace) this.nowUnserved += need.get(n.id) ?? 0.0;
      }
      if (green.has(n.id)) {
        n.curtailed = green.get(n.id)!;
        n.produced = n.available - n.curtailed;
        this.nowCurtailed += n.curtailed;
      } else if (coal.has(n.id)) {
        const base = coalBaseBefore.get(n.id) ?? 0.0;
        n.produced = n.available - base - coal.get(n.id)! + (base - (coalBase.get(n.id) ?? 0.0));
        this.nowCoalReserve += coal.get(n.id)!;
      } else if (gasOnBefore.has(n.id)) {
        n.produced = n.available - gasOn.get(n.id)!;
        this.nowCoalReserve += gasOn.get(n.id)!;
        this.nowGasReserve += gasOn.get(n.id)!;
      } else if (gas.has(n.id)) {
        n.produced = n.available - gas.get(n.id)!;
        this.nowCoalReserve += gas.get(n.id)!;
        this.nowGasReserve += gas.get(n.id)!;
      } else if (n.kind === K.NUCLEAR) {
        n.curtailed = must.get(n.id) ?? 0.0; // must-run power that found no taker
        n.produced = (mustBefore.get(n.id) ?? 0.0) - n.curtailed + (flexBefore.get(n.id) ?? 0.0) - (flex.get(n.id) ?? 0.0);
      } else if (importsBefore.has(n.id)) {
        n.produced = importsBefore.get(n.id)! - imports.get(n.id)!;
      } else if (n.kind === K.BATTERY) {
        const charged = roomBefore.get(n.id)! - room.get(n.id)!;
        const discharged = storageBefore.get(n.id)! - storage.get(n.id)!;
        n.batteryFlow = charged - discharged;
      }
    }

    // Gas plants burn hydrogen first while the store has some (roadmap r3).
    this.nowH2Out = this.classicRules ? 0.0 : minf(this.nowGas, this.h2Stored / Config.TICK_HOURS);

    if (dt > 0.0) this._book(dt);
  }

  _book(dt: number): void {
    for (const n of this.nodes.values()) {
      if (n.kind === K.BATTERY) {
        n.stored = clampf(n.stored + n.batteryFlow * dt, 0.0, Rules.batteryCapacity(n));
        if (!this.classicRules) n.stored *= 1.0 - Config.BATTERY_LOSS_PER_HOUR * dt;
      } else if (n.kind === K.IMPORT) {
        n.stored = maxf(0.0, n.stored - n.produced * dt);
        n.exportLeft = maxf(0.0, n.exportLeft - n.exported * dt);
      } else if (n.kind === K.NUCLEAR) {
        // Where it ran, wasted must-run power included: it ramps from there.
        n.level = clampf((n.produced + n.curtailed) / Rules.nuclearRated(n), 0.0, 1.0);
      }
    }
    // Roadmap r3: hydrogen burned in gas plants is green and CO₂-free; the
    // surplus taken in fills the store (never above its cap).
    const h2Out = minf(this.nowH2Out * dt, this.h2Stored);
    this.h2Stored = clampf(this.h2Stored - h2Out + this.nowH2In * Config.H2_EFFICIENCY * dt, 0.0, Rules.h2Cap(this));
    this.totalH2In += this.nowH2In * dt;
    this.totalH2Out += h2Out;
    const delivered = this.nowDemand - this.nowUnserved;
    this.totalDelivered += delivered * dt;
    this.totalGreen += (this.nowGreen + this.nowStorage + this.nowImport) * dt + h2Out;
    this.dayDelivered += delivered * dt;
    this.dayGreen += (this.nowGreen + this.nowStorage + this.nowImport) * dt + h2Out;
    this.totalCoal += this.nowCoal * dt;
    this.totalUnserved += this.nowUnserved * dt;
    this.totalCurtailed += this.nowCurtailed * dt;
    for (const n of this.nodes.values()) if (n.kind === K.WIND || n.kind === K.SOLAR || n.kind === K.HOUSING) this.totalGreenMade += n.available * dt;
    this.totalExport += this.nowExport * dt;
    this.totalGas += this.nowGas * dt;
    const co2 = this.nowCoal * dt + (this.nowGas * dt - h2Out) * Config.GAS_CO2_PER_GWH;
    this.totalShed += Blackout.shedNow(this) * dt;
    this.co2Used += co2;
    this.dayCo2 += co2;
    for (const n of this.nodes.values()) {
      if (n.kind !== K.COAL) continue;
      n.dayProduced += n.produced * dt;
      if (n.produced > n.dayPeak) n.dayPeak = n.produced;
    }
    // The hour this step ran in: hourTotal has already moved on, and the step
    // across midnight belongs to the day that just ended.
    const slot = intMod(toInt(Math.floor(fmod(this.hourTotal - dt * 0.5, 24.0))), 24);
    const log = this.dayLog;
    log.demand[slot] += this.nowDemand * dt;
    log.green[slot] += this.nowGreen * dt;
    log.storage[slot] += this.nowStorage * dt;
    log.import[slot] += this.nowImport * dt;
    log.nuclear[slot] += this.nowNuclear * dt;
    // The review shows hydrogen as its own layer (green), the gas row is fossil
    // only. Classic rules burn no hydrogen: h2Out is 0, the row as before.
    log.gas[slot] += this.nowGas * dt - h2Out;
    if (h2Out > 0.0) {
      if (log.h2 === undefined) log.h2 = new Array<number>(24).fill(0.0); // a save from before r3
      log.h2[slot] += h2Out;
    }
    log.coal[slot] += this.nowCoal * dt;
    log.unserved[slot] += this.nowUnserved * dt;
    log.curtailed[slot] += this.nowCurtailed * dt;
    log.export[slot] += this.nowExport * dt;

    for (const n of this.nodes.values()) {
      if (!n.isConsumer()) continue;
      const ratio = n.servedRatio();
      if (ratio < Config.SERVED_RATIO && !this.inGrace(n)) {
        n.pressure += ((1.0 - ratio) * dt) / Config.FAIL_HOURS;
      } else {
        n.pressure -= dt / Config.RECOVER_HOURS;
      }
      n.pressure = clampf(n.pressure, 0.0, 1.0);
      Blackout.stageTick(this, n); // yellow / red stage and the red toast (new rules)
      if (n.pressure >= 1.0) {
        this._lose(L(`Blackout in ${n.name}! Das Gebiet war zu lange unterversorgt.`, `Blackout in ${placeName(n.name)}! The area went short of power for too long.`));
        return;
      }
    }
    if (this.co2Used > this.co2Budget) this._lose(L("Das CO₂-Budget ist aufgebraucht. Zu viel Kohlestrom.", "The CO₂ budget is used up. Too much coal power."));
  }

  /** A new area in its first game hour (play-test 4): not counted short yet. */
  inGrace(n: PowerNode): boolean {
    return n.graceUntil > this.hourTotal;
  }

  /** Sven, 2026-12-17: switch a gas plant on (runs before the storage) or
   * back to standby (only when the storage is empty). New rules only. */
  toggleGas(id: number): ActionResult {
    const n = this.nodes.get(id);
    if (this.classicRules || n === undefined || n.kind !== K.GAS) return { ok: false, reason: L("Nur Gaskraftwerke", "Gas plants only") };
    n.gasOn = !n.gasOn;
    this.onAction?.(n.gasOn ? "gas_on" : "gas_standby");
    this.solve(0.0);
    return {
      ok: true,
      reason: "",
      label: n.gasOn
        ? L(`${n.name} läuft: vor dem Speicher`, `${placeName(n.name)} is on: runs before the storage`)
        : L(`${n.name} in Bereitschaft: erst wenn der Speicher leer ist`, `${placeName(n.name)} on standby: only when the storage is empty`),
    };
  }

  /** What the button for all gas plants does, seen from plant `id`: everything
   * to standby as soon as another plant is on, else everything on. Null with
   * fewer than two plants. */
  allGasTarget(id: number): { on: boolean; count: number } | null {
    const all = [...this.nodes.values()].filter((n) => n.kind === K.GAS);
    if (this.classicRules || all.length < 2) return null;
    return { on: !all.some((n) => n.gasOn && n.id !== id), count: all.length };
  }

  /** All gas plants on or to standby at once (Henrik, 2026-12-18). */
  setAllGas(on: boolean): ActionResult {
    const change = [...this.nodes.values()].filter((n) => n.kind === K.GAS && n.gasOn !== on);
    if (this.classicRules || change.length === 0) return { ok: false, reason: L("Nichts zu schalten", "Nothing to switch") };
    for (const n of change) n.gasOn = on;
    this.onAction?.(on ? "gas_on" : "gas_standby");
    this.solve(0.0);
    return {
      ok: true,
      reason: "",
      label: on
        ? L("Alle Gaskraftwerke laufen: vor dem Speicher", "All gas plants are on: they run before the storage")
        : L("Alle Gaskraftwerke in Bereitschaft: erst wenn der Speicher leer ist", "All gas plants on standby: only when the storage is empty"),
    };
  }

  /** Lastabwurf on an industry (new rules, blackout.ts). */
  shedLoad(id: number): Blackout.ShedResult {
    const r = Blackout.shedLoad(this, id);
    if (r.ok) this.onAction?.("shed");
    return r;
  }

  _lose(reason: string): void {
    this.state = "lost";
    this.endReason = reason;
  }

  _spawnNext(): void {
    const place = this.spawnPool[0];
    const pos = this.spawnPos(place);
    this.spawnPool.shift();
    const n = this._addPlace(place);
    n.pos = pos;
    if (!this.classicRules) this._bendLinesAround(n);
    this._autoLink(n); // an Umspannwerk in reach connects the new area for free
    // Rebalance 2026-12-21: two of three lost beginner games in Germany ended with
    // a new town and not one line left to connect it. Then the town brings one.
    const stranded = Config.LINE_KEYS.every((key) => get(this.inventory, key) === 0) && ![...this.lines.values()].some((l) => l.a === n.id || l.b === n.id);
    const gift = this.classicRules || stranded || this.areasSpawned % Config.NEW_AREA_GIFT_EVERY === 0;
    this.areasSpawned += 1;
    if (gift) {
      for (const key in Config.NEW_AREA_GIFT) {
        this.inventory[key] = get(this.inventory, key) + Config.NEW_AREA_GIFT[key];
      }
    }
    if (!this.classicRules) n.graceUntil = this.hourTotal + Config.NEW_PLACE_GRACE_HOURS;
    const giftText = gift ? L(" · +1 kleine Trasse zum Anschließen", " · +1 small line to connect it") : "";
    this.events.push({
      text: L(
        `Neu: ${n.name} (${Config.KIND_NAMES[n.kind]}, ${formatFixed(n.baseDemand * this.growth(), 1)} GW)${giftText}`,
        `New: ${placeName(n.name)} (${Config.KIND_NAMES_EN[n.kind]}, ${formatFixed(n.baseDemand * this.growth(), 1)} GW)${giftText}`,
      ),
      pos: n.pos,
    });
    this.nextSpawnAt = this._spawnAfter(this.hourTotal, this.areasSpawned);
  }

  /** When the next area comes if the `count`-th came at hour t. */
  private _spawnAfter(t: number, count: number): number {
    const progress = clampf((t - Config.START_HOUR) / (24.0 * Config.DAYS_TO_WIN), 0.0, 1.0);
    const spread = this.classicRules ? 0.0 : Config.SPAWN_SPREAD[(count - 1) % Config.SPAWN_SPREAD.length];
    return this._spawnTimeAfterLull(t + Sim.spawnInterval(progress) + spread);
  }

  /** The areas that come within AREAS_AHEAD_HOURS, soonest first: the order and
   * the hours are fixed, so this is exact (the spot can still shift a little
   * when lines are built there). Classic rules: only the announced one. */
  areasAhead(): Upcoming[] {
    if (this.classicRules) {
      const soon = this.upcoming();
      return soon === null ? [] : [soon];
    }
    const out: Upcoming[] = [];
    const end = Math.min(this.hourTotal + Config.AREAS_AHEAD_HOURS, Config.DAYS_TO_WIN * 24.0);
    let t = this.nextSpawnAt;
    for (let i = 0; i < this.spawnPool.length; i++) {
      t = Math.ceil(t / Config.TICK_HOURS) * Config.TICK_HOURS; // it comes with a step
      if (t >= end) break;
      const place = this.spawnPool[i];
      out.push({ name: place.name, kind: place.kind, pos: this.spawnPos(place), demand: place.demand ?? 0.0, hours: maxf(0.0, t - this.hourTotal) });
      t = this._spawnAfter(t, this.areasSpawned + i + 1);
    }
    return out;
  }

  /** The hour of the day a new area comes, and what it needs then. */
  areaWhen(a: Upcoming): { hour: number; gw: string } {
    const at = this.hourTotal + a.hours;
    const growth = 1.0 + (Config.DEMAND_GROWTH_PER_DAY * (at - Config.START_HOUR)) / 24.0;
    return { hour: toInt(fmod(at, 24.0)), gw: formatFixed(a.demand * growth, 1) };
  }

  /** "Linz um 20 Uhr (+3,0 GW)": a new area as the evening card and the
   * morning message write it. */
  areaText(a: Upcoming): string {
    const { hour, gw } = this.areaWhen(a);
    return L(`${a.name} um ${hour} Uhr (+${gw.replace(".", ",")} GW)`, `${placeName(a.name)} at ${hour}:00 (+${gw} GW)`);
  }

  /** The next day after `d` (wrapping to day 2) that is neither the lull day
   * nor taken; `d` itself if none is free. */
  private static _freeOffDay(d: number, taken: readonly number[]): number {
    for (let k = 1; k < Config.DAYS_TO_WIN; k++) {
      const c = 2 + ((d - 2 + k) % (Config.DAYS_TO_WIN - 1));
      if (c !== Config.LULL_DAY && !taken.includes(c)) return c;
    }
    return d;
  }

  /** Henrik, 2026-12-17 (luck): no new area appears during the Dunkelflaute
   * (which one came there, near or far, was chance); one due then comes at its
   * end. Applied when the time is set, so the "Bald" warning stays right. */
  private _spawnTimeAfterLull(t: number): number {
    if (this.classicRules || !this.inLull(t)) return t;
    return this.lullFrom + Config.LULL_HOURS;
  }

  /** Where a new area appears: its real spot, or the nearest free spot within
   * SPAWN_SHIFT_MAX if a line passes there (play-test 2: towns on top of lines
   * looked connected and blocked the line). Cached until the lines change,
   * because the warning ghost asks every frame. */
  spawnPos(place: Place): Vec2 {
    const key = `${this._nextId}|${this.lines.size}|${this.nodes.size}`;
    if (this._spawnPosCache === null || this._spawnPosCache.key !== key) this._spawnPosCache = { key, pos: new Map() };
    const known = this._spawnPosCache.pos.get(place.name);
    if (known !== undefined) return known;
    const base = Geo.project(place.lon, place.lat);
    const best = this.classicRules
      ? this._freeSpot(base, 34.0, Config.SPAWN_SHIFT_MAX)
      : // With room around it if that is near; else closer to its neighbours rather
        // than far from home (Villach came up beyond the mountains, 2026-12-21).
        this._freeSpot(base, Config.SPAWN_GAP, Config.SPAWN_SHIFT_MAX) ??
        this._freeSpot(base, 34.0, Config.SPAWN_SHIFT_MAX) ??
        this._freeSpot(base, Config.SPAWN_GAP_TIGHT, Config.SPAWN_SHIFT_MAX) ??
        this._freeSpot(base, Config.SPAWN_GAP, Config.SPAWN_SHIFT_FAR) ??
        this._freeSpot(base, 34.0, Config.SPAWN_SHIFT_FAR);
    this._spawnPosCache.pos.set(place.name, best ?? base);
    return best ?? base;
  }

  /** The free spot nearest to `base`, at most `shift` px away, or null. */
  private _freeSpot(base: Vec2, gap: number, shift: number): Vec2 | null {
    // Two announced areas keep apart too: areasAhead asks for them in the order
    // they come, so the earlier one keeps its spot.
    const taken = this.classicRules ? [] : [...(this._spawnPosCache?.pos.values() ?? [])];
    // Rebalance 2026-12-21: with its own spot taken, Nice or Grenoble came up on
    // the far side of the Alps in one of six games, out of reach of every line
    // nearby. A shifted area stays on its own side of the mountains.
    const sameSide = (p: Vec2): boolean => this.classicRules || Geo.pathBlockedBy([base, p]) === "";
    const free = (p: Vec2): boolean => taken.every((o) => o.distanceTo(p) > gap) && this._spawnSpotFree(p, gap) && sameSide(p);
    if (free(base)) return base;
    for (let r = 8.0; r <= shift; r += 6.0) {
      const around = Math.max(16, Math.ceil((TAU * r) / 16.0)); // no wide gaps far out
      for (let i = 0; i < around; i++) {
        const p = base.add(Vec2.fromAngle((i * TAU) / around).mul(r));
        if (free(p)) return p;
      }
    }
    return null;
  }

  _spawnSpotFree(p: Vec2, gap = 34.0): boolean {
    if (!Geo.isLand(p) || Geo.mountainAt(p) !== "" || this.nodeAt(p, gap) !== -1) return false;
    for (const line of this.lines.values()) {
      for (let i = 0; i < line.path.length - 1; i++) {
        if (Geometry2D.getClosestPointToSegment(p, line.path[i], line.path[i + 1]).distanceTo(p) < Config.SPAWN_LINE_CLEARANCE) {
          return false;
        }
      }
    }
    return true;
  }

  /** The kind of power node `id` sends out (destinations uses the same rule). */
  static sourceOf(kind: number): number {
    if (kind === K.COAL || kind === K.NUCLEAR || kind === K.GAS) return Source.COAL;
    if (kind === K.BATTERY) return Source.STORAGE;
    return Source.GREEN;
  }

  /** Lines that carry `source` power on from `start`, following the flow
   * (downstream) or against it (upstream), as far as it goes. */
  _flowReach(start: number, source: number, downstream: boolean): Set<number> {
    const lines = new Set<number>();
    const seen = new Set<number>([start]);
    const todo = [start];
    while (todo.length > 0) {
      const v = todo.pop()!;
      for (const line of this.lines.values()) {
        if (line.a !== v && line.b !== v) continue;
        // Positive: the line carries this source away from v.
        const leaving = line.flowBySource[source] * (line.a === v ? 1.0 : -1.0);
        if (downstream ? leaving <= 0.0001 : leaving >= -0.0001) continue;
        lines.add(line.id);
        const o = line.other(v);
        if (!seen.has(o)) {
          seen.add(o);
          todo.push(o);
        }
      }
    }
    return lines;
  }

  /** Play-test 3: "show where the power comes from, not only as text". The
   * plants that feed a town right now: [[node id, GW], ...], largest first.
   * Built from destinations() of every plant, so the two directions always
   * agree (the town's list and each plant's list show the same numbers). */
  origins(id: number): [number, number][] {
    const n = this.nodes.get(id);
    if (n === undefined || !n.isConsumer()) return [];
    const out: [number, number][] = [];
    for (const m of this.nodes.values()) {
      if (!Sim._feeds(m.kind)) continue;
      for (const d of this.destinations(m.id)) {
        if (d[0] === id) out.push([m.id, d[1]]);
      }
    }
    sortCustom(out, (x, y) => x[1] > y[1] || (x[1] === y[1] && x[0] < y[0]));
    return out;
  }

  static _feeds(kind: number): boolean {
    return kind === K.WIND || kind === K.SOLAR || kind === K.COAL || kind === K.NUCLEAR || kind === K.GAS || kind === K.IMPORT || kind === K.BATTERY;
  }

  /** What the map lights up for a picked node: the partners (plants of a
   * town, towns and Speicher of a plant) and the lines in between. */
  flowLinks(id: number): { nodes: [number, number][]; lines: Set<number> } {
    const n = this.nodes.get(id);
    const lines = new Set<number>();
    if (n === undefined) return { nodes: [], lines };
    if (n.isConsumer()) {
      const nodes = this.origins(id);
      for (const [src] of nodes) {
        const source = Sim.sourceOf(this.nodes.get(src)!.kind);
        const up = this._flowReach(id, source, false);
        for (const l of this._flowReach(src, source, true)) if (up.has(l)) lines.add(l);
      }
      return { nodes, lines };
    }
    if (!Sim._feeds(n.kind)) return { nodes: [], lines };
    const nodes = this.destinations(id);
    const source = Sim.sourceOf(n.kind);
    const down = this._flowReach(id, source, true);
    for (const [dst] of nodes) {
      for (const l of this._flowReach(dst, source, false)) if (down.has(l)) lines.add(l);
    }
    return { nodes, lines };
  }

  /** Play-test 2: "the plants should see where their power goes, not only the
   * towns where it comes from" ("liefert 5,6 nach Rhein-Ruhr"). The solver
   * only stores flows per line and per source, so the plant's output is
   * followed downstream and split at every node in proportion to what leaves
   * it there (used locally, stored, or sent on along each line): proportional
   * sharing, the usual way to trace power through a grid.
   * Returns [[node id, GW], ...], largest first; storage that charges counts. */
  destinations(id: number): [number, number][] {
    if (!this.nodes.has(id)) return [];
    const src = this.nodes.get(id)!;
    let source: number = Source.GREEN;
    let amount = src.produced;
    if (src.kind === K.COAL || src.kind === K.NUCLEAR || src.kind === K.GAS) {
      source = Source.COAL;
    } else if (src.kind === K.IMPORT) {
      // green, amount = produced
    } else if (src.kind === K.BATTERY) {
      source = Source.STORAGE;
      amount = maxf(0.0, -src.batteryFlow);
    } else if (!Sim._isPark(src.kind)) {
      return [];
    }
    const got = new Map<number, number>();
    const todo: [number, number, number][] = [[id, amount, 0]];
    while (todo.length > 0) {
      const item = todo.pop()!;
      const v = this.nodes.get(item[0])!;
      const a = item[1];
      if (a < 0.005 || item[2] > 40) continue;
      let local = 0.0;
      if (item[0] !== id) {
        if (v.isConsumer()) {
          local = v.deliveredBy[source];
        } else if (v.kind === K.BATTERY && source === Source.GREEN) {
          local = maxf(0.0, v.batteryFlow);
        } else if (v.kind === K.IMPORT && source === Source.GREEN) {
          local = v.exported;
        } else if (v.kind === K.ELECTROLYSER && source === Source.GREEN) {
          local = v.h2In;
        }
      }
      const outs: [number, number][] = [];
      let total = local;
      for (const line of this.lines.values()) {
        if (line.a !== v.id && line.b !== v.id) continue;
        const leaving = line.flowBySource[source] * (line.a === v.id ? 1.0 : -1.0);
        if (leaving > 0.0001) {
          outs.push([line.other(v.id), leaving]);
          total += leaving;
        }
      }
      if (total <= 0.0001) continue;
      if (local > 0.0) got.set(v.id, (got.get(v.id) ?? 0.0) + (a * local) / total);
      for (const o of outs) todo.push([o[0], (a * o[1]) / total, item[2] + 1]);
    }
    const out: [number, number][] = [];
    for (const [k, g] of got) {
      if (g >= 0.05) out.push([k, g]);
    }
    // sort_custom is not stable: Godot's own introsort, so ties end up in the same order.
    sortCustom(out, (x, y) => x[1] > y[1]);
    return out;
  }

  /** Play-test 2: the top bar should split Ökostrom into wind and sun. The
   * solver mixes all green power, so the delivered green is split by what the
   * parks fed in right now: [wind GW, solar GW], adding up to now_green. */
  greenSplit(): [number, number, number] {
    let wind = 0.0;
    let solar = 0.0;
    for (const n of this.nodes.values()) {
      if (n.kind === K.WIND) wind += n.produced;
      else if (n.kind === K.SOLAR) solar += n.produced;
    }
    if (wind + solar <= 0.0001) return [this.nowGreen, 0.0, this.nowImport];
    return [(this.nowGreen * wind) / (wind + solar), (this.nowGreen * solar) / (wind + solar), this.nowImport];
  }

  /** Hours until the next area, growing over the week (progress 0..1). */
  static spawnInterval(progress: number): number {
    return lerpf(Config.SPAWN_INTERVAL_START, Config.SPAWN_INTERVAL_END, clampf(progress, 0.0, 1.0));
  }

  /** The next area if it is announced already: {name, kind, pos, demand, hours}, else null. */
  upcoming(): Upcoming | null {
    if (this.spawnPool.length === 0) return null;
    const hours = this.nextSpawnAt - this.hourTotal;
    if (hours > Config.SPAWN_WARNING_HOURS) return null;
    const place = this.spawnPool[0];
    return { name: place.name, kind: place.kind, pos: this.spawnPos(place), demand: place.demand ?? 0.0, hours: maxf(0.0, hours) };
  }

  _endOfDay(finishedDay: number): void {
    // The coal gold's deadline passed (achievements.ts shows it as missed);
    // a player who started the phase-out hears it once.
    if (!this.classicRules && finishedDay === Rules.coalGoldDay(this) && this.phaseOutDone() > 0 && this.oldPlantsLeft() > 0) {
      this.events.push({
        text: this.phaseOutKind() === K.NUCLEAR
          ? L("Atomausstieg Gold verpasst: nicht alle AKW rechtzeitig abgeschaltet", "Nuclear Phase-out gold missed: not all nuclear plants were shut down in time")
          : L("Kohleausstieg Gold verpasst: nicht alle alten Kohlekraftwerke rechtzeitig abgeschaltet", "Coal Phase-out gold missed: not all old coal plants were shut down in time"),
        pos: null,
      });
    }
    // Roadmap 6: how busy each coal plant was today; the idlest old one gets a hint.
    let idle: PowerNode | null = null;
    for (const n of this.nodes.values()) {
      if (n.kind !== K.COAL) continue;
      // Play-test 5: day 1 starts at START_HOUR; over 24 h a plant at its base
      // load would read below it. New rules count the hours played.
      const hours = !this.classicRules && finishedDay === 1 ? 24.0 - Config.START_HOUR : 24.0;
      n.lastDayShare = clampf(n.dayProduced / ((n.rated > 0.0 ? n.rated : Config.RATED[K.COAL]) * hours), 0.0, 1.0);
      n.dayProduced = 0.0;
      n.lastDayPeak = n.dayPeak;
      n.dayPeak = 0.0;
      if (!n.built && n.lastDayShare < Rules.coalIdleShare(this) && (idle === null || n.lastDayShare < idle.lastDayShare)) idle = n;
    }
    if (!this.classicRules && idle !== null && finishedDay < Config.DAYS_TO_WIN) {
      const pct = roundi(idle.lastDayShare * 100);
      // Play-test 6: say how much reserve it gave at its busiest, so the
      // nudge does not hide what the grid would lose.
      const peak = (Math.round(idle.lastDayPeak * 10) / 10).toFixed(1);
      this.events.push({
        text: L(
          `${idle.name} lief heute nur zu ${pct} %, am meisten ${peak} GW. Abschalten bringt Strukturhilfe, aber diese Reserve fehlt dann.`,
          `${placeName(idle.name)} ran at only ${pct} % today, at most ${peak} GW. Shutting it down pays transition aid, but that reserve is gone then.`,
        ),
        pos: idle.pos,
      });
    }
    // Exporttag: count before the border points refill for the new day.
    let sent = 0.0;
    let limit = 0.0;
    for (const n of this.nodes.values()) {
      if (n.kind !== K.IMPORT) continue;
      limit += this.exportDayGwh();
      sent += maxf(0.0, this.exportDayGwh() - n.exportLeft);
    }
    if (!this.classicRules && limit > 0.0 && sent >= Config.EXPORT_DAY_SHARE * limit - 1e-6) {
      this.exportDays += 1;
      if (this.exportDays >= 1) this._unlock("export_1");
      if (this.exportDays >= 3) this._unlock("export_3");
      if (this.exportDays >= 5) this._unlock("export_5");
    }
    for (const n of this.nodes.values()) {
      if (n.kind === K.IMPORT) {
        n.stored = this.importDayGwh();
        n.exportLeft = this.exportDayGwh();
      }
    }
    for (const e of Rules.dayEvents(this, finishedDay, this.nodes.values())) this.events.push(e);
    if (this.lullFrom >= 0.0 && finishedDay + 1 === Config.LULL_DAY) {
      this.events.push({
        text: L(
          `Heute ab ${Config.LULL_FROM_HOUR} Uhr Dunkelflaute, Wohngebiete brauchen ${this.lullColdPct()} % mehr Strom: Reserven bereithalten`,
          `Dark lull today from ${Config.LULL_FROM_HOUR}:00, residential areas need ${this.lullColdPct()} % more power: keep reserves ready`,
        ),
        pos: null,
      });
    }
    this.ecoShare = this.dayGreenShare();
    this.ecoCo2 = this.dayCo2 / maxf(this.co2Budget / Config.DAYS_TO_WIN, 0.001);
    this.ecoTier = finishedDay >= Config.ECO_FROM_DAY ? Sim.ecoTierFor(this.ecoShare, this.ecoCo2) : EcoTier.NORMAL;
    this.dayDelivered = 0.0;
    this.dayGreen = 0.0;
    this.dayCo2 = 0.0;
    this.lastDayLog = this.dayLog;
    this.weekLog.push(daySums(finishedDay, this.dayLog));
    this.dayLog = emptyDayLog();
    if (this.ecoShare > Config.ECO_DAY_SHARE) this._unlock("eco_day");
    if (this.ecoShare > Config.ECO_DAY_SILVER) this._unlock("eco_day_70");
    if (this.ecoShare > Config.ECO_DAY_GOLD) this._unlock("eco_day_85");
    // The next day starts now: finishing day 2 reaches day 3.
    if (finishedDay + 1 >= 3) this._unlock("day_3");
    if (finishedDay + 1 >= 5) this._unlock("day_5");
    if (finishedDay >= Config.DAYS_TO_WIN) this._unlock("week");
    if (finishedDay >= Config.DAYS_TO_WIN) {
      this.state = "won";
      this.endReason = L("Eine Woche ohne Blackout und unter dem CO₂-Budget.", "A week without a blackout and within the CO₂ budget.");
      return;
    }
    if (!this.classicRules) this._deliverRewards();
    if (this.research !== "") {
      this.researchReady.push(this.research);
      this.research = "";
    }
    const pool: Upgrade[] = [];
    for (const u of Config.UPGRADES) {
      // The Godot pool stays as it was, so its shuffle (golden traces) does too.
      if (this.classicRules && (u.newRules ?? false)) continue;
      // New rules: the lasting improvements are researched, not drawn.
      if (!this.classicRules && Config.RESEARCH.some((r) => r.id === u.id)) continue;
      pool.push(u);
    }
    this._shuffle(pool);
    // Deals only when the stock can pay them (the classic pool has none, so its
    // slice is the Godot one). Roadmap 2: at least one deal every evening.
    const offer = pool.filter((u) => u.deal !== true || this.canPayDeal(u)).slice(0, Config.ECO_CHOICES[this.ecoTier]);
    if (!this.classicRules && offer.length > 0 && !offer.some((u) => u.deal === true)) {
      const deal = pool.find((u) => u.deal === true && this.canPayDeal(u));
      if (deal !== undefined) offer[offer.length - 1] = deal;
    }
    // Sven, 2026-12-17: "if you are not offered storage or gas you have no
    // chance in the dark lull". Until the lull every evening has one of the
    // two (which one comes from the shuffle); it takes the first place, so the
    // deal at the end stays. No extra rng call: the shuffle stays the same.
    const lullHelp = (u: Upgrade): boolean => u.id === "battery" || u.id === "gas";
    if (!this.classicRules && finishedDay < Config.LULL_DAY && offer.length > 0 && !offer.some(lullHelp)) {
      const help = pool.find(lullHelp);
      if (help !== undefined) {
        // The first card that is not the evening's deal (roadmap 2 keeps one).
        const slot = offer.findIndex((u) => u.deal !== true);
        if (slot === -1) offer.unshift(help);
        else offer[slot] = help;
      }
    }
    this.upgradeChoices = offer;
    this.supplyChoices = [];
    for (const item of Config.DAILY_SUPPLY) {
      if (this.ecoTier !== EcoTier.HIGH) {
        this.supplyChoices.push(structuredCloneSupply(item));
        continue;
      }
      // Öko-Bonus: the same item, twice the amount, and a title that says so.
      const give: Inventory = {};
      for (const key in item.give) give[key] = item.give[key] * 2;
      this.supplyChoices.push({ id: item.id, title: item.doubleTitle!, text: item.text, give });
    }
    // Roadmap r3: the Elektrolyseur card comes last, so the old cards keep their places.
    if (!this.classicRules) {
      const h2 = Config.H2_SUPPLY;
      const give: Inventory = {};
      for (const key in h2.give) give[key] = h2.give[key] * (this.ecoTier === EcoTier.HIGH ? 2 : 1);
      this.supplyChoices.push({ id: h2.id, title: this.ecoTier === EcoTier.HIGH ? h2.doubleTitle! : h2.title, text: h2.text, give });
    }
    this.state = "upgrade";
  }

  /** Green share sets the step; too much CO₂ that day takes one step off. */
  static ecoTierFor(share: number, co2Day = 0.0): number {
    let tier: number = EcoTier.NORMAL;
    if (share < Config.ECO_LOW) tier = EcoTier.LOW;
    else if (share > Config.ECO_HIGH) tier = EcoTier.HIGH;
    if (co2Day > Config.ECO_CO2_DAY_LIMIT) tier = maxi(EcoTier.LOW, tier - 1);
    return tier;
  }

  /** Share of today's delivered power that came from wind, sun and storage. */
  /** The Öko meter: today's share, or the last day's once it ended (the end
   * screen and the evening card showed "Öko 0 %", play-test 6). */
  greenShareShown(): number {
    if (this.state !== "running" && this.dayDelivered <= 0.01) return this.ecoShare;
    return this.dayGreenShare();
  }

  dayGreenShare(): number {
    if (this.dayDelivered <= 0.01) return 0.0;
    return clampf(this.dayGreen / this.dayDelivered, 0.0, 1.0);
  }

  // --- Achievements ---------------------------------------------------------------

  static achievement(id: string): Achievement | null {
    for (const a of Config.ACHIEVEMENTS) {
      if (a.id === id) return a;
    }
    return null;
  }

  /** Unlocks once and pays the reward. Returns false if it was already reached. */
  _unlock(id: string): boolean {
    if (this.achieved.includes(id)) return false;
    if (this.classicRules && !Config.CLASSIC_ACHIEVEMENTS.has(id)) return false;
    const a = Sim.achievement(id)!;
    this.achieved.push(id);
    // The Godot texts stay as they were under classic rules (golden traces).
    if (this.classicRules) {
      this._payReward(a);
      this.events.push({ text: L(`Erfolg: ${a.title} · ${a.reward}`, `Achievement: ${a.title} · ${a.reward}`), pos: null, achievement: id });
      return true;
    }
    const shown = Rules.achievementFor(a); // a country without sea names some differently
    const tier = ` ${Config.TIER_NAMES[a.tier]}`;
    // Sven, 2026-12-17: rewards held back for the evening felt "artificially
    // hard"; better at once, with harder badges (gold builds on silver, only
    // parks on the grid count). Paid inside the action, so undo takes the
    // reward back with it (and is refused if it was already spent).
    // pendingRewards only still empties queues from older saves (_payEvening).
    this._payReward(a);
    this.events.push({ text: L(`Erfolg: ${shown.title}${tier} · ${shown.reward}`, `Achievement: ${shown.title}${tier} · ${shown.reward}`), pos: null, achievement: id });
    return true;
  }

  _payReward(a: Achievement): void {
    const give = a.give ?? {};
    for (const key in give) this.inventory[key] = get(this.inventory, key) + give[key];
    this.co2Budget += a.co2Budget ?? 0.0;
  }

  /** The evening hands out the oldest waiting rewards (play-test 5). */
  _deliverRewards(): void {
    this.eveningRewards = this.pendingRewards.splice(0, Config.REWARDS_PER_EVENING);
    for (const id of this.eveningRewards) {
      const a = Sim.achievement(id)!;
      this._payReward(a);
      const shown = Rules.achievementFor(a);
      this.events.push({ text: L(`Belohnung für ${shown.title}: ${shown.reward}`, `Reward for ${shown.title}: ${shown.reward}`), pos: null });
    }
  }

  /** Undo of the action that reached these achievements: they are open
   * again, and a reward still waiting goes with them. A reward the evening
   * already paid cannot be in an undoable action (the journal starts fresh
   * every morning). */
  _revokeAchievements(ids: readonly string[]): void {
    for (const id of ids) {
      const at = this.achieved.indexOf(id);
      if (at !== -1) this.achieved.splice(at, 1);
      const wait = this.pendingRewards.indexOf(id);
      if (wait !== -1) this.pendingRewards.splice(wait, 1);
    }
  }

  /** Achievements a build action can reach. Runs inside the action, before
   * _record, so the reward is part of the action's wallet change: undo takes
   * the reward back with the action (and is refused if it was already spent),
   * so build, collect, undo cannot hand out a reward for nothing. */
  _checkBuildAchievements(): string[] {
    const got: string[] = [];
    // Henrik, 2026-12-17: a park dropped anywhere and picked up again must
    // not earn a badge; under the new rules only parks on the grid count.
    const c = this.builtCounts(!this.classicRules);
    const reach = (id: string, ok: boolean): void => {
      if (ok && this._unlock(id)) got.push(id);
    };
    reach("solar_2", c.solar >= 2);
    reach("solar_4", c.solar >= 4);
    reach("solar_6", c.solar >= 6);
    reach("wind_2", c.wind >= 2);
    reach("wind_4", c.wind >= 4);
    // Without a sea (Austria) the gold steps ask for something else (rules.ts).
    const sea = Rules.hasSeaZone();
    // Gold builds on silver (Henrik, Denmark: 4 wind farms, two rebuilt at
    // sea, reached gold before any sixth farm): more farms, some at sea.
    reach("wind_sea_2", c.wind >= Rules.WIND_GOLD && (!sea || c.windSea >= Rules.WIND_GOLD_SEA));
    reach("battery_2", c.battery >= 2);
    reach("battery_4", c.battery >= 4);
    reach("battery_sea", c.battery >= Rules.STORAGE_GOLD && (sea ? c.batterySea >= 1 : c.batteryMountain >= 1));
    return got;
  }

  /** Self-built parks and Speicher (the achievements count these; with
   * `onGrid` only those whose power reaches a city or industry). */
  builtCounts(onGrid = false): { solar: number; wind: number; windSea: number; battery: number; batterySea: number; batteryMountain: number } {
    const c = { solar: 0, wind: 0, windSea: 0, battery: 0, batterySea: 0, batteryMountain: 0 };
    const none: ReadonlySet<number> = new Set();
    for (const n of this.nodes.values()) {
      if (!n.built) continue;
      if (onGrid && (n.kind === K.SOLAR || n.kind === K.WIND || n.kind === K.BATTERY) && !this._reachesConsumer(n.id, none, -1)) continue;
      const sea = !Geo.isLand(n.pos);
      if (n.kind === K.SOLAR) c.solar += 1;
      if (n.kind === K.WIND) {
        c.wind += 1;
        if (sea) c.windSea += 1;
      }
      if (n.kind === K.BATTERY) {
        c.battery += 1;
        if (sea) c.batterySea += 1;
        if (Geo.mountainAt(n.pos) !== "") c.batteryMountain += 1;
      }
    }
    return c;
  }

  /** The kind the phase-out badge is about: old coal, in France the AKWs. */
  phaseOutKind(): number {
    return Rules.nuclearPhaseOut(this) ? K.NUCLEAR : K.COAL;
  }

  /** Old plants of phaseOutKind still on the map (not self-built). */
  oldPlantsLeft(): number {
    const kind = this.phaseOutKind();
    let left = 0;
    for (const n of this.nodes.values()) if (n.kind === kind && !n.built) left += 1;
    return left;
  }

  /** Shut down for the phase-out badge so far. */
  phaseOutDone(): number {
    return this.phaseOutKind() === K.NUCLEAR ? this.nuclearShutdowns : this.coalShutdowns;
  }

  /** An old plant the player may shut down (coal, in France an AKW). */
  canShutDown(id: number): boolean {
    const n = this.nodes.get(id);
    return n !== undefined && !n.built && (n.kind === K.COAL || n.kind === this.phaseOutKind());
  }

  /** Old coal plants still on the map (not self-built). */
  oldCoalLeft(): number {
    let left = 0;
    for (const n of this.nodes.values()) if (n.kind === K.COAL && !n.built) left += 1;
    return left;
  }

  /** Applies the day's picks: one upgrade (index) and one supply item. */
  /** Goals that can be set this evening. None on the last one: it would be
   * finished only when the week is over. */
  researchGoals(): readonly Config.Research[] {
    if (this.classicRules || this.mode !== Mode.TOKENS || this.state !== "upgrade" || this.day() >= Config.DAYS_TO_WIN) return [];
    return Config.RESEARCH.filter((r) => !this.researchStarted.includes(r.id));
  }

  /** Share of today's research that is done, 0..1. */
  researchShare(): number {
    return this.research === "" ? 0.0 : clampf(this.hourOfDay() / 24.0, 0.0, 1.0);
  }

  /** Ends the evening. `goal` is tomorrow's research ("" = none); `uses` says
   * for finished goals which use is taken (missing = decide later). All of it is
   * checked first, so a wrong pick changes nothing. */
  chooseUpgrade(index: number, supplyIndex = 0, goal = "", uses: Readonly<Record<string, number>> = {}): void {
    if (this.state !== "upgrade" || index < 0 || index >= this.upgradeChoices.length) return;
    if (supplyIndex < 0 || supplyIndex >= this.supplyChoices.length) return;
    if (goal !== "" && !this.researchGoals().some((r) => r.id === goal)) return;
    const taken: Upgrade[] = [];
    for (const id in uses) {
      const use = this.researchReady.includes(id) ? Config.RESEARCH.find((r) => r.id === id)?.uses[uses[id]] : undefined;
      if (use === undefined) return;
      taken.push(use);
    }
    const u = this.upgradeChoices[index];
    const sup = this.supplyChoices[supplyIndex];
    // A new day: what was built yesterday stays built.
    this.journal.length = 0;
    for (const key in sup.give) this.inventory[key] = get(this.inventory, key) + sup.give[key];
    const delivery = this.dailyDelivery();
    for (const key in delivery) this.inventory[key] = get(this.inventory, key) + delivery[key];
    for (const c of [u, ...taken]) this._applyCard(c);
    this.researchReady = this.researchReady.filter((id) => !(id in uses));
    this.research = goal;
    if (goal !== "") this.researchStarted.push(goal);
    this.upgradeChoices = [];
    this.supplyChoices = [];
    this.eveningRewards = [];
    this.state = "running";
    const price = u.catchText === undefined ? "" : ` · ${L("Haken", "Catch")}: ${u.catchText}`;
    const ahead = this.classicRules ? [] : this.areasAhead();
    if (ahead.length > 0) this.events.push({ text: `${L("Heute neu: ", "New today: ")}${ahead.map((a) => this.areaText(a)).join(", ")}`, pos: ahead[0].pos });
    const uTitle = Rules.upgradeTitle(u.id, u.title);
    this.events.push({ text: L(`${sup.title} und ${uTitle}${price}`, `${sup.title} and ${uTitle}${price}`), pos: null });
    if (taken.length > 0) this.events.push({ text: `${L("Forschung", "Research")}: ${taken.map((c) => Rules.upgradeTitle(c.id, c.title)).join(", ")}`, pos: null });
    this.solve(0.0);
  }

  /** What a card gives and takes. */
  private _applyCard(u: Upgrade): void {
    const give = u.give ?? {};
    for (const key in give) this.inventory[key] = get(this.inventory, key) + give[key];
    // A deal's price: it was payable when offered, and nothing can be built
    // while the evening card is open, so the stock still has it.
    const take = u.take ?? {};
    for (const key in take) this.inventory[key] = maxi(0, get(this.inventory, key) - take[key]);
    if (u.co2BudgetCut !== undefined) this.co2Budget *= 1.0 - u.co2BudgetCut;
    this.solarMult += u.solarMult ?? 0.0;
    this.windMult += u.windMult ?? 0.0;
    if (u.smallBonus !== undefined || u.bigBonus !== undefined) {
      this.smallBonus += u.smallBonus ?? 0.0;
      this.bigBonus += u.bigBonus ?? 0.0;
      for (const line of this.lines.values()) this._applyCapacity(line);
    }
  }

  // --- Strompreis (Config.PRICE_*) ----------------------------------------------------

  /** What this evening delivers on top of the cards ({} under classic rules).
   * The evening belongs to the day that just started. */
  dailyDelivery(): Readonly<Inventory> {
    if (this.classicRules || this.mode !== Mode.TOKENS) return {};
    return Config.DAILY_DELIVERY[this.day() - 2] ?? {};
  }

  /** The power price in ct/kWh: the base and what building pushed it up by.
   * Only lines push it above PRICE_MAX. */
  price(): number {
    return Config.PRICE_BASE + this.priceUp;
  }

  /** ct per hour the price falls at game hour h: the weather decides. The
   * weather is fixed by the seed, so this is also the forecast. */
  priceFall(h: number = this.hourTotal): number {
    const weather = clampf((this.windAt(h) + this.sunAtHour(h)) / (Config.WIND_MAX + 1.0), 0.0, 1.0);
    return Config.PRICE_FALL + (countryById(this.country)?.balance?.priceFallMore ?? 0.0) + Config.PRICE_FALL_WEATHER * weather;
  }

  /** Hours until `ct` more fit under the limit (0: now; at most 24). */
  priceWait(ct: number): number {
    let short = this.price() + ct - Config.PRICE_ROUND - Config.PRICE_MAX; // also from above the limit
    let hours = 0;
    while (short > 0.0 && hours < 24) {
      short -= this.priceFall(this.hourTotal + hours);
      hours += 1;
    }
    return hours;
  }

  /** ct that still fit under PRICE_MAX now. */
  priceRoom(): number {
    return this.classicRules ? Infinity : maxf(0.0, Config.PRICE_MAX - this.price());
  }

  /** ct a line of this size and length (px) adds, also above PRICE_MAX. */
  lineCt(size: number, lengthPx: number): number {
    if (this.classicRules) return 0.0;
    const long = clampf((lengthPx * Config.KM_PER_PX) / Config.PRICE_LINE_KM, Config.PRICE_LINE_MIN, Config.PRICE_LINE_MAX);
    return roundi(Config.PRICE_CT[Sim.lineKey(size)] * long * 10.0) / 10.0;
  }

  /** ct a piece adds right now. What is always allowed
   * (PRICE_ALWAYS) adds only what still fits. */
  priceOf(key: string): number {
    if (this.classicRules) return 0.0;
    const ct = Config.PRICE_CT[key] ?? 0.0;
    return Config.PRICE_ALWAYS.has(key) ? Math.min(ct, this.priceRoom()) : ct;
  }

  /** "" or why `ct` more do not fit under the limit now. */
  priceBlocked(ct: number): string {
    if (ct <= this.priceRoom() + Config.PRICE_ROUND) return "";
    const hrs = this.priceWait(ct);
    const n = (x: number): string => Config.ctText(x);
    return L(
      `Strompreis am Limit: +${n(ct)} ct passen nicht mehr unter ${n(Config.PRICE_MAX)} ct/kWh. Das geht in etwa ${hrs} h, bei viel Wind und Sonne fällt er schneller.`,
      `Power price at its limit: +${n(ct)} ct would go above ${n(Config.PRICE_MAX)} ct/kWh. It will fit in about ${hrs} h; much wind and sun make it fall faster.`,
    );
  }

  /** Returns what it really changed: less than `ct` at PRICE_TOP or PRICE_BASE. */
  _addPrice(ct: number): number {
    if (ct === 0.0 || this.classicRules) return 0.0;
    const before = this.priceUp;
    this.priceUp = clampf(this.priceUp + ct, 0.0, Config.PRICE_TOP - Config.PRICE_BASE);
    return this.priceUp - before;
  }

  /** Demolished: half of the ct it added go off the price (not below the base). */
  _priceBack(paidCt: number): void {
    this._addPrice(-Config.PRICE_DEMOLISH_BACK * paidCt);
  }

  /** ct the price falls when this building (with its lines) or line goes now. */
  demolishCt(lineId: number, nodeId: number): number {
    let paid = this.nodes.get(nodeId)?.paidCt ?? 0.0;
    for (const l of this.lines.values()) if (l.id === lineId || l.a === nodeId || l.b === nodeId) paid += l.paidCt;
    return Math.min(this.priceUp, Config.PRICE_DEMOLISH_BACK * paid);
  }

  /** The price now and at each of the next 24 full hours from now, if nothing
   * more is built: the same steps as priceWait, so both name the same hour. */
  priceAhead(): number[] {
    const out = [this.price()];
    for (let i = 0; i < 24; i++) out.push(maxf(Config.PRICE_BASE, out[i] - this.priceFall(this.hourTotal + i)));
    return out;
  }

  /** Roadmap 2: a deal is offered only when the stock holds its price. */
  canPayDeal(u: Upgrade): boolean {
    const take = u.take ?? {};
    for (const key in take) if (get(this.inventory, key) < take[key]) return false;
    return true;
  }

  /** A line trade from the inventory (Config.LINE_TRADES): n lines of one
   * size for one of the next. One step, undoable like a build (the journal
   * entry holds the token change); a refused trade changes nothing. Without
   * a kind: the first trade the rules offer. */
  tradeLines(kind?: Config.LineTrade): ActionResult {
    const offered = Rules.lineTrades(this);
    const k = kind ?? offered[0];
    if (!offered.includes(k)) return { ok: false, reason: L("Dieser Tausch geht hier nicht", "This trade is not available here") };
    const t = Config.LINE_TRADES[k];
    const n = t.n;
    const m = t.get ?? 1;
    const name = (key: string, count: number): [string, string] =>
      key === "line_big"
        ? [`${count} HGÜ`, `${count} HVDC`]
        : key === "line_medium"
          ? [`${count} ${count === 1 ? "mittlere" : "mittlere Trassen"}`, `${count} middle${count === 1 ? "" : " lines"}`]
          : [`${count} ${count === 1 ? "kleine" : "kleine Trassen"}`, `${count} small${count === 1 ? "" : " lines"}`];
    const [fromDe, fromEn] = name(t.from, n);
    if (get(this.inventory, t.from) < n) {
      return { ok: false, reason: L(`Zum Tauschen braucht es ${fromDe} im Vorrat`, `Trading needs ${fromEn} in stock`) };
    }
    const before = this._wallet();
    this.inventory[t.from] = get(this.inventory, t.from) - n;
    this.inventory[t.to] = get(this.inventory, t.to) + m;
    const [toDe, toEn] = name(t.to, m);
    const label = L(`${fromDe} gegen ${toDe} getauscht`, `Traded ${fromEn} for ${toEn}`);
    this._record("trade_lines", label, before, {});
    return { ok: true, reason: "", label };
  }

  // --- Building: lines -------------------------------------------------------------

  static lineKey(size: number): string {
    return size === LineSize.SMALL ? "line_small" : size === LineSize.MEDIUM ? "line_medium" : "line_big";
  }

  /** Share of the capacity left after the loss over the length. viaHub: one end
   * is an Umspannwerk, the loss is HUB_LOSS_FACTOR of the usual. */
  lineEfficiency(size: number, lengthPx: number, viaHub = false): number {
    const km = lengthPx * Config.KM_PER_PX;
    const factor = viaHub && !this.classicRules ? Config.HUB_LOSS_FACTOR : 1.0;
    // Play-test 4: a small line never drops below SMALL_LINE_MIN_GW of its 4.5.
    let floor = Config.MIN_EFFICIENCY;
    if (!this.classicRules && size === LineSize.SMALL) floor = Config.SMALL_LINE_MIN_GW / Config.SMALL_LINE_CAPACITY;
    if (!this.classicRules && size === LineSize.MEDIUM) floor = Config.MEDIUM_LINE_MIN_GW / Config.LINE_CAPACITY[LineSize.MEDIUM];
    return clampf(1.0 - Config.LOSS_PER_KM[size] * km * factor, floor, 1.0);
  }

  /** One end of the line a-b is an Umspannwerk. Preview and built line ask the
   * same, so the number on the drag tag is the one the line gets. */
  endsAtHub(a: number, b: number): boolean {
    return this.nodes.get(a)?.kind === K.HUB || this.nodes.get(b)?.kind === K.HUB;
  }

  /** Capacity before the loss. viaHub: a built line to an Umspannwerk gets
   * HUB_CAPACITY_BONUS (play-test 4). "High-temp cables" (smallBonus) work on
   * small and middle lines, "Superconductors" (bigBonus) on HVDC. */
  lineBaseCapacity(size: number, viaHub = false): number {
    const base = size === LineSize.SMALL && !this.classicRules ? Config.SMALL_LINE_CAPACITY : Config.LINE_CAPACITY[size];
    const bonus = size === LineSize.BIG ? this.bigBonus : this.smallBonus;
    return base + bonus + (viaHub && !this.classicRules ? Config.HUB_CAPACITY_BONUS : 0.0);
  }

  /** The size a line is computed as. Play-test 4: every free automatic link
   * is a middle line (one rule, shown on its info card); an old save's links
   * (size SMALL) are read the same way. Classic rules keep Godot's links. */
  effectiveSize(line: PowerLine): number {
    return line.auto && !this.classicRules ? LineSize.MEDIUM : line.size;
  }

  _applyCapacity(line: PowerLine): void {
    const viaHub = this.endsAtHub(line.a, line.b);
    if (line.auto) {
      // Free links get no bonus (that is for lines the player builds). Classic
      // rules: Godot's links, an HVDC's capacity with the line's own loss.
      const size = this.effectiveSize(line);
      line.baseCapacity = Config.LINE_CAPACITY[this.classicRules ? LineSize.BIG : LineSize.MEDIUM];
      line.capacity = line.baseCapacity * this.lineEfficiency(size, line.lengthPx, viaHub);
      return;
    }
    line.baseCapacity = this.lineBaseCapacity(line.size, viaHub);
    line.capacity = line.baseCapacity * this.lineEfficiency(line.size, line.lengthPx, viaHub);
  }

  parallelCount(a: number, b: number): number {
    let count = 0;
    for (const line of this.lines.values()) {
      if ((line.a === a && line.b === b) || (line.a === b && line.b === a)) count += 1;
    }
    return count;
  }

  /** What it would take to build a line. Never changes state. */
  linePreview(a: number, b: number, size: number, bend: Geo.Bend = 0): LinePreview {
    const result: LinePreview = { ok: false, reason: "", path: [], km: 0.0, capacity: 0.0, efficiency: 1.0, usesToken: false };
    if (a === b || !this.nodes.has(a) || !this.nodes.has(b)) {
      result.reason = L("Ziel wählen", "Pick a target");
      return result;
    }
    const r = this.routeBetween(a, b, bend);
    result.path = r.path;
    result.km = r.length * Config.KM_PER_PX;
    result.viaHub = this.endsAtHub(a, b) && !this.classicRules;
    result.efficiency = this.lineEfficiency(size, r.length, result.viaHub);
    // The same numbers _applyCapacity gives the built line (the drag tag shows them).
    result.capacity = this.lineBaseCapacity(size, result.viaHub) * result.efficiency;
    if (r.blockedBy !== "") {
      result.reason = L(`${r.blockedBy} im Weg: über ein Umspannwerk umleiten`, `${placeName(r.blockedBy)} in the way: go around via a substation`);
      return result;
    }
    if (Rules.lineNeedsBig(this, r.path, size)) {
      result.reason = L("Seekabel: über Wasser nur große Trassen (HGÜ)", "Subsea cable: only big lines (HVDC) over water");
      return result;
    }
    if (this.parallelCount(a, b) >= Config.MAX_PARALLEL) {
      result.reason = L(`Höchstens ${Config.MAX_PARALLEL} Trassen zwischen zwei Punkten`, `At most ${Config.MAX_PARALLEL} lines between two points`);
      return result;
    }
    this._withToken(result, Sim.lineKey(size));
    if (result.ok) result.ct = this.lineCt(size, r.length);
    return result;
  }

  /** Henrik, 2026-12-17 (Roskilde): a new area that comes up on an existing
   * line made the line run through the town, as if it were connected. Such a
   * line takes a new way around it (only its drawing and length change; it
   * stays the same line between the same two places). A line with no way
   * around keeps its old path. */
  _bendLinesAround(n: PowerNode): void {
    for (const line of this.lines.values()) {
      if (line.a === n.id || line.b === n.id) continue;
      if (!Geo.pathPassesPoint(line.path, [n.pos], Config.ROUTE_NODE_CLEARANCE)) continue;
      const r = this.routeBetween(line.a, line.b);
      if (r.blockedBy !== "" || r.passesNode || Rules.lineNeedsBig(this, r.path, line.size)) continue;
      line.path = r.path;
      line.lengthPx = r.length;
      this._applyCapacity(line);
    }
  }

  /** Route between two nodes that keeps clear of every other node and (new
   * rules) does not run on top of another line. Lines between the same two
   * nodes are drawn side by side anyway, so they do not count. */
  routeBetween(a: number, b: number, bend: Geo.Bend = 0): Route {
    const others: Vec2[] = [];
    for (const n of this.nodes.values()) {
      if (n.id !== a && n.id !== b) others.push(n.pos);
    }
    const avoid: Vec2[][] = [];
    if (!this.classicRules) {
      for (const l of this.lines.values()) {
        if (!((l.a === a && l.b === b) || (l.a === b && l.b === a))) avoid.push(l.path);
      }
    }
    return Geo.route(this.nodes.get(a)!.pos, this.nodes.get(b)!.pos, others, undefined, bend, avoid);
  }

  _withToken<T extends Payable>(result: T, key: string): T {
    if (get(this.inventory, key) > 0) {
      result.ct = this.priceOf(key);
      result.reason = this.priceBlocked(result.ct);
      if (result.reason !== "") return result;
      result.usesToken = true;
      result.ok = true;
    } else {
      result.reason = L("Kein Vorrat mehr: Upgrades bringen Nachschub", "Out of stock: upgrades bring supplies");
    }
    return result;
  }

  /** Returns the ct that went on the price, for paidCt. */
  _pay(result: Payable, key: string): number {
    if (result.usesToken) this.inventory[key] -= 1;
    return this._addPrice(result.ct ?? 0.0);
  }

  buildLine(a: number, b: number, size: number, bend: Geo.Bend = 0): LinePreview {
    const p = this.linePreview(a, b, size, bend);
    if (!p.ok) return p;
    const before = this._wallet();
    const paid = this._pay(p, Sim.lineKey(size));
    const line = this._createLine(a, b, size, { path: p.path, length: p.km / Config.KM_PER_PX });
    line.paidCt = paid;
    // A line can bring parks onto the grid (builtCounts onGrid); classic
    // games count parks as before, so nothing changes there.
    const got = this.classicRules ? [] : this._checkBuildAchievements();
    this._record("build_line", L(`${Config.LINE_NAMES[size]} bauen`, `Build ${Config.LINE_NAMES_EN[size]}`), before, { line, achieved: got });
    this.solve(0.0);
    p.lineId = line.id;
    return p;
  }

  _createLine(a: number, b: number, size: number, r: { path: Vec2[]; length: number }): PowerLine {
    const line = new PowerLine();
    line.id = this._nextId;
    this._nextId += 1;
    line.a = a;
    line.b = b;
    line.size = size;
    line.path = r.path;
    line.lengthPx = r.length;
    this._applyCapacity(line);
    this.lines.set(line.id, line);
    return line;
  }

  /** A line -> a bigger size on the same route (small -> middle -> HVDC, or
   * small -> HVDC): costs a line of the new size, the old one comes back as a
   * token. Never changes state. */
  upgradePreview(id: number, to: number = LineSize.BIG): UpgradePreview {
    const result: UpgradePreview = { ok: false, reason: "", usesToken: false };
    if (!this.lines.has(id)) {
      result.reason = L("Keine Trasse", "No line");
      return result;
    }
    const line = this.lines.get(id)!;
    if (line.auto || Config.lineRank(line.size) >= Config.lineRank(to)) {
      result.reason = to === LineSize.MEDIUM
        ? L("Nur kleine Trassen lassen sich zur mittleren aufwerten", "Only small lines can become middle lines")
        : L("Nur kleine und mittlere Trassen lassen sich aufwerten", "Only small and middle lines can be upgraded");
      return result;
    }
    if (get(this.inventory, Sim.lineKey(to)) > 0) {
      // Only the step up: small first and then bigger costs as much as bigger at once.
      // Like a new line it always goes, also at the limit.
      result.ct = this.lineCt(to, line.lengthPx) - this.lineCt(line.size, line.lengthPx);
      result.usesToken = true;
      result.ok = true;
    } else {
      result.reason = L(`Keine ${Config.LINE_NAMES[to]} im Vorrat`, `No ${Config.LINE_NAMES_EN[to]} in stock`);
    }
    return result;
  }

  upgradeLine(id: number, to: number = LineSize.BIG): UpgradePreview {
    const p = this.upgradePreview(id, to);
    if (!p.ok) return p;
    const line = this.lines.get(id)!;
    const before = this._wallet();
    const oldRefundToken = line.refundToken;
    const oldPrebuilt = line.prebuilt;
    const oldSize = line.size;
    // One step, nothing in between can fail: give the old line back, pay the new one.
    const oldPaidCt = line.paidCt;
    this._giveBack(line);
    line.paidCt += this._pay(p, Sim.lineKey(to));
    const oldPiece = line.piece;
    line.piece = 0; // paid for on its own now
    line.size = to;
    line.refundToken = true;
    // Paid for now: it gives its token back like any line the player laid.
    if (!this.classicRules) line.prebuilt = false;
    this._applyCapacity(line);
    this._record("upgrade_line", L("Trasse aufwerten", "Upgrade line"), before, { line, oldRefundToken, oldPrebuilt, oldSize, oldPiece, oldPaidCt });
    this.solve(0.0);
    return p;
  }

  removeLine(id: number): void {
    if (!this.lines.has(id)) return;
    const line = this.lines.get(id)!;
    if (line.auto) return;
    if (this.demolishBlocked(id, -1) !== "") return; // the screen says why (Game._demolishAt)
    const before = this._wallet();
    this._dropLine(line);
    this._record("remove_line", L(`${Config.LINE_NAMES[line.size]} abreißen`, `Remove ${Config.LINE_NAMES_EN[line.size]}`), before, { line });
    this.solve(0.0);
  }

  _dropLine(line: PowerLine): void {
    if (line.auto) {
      this.lines.delete(line.id);
      return;
    }
    this._giveBack(line);
    this._priceBack(line.paidCt);
    this.lines.delete(line.id);
  }

  /** Puts a line's token back into the stock. Henrik, 2026-12-18: a line split
   * by an Umspannwerk gave its whole token back with the first half, and the
   * other half went on for free. New rules: while another piece of it still
   * stands, that piece takes the token over; the last one gives it back. */
  _giveBack(line: PowerLine): void {
    if (!this._refunds(line)) return;
    const heir = this.otherPiece(line);
    if (heir !== null) heir.refundToken = true;
    else this.inventory[Sim.lineKey(line.size)] = get(this.inventory, Sim.lineKey(line.size)) + 1;
  }

  /** Another standing piece of the line this one was split from, or null. */
  otherPiece(line: PowerLine): PowerLine | null {
    if (this.classicRules || line.piece === 0) return null;
    for (const l of this.lines.values()) if (l.piece === line.piece && l.id !== line.id) return l;
    return null;
  }

  /** Whether removing this line gives its token back. Henrik, play-test 6:
   * the map's start lines (an HGÜ each) were never paid for; demolished,
   * upgraded or shut down with their plant they give nothing (new rules).
   * Otherwise a second line to a coal plant freed its HGÜ for a token. */
  _refunds(line: PowerLine): boolean {
    return line.refundToken && !(line.prebuilt && !this.classicRules);
  }

  // --- Building: plants and hubs ----------------------------------------------------

  static readonly BUILD_KEYS: Readonly<Record<number, string>> = {
    [K.WIND]: "wind",
    [K.SOLAR]: "solar",
    [K.BATTERY]: "battery",
    [K.HUB]: "hub",
    [K.COAL]: "coal",
    [K.GAS]: "gas",
    [K.ELECTROLYSER]: "electrolyser",
  };

  nodeAt(p: Vec2, radius = 16.0, except = -1): number {
    let best = -1;
    let bestD = radius;
    for (const n of this.nodes.values()) {
      if (n.id === except) continue;
      const d = n.pos.distanceTo(p);
      if (d <= bestD) {
        bestD = d;
        best = n.id;
      }
    }
    return best;
  }

  /** What it would take to build `kind` at p. Never changes state. An
   * Umspannwerk or Speicher near a line snaps onto it: then "pos" is the point
   * on the line and "splits_line" the line it is put into. All rules apply at
   * "pos". */
  placePreview(kind: number, p: Vec2): PlacePreview {
    const result: PlacePreview = { ok: false, reason: "", factor: 1.0, usesToken: false, pos: p };
    if (!(kind in Sim.BUILD_KEYS)) {
      result.reason = L("Kann man nicht bauen", "Can't build that");
      return result;
    }
    const split = this.splitTarget(kind, p);
    if (split !== null) {
      p = split.pos;
      result.pos = p;
      result.splitsLine = split.line;
      result.splitSegment = split.segment;
      result.reason = this.stormHolds([split.line]);
      if (result.reason !== "") return result;
    }
    if (!this._siteFits(result, kind, p, -1)) return result;
    return this._withToken(result, Sim.BUILD_KEYS[kind]);
  }

  /** The rules for a spot, shared by building and moving (`except`: the node
   * that moves, which does not block its own way). Fills reason, or zone and
   * factor; true when the spot is fine. */
  _siteFits(result: PlacePreview, kind: number, p: Vec2, except: number): boolean {
    // Play-test 3: Speicher may go to sea too, next to the offshore wind.
    const offshore = (kind === K.WIND || kind === K.BATTERY) && Geo.inOffshoreZone(p);
    if (!Geo.isLand(p) && !offshore) {
      result.reason = Sim.notHereReason(kind, Geo.isSea(p));
      return false;
    }
    const mountain = Geo.mountainAt(p);
    if (mountain !== "" && !Rules.placeAllowsMountain(this, kind)) {
      result.reason = L(`${mountain}: hier kann man nicht bauen`, `${placeName(mountain)}: can't build here`);
      return false;
    }
    // A coal plant has a supply ring like a town, so it needs more room.
    if (this.nodeAt(p, kind === K.COAL ? 34.0 : 20.0, except) !== -1) {
      result.reason = L("Zu nah an einem anderen Punkt", "Too close to another point");
      return false;
    }
    const slots = this.zoneSlots(kind, p, except);
    if (slots.name !== "" && slots.used >= Config.ZONE_SLOTS) {
      result.reason = L(
        `${slots.name} voll (${slots.used}/${Config.ZONE_SLOTS}): Park abreißen oder woanders bauen`,
        `${placeName(slots.name)} full (${slots.used}/${Config.ZONE_SLOTS}): remove a park or build elsewhere`,
      );
      return false;
    }
    result.zone = slots;
    result.factor = Geo.siteFactor(kind, p);
    return true;
  }

  // --- Moving a built node (play-test 4) -----------------------------------------------
  // "Das Bewegen von Bauwerken erlauben, ohne sie immer erst Löschen und dann
  // neuplatzieren zu müssen." Its lines follow it; a line that no longer fits
  // (mountain in the way, sea for a small line) goes back to the inventory.

  /** Only what the player built: towns, imports and the old coal stay. */
  canMoveNode(id: number): boolean {
    const n = this.nodes.get(id);
    return n !== undefined && n.built && n.kind in Sim.BUILD_KEYS && !this.staysPut(n);
  }

  /** A coal or gas plant cannot be carried around (Config.PLANT_UNDO_HOURS):
   * no moving, and demolishing it gives no piece back. New rules only. */
  staysPut(n: PowerNode): boolean {
    return !this.classicRules && n.built && (n.kind === K.COAL || n.kind === K.GAS);
  }

  /** What moving node `id` to p would do. Never changes state. */
  movePreview(id: number, p: Vec2): MovePreview {
    const result: MovePreview = { ok: false, reason: "", factor: 1.0, usesToken: false, pos: p, keep: [], drop: [] };
    if (!this.canMoveNode(id)) {
      result.reason = L("Verschieben geht nur bei eigenen Bauwerken", "You can only move what you built");
      return result;
    }
    const n = this.nodes.get(id)!;
    if (n.pos.distanceTo(p) < 4.0) {
      result.reason = L("Neuen Ort antippen", "Tap a new spot");
      return result;
    }
    if (!this._siteFits(result, n.kind, p, id)) return result;
    for (const line of this.lines.values()) {
      if (line.auto || (line.a !== id && line.b !== id)) continue;
      const other = line.a === id ? line.b : line.a;
      const avoid: Vec2[] = [];
      for (const o of this.nodes.values()) {
        if (o.id !== id && o.id !== other) avoid.push(o.pos);
      }
      // The path keeps its direction a -> b.
      const r = line.a === id ? Geo.route(p, this.nodes.get(other)!.pos, avoid) : Geo.route(this.nodes.get(other)!.pos, p, avoid);
      if (r.blockedBy !== "" || Rules.lineNeedsBig(this, r.path, line.size)) result.drop.push(line.id);
      else {
        // Built short and then pulled long costs as much as built long.
        const ct = maxf(0.0, this.lineCt(line.size, r.length) - this.lineCt(line.size, line.lengthPx));
        result.keep.push({ id: line.id, path: r.path, length: r.length, ct });
        result.ct = (result.ct ?? 0.0) + ct;
      }
    }
    // Lines a move drops must not cut an old coal plant off or dodge a storm either.
    const cut = this.stormHolds(result.drop) || this.cutsOffCoal(result.drop, -1);
    if (cut !== "") {
      result.reason = cut;
      return result;
    }
    result.ok = true;
    return result;
  }

  /** All checks are in movePreview; nothing below can fail, so the move is all
   * or nothing. The old line objects stay untouched in the journal: undo puts
   * exactly them back. */
  moveNode(id: number, p: Vec2): MovePreview {
    const pv = this.movePreview(id, p);
    if (!pv.ok) return pv;
    const n = this.nodes.get(id)!;
    const before = this._wallet();
    const from: MovedFrom = { pos: n.pos, siteFactor: n.siteFactor, capacity: n.capacity, stored: n.stored };
    const oldLines: PowerLine[] = [];
    for (const line of [...this.lines.values()]) {
      if (line.a !== id && line.b !== id) continue;
      oldLines.push(line);
      this.lines.delete(line.id);
    }
    const asked = pv.ct ?? 0.0;
    const share = asked > 0.0 ? this._addPrice(asked) / asked : 0.0; // below 1 only at PRICE_TOP
    n.pos = pv.pos!;
    n.siteFactor = pv.factor;
    if (n.kind === K.BATTERY) {
      n.capacity = Rules.batteryCapacityAt(this, n.pos);
      n.stored = Math.min(n.stored, Rules.batteryCapacity(n));
    }
    for (const k of pv.keep) {
      const old = oldLines.find((l) => l.id === k.id)!;
      const line = Object.assign(new PowerLine(), old, { path: k.path, lengthPx: k.length, paidCt: old.paidCt + k.ct * share, flowBySource: [...old.flowBySource] });
      this._applyCapacity(line);
      this.lines.set(line.id, line);
    }
    // After the kept lines are back: one of them may be a piece of a dropped one.
    for (const lineId of pv.drop) {
      const gone = oldLines.find((l) => l.id === lineId)!;
      this._giveBack(gone);
      this._priceBack(gone.paidCt);
    }
    this._autoLink(n);
    const got = this._checkBuildAchievements();
    pv.label = L(`${n.name} verschieben`, `Move ${lowerName(n)}`);
    this._record("move_node", pv.label, before, { node: n, lines: oldLines, from, achieved: got });
    this.solve(0.0);
    pv.nodeId = id;
    return pv;
  }

  place(kind: number, p: Vec2): PlacePreview {
    const pv = this.placePreview(kind, p);
    if (!pv.ok) return pv;
    // Every check is done; nothing below can fail, so the action is all or nothing.
    const before = this._wallet();
    const paid = this._pay(pv, Sim.BUILD_KEYS[kind]);
    const n = this._newNode(kind, pv.pos, Config.KIND_NAMES[kind]);
    n.paidCt = paid;
    n.siteFactor = pv.factor;
    n.baseDemand = 0.0;
    n.built = true;
    if (kind === K.COAL) n.rated = Config.NEW_COAL_RATED;
    if (kind === K.BATTERY) n.capacity = Rules.batteryCapacityAt(this, n.pos);
    let split: SplitResult | null = null;
    if (pv.splitsLine !== undefined) split = this._splitLine(this.lines.get(pv.splitsLine)!, n, pv.splitSegment!);
    this._autoLink(n);
    const got = this._checkBuildAchievements();
    this._record("place", L(`${n.name} bauen`, `Build ${lowerName(n)}`), before, { node: n, split, achieved: got });
    this.solve(0.0);
    if (kind === K.ELECTROLYSER && [...this.nodes.values()].filter((o) => o.kind === K.ELECTROLYSER).length === 1) {
      // Roadmap r3: the first one explains itself once.
      this.events.push({
        text: L(
          "Elektrolyseur: Ökostrom, der sonst abgeregelt würde, wird Wasserstoff. Gaskraftwerke verbrennen ihn zuerst, ohne CO₂ und als Ökostrom.",
          "Electrolyser: green power that would be curtailed becomes hydrogen. Gas plants burn it first, CO₂-free and counted as green power.",
        ),
        pos: n.pos,
      });
    }
    pv.nodeId = n.id;
    return pv;
  }

  canRemoveNode(id: number): boolean {
    return this.nodes.has(id) && this.nodes.get(id)!.kind in Sim.BUILD_KEYS;
  }

  /** Why this line (or this node with its lines) cannot be demolished now, or
   * "". Sven, 2026-12-17: a line the storm has cut stays until the storm is
   * over; tearing it down (or its park) and building anew would dodge the storm. */
  demolishBlocked(lineId: number, nodeId: number): string {
    const storm = this.stormHolds(nodeId === -1 ? [lineId] : [lineId, ...this._linesAt(nodeId)]);
    return storm !== "" ? storm : this.cutsOffCoal(lineId, nodeId);
  }

  /** "" or why none of these lines may go away now: a storm hits one of them.
   * From the announcement on (feedback 2026-12-18), else the line is torn
   * down and laid anew before the storm starts. Everything that removes a
   * line asks here: demolish, undo, a move that drops it, a building put into
   * it (its halves are new lines). Not the coal shutdown: the plant is gone
   * for good, so nothing is dodged. */
  stormHolds(lineIds: readonly number[]): string {
    if (this.classicRules) return "";
    for (const id of lineIds) {
      const storm = Incidents.stormOn(this, id);
      if (storm === null) continue;
      return storm.phase === "soon"
        ? L("Sturmwarnung: diese Leitung bleibt stehen, bis der Sturm vorbei ist", "Storm warning: this line stays until the storm is over")
        : L("Sturm: an der gekappten Leitung wird erst nach dem Sturm gearbeitet", "Storm: the cut line can only be worked on after the storm");
    }
    return "";
  }

  _linesAt(nodeId: number): number[] {
    return [...this.lines.values()].filter((l) => l.a === nodeId || l.b === nodeId).map((l) => l.id);
  }

  /** "" or why removing line `lineId` / node `nodeId` is refused: it would cut
   * an old coal plant off from every city and industry (new rules). Henrik,
   * play-test 6: tearing down its lines, also as a chain over an
   * Umspannwerk, gave their tokens back and ended its base load without the
   * one-per-day shutdown. A plant that already reaches no one stays free. */
  cutsOffCoal(lineIds: number | readonly number[], nodeId: number): string {
    if (this.classicRules) return "";
    const skip = new Set(typeof lineIds === "number" ? [lineIds] : lineIds);
    for (const coal of this.nodes.values()) {
      if (coal.kind !== K.COAL || coal.built || coal.id === nodeId) continue;
      if (!this._reachesConsumer(coal.id, new Set(), -1) || this._reachesConsumer(coal.id, skip, nodeId)) continue;
      return L(
        `${coal.name} hängt daran: Ohne diese Verbindung erreicht es keine Stadt mehr. Abschalten statt abreißen.`,
        `${placeName(coal.name)} hangs on it: without this connection it reaches no city. Shut it down instead of demolishing.`,
      );
    }
    return "";
  }

  /** Whether power from `from` can reach a city or industry over the lines,
   * leaving out some lines and one node (-1: none). */
  _reachesConsumer(from: number, skipLines: ReadonlySet<number>, skipNode: number): boolean {
    const seen = new Set<number>([from]);
    const todo = [from];
    while (todo.length > 0) {
      const at = todo.pop()!;
      for (const line of this.lines.values()) {
        if (skipLines.has(line.id) || (line.a !== at && line.b !== at)) continue;
        const next = line.a === at ? line.b : line.a;
        if (next === skipNode || seen.has(next)) continue;
        if (this.nodes.get(next)?.isConsumer()) return true;
        seen.add(next);
        todo.push(next);
      }
    }
    return false;
  }

  _removeLinesOf(id: number): void {
    for (const line of [...this.lines.values()]) {
      if (line.a === id || line.b === id) this._dropLine(line);
    }
  }

  /** The good zone of this kind at p and how many of its slots are taken. */
  zoneSlots(kind: number, p: Vec2, except = -1): ZoneSlots {
    for (const z of Geo.zones()) {
      if (z.kind !== kind || p.distanceTo(z.center) > z.radius) continue;
      let used = 0;
      for (const n of this.nodes.values()) {
        if (n.id === except) continue;
        if (n.kind === kind && n.pos.distanceTo(z.center) <= z.radius) used += 1;
      }
      return { name: z.name, used };
    }
    return { name: "", used: 0 };
  }

  static _isPark(kind: number): boolean {
    return kind === K.WIND || kind === K.SOLAR;
  }

  /** Why `kind` cannot go outside Germany's land (offshore wind is handled
   * before). Play-test 3: neighbouring countries said "Nur an Land", which is
   * wrong there: it is land, just not ours. */
  static notHereReason(kind: number, sea: boolean): string {
    if (!sea) return L(`Ausland: gebaut wird nur in ${Geo.country().name}`, `Abroad: you can only build in ${Geo.country().name}`);
    return kind === K.WIND || kind === K.BATTERY
      ? L("Auf See nur in den Offshore-Zonen", "At sea only in the offshore zones")
      : L("Auf See gehen nur Windparks und Speicher (in den Offshore-Zonen)", "At sea only wind farms and storage (in the offshore zones)");
  }

  /** Parks close to each other share one connection, and a Speicher next to a
   * park joins that cluster: the nodes a new `kind` at p links to for free.
   * Two Speicher alone do not link. The place preview draws the same list. */
  autoLinkPartners(kind: number, p: Vec2, except = -1): number[] {
    const out: number[] = [];
    const consumer = kind === K.INDUSTRY || kind === K.HOUSING;
    // An Elektrolyseur (roadmap r3) joins parks and Umspannwerke like a Speicher.
    const store = kind === K.BATTERY || kind === K.ELECTROLYSER;
    // Play-test 4: "why does a gas plant not connect to a substation nearby?"
    // Power plants link to an Umspannwerk in its reach, like towns.
    const plant = (kind === K.GAS || kind === K.COAL) && !this.classicRules;
    if (!Sim._isPark(kind) && !store && kind !== K.HUB && !consumer && !plant) return out;
    for (const o of this.nodes.values()) {
      if (o.id === except) continue;
      const d = o.pos.distanceTo(p);
      const near = d <= Config.AUTO_LINK_PX;
      const hubReach = d <= Config.HUB_LINK_PX;
      if (kind === K.HUB) {
        // The hub distributes: towns in reach, parks (and since play-test 4 Speicher) right next to it.
        const storage = (o.kind === K.BATTERY || o.kind === K.ELECTROLYSER) && !this.classicRules;
        const plantThere = (o.kind === K.GAS || o.kind === K.COAL) && !this.classicRules;
        if (((o.isConsumer() || plantThere) && hubReach) || ((Sim._isPark(o.kind) || storage) && near)) out.push(o.id);
      } else if (consumer || plant) {
        if (o.kind === K.HUB && hubReach) out.push(o.id);
      } else if (
        near &&
        (Sim._isPark(o.kind) ||
          ((o.kind === K.BATTERY || o.kind === K.ELECTROLYSER) && Sim._isPark(kind)) ||
          (o.kind === K.HUB && (Sim._isPark(kind) || (store && !this.classicRules))))
      ) {
        out.push(o.id);
      }
    }
    // Agents' balance check, 2026-12-17: in Denmark a free link crossed the
    // sea between islands (a 6 GW middle line over 17 px of water, where only
    // HVDC may go). Only land-to-land links are checked: parks and Speicher
    // out at sea still join each other for free (Henrik: "these do not
    // connect to each other any more").
    const island = (id: number): boolean => {
      const q = this.nodes.get(id)!.pos;
      return Geo.isLand(p) && Geo.isLand(q) && Rules.lineNeedsBig(this, [p, q], LineSize.MEDIUM);
    };
    const dry = this.classicRules ? out : out.filter((id) => !island(id));
    return this.classicRules || kind === K.HUB || consumer || plant ? dry : this._skipDetours(p, dry);
  }

  /** Play-test 4: "neighbouring solar or wind parks get connected on top of each
   * other". Three parks in a row got A-B, B-C and A-C, and A-C ran over B. A
   * new piece at p skips a partner o when a nearer partner q is already
   * joined to o and the way over q is hardly longer: o stays reachable, no
   * cable is drawn over another. */
  _skipDetours(p: Vec2, partners: number[]): number[] {
    return partners.filter((o) => {
      const po = this.nodes.get(o)!.pos;
      const direct = p.distanceTo(po);
      for (const q of partners) {
        if (q === o) continue;
        const pq = this.nodes.get(q)!.pos;
        if (p.distanceTo(pq) >= direct) continue;
        if (p.distanceTo(pq) + pq.distanceTo(po) > Config.AUTO_LINK_DETOUR * direct) continue;
        if (this.parallelCount(q, o) > 0) return false;
      }
      return true;
    });
  }

  _autoLink(n: PowerNode): void {
    for (const id of this.autoLinkPartners(n.kind, n.pos, n.id)) {
      if (this.parallelCount(n.id, id) > 0) continue; // already joined (a hub put into a line to this town)
      const o = this.nodes.get(id)!;
      const size = this.classicRules ? LineSize.SMALL : LineSize.MEDIUM;
      const line = this._createLine(n.id, o.id, size, { path: [n.pos, o.pos], length: n.pos.distanceTo(o.pos) });
      line.auto = true;
      this._applyCapacity(line);
    }
  }

  /** The line an Umspannwerk or Speicher at p would be put into:
   * { line, pos (closest point on it), segment (index in its path) } or null.
   * The nearest line wins; on a tie the oldest (lowest id), so preview and
   * build always agree. */
  splitTarget(kind: number, p: Vec2): SplitTarget | null {
    if (kind !== K.HUB && kind !== K.BATTERY) return null;
    let best: SplitTarget | null = null;
    let bestD = Config.SPLIT_SNAP_PX + 0.001;
    const ids = [...this.lines.keys()].sort((x, y) => x - y);
    for (const id of ids) {
      const line = this.lines.get(id)!;
      if (line.auto) continue;
      for (let i = 0; i < line.path.length - 1; i++) {
        const q = Geometry2D.getClosestPointToSegment(p, line.path[i], line.path[i + 1]);
        const d = q.distanceTo(p);
        if (d < bestD) {
          bestD = d;
          best = { line: id, pos: q, segment: i };
        }
      }
    }
    return best;
  }

  /** Replaces `line` by two lines line.a-n and n-line.b along the same path,
   * same size. The price is split by length, and only the first half gives a
   * token back, so demolishing both halves refunds exactly what the whole
   * line would have. Returns what undo needs to put the old line back. */
  _splitLine(line: PowerLine, n: PowerNode, segment: number): SplitResult {
    let first: Vec2[] = [];
    for (let k = 0; k < segment + 1; k++) first.push(line.path[k]);
    first.push(n.pos);
    let second: Vec2[] = [n.pos];
    for (let k = segment + 1; k < line.path.length; k++) second.push(line.path[k]);
    first = Sim._withoutRepeats(first);
    second = Sim._withoutRepeats(second);
    this.lines.delete(line.id);
    const la = this._createLine(line.a, n.id, line.size, { path: first, length: Geo._length(first) });
    const lb = this._createLine(n.id, line.b, line.size, { path: second, length: Geo._length(second) });
    la.refundToken = line.refundToken;
    lb.refundToken = false;
    la.piece = lb.piece = line.piece !== 0 ? line.piece : line.id;
    la.prebuilt = line.prebuilt;
    lb.prebuilt = line.prebuilt;
    // Both halves demolished give back as much as the whole line would have.
    const share = la.lengthPx + lb.lengthPx > 0.0 ? la.lengthPx / (la.lengthPx + lb.lengthPx) : 0.5;
    la.paidCt = line.paidCt * share;
    lb.paidCt = line.paidCt - la.paidCt;
    return { old: line, halves: [la, lb] };
  }

  static _withoutRepeats(path: readonly Vec2[]): Vec2[] {
    const out: Vec2[] = [];
    for (const q of path) {
      if (out.length === 0 || out[out.length - 1].distanceTo(q) > 0.01) out.push(q);
    }
    return out;
  }

  removeNode(id: number): void {
    if (!this.canRemoveNode(id)) return;
    if (this.demolishBlocked(-1, id) !== "") return; // the screen says why (Game._demolishAt)
    const n = this.nodes.get(id)!;
    const before = this._wallet();
    const itsLines: PowerLine[] = [];
    for (const line of this.lines.values()) {
      if (line.a === id || line.b === id) itsLines.push(line);
    }
    this._removeLinesOf(id);
    const key = Sim.BUILD_KEYS[n.kind];
    if (!this.staysPut(n)) this.inventory[key] = get(this.inventory, key) + 1;
    this._priceBack(n.paidCt);
    this.nodes.delete(id);
    this._record("remove_node", L(`${n.name} abreißen`, `Remove ${lowerName(n)}`), before, { node: n, lines: itsLines });
    this.solve(0.0);
  }

  shutdownCoal(id: number): boolean {
    // Only the old plants on the map pay Strukturhilfe; a self-built one is
    // demolished like a park (remove_node), else build+shutdown would be free loot.
    if (!this.canShutDown(id)) return false;
    if (this.shutdownBlocked() !== "") return false;
    const n = this.nodes.get(id)!;
    this._addPrice(this.classicRules ? 0.0 : Config.PRICE_SHUTDOWN);
    // Shutting down pays Strukturhilfe and cannot be taken back. Older entries
    // could refer to its lines, so the journal starts fresh.
    this.journal.length = 0;
    // Play-test 6: the map's own lines to the plant used to come back as
    // tokens (an HGÜ each), which made shutting down on day 1 free loot. They
    // go with the plant now; lines the player laid still come back.
    if (!this.classicRules) {
      for (const line of this.lines.values()) if ((line.a === id || line.b === id) && line.prebuilt) line.refundToken = false;
      this.lastShutdownDay = this.day();
    }
    this._removeLinesOf(id);
    this.nodes.delete(id);
    const aid = Rules.shutdownReward(this);
    for (const key in aid) this.inventory[key] = get(this.inventory, key) + aid[key];
    this.events.push({ text: L(`${n.name} abgeschaltet: Strukturhilfe erhalten`, `${placeName(n.name)} shut down: transition aid received`), pos: n.pos });
    const atom = n.kind === K.NUCLEAR;
    this.onAction?.(atom ? "shutdown:nuclear" : "shutdown:coal");
    if (atom) this.nuclearShutdowns += 1;
    else this.coalShutdowns += 1;
    this._unlock("coal_off");
    if (this.classicRules) {
      if (this.coalShutdowns >= 2) this._unlock("coal_off_2");
      if (this.oldCoalLeft() === 0) this._unlock("coal_off_all");
    } else {
      // Henrik, 2026-12-17: most maps have only two old plants, so "two" and
      // "all" came at once. Silver: all of them; gold: all by a deadline.
      const deadline = Rules.coalGoldDay(this);
      if (this.oldPlantsLeft() === 0) {
        this._unlock("coal_off_2");
        if (this.day() <= deadline) this._unlock("coal_off_all");
      } else if (this.phaseOutDone() === 1 && this.day() <= deadline) {
        // Say the deadline when it matters: right after the first shutdown.
        this.events.push({
          text: atom
            ? L(`Atomausstieg Gold: alle AKW bis Ende Tag ${deadline} abschalten`, `Nuclear Phase-out gold: shut down all nuclear plants by the end of day ${deadline}`)
            : L(`Kohleausstieg Gold: alle alten Kohlekraftwerke bis Ende Tag ${deadline} abschalten`, `Coal Phase-out gold: shut down all old coal plants by the end of day ${deadline}`),
          pos: null,
        });
      }
    }
    this.solve(0.0);
    return true;
  }

  /** "" or why no old coal plant can be shut down now: one per day (new
   * rules, play-test 6), so a day-1 sweep of every plant is not possible. */
  shutdownBlocked(): string {
    if (this.classicRules) return "";
    if (this.lastShutdownDay !== this.day()) return this.priceBlocked(Config.PRICE_SHUTDOWN);
    return L("Heute wurde schon ein Kraftwerk abgeschaltet. Das nächste geht ab morgen.", "A plant was already shut down today. The next one can go tomorrow.");
  }

  applyBuergerPv(id: number): ActionResult {
    if (!this.nodes.has(id) || this.nodes.get(id)!.kind !== K.HOUSING) return { ok: false, reason: L("Bürger-PV geht nur auf Wohngebieten", "Rooftop solar only goes on residential areas") };
    if (get(this.inventory, "buerger_pv") <= 0) return { ok: false, reason: L("Keine Bürger-PV im Vorrat", "No rooftop solar in stock") };
    const dear = this.priceBlocked(this.priceOf("buerger_pv"));
    if (dear !== "") return { ok: false, reason: dear };
    const n = this.nodes.get(id)!;
    const before = this._wallet();
    this.inventory.buerger_pv -= 1;
    const oldPaidCt = n.paidCt;
    n.paidCt += this._addPrice(this.priceOf("buerger_pv"));
    n.rooftopPv += Config.BUERGER_PV_RATED;
    this._record("buerger_pv", L(`Bürger-PV in ${n.name}`, `Rooftop solar in ${placeName(n.name)}`), before, { node: n, oldPaidCt });
    this.events.push({ text: L(`Bürger-PV in ${n.name}`, `Rooftop solar in ${placeName(n.name)}`), pos: n.pos });
    this.solve(0.0);
    return { ok: true, reason: "" };
  }

  /** Play-test 2: Bürger-PV could not be taken off again. Demolish on a housing
   * area removes one package and gives its token back (it was never bought). */
  removeBuergerPv(id: number): ActionResult {
    if (!this.nodes.has(id) || this.nodes.get(id)!.kind !== K.HOUSING) return { ok: false, reason: L("Bürger-PV gibt es nur auf Wohngebieten", "Rooftop solar only exists on residential areas") };
    const n = this.nodes.get(id)!;
    if (n.rooftopPv < Config.BUERGER_PV_RATED - 0.001) return { ok: false, reason: L("Hier ist keine Bürger-PV", "No rooftop solar here") };
    const before = this._wallet();
    n.rooftopPv = maxf(0.0, n.rooftopPv - Config.BUERGER_PV_RATED);
    const oldPaidCt = n.paidCt;
    const paid = Math.min(n.paidCt, Config.PRICE_CT.buerger_pv); // one package
    this._priceBack(paid);
    n.paidCt -= paid;
    this.inventory.buerger_pv = get(this.inventory, "buerger_pv") + 1;
    this._record("remove_buerger_pv", L(`Bürger-PV in ${n.name} abbauen`, `Remove rooftop solar in ${placeName(n.name)}`), before, { node: n, oldPaidCt });
    this.events.push({ text: L(`Bürger-PV in ${n.name} abgebaut: zurück im Vorrat`, `Rooftop solar in ${placeName(n.name)} removed: back in stock`), pos: n.pos });
    this.solve(0.0);
    return { ok: true, reason: "" };
  }

  /** What the roofs of an area make right now (GW). */
  rooftopNow(n: PowerNode): number {
    return n.rooftopPv * this.sun() * this.solarMult;
  }

  /** Demand before the area's own roofs: housing follows the day curve. */
  grossDemand(n: PowerNode): number {
    if (n.kind === K.HOUSING) return n.baseDemand * this.growth() * this.homeCurve(this.hourOfDay());
    return n.demand;
  }

  // --- Undo ---------------------------------------------------------------------------

  _wallet(): Wallet {
    return { free: [...this.lines.values()].filter((l) => !l.refundToken), inventory: { ...this.inventory }, ct: this.priceUp };
  }

  _record(type: JournalType, label: string, before: Wallet, data: JournalData): void {
    const tokens: Inventory = {};
    for (const key in this.inventory) {
      const d = this.inventory[key] - get(before.inventory, key);
      if (d !== 0) tokens[key] = d;
    }
    const entry: JournalEntry = { type, label, at: this.hourTotal, tokens, ct: this.priceUp - before.ct, free: before.free, ...data };
    const what = data.node !== undefined ? Sim.BUILD_KEYS[data.node.kind] : data.line !== undefined ? Sim.lineKey(data.line.size) : undefined;
    this.onAction?.(what !== undefined ? `${type}:${what}` : type);
    this.journal.push(entry);
    if (this.journal.length > Config.UNDO_MAX) this.journal.shift();
  }

  /** Entries older than the window go. Older entries lie lower in the stack, so
   * the expired ones are always at the bottom. */
  _pruneJournal(): void {
    while (this.journal.length > 0 && this.hourTotal - this.journal[0].at > Config.UNDO_HOURS) this.journal.shift();
  }

  /** What the next undo would take back, or "" if nothing. */
  undoLabel(): string {
    this._pruneJournal();
    return this.journal.length === 0 ? "" : this.journal[this.journal.length - 1].label;
  }

  undo(): ActionResult {
    this._pruneJournal();
    if (this.journal.length === 0) return { ok: false, reason: L("Nichts zum Zurücknehmen", "Nothing to undo") };
    const e = this.journal[this.journal.length - 1];
    const reason = this._undoBlocker(e);
    if (reason !== "") return { ok: false, reason };
    // All checks passed: from here on nothing can fail half-way.
    this.onAction?.("undo");
    for (const key in e.tokens) this.inventory[key] = get(this.inventory, key) - e.tokens[key];
    this._addPrice(-(e.ct ?? 0.0));
    switch (e.type) {
      case "build_line":
        this._revokeAchievements(e.achieved ?? []);
        this.lines.delete(e.line!.id);
        break;
      case "remove_line":
        this._restoreLine(e.line!);
        break;
      case "place": {
        const node = e.node!;
        this._revokeAchievements(e.achieved ?? []);
        for (const line of [...this.lines.values()]) {
          if (line.a === node.id || line.b === node.id) this.lines.delete(line.id);
        }
        this.nodes.delete(node.id);
        // The very same line object: same id, size, price and path.
        if (e.split) this._restoreLine(e.split.old);
        break;
      }
      case "remove_node":
        this.nodes.set(e.node!.id, e.node!);
        for (const line of e.lines!) this._restoreLine(line);
        break;
      case "move_node": {
        const node = e.node!;
        this._revokeAchievements(e.achieved ?? []);
        for (const line of [...this.lines.values()]) {
          if (line.a === node.id || line.b === node.id) this.lines.delete(line.id);
        }
        const f = e.from!;
        node.pos = f.pos;
        node.siteFactor = f.siteFactor;
        node.capacity = f.capacity;
        node.stored = Math.min(node.stored, Rules.batteryCapacity(node));
        for (const line of e.lines!) this._restoreLine(line);
        // A town that came up next to it meanwhile keeps its hub link.
        this._autoLink(node);
        break;
      }
      case "buerger_pv":
        e.node!.rooftopPv -= Config.BUERGER_PV_RATED;
        e.node!.paidCt = e.oldPaidCt ?? 0.0;
        break;
      case "remove_buerger_pv":
        e.node!.rooftopPv += Config.BUERGER_PV_RATED;
        e.node!.paidCt = e.oldPaidCt ?? 0.0;
        break;
      case "upgrade_line":
        e.line!.size = e.oldSize ?? LineSize.SMALL;
        e.line!.refundToken = e.oldRefundToken!;
        e.line!.piece = e.oldPiece ?? 0;
        e.line!.paidCt = e.oldPaidCt ?? 0.0;
        e.line!.prebuilt = e.oldPrebuilt ?? e.line!.prebuilt;
        this._applyCapacity(e.line!);
        break;
    }
    // A piece that took a token over gives it up again (_giveBack).
    for (const l of e.free) l.refundToken = false;
    this.journal.pop();
    this.solve(0.0);
    return { ok: true, reason: "", label: e.label };
  }

  _restoreLine(line: PowerLine): void {
    this._applyCapacity(line);
    this.lines.set(line.id, line);
  }

  /** Why the newest entry cannot be undone right now, or "". */
  _undoBlocker(e: JournalEntry): string {
    for (const key in e.tokens) {
      if (get(this.inventory, key) - e.tokens[key] < 0) return L("Zurück geht nicht: der Vorrat wurde schon verbaut", "Can't undo: that stock is already used");
    }
    switch (e.type) {
      case "build_line":
      case "upgrade_line":
        if (!this.lines.has(e.line!.id)) return L("Die Trasse gibt es nicht mehr", "That line is gone");
        if (e.type === "build_line") return this.stormHolds([e.line!.id]);
        break;
      case "remove_line":
        if (!this.nodes.has(e.line!.a) || !this.nodes.has(e.line!.b)) return L("Ein Ende der Trasse gibt es nicht mehr", "One end of the line is gone");
        if (this.parallelCount(e.line!.a, e.line!.b) >= Config.MAX_PARALLEL) return L(`Höchstens ${Config.MAX_PARALLEL} Trassen zwischen zwei Punkten`, `At most ${Config.MAX_PARALLEL} lines between two points`);
        break;
      case "place":
        if (e.type === "place" && this.staysPut(e.node!) && this.hourTotal - e.at > Config.PLANT_UNDO_HOURS) {
          return L("Das Kraftwerk läuft schon und bleibt, wo es steht", "The plant is running already and stays where it is");
        }
      // falls through
      case "buerger_pv":
      case "remove_buerger_pv":
        if (!this.nodes.has(e.node!.id)) return L("Das gibt es nicht mehr", "That is gone");
        for (const half of e.split?.halves ?? []) {
          if (!this.lines.has(half.id)) return L("Die Trasse gibt es nicht mehr", "That line is gone");
        }
        if (e.type === "place") return this.stormHolds(this._linesAt(e.node!.id)); // they go with it
        break;
      case "remove_node":
        for (const line of e.lines!) {
          const other = line.a === e.node!.id ? line.b : line.a;
          if (!this.nodes.has(other)) return L("Eine Verbindung gibt es nicht mehr", "A connection is gone");
        }
        break;
      case "move_node":
        if (!this.nodes.has(e.node!.id)) return L("Das gibt es nicht mehr", "That is gone");
        for (const line of e.lines!) {
          const other = line.a === e.node!.id ? line.b : line.a;
          if (!this.nodes.has(other)) return L("Eine Verbindung gibt es nicht mehr", "A connection is gone");
        }
        // A new town may have come up on the old spot meanwhile.
        if (this.nodeAt(e.from!.pos, e.node!.kind === K.COAL ? 34.0 : 20.0, e.node!.id) !== -1) return L("Der alte Platz ist inzwischen belegt", "The old spot is taken now");
        break;
    }
    return "";
  }

  // --- Read helpers for the UI ----------------------------------------------------------

  greenShare(): number {
    if (this.totalDelivered <= 0.01) return 0.0;
    return clampf(this.totalGreen / this.totalDelivered, 0.0, 1.0);
  }

  nowGreenShare(): number {
    const d = this.nowGreen + this.nowStorage + this.nowImport + this.nowCoal;
    if (d <= 0.01) return 0.0;
    return (this.nowGreen + this.nowStorage + this.nowImport) / d;
  }

  co2Share(): number {
    return this.co2Used / this.co2Budget;
  }
}

/** item.duplicate(true): a deep copy of a supply item (same key order). */
function structuredCloneSupply(item: SupplyItem): SupplyItem {
  return { ...item, give: { ...item.give } };
}
