// Port of scripts/config.gd.
// All balance numbers in one place. Units: power in GW, energy in GWh,
// time in game hours, distances in map pixels.
//
// Enums are const objects with the same numeric values as in GDScript.
// Dictionaries keyed by an enum are Records keyed by that number. Field names
// of the data records are camelCase (double_title -> doubleTitle); the
// inventory keys ("line_small", ...) are data and stay as they are.
import { L, addPlaceNames } from "../i18n";

/** MONEY (mode B, budget in Mio €) is gone (Henrik, 2026-12-16): the id stays
 * only so old saves and highscore entries of that mode are recognised and hidden. */
export const Mode = { TOKENS: 0, MONEY: 1 } as const;
export type Mode = (typeof Mode)[keyof typeof Mode];

export const Kind = { INDUSTRY: 0, HOUSING: 1, COAL: 2, WIND: 3, SOLAR: 4, BATTERY: 5, HUB: 6, IMPORT: 7, NUCLEAR: 8, GAS: 9, ELECTROLYSER: 10 } as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

// MEDIUM came last (play-test 4), so the saved numbers of SMALL and BIG stay.
export const LineSize = { SMALL: 0, BIG: 1, MEDIUM: 2 } as const;
export type LineSize = (typeof LineSize)[keyof typeof LineSize];

/** Data, always German: a place the player builds gets this name, saves keep
 * it and the UI compares node names with it (a save made in German must load
 * in English). English display: KIND_NAMES_EN or placeName(). */
export const KIND_NAMES: Readonly<Record<number, string>> = {
  [Kind.INDUSTRY]: "Industrie",
  [Kind.HOUSING]: "Wohngebiet",
  [Kind.COAL]: "Kohlekraftwerk",
  [Kind.WIND]: "Windpark",
  [Kind.SOLAR]: "Solarpark",
  [Kind.BATTERY]: "Speicher",
  [Kind.HUB]: "Umspannwerk",
  [Kind.IMPORT]: "Import",
  [Kind.NUCLEAR]: "Atomkraftwerk",
  [Kind.GAS]: "Gaskraftwerk",
  [Kind.ELECTROLYSER]: "Elektrolyseur",
};

/** English display names of the kinds (for the English side of L()). */
export const KIND_NAMES_EN: Readonly<Record<number, string>> = {
  [Kind.INDUSTRY]: "Industry",
  [Kind.HOUSING]: "Residential area",
  [Kind.COAL]: "Coal plant",
  [Kind.WIND]: "Wind farm",
  [Kind.SOLAR]: "Solar farm",
  [Kind.BATTERY]: "Storage",
  [Kind.HUB]: "Substation",
  [Kind.IMPORT]: "Import",
  [Kind.NUCLEAR]: "Nuclear plant",
  [Kind.GAS]: "Gas plant",
  [Kind.ELECTROLYSER]: "Electrolyser",
};
// A place the player built carries its German kind name: show it in English.
addPlaceNames({
  Industrie: "Industry",
  Wohngebiet: "Residential area",
  Kohlekraftwerk: "Coal plant",
  Windpark: "Wind farm",
  Solarpark: "Solar farm",
  Speicher: "Storage",
  Umspannwerk: "Substation",
  Atomkraftwerk: "Nuclear plant",
  Gaskraftwerk: "Gas plant",
  Elektrolyseur: "Electrolyser",
});

/** Inventory: item key -> count. Insertion order matters (undo journal). */
export type Inventory = Record<string, number>;

// --- Time ---------------------------------------------------------------
export const REAL_SECONDS_PER_DAY = 150.0;
/** Speed buttons: Pause, 0.5x, 1x, 2x. */
export const SPEEDS = [0.0, 0.5, 1.0, 2.0] as const;
export const DAYS_TO_WIN = 7;
/** Sent with feedback and play statistics. Raise it with every release that
 * changes the balance, or old and new games cannot be told apart. */
export const GAME_VERSION = "0.8";
/** The feedback worker's address (tools/feedback-worker). Empty: the window
 * explains that feedback is not connected yet. */
export const FEEDBACK_URL = "https://energiewende-feedback.henrikeloe.workers.dev";
export const START_HOUR = 7.0;
export const TICK_HOURS = 1.0 / 16.0;

// --- Consumers ----------------------------------------------------------
/** Hours of total outage until a consumer causes a blackout (game over).
 * Play-test 2: 8 h felt like "you never lose". Shortened to 6 h now that the
 * night has help (40 GWh storage, imports); the bot loses about half a day
 * earlier with it, not right after day 3. */
export const FAIL_HOURS = 6.0;
/** Hours of full supply to recover a full pressure ring. */
export const RECOVER_HOURS = 10.0;
/** A consumer counts as served above this ratio. */
export const SERVED_RATIO = 0.97;
/** Demand grows by this share per game day. */
export const DEMAND_GROWTH_PER_DAY = 0.03;
/** Hours between new consumers: every 16 h at the start, then faster until
 * every 10 h at the end of the week. No random jitter, so the rhythm is easy
 * to learn. Tuned with the daily rewards so that peak demand (about 11 GW on
 * day 1, 55 GW on day 7) stays below what the player can build.
 * Play-test 2: the start felt slow and from day 4 the load exploded. Now new
 * areas come a bit faster at the start (every 12 h, was 16) and a bit slower later (every 14 h, was 10). */
export const SPAWN_INTERVAL_START = 12.0;
export const SPAWN_INTERVAL_END = 14.0;
/** Hours added to the pause after the 1st, 2nd, ... new area, over and over
 * (Henrik, 2026-12-18): areas came only between 7 and 9 and between 19 and 22.
 * Now at night, in the morning, at noon and in the evening; as many per week
 * as before, and the same hours in every game (no luck). New rules only. */
export const SPAWN_SPREAD: readonly number[] = [-4.0, 5.0, 2.0, -3.0];
/** New areas are shown this long ahead, so a day can be planned. */
export const AREAS_AHEAD_HOURS = 24.0;
/** A new area is announced this many hours before it appears. */
export const SPAWN_WARNING_HOURS = 3.0;

/** Housing demand over the day (index = hour). Peaks in the evening. */
export const HOUSING_CURVE: readonly number[] = [0.8, 0.7, 0.6, 0.55, 0.55, 0.6, 0.75, 0.9, 0.9, 0.8, 0.7, 0.7,
  0.75, 0.7, 0.65, 0.7, 0.8, 0.95, 1.15, 1.3, 1.35, 1.3, 1.15, 0.95];

/** Henrik, 2026-12-18: "industry and homes should use power as in reality".
 * New rules: homes have a morning peak, a working day in between and the
 * highest hour at 19:00, least at 4:00; industry works by day and runs low at
 * night (it was the same around the clock). So the sun carries the industry,
 * and the evening needs storage. Both average a little under 1. */
export const HOUSING_CURVE_NEW: readonly number[] = [0.65, 0.55, 0.5, 0.45, 0.45, 0.55, 0.75, 0.9, 0.95, 0.9, 0.85, 0.85,
  0.9, 0.85, 0.8, 0.85, 1.0, 1.2, 1.3, 1.35, 1.25, 1.1, 0.95, 0.8];
