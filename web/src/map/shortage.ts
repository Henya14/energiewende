// Which towns and industries lack power right now, for the "fehlt" badge on
// the map, the red ring around it, and the name in the balance bar.
// One rule for all three (play-test: "hard to tell which city has not enough
// power"): a place is short when it gets less than Config.SERVED_RATIO of its
// demand, the same threshold the simulation uses for a blackout warning.
// Pure: reads the last flow solve, changes nothing.
import * as Config from "../sim/config";
import { Kind as K } from "../sim/config";
import { formatFixed } from "../sim/gdmath";
import type { PowerNode } from "../sim/power_node";
import type { Sim } from "../sim/sim";
import { L, placeName } from "../i18n";

export interface Short {
  id: number;
  name: string;
  /** GW the place is missing (demand − delivered). */
  missing: number;
}

/** A town or industry that gets less than SERVED_RATIO of its demand. */
export function isShort(n: PowerNode): boolean {
  return (n.kind === K.HOUSING || n.kind === K.INDUSTRY) && n.servedRatio() < Config.SERVED_RATIO;
}

/** All short places, the one missing most first (ties: lower id first, so the
 * order does not flicker between frames). */
export function shortPlaces(sim: Sim): Short[] {
  const out: Short[] = [];
  for (const n of sim.nodes.values()) {
    if (isShort(n)) out.push({ id: n.id, name: n.name, missing: Math.max(0, n.demand - n.delivered) });
  }
  out.sort((a, b) => (b.missing !== a.missing ? b.missing - a.missing : a.id - b.id));
  return out;
}

/** "Nürnberg", "Nürnberg und Dresden", "Nürnberg und 2 weiteren". */
export function placesText(list: readonly Short[]): string {
  if (list.length === 0) return "";
  const first = placeName(list[0].name);
  if (list.length === 1) return first;
  if (list.length === 2) {
    const second = placeName(list[1].name);
    return L(`${first} und ${second}`, `${first} and ${second}`);
  }
  const more = list.length - 1;
  return L(`${first} und ${more} weiteren`, `${first} and ${more} more`);
}

/** The bar's status when power is missing and the places are known:
 * "−0.4 GW in Nürnberg: Trassen fehlen". `gridProblem` is the balance's
 * diagnosis (power would be there, lines are missing). */
export function shortStatusText(missing: number, list: readonly Short[], gridProblem: boolean): string {
  const why = gridProblem ? L("Trassen fehlen", "lines missing") : L("zu wenig Kraftwerke", "too few plants");
  return `−${formatFixed(missing, 1)} GW in ${placesText(list)}: ${why}`;
}
