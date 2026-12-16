// The two weather curves of scripts/background.gd that the board shares with
// the scenery (Background.game_daylight, Background.rotor_speed). The scenery
// itself (background.gd) comes in a later milestone and will import these.
import { clampf, smoothstep } from "../sim/gdmath";

/** Weather changes are eased over this many seconds (Background.EASE_SECONDS). */
export const EASE_SECONDS = 1.5;

/** 1 = day, 0 = night, for a game hour of the day. */
export function gameDaylight(h: number): number {
  return smoothstep(4.8, 7.2, h) * (1.0 - smoothstep(16.8, 19.2, h));
}

/** Rotor speed factor for a wind value 0..1: still in a calm, about 1 at an
 * average breeze. Shared with the wind parks on the board. */
export function rotorSpeed(wind: number): number {
  return clampf((wind - 0.1) / 0.45, 0.0, 2.0);
}