export const INDUSTRY_CURVE_NEW: readonly number[] = [0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.85, 1.0, 1.2, 1.2, 1.2, 1.2,
  1.2, 1.2, 1.2, 1.2, 1.2, 1.1, 1.0, 0.9, 0.8, 0.75, 0.7, 0.7];

// --- Producers ----------------------------------------------------------
export const RATED: Readonly<Record<number, number>> = {
  [Kind.COAL]: 9.0,
  [Kind.WIND]: 5.0,
  [Kind.SOLAR]: 5.0,
  [Kind.BATTERY]: 4.0, // charge/discharge power
  [Kind.IMPORT]: 2.5,
  [Kind.NUCLEAR]: 6.0,
  [Kind.GAS]: 3.0,
  [Kind.ELECTROLYSER]: 3.0, // GW of surplus it can take in
};
/** Play-test 4: "damit man doch Kohle-Kraftwerke, LNG-Tower oder Atomkraftwerke
 * nutzen muss". A gas plant (LNG) runs after the imports and before coal,
 * smaller than a new coal plant, and burns this share of coal's CO₂ per GWh. */
export const GAS_CO2_PER_GWH = 0.4;
/** Play-test 2: "import over lines to the neighbours, at night we are lost".
 * Two fixed border points deliver green power (Scandinavian wind and water,
 * Alpine hydro) day and night, but only this much per day each, so they
 * help through a night without replacing your own parks. Refilled at midnight. */
export const IMPORT_DAY_GWH = 15.0;
/** New rules: that much more per border point with every further day. Demand
 * more than triples over the week, and 15 GWh were half an hour of it in the
 * dark lull, when the import is needed most (Henrik, 2026-12-18). */
export const IMPORT_DAY_MORE = 10.0;
/** Countries: green power left after the storage is charged goes to the
 * border points instead of being curtailed, at most RATED[IMPORT] each and
 * this much per day each. Points at the end (game/score.ts), no money. */
export const EXPORT_DAY_GWH = 15.0;
/** A coal plant the player builds: smaller than the old ones on the map. */
export const NEW_COAL_RATED = 4.0;
/** Play-test 2 and the bot: at night the game was lost because 18 GWh could
 * not carry the day's surplus into the night. 40 GWh at 4 GW lasts 10 hours. */
export const BATTERY_CAPACITY = 40.0; // GWh
/** Sven, 2026-12-17: "storage should lose some percent per hour, else you can
 * save power forever; not too strong". This share of what is stored is lost
 * per game hour (about 11 % a day). New rules only. */
export const BATTERY_LOSS_PER_HOUR = 0.005;
/** Wind: play-test 2 found 70 % -> 10 % within hours exaggerated. Slower
 * changes, a narrower range, and a look ahead in the left panel. */
export const WIND_NOISE_FREQUENCY = 0.035;
export const WIND_SWING = 0.65;
export const WIND_MIN = 0.15;
export const WIND_MAX = 0.95;
export const WIND_FORECAST_HOURS = 6.0;
/** Play-test 4: "mehr Curve Balls", but "mehr Strategie als Glück". Once a
 * game, always at the same time and told from the start: a Dunkelflaute
 * (cold, still and grey) from day 5, 6:00. Play-test 5: "I thought the
 * Dunkelflaute would be shorter, with two smaller ones on days 3 and 6":
 * 24 hours instead of 36. Wind and sun drop to
 * these shares; Speicher, imports and the fossil plants have to carry it. */
export const LULL_DAY = 5;
export const LULL_FROM_HOUR = 6.0;
export const LULL_HOURS = 24.0;
/** Play-test 4 ("the Dunkelflaute is too hard"): 25 % weaker. Wind drops by
 * 60 % instead of 80 %, sun by 50 % instead of 65 %. */
export const LULL_WIND = 0.4;
export const LULL_SUN = 0.4;
/** Henrik, 2026-12-17 ("I don't want it to be luck"): under the new rules the
 * lull's wind no longer follows the seed's weather (that made it 3× weaker or
 * stronger by chance, the biggest single luck source the agents found). It
 * sits at LULL_WIND_EVEN with only a small wobble of ±LULL_WIND_WOBBLE. */
export const LULL_WIND_EVEN = 0.12;
export const LULL_WIND_WOBBLE = 0.035;
/** Homes need this much more power during the (cold) Dunkelflaute. */
export const LULL_COLD = 1.1;
/** Play-test 4: instead, smaller wind dips spread over the week (in the wind
 * forecast like all weather, told at the start). Start day and hour, hours. */
export const WIND_DIPS: readonly { day: number; from: number; hours: number }[] = [
  { day: 3, from: 15.0, hours: 9.0 },
  { day: 6, from: 20.0, hours: 9.0 },
];
export const WIND_DIP = 0.55;
/** Play-test 2: 1.5 GW per roof package felt like half a town. Now 0.75 GW. */
export const BUERGER_PV_RATED = 0.75;

/** Coal: 1 GWh lignite is roughly 1 kt CO2. Budget for the whole week. */
export const CO2_BUDGET_GWH = 1500.0;

// --- Lines --------------------------------------------------------------
/** Play-test 4: "a middle step between small lines and HVDC" (asked three
 * times). These are the classic rules' numbers; this game's own are in
 * LINE_CAPACITY_NEW. */
export const LINE_CAPACITY: Readonly<Record<number, number>> = { [LineSize.SMALL]: 3.0, [LineSize.MEDIUM]: 6.0, [LineSize.BIG]: 8.0 };
export const LINE_NAMES: Readonly<Record<number, string>> = {
  [LineSize.SMALL]: L("Kleine Trasse", "Small line"),
  [LineSize.MEDIUM]: L("Mittlere Trasse", "Middle line"),
  [LineSize.BIG]: L("Große Trasse (HGÜ)", "Big line (HVDC)"),
};
/** For English sentences ("Build middle line"). */
export const LINE_NAMES_EN: Readonly<Record<number, string>> = {
  [LineSize.SMALL]: "small line",
  [LineSize.MEDIUM]: "middle line",
  [LineSize.BIG]: "big line (HVDC)",
};
/** Small, middle, big: a line can be upgraded to a later size. */
export const LINE_ORDER: readonly LineSize[] = [LineSize.SMALL, LineSize.MEDIUM, LineSize.BIG];
export function lineRank(size: number): number {
  return LINE_ORDER.indexOf(size as LineSize);
}
/** Usable share lost per km. HGUE (big) loses less, as in reality. */
export const LOSS_PER_KM: Readonly<Record<number, number>> = { [LineSize.SMALL]: 0.0008, [LineSize.MEDIUM]: 0.0006, [LineSize.BIG]: 0.0004 };
export const MIN_EFFICIENCY = 0.55;
/** Play-test 4: "Kleine Städte sollten immer mit einer kleinen Trasse verbunden
 * werden" (a 2.9 GW line to a 3 GW town is "doof"). With this game's rules a
 * small line carries 4.5 GW and keeps at least 4.1 GW over any length: one
 * line always covers a town of up to 2.5 GW base demand, even at the evening
 * peak on day 7 (2.5 * 1.35 * 1.2 = 4.05). */
