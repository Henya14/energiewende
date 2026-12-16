// Roadmap r4: Blackout in Stufen + Lastabwurf (new rules only).
//
// Play-test data: 47 of 55 lost games were one city blacking out without
// warning. The pressure rule itself stays as it is (Sim._book: FAIL_HOURS of
// full outage until the blackout). What is new is that it can be seen:
//   stage 1 (gelb): the city has blackout pressure, its ring flickers yellow;
//   stage 2 (rot):  pressure >= BLACKOUT_RED_PRESSURE, a red ring and a
//                   countdown of the game hours left, plus one toast that
//                   names Lastabwurf.
// Supply coming back lowers the pressure, so the stage walks back on its own.
//
// Lastabwurf: the player switches an industry off for SHED_HOURS, so its power
// reaches the city in danger. The switched-off GWh count as not delivered in
// the score (score.ts supplyShare), and the industry can be switched off again
// only SHED_COOLDOWN_HOURS after it is back.
import * as Config from "./config";
import { Kind as K } from "./config";
import { formatFixed } from "./gdmath";
import type { PowerNode } from "./power_node";
import type { Sim } from "./sim";
import { L, placeName } from "../i18n";

export const STAGE_OK = 0;
export const STAGE_YELLOW = 1;
export const STAGE_RED = 2;

/** The stage a consumer's pressure stands for. */
export function blackoutStage(n: PowerNode): number {
  if (n.pressure >= Config.BLACKOUT_RED_PRESSURE) return STAGE_RED;
  if (n.pressure > 0.0) return STAGE_YELLOW;
  return STAGE_OK;
}

/** Game hours until the blackout if the supply stays as in the last solve.
 * Infinity when the place is served (its pressure falls). Same formula as
 * Sim._book, so the countdown matches the real loss time. */
export function hoursToBlackout(n: PowerNode): number {
  if (!n.isConsumer()) return Infinity;
  const ratio = n.servedRatio();
  if (ratio >= Config.SERVED_RATIO) return Infinity;
  return ((1.0 - n.pressure) * Config.FAIL_HOURS) / (1.0 - ratio);
}

/** "2.5 h" (game hours, one decimal, never "0.0 h"). */
export function hoursText(h: number): string {
  return `${formatFixed(Math.max(0.1, h), 1)} h`;
}

/** Called by Sim._book after a consumer's pressure changed: stores the stage
 * and announces the step to red once (with Lastabwurf as the way out). */
export function stageTick(sim: Sim, n: PowerNode): void {
  if (sim.classicRules) return;
  const before = n.blackoutStage;
  n.blackoutStage = blackoutStage(n);
  if (n.blackoutStage === STAGE_RED && before !== STAGE_RED) {
    const h = hoursToBlackout(n);
    const left = Number.isFinite(h) ? hoursText(h) : hoursText(((1.0 - n.pressure) * Config.FAIL_HOURS));
    sim.events.push({
      text: L(
        `Blackout droht in ${n.name}: noch ${left}! Strom hinbringen oder Lastabwurf: eine Industrie anklicken und ${Config.SHED_HOURS} h vom Netz nehmen.`,
        `Blackout ahead in ${placeName(n.name)}: ${left} left! Bring power or use load shedding: click an industry and take it off the grid for ${Config.SHED_HOURS} h.`,
      ),
      pos: n.pos,
    });
  }
}

/** True while Lastabwurf keeps this industry off the grid. The step that ends
 * exactly at shedUntil still counts, so a shed lasts SHED_HOURS in full. */
export function isShed(sim: Sim, n: PowerNode): boolean {
  return !sim.classicRules && n.kind === K.INDUSTRY && n.shedUntil > 0.0 && sim.hourTotal <= n.shedUntil;
}

/** Hours the industry stays off (0 when it is on). */
export function shedLeft(sim: Sim, n: PowerNode): number {
  return isShed(sim, n) ? n.shedUntil - sim.hourTotal : 0.0;
}

/** Hours until Lastabwurf is possible again (0: possible now). */
export function cooldownLeft(sim: Sim, n: PowerNode): number {
  return Math.max(0.0, n.shedReadyAt - sim.hourTotal);
}

/** Sim._updatePowerValues, after the demand of the hour is known: a shed
 * industry takes nothing from the grid. */
export function applyShed(sim: Sim, n: PowerNode): void {
  n.shedGw = 0.0;
  if (!isShed(sim, n)) return;
  n.shedGw = n.demand;
  n.demand = 0.0;
}

/** GW switched off by Lastabwurf right now (all industries). */
export function shedNow(sim: Sim): number {
  let sum = 0.0;
  for (const n of sim.nodes.values()) sum += n.shedGw;
  return sum;
}

export interface ShedResult {
  ok: boolean;
  reason: string;
  label?: string;
}

/** Why Lastabwurf is not possible on node `id` now, or "" when it is. */
export function shedRefusal(sim: Sim, id: number): string {
  if (sim.classicRules || sim.state !== "running") return L("Lastabwurf geht gerade nicht.", "Load shedding is not possible right now.");
  const n = sim.nodes.get(id);
  if (n === undefined || n.kind !== K.INDUSTRY) return L("Lastabwurf geht nur bei Industrie.", "Only industry can shed load.");
  if (isShed(sim, n)) return L(`${n.name} ist schon vom Netz (noch ${hoursText(shedLeft(sim, n))}).`, `${placeName(n.name)} is already off the grid (${hoursText(shedLeft(sim, n))} left).`);
  const wait = cooldownLeft(sim, n);
  if (wait > 0.0) return L(`${n.name} kann erst in ${hoursText(wait)} wieder vom Netz.`, `${placeName(n.name)} can go off the grid again in ${hoursText(wait)}.`);
  return "";
}

/** Lastabwurf: switches the industry off for SHED_HOURS. Check and write in
 * one synchronous call, so a double click switches off once and the second
 * click gets the "schon vom Netz" answer. */
export function shedLoad(sim: Sim, id: number): ShedResult {
  const reason = shedRefusal(sim, id);
  if (reason !== "") return { ok: false, reason };
  const n = sim.nodes.get(id)!;
  n.shedUntil = sim.hourTotal + Config.SHED_HOURS;
  n.shedReadyAt = n.shedUntil + Config.SHED_COOLDOWN_HOURS;
  sim.solve(0.0); // the freed power flows to the others right away
  const label = L(
    `Lastabwurf: ${n.name} ist ${Config.SHED_HOURS} h vom Netz (${formatFixed(n.shedGw, 1)} GW frei). Kostet Versorgungspunkte.`,
    `Load shedding: ${placeName(n.name)} is off the grid for ${Config.SHED_HOURS} h (${formatFixed(n.shedGw, 1)} GW freed). Costs supply points.`,
  );
  return { ok: true, reason: "", label };
}
