// How both measuring bots (bot_smart.ts, bot_smart_v1.ts) play with the
// Strompreis (Config.PRICE_*): the price allows about 13 ct of builds a day (it falls by the hour),
// so a good player decides what comes first instead of emptying the stock.
//   - most useful first: wind and sun on the first days, storage and gas
//     before and in the Dunkelflaute, parks again after it,
//   - 5 ct stay free for shutting down an old coal plant on a day when one
//     should go (the CO₂ budget runs ahead of the week, or the lull is over),
//   - a little stays free by day, so a short town can still get its line,
//   - with a full stock, evening cards that need no ct (research) are worth more.
import * as Config from "../src/sim/config";
import { Sim } from "../src/sim/sim";

const K = Config.Kind;
/** Tunable (the probes set them). */
export const PP = { fixKeep: 2.5, co2Ahead: 0.02 };

const lullEnd = (s: Sim): number => (s.lullFrom >= 0.0 ? s.lullFrom + Config.LULL_HOURS : 0.0);

/** True while today's ct for one shutdown should stay free. */
export function savesForShutdown(s: Sim): boolean {
  if (s.classicRules || s.oldCoalLeft() === 0 || s.lastShutdownDay === s.day() || s.hourOfDay() >= 21.0) return false;
  if (s.hourTotal >= lullEnd(s)) return true;
  // Not on the eve of the Dunkelflaute: the bots shut nothing down then.
  if (s.day() < 2 || s.hourTotal > s.lullFrom - 36.0) return false;
  const week = (s.hourTotal - Config.START_HOUR) / (Config.DAYS_TO_WIN * 24.0 - Config.START_HOUR);
  return s.co2Share() > week + PP.co2Ahead;
}

/** Whether a build from the stock still fits next to what should stay free. */
export function roomFor(s: Sim, kind: number): boolean {
  if (s.classicRules) return true;
  const keep = (savesForShutdown(s) ? Config.PRICE_SHUTDOWN : 0.0) + (s.hourOfDay() < 18.0 ? PP.fixKeep : 0.0);
  return s.priceRoom() >= Config.PRICE_CT[Sim.BUILD_KEYS[kind]] + keep - 1e-9;
}

/** What to build from the stock, most useful first. */
export function buildOrder(s: Sim): number[] {
  const toLull = s.lullFrom - s.hourTotal;
  if (toLull < 48.0 && s.hourTotal < lullEnd(s)) return [K.GAS, K.BATTERY, K.WIND, K.SOLAR];
  // By day 3 wind alone has nothing to fill the storage with: take turns.
  const n = (kind: number): number => [...s.nodes.values()].filter((x) => x.kind === kind).length;
  return n(K.SOLAR) < n(K.WIND) ? [K.SOLAR, K.WIND, K.BATTERY] : [K.WIND, K.SOLAR, K.BATTERY];
}

/** ct it would take to build everything in stock. */
export function stockCt(s: Sim): number {
  let ct = 0.0;
  for (const key in s.inventory) ct += (s.inventory[key] ?? 0) * (Config.PRICE_CT[key] ?? 0.0);
  return ct;
}

/** Extra worth of an evening card: one that needs no ct, while the stock
 * already holds more than two days can build. */
export function cardBonus(s: Sim, u: Config.Upgrade): number {
  if (s.classicRules || stockCt(s) < 25.0) return 0.0;
  if (u.give === undefined) return 2.5;
  // More of what already waits in stock helps little.
  let waiting = 0;
  for (const key in u.give) if (!key.startsWith("line")) waiting = Math.max(waiting, s.inventory[key] ?? 0);
  return -waiting;
}