export const SMALL_LINE_CAPACITY = 4.5;
export const SMALL_LINE_MIN_GW = 4.1;
/** The middle line keeps at least this much over any length (as the small one). */
export const MEDIUM_LINE_MIN_GW = 8.1;
/** Sven, 2026-12-19 (brief 0.8, L1): every size carries twice the one below.
 * With 6 and 8 GW two middle lines (12 GW) traded for one HVDC of 8 GW: a trade
 * up lost capacity. */
export const LINE_CAPACITY_NEW: Readonly<Record<number, number>> = { [LineSize.SMALL]: SMALL_LINE_CAPACITY, [LineSize.MEDIUM]: 9.0, [LineSize.BIG]: 18.0 };
/** The free automatic links (parks, Speicher, Umspannwerke) before loss, all the
 * same. They keep the 6 GW of the old middle line and lose power like one. */
export const AUTO_LINK_GW = 6.0;
/** Play-test 4: the Umspannwerk should be worth more than a town as a junction.
 * It transforms up, so a line that ends at one loses only this share of its
 * usual loss (half). */
export const HUB_LOSS_FACTOR = 0.5;
/** Play-test 4: "the Umspannwerk must be worth more than connections, e.g.
 * lines at it carry more". A line built to an Umspannwerk carries this much
 * more (GW), on top of the halved loss. Not the free automatic links. */
export const HUB_CAPACITY_BONUS = 1.0;
export const MAX_PARALLEL = 3;
/** Parks per good zone. */
export const ZONE_SLOTS = 4;
/** Parks closer than this (about 55 km) connect by themselves. */
export const AUTO_LINK_PX = 40.0;
/** A new park skips a free link that is at most this much shorter than the
 * way over a nearer park it also joins (play-test 4: no cable over another). */
export const AUTO_LINK_DETOUR = 1.2;
/** Play-test 2: the Umspannwerk had no value of its own (a town works as a
 * junction too). Now it distributes for free: it links itself to towns and
 * industry within this distance, also to areas that appear there later,
 * and parks next to it (AUTO_LINK_PX) join it like a park cluster. */
export const HUB_LINK_PX = 60.0;
/** An Umspannwerk or Speicher placed this close to a line is put into it. */
export const SPLIT_SNAP_PX = 8.0;
/** Routes keep this distance from places other than their two ends, so a
 * line never looks connected to a town it only passes. */
export const ROUTE_NODE_CLEARANCE = 18.0;
export const KM_PER_PX = 1.39;

// --- Economy ------------------------------------------------------------
/** Everything is built from the inventory; upgrades and rewards refill it. */
export const START_INVENTORY_TOKENS: Readonly<Inventory> = {
  line_small: 6, line_big: 2, wind: 3, solar: 2, battery: 1, hub: 2, buerger_pv: 0, coal: 1,
};

// --- Strompreis ---
// Sven and Henrik, 2026-12-18: the power price is a brake on building, not
// money. Every build pushes it up, and it falls again hour by hour: fast with
// much wind and sun, slowly in a lull (Henrik, 2026-12-18: with a fall only at
// midnight everything was built in the morning and then nothing). At PRICE_MAX
// no power plant of any kind, electrolyser or roof solar can be built and no
// old plant shut down until it has fallen enough; what keeps a town on the grid
// always can (PRICE_ALWAYS).
// The stock says what you can build, the price how fast. New rules only.
export const PRICE_BASE = 20.0;
export const PRICE_MAX = 45.0;
/** ct the price falls per hour without any wind and sun, and what full wind
 * at full sun adds. An average day gives about 19 ct back: with
 * lines that cost their length the human-like bots then win as often as with
 * the first price; with 13 ct whoever builds wind first lost too often. */
export const PRICE_FALL = 0.4;
export const PRICE_FALL_WEATHER = 1.0;
/** Lines cost by their length (Henrik, 2026-12-18: they were free at the limit,
 * whatever their length): PRICE_CT is for PRICE_LINE_KM, a short one costs less,
 * a long one more, within these factors. A town in trouble can always get one:
 * lines go above PRICE_MAX, up to PRICE_TOP, and everything else waits longer. */
export const PRICE_LINE_KM = 140.0;
export const PRICE_LINE_MIN = 0.3;
export const PRICE_LINE_MAX = 2.5;
export const PRICE_TOP = 60.0;
/** ct a build may be short of room: the screen shows one decimal. */
export const PRICE_ROUND = 0.05;
/** ct per piece, by inventory key. Wind 4 (was 5), gas 2.5 (1.5), coal 3 (2),
 * Henrik 2026-12-18: "the prices do not feel good". Playtests called wind dear
 * and gas cheap for what they give; green builders stood at the limit most. */
export const PRICE_CT: Readonly<Record<string, number>> = {
  wind: 4.0, solar: 2.5, battery: 1.5, electrolyser: 1.5, gas: 2.5, coal: 3.0,
  line_big: 2.5, hub: 0.5, line_medium: 1.0, line_small: 0.5, buerger_pv: 0.5,
};
/** ct for shutting down an old plant. */
export const PRICE_SHUTDOWN = 5.0;
/** Share of the ct a piece really added that demolishing it takes off the price
 * again (Sven, 2026-12-19: moving things around is possible, but not free). */
export const PRICE_DEMOLISH_BACK = 0.5;
/** The way out of a looming blackout: always allowed, also at PRICE_MAX (the
 * price then stays at the limit; only lines go above it). Gas and coal were in
 * here too, so at the limit only fossil plants could be built (Sven,
 * 2026-12-19). Without them the human-like bots win as often as before (732 of
 * 840 games, was 728). Lines and storage stay: with them in stock but not
 * allowed the bots lost nearly every game. */
export const PRICE_ALWAYS: ReadonlySet<string> = new Set(["line_small", "line_medium", "line_big", "hub", "battery"]);

/** "2,5" or "5": ct as the game writes them. */
export function ctText(ct: number): string {
  const t = String(Math.round(ct * 10) / 10);
  return L(t.replace(".", ","), t);
}

/** With the price as the brake, games start with fewer pieces... */
export const START_LESS: Readonly<Inventory> = { wind: 1, solar: 1, line_big: 1, line_medium: 1, hub: 1 };
/** ...and every evening (1st to 6th) delivers some, on top of the cards. The
 * 3rd and 4th bring a gas plant each: who got no gas card had no chance in the
 * dark lull, and that was luck (Sven, Ben, 2026-12-18). Every one has a small
 * line: in the playtests (four agents, eight tactics of bots) new areas stayed
 * dark because no line was left, far more often than the price was in the way. */
export const DAILY_DELIVERY: readonly Inventory[] = [
  { wind: 1, line_big: 1, line_small: 1 },
  { solar: 1, hub: 1, line_small: 2 },
  { gas: 1, battery: 1, line_medium: 1, line_small: 1 },
  { gas: 1, wind: 1, line_small: 2 },
  { solar: 1, line_medium: 1, line_small: 1 },
  { battery: 1, line_small: 2 },
];

