// Port of scripts/sim/power_node.gd.
// One point in the grid: consumer, producer, storage or hub.
import { clampf } from "./gdmath";
import { Vec2 } from "./vec2";

export class PowerNode {
  id = 0;
  kind = 0;
  pos: Vec2 = Vec2.ZERO;
  name = "";
  /** Where the map label goes: below, left or right. */
  labelSide = "below";
  baseDemand = 0.0;
  siteFactor = 1.0;
  rooftopPv = 0.0;
  /** ct it (or, on a town, its roof solar) added to the Strompreis. */
  paidCt = 0.0;
  stored = 0.0;
  /** Speicher: GWh it holds; 0 means Config.BATTERY_CAPACITY (Pumpspeicher hold more). */
  capacity = 0.0;
  /** AKW: share of its power it ran at last step (it ramps slowly), and its
   * revision day (0: none). */
  level = 0.0;
  offDay = 0;
  /** Border points: GWh the neighbour still takes today (refilled at midnight). */
  exportLeft = 0.0;
  /** Unserved pressure 0..1. At 1 the area has a blackout: game over. */
  pressure = 0.0;
  spawnedAt = 0.0;
  /** Play-test 4: "a new town counts as unserved the moment it appears". Up to
   * this game hour a new area is not counted short and builds no pressure
   * (-1: none, every area at the start and the classic rules). */
  graceUntil = -1.0;
  /** Built by the player (only matters for coal: no Strukturhilfe on shutdown). */
  built = false;
  /** Coal: GWh delivered so far today, and how busy it was yesterday (share of
   * its full power over 24 h; -1 before the first evening). Roadmap 6: shows
   * the player when shutting a plant down is safe. */
  dayProduced = 0.0;
  lastDayShare = -1.0;
  /** Coal: the most it delivered so far today and yesterday (GW). Play-test 6:
   * "ran at only 25 %" hid that its evening reserve was what kept the grid up. */
  dayPeak = 0.0;
  lastDayPeak = -1.0;
  /** Power in GW; 0 means the default for the kind (Config.RATED). */
  rated = 0.0;

  // Results of the last flow solve (GW).
  demand = 0.0;
  available = 0.0;
  delivered = 0.0;
  /** delivered split by source, indexed like PowerLine.Source (green, storage,
   * coal). Filled by the flow solver; sums to delivered. */
  deliveredBy: number[] = [0.0, 0.0, 0.0];
  produced = 0.0;
  curtailed = 0.0;
  /** Positive: battery charging, negative: discharging. */
  batteryFlow = 0.0;
  /** Border points: green GW sent abroad in this solve. */
  exported = 0.0;
  /** Roadmap r3, Elektrolyseur: surplus green GW it takes in this solve. */
  h2In = 0.0;

  // Roadmap r4 (new rules only, src/sim/blackout.ts).
  /** 0 ok, 1 yellow (blackout risk), 2 red (countdown runs). */
  blackoutStage = 0;
  /** Lastabwurf: the industry is off the grid until this game hour, and can be
   * switched off again from shedReadyAt on. */
  shedUntil = 0.0;
  shedReadyAt = 0.0;
  /** GW switched off by Lastabwurf in the last solve (0 when not shed). */
  shedGw = 0.0;
  /** Gas plant switched on (Sven, 2026-12-17): runs before the storage, to
   * spare it for later. Off (standby): only when the storage is empty. */
  gasOn = false;

  isConsumer(): boolean {
    return this.kind === 0 || this.kind === 1; // INDUSTRY, HOUSING
  }

  servedRatio(): number {
    if (this.demand <= 0.001) return 1.0;
    return clampf(this.delivered / this.demand, 0.0, 1.0);
  }
}
