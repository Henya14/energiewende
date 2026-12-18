// The one-time gag in the Dunkelflaute (once per player, ever): game time stops, a stone figure floats
// in, and at BOOM every storage is full. The rule is here, without any DOM;
// picture and sound are in src/schabi (loaded only when it is switched on).
//
// The switch for the published game is BLESSING_LIVE in vite.config.ts. Local
// dev servers always have it.
import { batteryCapacity } from "../sim/rules";
import { Kind } from "../sim/config";
import * as Config from "../sim/config";
import type { Sim } from "../sim/sim";
import { readText, writeText, type StorageLike } from "./storage";

/** Animation seconds: the light explosion, and the end. */
export const BOOM = 10;
export const LENGTH = 20.5;
/** Animation seconds per real second (14 s in all). */
export const SPEED = 1.45;
/** Not before this many hours of the lull; then as soon as the storage is
 * below LOW, at the latest after LATEST_HOURS. */
const EARLIEST_HOURS = 6;
const LATEST_HOURS = 14;
const LOW = 0.4;

export interface Blessing {
  /** Animation seconds since the start. */
  t: number;
  /** Storage fill when it began, 0..1 (for the text). */
  before: number;
  /** The storage was filled (once, at BOOM or when skipped). */
  done: boolean;
}

/** Fill of all storage together, 0..1; -1 without any storage. */
export function storageShare(sim: Sim): number {
  let have = 0;
  let room = 0;
  for (const n of sim.nodes.values()) {
    if (n.kind !== Kind.BATTERY) continue;
    have += n.stored;
    room += batteryCapacity(n);
  }
  return room > 0 ? have / room : -1;
}

/** "1" once the gift was given: it never comes again in this browser, in no
 * game and no country. Where the browser refuses storage, sim.blessed still
 * keeps it to once a game. */
export const BLESSING_KEY = "energiewende.blessing.v1";

/** Read fresh each time, so another tab's gift counts here too. */
export function blessingSeen(storage: StorageLike | null): boolean {
  return readText(storage, BLESSING_KEY) === "1";
}

export function markBlessingSeen(storage: StorageLike | null): boolean {
  return writeText(storage, BLESSING_KEY, "1");
}

/** Whether the figure would come in this game now: only in the Dunkelflaute. */
export function blessingDue(sim: Sim): boolean {
  if (sim.blessed || sim.state !== "running" || !sim.inLull(sim.hourTotal)) return false;
  const share = storageShare(sim);
  if (share < 0) return false;
  const into = sim.hourTotal - sim.lullFrom;
  return into >= Math.min(LATEST_HOURS, Config.LULL_HOURS) || (into >= EARLIEST_HOURS && share < LOW);
}

/** Fills every storage and marks the game, in one go (no await between the
 * two): a save has both or neither, so a reload never gives it twice. */
export function bless(sim: Sim): void {
  if (sim.blessed) return;
  sim.blessed = true;
  for (const n of sim.nodes.values()) if (n.kind === Kind.BATTERY) n.stored = batteryCapacity(n);
}