/** Middle lines every new game starts with, in place of as many small ones
 * (new rules, play-test 4). */
export const MEDIUM_START = 2;
/** Gas plants in stock at the start (new rules; play-test 4 gave one). */
export const START_GAS = 0;

/** Reward when the player shuts a coal plant down. */
/** Roadmap 6: an old coal plant that ran below this share of its full power
 * yesterday gets a hint in the evening that shutting it down looks safe. */
export const COAL_IDLE_SHARE = 0.25;
/** Play-test 5: "you can switch everything to renewables at once; there is
 * no conflict between the existing system and new chances". The old coal
 * plants on the map run at least this share of their power (contracts, heat
 * for the towns) until they are shut down; their base load goes before wind
 * and sun. New rules only; a self-built coal plant has none. */
export const COAL_BASE_SHARE = 0.25;
/** Play-test 5: "rewards come too easily, several at once". An achievement
 * still lights up at once, but its reward waits in a queue; each evening
 * delivers this many, oldest first. New rules only. */
export const REWARDS_PER_EVENING = 2;
/** Play-test 6: the Dunkelflaute is announced this many hours ahead (noon the
 * day before), while the sun can still fill storage. */
export const LULL_WARN_HOURS = 18;
export const COAL_SHUTDOWN_REWARD: Readonly<Inventory> = { line_small: 2, wind: 1 };
/** Sven, 2026-12-17: "the bonus for a coal plant is much too strong" (Poland:
 * 4 small lines and 2 wind farms per plant). New rules: one line less, so
 * Poland's double aid is 2 lines and 2 wind farms (Rules.shutdownReward). */
export const COAL_SHUTDOWN_REWARD_NEW: Readonly<Inventory> = { line_small: 1, wind: 1 };

/** Play-test 4: "Kleine Trassen in größere Trassen umtauschen können". This
 * many small lines in the inventory trade for one HGÜ. Classic rules only: the new ones go step by
 * step (LINE_TRADES), and no step loses capacity (LINE_CAPACITY_NEW). */
export const TRADE_SMALL_FOR_BIG = 2;

/** Play-test 5: "two small lines into one medium, two medium into one HVDC".
 * Each trade: `n` lines of `from` in the stock for one of `to`. New rules
 * have the two steps; classic keeps small -> HVDC. */
export type LineTrade = "small_big" | "small_medium" | "medium_big" | "big_medium" | "medium_small";
/** `n` of `from` give `get` (default 1) of `to`. Sven, 2026-12-17: "Trassen
 * beliebig tauschen, auch wieder zurück von den Großen": the way back too. */
export const LINE_TRADES: Readonly<Record<LineTrade, { from: string; to: string; n: number; get?: number }>> = {
  small_big: { from: "line_small", to: "line_big", n: TRADE_SMALL_FOR_BIG },
  small_medium: { from: "line_small", to: "line_medium", n: 2 },
  medium_big: { from: "line_medium", to: "line_big", n: 2 },
  big_medium: { from: "line_big", to: "line_medium", n: 1, get: 2 },
  medium_small: { from: "line_medium", to: "line_small", n: 1, get: 2 },
};

/** Undo: actions younger than this (game hours) can be taken back, at most
 * UNDO_MAX of them. While paused no time passes, so everything stays undoable. */
export const UNDO_HOURS = 2.0;
export const UNDO_MAX = 20;
/** Henrik, 2026-12-18: coal plants were carried from one short town to the
 * next (demolish, take the piece back, build again). New rules: a coal or gas
 * plant stays where it is built. Demolishing gives no piece back, it cannot
 * be moved, and undo works only this many game hours after building. */
export const PLANT_UNDO_HOURS = 0.5;

/** Every new area brings one small line, so it can always be connected. */
export const NEW_AREA_GIFT: Readonly<Inventory> = { line_small: 1 };
/** New rules give the gift to every NEW_AREA_GIFT_EVERY-th new area, or when no
 * line is left (LINE_KEYS). It was 3 (play-test 4: "too many free lines"). Now
 * every town brings its line again (Sven, 2026-12-19, brief 0.8, L3): with fewer
 * pieces at the start, beginners lost games to towns they could not connect. */
export const NEW_AREA_GIFT_EVERY = 1;
/** The stock's lines: with none of them left, every new area brings its line. */
export const LINE_KEYS = ["line_small", "line_medium", "line_big"] as const;
/** Play-test 4: a new area is not counted short for this many game hours. */
export const NEW_PLACE_GRACE_HOURS = 1.0;
/** A new area keeps this far from lines (px) and moves at most SPAWN_SHIFT_MAX
 * to find such a spot (play-test 2: towns appeared on top of lines). */
export const SPAWN_LINE_CLEARANCE = 14.0;
export const SPAWN_SHIFT_MAX = 40.0;
/** New rules (Henrik, 2026-12-18: "sometimes the areas are above each other"):
 * the circles of two places touch below this distance (px), so a new area
 * looks for this much room, up to SPAWN_SHIFT_FAR away when it is crowded. */
export const SPAWN_GAP = 46.0;
/** The least room before it moves far away: a bit more than a player's own
 * building needs (20 px). */
export const SPAWN_GAP_TIGHT = 26.0;
export const SPAWN_SHIFT_FAR = 160.0;

// --- Daily rewards ---------------------------------------------------------
export interface SupplyItem {
  id: string;
  title: string;
  doubleTitle?: string;
  text: string;
  give: Inventory;
}

/** After each day the player picks one small supply item AND one upgrade. */
export const DAILY_SUPPLY: readonly SupplyItem[] = [
  { id: "s_wind", title: L("+1 Windpark", "+1 wind farm"), doubleTitle: L("+2 Windparks", "+2 wind farms"), text: L("Stark im Norden und auf See.", "Strong in the north and at sea."), give: { wind: 1 } },
  { id: "s_solar", title: L("+1 Solarpark", "+1 solar farm"), doubleTitle: L("+2 Solarparks", "+2 solar farms"), text: L("Stark im Süden, nachts nichts.", "Strong in the south, nothing at night."), give: { solar: 1 } },
  { id: "s_lines", title: L("+2 kleine Trassen", "+2 small lines"), doubleTitle: L("+4 kleine Trassen", "+4 small lines"), text: L("Für neue Verbindungen.", "For new connections."), give: { line_small: 2 } },
  { id: "s_battery", title: L("+1 Speicher", "+1 storage"), doubleTitle: L("+2 Speicher", "+2 storage"), text: L("Bringt Strom vom Tag in die Nacht.", "Carries power from day into night."), give: { battery: 1 } },
];

// --- Öko-Korridor ----------------------------------------------------------
/** Each day's share of green power (wind, sun, storage) decides the next pick.
 * Day 1 has no effect: the grid starts on coal, a penalty there is unfair. */
export const ECO_FROM_DAY = 2;
export const ECO_LOW = 0.4;
export const ECO_HIGH = 0.7;
export const EcoTier = { LOW: 0, NORMAL: 1, HIGH: 2 } as const;
export type EcoTier = (typeof EcoTier)[keyof typeof EcoTier];
/** Upgrades offered per tier. HIGH also doubles the supply pick. */
export const ECO_CHOICES: readonly number[] = [2, 3, 4];

/** Play-test 2: "no pressure to shut coal down" (44 % coal, three coal plants
 * built). The evening result now also looks at CO₂: a day that burns more
 * than its share of the week's budget (budget / 7) drops one step. */
export const ECO_CO2_DAY_LIMIT = 1.0;

// --- Erfolge -----------------------------------------------------------------
export interface Achievement {
  id: string;
  title: string;
  text: string;
  reward: string;
  give?: Inventory;
  co2Budget?: number;
  /** Badge family (ACHIEVEMENT_FAMILIES) and its step: 1 bronze, 2 silver, 3 gold. */
  family: string;
  tier: 1 | 2 | 3;
  /** What to do while open ("4 Solarparks bauen"); `text` says what was done. */
  goal: string;
}

export interface AchievementFamily {
  id: string;
  title: string;
  /** A CardIcon / ToolIcon name for the badge. */
  icon: string;
}

/** Play-test 3: "Mehr Achievements + Bilder/Icons dazu - Bronze/Silber/Gold".
 * Each family has three steps; the first three (solar_2, eco_day, coal_off)
 * are the old achievements, unchanged, as bronze. */
export const ACHIEVEMENT_FAMILIES: readonly AchievementFamily[] = [
  { id: "sun", title: L("Sonnenseite", "Sunny Side"), icon: "solar" },
  { id: "wind", title: L("Rückenwind", "Tailwind"), icon: "wind" },
  { id: "eco", title: L("Grüner Tag", "Green Day"), icon: "eco" },
  { id: "coal", title: L("Kohleausstieg", "Coal Phase-out"), icon: "coal" },
  { id: "storage", title: L("Speicherkraft", "Storage Power"), icon: "battery" },
  { id: "days", title: L("Durchhalten", "Stay the Course"), icon: "clock" },
  // Henrik: "wenn du ganz viel exportierst, bist du Exporter".
  { id: "export", title: L("Exportweltmeister", "Export Champion"), icon: "big_line" },
];
/** An Exporttag: at least this share of the whole country's export limit of the day went abroad. */
export const EXPORT_DAY_SHARE = 0.5;
export const TIER_NAMES: Readonly<Record<number, string>> = { 1: L("Bronze", "Bronze"), 2: L("Silber", "Silver"), 3: L("Gold", "Gold") };

/** Each one unlocks once per game and gives its reward right away. */
export const ECO_DAY_SHARE = 0.5;
export const ECO_DAY_SILVER = 0.7;
export const ECO_DAY_GOLD = 0.85;
export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: "solar_2", family: "sun", tier: 1, title: L("Sonnenseite", "Sunny Side"), text: L("2 Solarparks gebaut", "2 solar farms built"), goal: L("2 Solarparks bauen", "Build 2 solar farms"), reward: L("+1 Solarpark", "+1 solar farm"), give: { solar: 1 } },
  { id: "eco_day", family: "eco", tier: 1, title: L("Grüner Tag", "Green Day"), text: L("Ein ganzer Tag über 50 % Ökostrom", "A whole day above 50 % green power"), goal: L("Einen ganzen Tag über 50 % Ökostrom", "A whole day above 50 % green power"), reward: L("CO₂-Budget +10 %", "CO₂ budget +10 %"), co2Budget: 150.0 },
  { id: "coal_off", family: "coal", tier: 1, title: L("Kohleausstieg", "Coal Phase-out"), text: L("Ein altes Kohlekraftwerk abgeschaltet", "An old coal plant shut down"), goal: L("Ein altes Kohlekraftwerk abschalten", "Shut down an old coal plant"), reward: L("+1 Speicher", "+1 storage"), give: { battery: 1 } },
  { id: "solar_4", family: "sun", tier: 2, title: L("Sonnenseite", "Sunny Side"), text: L("4 Solarparks gebaut", "4 solar farms built"), goal: L("4 Solarparks bauen", "Build 4 solar farms"), reward: L("+1 Solarpark", "+1 solar farm"), give: { solar: 1 } },
  { id: "solar_6", family: "sun", tier: 3, title: L("Sonnenseite", "Sunny Side"), text: L("6 Solarparks gebaut", "6 solar farms built"), goal: L("6 Solarparks bauen", "Build 6 solar farms"), reward: L("+1 Speicher", "+1 storage"), give: { battery: 1 } },
  { id: "wind_2", family: "wind", tier: 1, title: L("Rückenwind", "Tailwind"), text: L("2 Windparks gebaut", "2 wind farms built"), goal: L("2 Windparks bauen", "Build 2 wind farms"), reward: L("+1 Windpark", "+1 wind farm"), give: { wind: 1 } },
  { id: "wind_4", family: "wind", tier: 2, title: L("Rückenwind", "Tailwind"), text: L("4 Windparks gebaut", "4 wind farms built"), goal: L("4 Windparks bauen", "Build 4 wind farms"), reward: L("+1 Windpark", "+1 wind farm"), give: { wind: 1 } },
  { id: "wind_sea_2", family: "wind", tier: 3, title: L("Rückenwind", "Tailwind"), text: L("6 Windparks am Netz, 2 davon auf See", "6 wind farms on the grid, 2 of them at sea"), goal: L("6 Windparks ans Netz bringen, 2 davon auf See", "Get 6 wind farms on the grid, 2 of them at sea"), reward: L("+1 große Trasse (HGÜ)", "+1 big line (HVDC)"), give: { line_big: 1 } },
  { id: "eco_day_70", family: "eco", tier: 2, title: L("Grüner Tag", "Green Day"), text: L("Ein ganzer Tag über 70 % Ökostrom", "A whole day above 70 % green power"), goal: L("Einen ganzen Tag über 70 % Ökostrom", "A whole day above 70 % green power"), reward: L("CO₂-Budget +10 %", "CO₂ budget +10 %"), co2Budget: 150.0 },
  { id: "eco_day_85", family: "eco", tier: 3, title: L("Grüner Tag", "Green Day"), text: L("Ein ganzer Tag über 85 % Ökostrom", "A whole day above 85 % green power"), goal: L("Einen ganzen Tag über 85 % Ökostrom", "A whole day above 85 % green power"), reward: L("CO₂-Budget +20 %", "CO₂ budget +20 %"), co2Budget: 300.0 },
  { id: "coal_off_2", family: "coal", tier: 2, title: L("Kohleausstieg", "Coal Phase-out"), text: L("Alle alten Kohlekraftwerke abgeschaltet", "All old coal plants shut down"), goal: L("Alle alten Kohlekraftwerke abschalten", "Shut down all old coal plants"), reward: L("+1 Speicher", "+1 storage"), give: { battery: 1 } },
  { id: "coal_off_all", family: "coal", tier: 3, title: L("Kohleausstieg", "Coal Phase-out"), text: L("Alle alten Kohlekraftwerke rechtzeitig abgeschaltet", "All old coal plants shut down in time"), goal: L("Alle alten Kohlekraftwerke bis zur Frist abschalten", "Shut down all old coal plants by the deadline"), reward: L("+1 große Trasse (HGÜ)", "+1 big line (HVDC)"), give: { line_big: 1 } },
  { id: "battery_2", family: "storage", tier: 1, title: L("Speicherkraft", "Storage Power"), text: L("2 Speicher gebaut", "2 storage units built"), goal: L("2 Speicher bauen", "Build 2 storage units"), reward: L("+1 kleine Trasse", "+1 small line"), give: { line_small: 1 } },
  { id: "battery_4", family: "storage", tier: 2, title: L("Speicherkraft", "Storage Power"), text: L("4 Speicher gebaut", "4 storage units built"), goal: L("4 Speicher bauen", "Build 4 storage units"), reward: L("+1 Umspannwerk", "+1 substation"), give: { hub: 1 } },
  { id: "battery_sea", family: "storage", tier: 3, title: L("Speicherkraft", "Storage Power"), text: L("4 Speicher am Netz, einer davon auf See", "4 storage units on the grid, one of them at sea"), goal: L("4 Speicher ans Netz bringen, einer davon auf See (Offshore-Zone)", "Get 4 storage units on the grid, one at sea (offshore zone)"), reward: L("+1 Speicher", "+1 storage"), give: { battery: 1 } },
  { id: "day_3", family: "days", tier: 1, title: L("Durchhalten", "Stay the Course"), text: L("Tag 3 erreicht", "Reached day 3"), goal: L("Tag 3 erreichen", "Reach day 3"), reward: L("+1 kleine Trasse", "+1 small line"), give: { line_small: 1 } },
  { id: "day_5", family: "days", tier: 2, title: L("Durchhalten", "Stay the Course"), text: L("Tag 5 erreicht", "Reached day 5"), goal: L("Tag 5 erreichen", "Reach day 5"), reward: L("+1 große Trasse (HGÜ)", "+1 big line (HVDC)"), give: { line_big: 1 } },
  { id: "export_1", family: "export", tier: 1, title: L("Exportweltmeister", "Export Champion"), text: L("Ein Exporttag", "One export day"), goal: L("An einem Tag die Hälfte des Export-Limits ins Ausland liefern", "Send half the export limit abroad in one day"), reward: L("+1 kleine Trasse", "+1 small line"), give: { line_small: 1 } },
  { id: "export_3", family: "export", tier: 2, title: L("Exportweltmeister", "Export Champion"), text: L("3 Exporttage", "3 export days"), goal: L("An 3 Tagen die Hälfte des Export-Limits ins Ausland liefern", "Send half the export limit abroad on 3 days"), reward: L("+1 große Trasse (HGÜ)", "+1 big line (HVDC)"), give: { line_big: 1 } },
  { id: "export_5", family: "export", tier: 3, title: L("Exportweltmeister", "Export Champion"), text: L("5 Exporttage", "5 export days"), goal: L("An 5 Tagen die Hälfte des Export-Limits ins Ausland liefern", "Send half the export limit abroad on 5 days"), reward: L("+1 Speicher", "+1 storage"), give: { battery: 1 } },
  // Sven, 2026-12-17: the last step of the week is "Weiter immer weiter".
  { id: "week", family: "days", tier: 3, title: L("Weiter immer weiter", "On and On"), text: L("Die ganze Woche geschafft", "Made it through the whole week"), goal: L("Die Woche schaffen", "Make it through the week"), reward: L("Ruhm und Ehre", "Fame and glory") },
];
/** The old three: the only ones when Sim.classicRules is on (Godot rules, golden traces). */
export const CLASSIC_ACHIEVEMENTS: ReadonlySet<string> = new Set(["solar_2", "eco_day", "coal_off"]);

export interface Upgrade {
  id: string;
  title: string;
  text: string;
  give?: Inventory;
  solarMult?: number;
  windMult?: number;
  smallBonus?: number;
  /** HGÜ lines get this much more capacity (GW). */
  bigBonus?: number;
  /** Not in the Godot game: left out of the pool under classic rules (golden traces). */
  newRules?: boolean;
  /** Roadmap 2, "Abendkarten mit Haken": a deal is stronger than a plain card
   * but has a catch. Every evening offers at least one (new rules only). */
  deal?: boolean;
  /** The catch, as shown on the card ("CO₂-Budget −10 %"). */
  catchText?: string;
  /** Tokens it costs; the deal is only offered when the stock has them. */
  take?: Inventory;
  /** Share of the CO₂ budget it costs (0.1 = the budget shrinks by 10 %). */
  co2BudgetCut?: number;
}

/** Three of these are offered each day. */
export const UPGRADES: readonly Upgrade[] = [
  { id: "big_line", title: L("+1 große Trasse (HGÜ)", "+1 big line (HVDC)"), text: L("Viel Kapazität. Kann auch eine kleine Trasse aufwerten.", "Lots of capacity. Can also upgrade a small line."), give: { line_big: 1 } },
  { id: "wind", title: L("+2 Windparks", "+2 wind farms"), text: L("Stark im Norden und auf See.", "Strong in the north and at sea."), give: { wind: 2 } },
  { id: "solar", title: L("+2 Solarparks", "+2 solar farms"), text: L("Stark im Süden, nachts nichts.", "Strong in the south, nothing at night."), give: { solar: 2 } },
  { id: "battery", title: L("+2 Speicher", "+2 storage"), text: L("Laden tagsüber, liefern abends und nachts.", "Charge by day, deliver in the evening and at night."), give: { battery: 2 } },
  { id: "hubs", title: L("+2 Umspannwerke, +2 kleine Trassen", "+2 substations, +2 small lines"), text: L("Knotenpunkte für Umwege und Verteilung.", "Junctions for detours and distribution."), give: { hub: 2, line_small: 2 } },
  { id: "buerger_pv", title: L("2× Bürger-PV", "2× rooftop solar"), text: L("Dächer von Wohngebieten: senkt den Bedarf am Tag.", "Roofs of residential areas: lowers daytime demand."), give: { buerger_pv: 2 } },
  { id: "solar_research", title: L("Solarforschung", "Solar research"), text: L("Alle Solarparks +20 %.", "All solar farms +20 %."), solarMult: 0.2 },
  { id: "wind_research", title: L("Größere Rotoren", "Bigger rotors"), text: L("Alle Windparks +15 %.", "All wind farms +15 %."), windMult: 0.15 },
  { id: "cables", title: L("Hochtemperaturseile", "High-temp cables"), text: L("Kleine und mittlere Trassen +1 GW Kapazität.", "Small and middle lines +1 GW capacity."), smallBonus: 1.0 },
  // Play-test 4: the middle line also comes in the evening.
  { id: "mid_lines", title: L("+2 mittlere Trassen", "+2 middle lines"), text: L("9 GW: zwischen klein und HGÜ. Werten auch eine kleine Trasse auf.", "9 GW: between small and HVDC. Can also upgrade a small line."), give: { line_medium: 2 }, newRules: true },
  // Play-test 4: "Verbesserung von HGÜ-Trassen ermöglichen".
  { id: "gas", title: L("+1 Gaskraftwerk", "+1 gas plant"), text: L("Flüssiggas (LNG): springt sofort an, halb so viel CO₂ wie Kohle. Für die Dunkelflaute.", "Liquefied gas (LNG): starts at once, half the CO₂ of coal. For the dark lull."), give: { gas: 1 }, newRules: true },
  { id: "superconductor", title: L("Supraleiter", "Superconductors"), text: L("HGÜ-Trassen +6 GW Kapazität.", "HVDC lines +6 GW capacity."), bigBonus: 6.0, newRules: true },
  // Roadmap 2: deals. The simulation showed the evening pick moved the score by
  // only ±3 points; a strong card with a real price makes the pick matter.
  { id: "deal_coal", title: L("Kohle-Deal", "Coal deal"), text: L("+1 Kohlekraftwerk und +3 kleine Trassen.", "+1 coal plant and +3 small lines."), catchText: L("CO₂-Budget −10 %", "CO₂ budget −10 %"), give: { coal: 1, line_small: 3 }, co2BudgetCut: 0.1, deal: true, newRules: true },
  { id: "deal_modules", title: L("Billig-Module", "Cheap modules"), text: L("+4 Solarparks auf einmal.", "+4 solar farms at once."), catchText: L("Alle Solarparks −10 %", "All solar farms −10 %"), give: { solar: 4 }, solarMult: -0.1, deal: true, newRules: true },
  // Play-test 5: with the HVDC line in the package the "cost" was none: two
  // small lines trade for one HVDC line anyway (TRADE_SMALL_FOR_BIG). Now the
  // parks come alone; the lines to bring them ashore are the player's own.
  { id: "deal_offshore", title: L("Offshore-Paket", "Offshore package"), text: L("+3 Windparks. Die Trassen dafür bringst du selbst mit.", "+3 wind farms. You bring the lines for them yourself."), catchText: L("Kostet 2 kleine Trassen", "Costs 2 small lines"), give: { wind: 3 }, take: { line_small: 2 }, deal: true, newRules: true },
  { id: "deal_lease", title: L("Speicher-Leasing", "Storage lease"), text: L("+3 Speicher.", "+3 storage."), catchText: L("Kostet 1 Windpark", "Costs 1 wind farm"), give: { battery: 3 }, take: { wind: 1 }, deal: true, newRules: true },
  { id: "deal_gas", title: L("Gas-Vertrag", "Gas contract"), text: L("+2 Gaskraftwerke.", "+2 gas plants."), catchText: L("CO₂-Budget −8 %", "CO₂ budget −8 %"), give: { gas: 2 }, co2BudgetCut: 0.08, deal: true, newRules: true },
  { id: "deal_permit", title: L("Eilgenehmigung Netz", "Fast-track grid"), text: L("+2 HGÜ-Trassen und +2 Umspannwerke.", "+2 HVDC lines and +2 substations."), catchText: L("Alle Windparks −10 % (Auflagen)", "All wind farms −10 % (conditions)"), give: { line_big: 2, hub: 2 }, windMult: -0.1, deal: true, newRules: true },
];

// --- Forschung (new rules) ---------------------------------------------------
/** Ben and Henrik, 2026-12-18: whether you got the superconductor or a gas
 * plant was luck. Every evening the player sets a goal from this open list, the
 * next day it is researched, and that evening (or a later one) they decide
 * which of its two uses they want. The four lasting improvements are only here,
 * no longer among the shuffled cards. */
export interface Research {
  id: string;
  title: string;
  text: string;
  /** What the finished goal can become; applied like a card. */
  uses: readonly [Upgrade, Upgrade];
}
const card = (id: string): Upgrade => UPGRADES.find((u) => u.id === id)!;
export const RESEARCH: readonly Research[] = [
  { id: "r_gas", title: L("Gasturbinen", "Gas turbines"), text: L("Reserve für die Dunkelflaute.", "Reserve for the dark lull."), uses: [
    { id: "gas", title: L("+2 Gaskraftwerke", "+2 gas plants"), text: L("Springen sofort an, brauchen CO₂-Budget.", "Start at once, use CO₂ budget."), give: { gas: 2 } },
    { id: "battery", title: L("+1 Gaskraftwerk, +1 Speicher", "+1 gas plant, +1 storage"), text: L("Weniger Reserve, dafür ein Puffer für jede Nacht.", "Less reserve, but a buffer for every night."), give: { gas: 1, battery: 1 } },
  ] },
  { id: "r_battery", title: L("Speichertechnik", "Storage technology"), text: L("Für Nächte und Flauten.", "For nights and lulls."), uses: [
    { id: "battery", title: L("+2 Speicher", "+2 storage"), text: L("Laden tagsüber, liefern abends und nachts.", "Charge by day, deliver in the evening and at night."), give: { battery: 2 } },
    { id: "s_h2", title: L("+1 Speicher, +1 Elektrolyseur", "+1 storage, +1 electrolyser"), text: L("Überschuss wird zu Wasserstoff fürs Gas.", "Surplus becomes hydrogen for gas."), give: { battery: 1, electrolyser: 1 } },
  ] },
  { id: "superconductor", title: L("Supraleiter", "Superconductors"), text: L("Für volle HGÜ-Trassen.", "For full HVDC lines."), uses: [
    card("superconductor"),
    { id: "big_line", title: L("+1 große Trasse (HGÜ)", "+1 big line (HVDC)"), text: L("Ein neuer Weg statt dickerer alter.", "A new route instead of thicker old ones."), give: { line_big: 1 } },
  ] },
  { id: "cables", title: card("cables").title, text: L("Für kleine und mittlere Trassen.", "For small and middle lines."), uses: [
    card("cables"),
    { id: "mid_lines", title: L("+2 mittlere Trassen", "+2 middle lines"), text: L("Neue Wege statt dickerer alter.", "New routes instead of thicker old ones."), give: { line_medium: 2 } },
  ] },
  { id: "wind_research", title: card("wind_research").title, text: L("Mehr Strom aus Wind.", "More power from wind."), uses: [
    card("wind_research"),
    { id: "wind", title: L("+1 Windpark", "+1 wind farm"), text: L("Lohnt sich, wenn du erst wenige hast.", "Pays off while you have only a few."), give: { wind: 1 } },
  ] },
  { id: "solar_research", title: card("solar_research").title, text: L("Mehr Strom aus Sonne.", "More power from sun."), uses: [
    card("solar_research"),
    { id: "solar", title: L("+1 Solarpark", "+1 solar farm"), text: L("Lohnt sich, wenn du erst wenige hast.", "Pays off while you have only a few."), give: { solar: 1 } },
  ] },
];

// --- Colors: flat map (game look) + wooden board-game pieces (style 6a) ----
// Not used by the sim; kept as CSS hex strings for the UI.
export const C_SEA = "#dbe6ea";
export const C_LAND = "#f6f3ec";
export const C_BOARD = "#e7e2d7";
export const C_BORDER = "#c9c1b2";
export const C_MOUNTAIN = "#ddd5c6";
export const C_INK = "#3a2e22";
export const C_INK_SOFT = "#7a6a55";
export const C_GREEN = "#3f9e5e";
export const C_STORAGE = "#7a5bb5";
export const C_COAL = "#8a5a3a";
export const C_DANGER = "#c0392b";
export const C_DANGER_DARK = "#8a2219";
export const C_AMBER = "#e08a1e";
export const C_WIND = "#2d9cb3";
export const C_SOLAR = "#f0a32a";
export const C_IMPORT = "#4f9a8a";
export const C_NUCLEAR = "#7d8fa6";
export const C_GAS = "#3f7fbf";
/** Color(0.09, 0.12, 0.25) in GDScript. */
export const C_NIGHT = "#171f40";

// Pieces: [top, side]
export const PIECE: Readonly<Record<number, readonly [string, string]>> = {
  [Kind.HOUSING]: ["#c0533f", "#7d2f22"],
  [Kind.INDUSTRY]: ["#5f7590", "#3c4c60"],
  [Kind.COAL]: ["#3a3330", "#1d1917"],
  [Kind.WIND]: ["#f4f1ea", "#b9b2a2"],
  [Kind.SOLAR]: ["#2e4a78", "#1a2b47"],
  [Kind.BATTERY]: ["#7a5bb5", "#4b3574"],
  [Kind.HUB]: ["#e0bd6a", "#b08a35"],
  [Kind.IMPORT]: ["#4f9a8a", "#2f6157"],
  [Kind.NUCLEAR]: ["#d9d4c7", "#9d9789"],
  [Kind.GAS]: ["#dfe7ee", "#9aa8b5"],
  [Kind.ELECTROLYSER]: ["#e4f3ee", "#9cc2b6"],
};
export const C_STICK = ["#d9b07a", "#9c7244"] as const;
export const C_CABLE = ["#34363f", "#6a6e7c"] as const;
export const C_BLADE = "#2f7f7a";
export const C_STAMP = "#f3ead6";

// UI cards (cardboard)
export const C_CARD = "#f1e6cc";
export const C_CARD_IN = "#fff8e6";
export const C_CARD_EDGE = "#d6c39c";
export const C_PLATE = "#fbf3dc";
export const C_SLOT = "#e2cfa4";
export const C_KEYBG = "#e3d3ae";
export const C_TRACK = "#dccdaa";
export const C_CHIP = "#d9a441";
export const C_CHIP_SIDE = "#9c6f22";

// --- Screen layout -----------------------------------------------------------
export interface Rect2 {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const LEFT_PANEL: Rect2 = { x: 12, y: 12, w: 234, h: 696 };
export const BOARD: Rect2 = { x: 284, y: 8, w: 700, h: 704 };
export const BOARD_RADIUS = 16.0;
export const BALANCE: Rect2 = { x: 352, y: 12, w: 576, h: 72 };
/** Info card on the right, anchored to the bottom. */
export const INFO_CARD: Rect2 = { x: 1000, y: 0, w: 266, h: 0 };

/** Day-night loop of the scenery on the start screen (no game yet; "--bg" sets
 * its phase). In a game the scenery follows the game clock. */
export const BG_CYCLE_SECONDS = 480.0;

// --- Roadmap r1 ---
// Zwischenfälle am Tag (new rules only): a storm cuts a line, a plant fails,
// a city needs more power. Announced ahead so the player can react.
/** First day with incidents (day 1 is for learning the map). */
export const INCIDENT_FROM_DAY = 2;
/** Incidents per day: day INCIDENT_FROM_DAY gets one, later days one or two. */
export const INCIDENT_MAX_PER_DAY = 2;
/** Start hour of the day's first and second incident: [from, to], both included. */
export const INCIDENT_SLOTS: readonly (readonly [number, number])[] = [
  [10, 12],
  [15, 17],
];
/** Hours of warning before an incident starts: [from, to]. */
export const INCIDENT_LEAD_HOURS: readonly [number, number] = [1, 2];
/** Henrik, 2026-12-17 (luck): extra warning hours on top, so there is time
 * to react; and no incident overlaps the Dunkelflaute (incidents.ts). */
export const INCIDENT_EXTRA_LEAD = 2;
/** How long each kind lasts (hours): [from, to]. */
export const STORM_HOURS: readonly [number, number] = [2, 4];
export const OUTAGE_HOURS: readonly [number, number] = [3, 5];
export const SPIKE_HOURS: readonly [number, number] = [2, 2];
/** Demand of the hit city during a spike: +30 % to +50 % (percent steps). */
export const SPIKE_PERCENT: readonly [number, number] = [30, 50];
/** A target is drawn from the busiest few candidates (busy line, busy plant, big city). */
export const INCIDENT_PICK_TOP = 3;

// --- Roadmap r3 ---
/** Wasserstoff aus Überschuss (new rules only): about 15 times more green power
 * was curtailed than exported. An Elektrolyseur takes green power that would
 * be curtailed (after storage and export) and fills one store for the whole
 * country; gas plants burn that hydrogen first, CO₂-free and counted as green.
 * The store counts GWh of power the gas plants get back: 10 GWh of surplus
 * make H2_EFFICIENCY * 10 GWh. */
export const H2_EFFICIENCY = 0.6;
/** GWh the country-wide hydrogen store holds (one gas plant for 20 hours). */
export const H2_CAP_GWH = 60.0; // per Elektrolyseur (Rules.h2Cap)
/** Hydrogen colour (map piece, H₂ meter, balance bar). */
export const C_H2 = "#3fae9a";
/** Every country starts with this many Elektrolyseure (new rules). Not only
 * the windy ones: test/start_mix.test.ts keeps all start stocks equal in size. */
export const H2_START = 1;
/** The evening supply card (new rules only, after the DAILY_SUPPLY cards). */
export const H2_SUPPLY: SupplyItem = {
  id: "s_h2",
  title: L("+1 Elektrolyseur", "+1 electrolyser"),
  doubleTitle: L("+2 Elektrolyseure", "+2 electrolysers"),
  text: L("Macht aus Überschuss Wasserstoff fürs Gaskraftwerk.", "Turns surplus into hydrogen for gas plants."),
  give: { electrolyser: 1 },
};

// --- Roadmap r4 ---
// Blackout in Stufen + Lastabwurf (new rules only). 47 of 55 lost games were a
// single city blacking out without warning. Now a short city first warns in
// yellow, then turns red with a countdown; the total time to the blackout is
// still FAIL_HOURS of full outage.
/** Pressure from which a city is red ("Blackout droht") and shows a countdown. */
export const BLACKOUT_RED_PRESSURE = 0.5;
/** Lastabwurf: an industry goes off the grid for this many game hours. */
export const SHED_HOURS = 3.0;
/** ...and can be switched off again this many hours after it is back. */
export const SHED_COOLDOWN_HOURS = 12.0;

// --- Roadmap r8 ---
// Kampagne mit Sternen: a small permanent start bonus from the stars of all
// countries (game/campaign.ts). New rules only; capped so it stays small.
export const CAMPAIGN_STARS_PER_LINE = 3;
export const CAMPAIGN_STARS_PER_BATTERY = 6;
export const CAMPAIGN_MAX_LINES = 4;
export const CAMPAIGN_MAX_BATTERIES = 2;
