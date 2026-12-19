// The scenery's numbers (scripts/background.gd without the drawing): the
// landscape in Godot's 1280x720 design space, the start screen's own light
// loop, and the eased light, wind and rotor angles. No DOM here, so the tests
// run it in Node; src/scenery/scenery.ts draws it.
import { BG_CYCLE_SECONDS } from "../sim/config";
import { TAU, fposmod, fround, lerpf, smoothstep } from "../sim/gdmath";
import { Rng } from "../sim/random";
import type { Sim } from "../sim/sim";
import { EASE_SECONDS, gameDaylight, rotorSpeed } from "../map/weather";

export const W = 1280.0;
export const H = 720.0;
export const SUN_POS = { x: 1170, y: 110 };
export const MOON_POS = { x: 1100, y: 96 };
/** The light has to change this much before sky and hills are drawn again. */
export const REDRAW_STEP = 0.004;

export interface Layer {
  base: number;
  amp: number;
  /** Tower height. */
  h: number;
  /** Turbine x positions. */
  xs: readonly number[];
  night: string;
  day: string;
}

/** Far to near. Turbine x positions sit where the panels leave the view open. */
export const LAYERS: readonly Layer[] = [
  { base: 520.0, amp: 26.0, h: 95.0, xs: [250.0, 1010.0, 1100.0, 1190.0, 1265.0], night: "#26304a", day: "#a9bfae" },
  { base: 590.0, amp: 30.0, h: 150.0, xs: [1050.0, 1215.0], night: "#1d2539", day: "#8aa592" },
  { base: 660.0, amp: 22.0, h: 230.0, xs: [258.0, 1130.0], night: "#151b2b", day: "#6f8b78" },
];

/** Hill line height (y, down) of a layer at design x (background.gd _hill). */
export function hill(L: Layer, x: number): number {
  return L.base + Math.sin(x * 0.006 + L.base) * L.amp + Math.sin(x * 0.017 + L.base * 0.3) * L.amp * 0.35;
}

/** The start screen's own loop: long calm plateaus, slow dawn and dusk. */
export function menuDaylight(time: number, phaseOffset: number): number {
  const p = fposmod(time / BG_CYCLE_SECONDS + phaseOffset, 1.0);
  return smoothstep(-0.3, 0.3, Math.cos(TAU * p));
}

/** Hour on the scenery clock; the menu loop has noon at phase zero. */
export function sceneryHour(time: number, phaseOffset: number, sim: Sim | null): number {
  return sim ? fposmod(sim.hourOfDay(), 24) : fposmod(12 + (time / BG_CYCLE_SECONDS + phaseOffset) * 24, 24);
}

export type MinimalSkyPalette = "day" | "warm" | "night";

/** A new palette advances from the bottom to the top of the sky. */
export function minimalSkyState(hour: number): { upper: MinimalSkyPalette; lower: MinimalSkyPalette; boundary: number } {
  const h = fposmod(hour, 24);
  const transition = (upper: MinimalSkyPalette, lower: MinimalSkyPalette, start: number, end: number) => ({
    upper, lower, boundary: Math.round((H + 48 - ((h - start) / (end - start)) * (H + 96)) / 4) * 4,
  });
  if (h >= 3 && h < 5.5) return transition("night", "warm", 3, 5.5);
  if (h >= 5.5 && h < 8) return transition("warm", "day", 5.5, 8);
  if (h >= 8 && h < 15.5) return { upper: "day", lower: "day", boundary: 0 };
  if (h >= 15.5 && h < 18.5) return transition("day", "warm", 15.5, 18.5);
  if (h >= 18.5 && h < 21) return transition("warm", "night", 18.5, 21);
  return { upper: "night", lower: "night", boundary: 0 };
}

export function minimalIsSun(hour: number): boolean {
  const h = fposmod(hour, 24);
  return h >= 5.5 && h < 18.5;
}

/** Both bodies rise from and set below the viewport, on alternating arcs. */
export function minimalCelestialPosition(hour: number, isSun: boolean): { x: number; y: number } {
  const progress = isSun
    ? Math.max(0, Math.min(1, (fposmod(hour, 24) - 5.5) / 13))
    : Math.max(0, Math.min(1, fposmod(hour - 18.5, 24) / 11));
  return {
    x: Math.round((1120 + progress * 100) / 2) * 2,
    y: Math.round((H + 56 - (H + 56 - 110) * Math.sin(Math.PI * progress)) / 2) * 2,
  };
}

export interface Star {
  x: number;
  y: number;
  size: number;
  alpha: number;
}

export interface Turbine {
  x: number;
  /** Hub height (top of the tower). */
  y: number;
  /** Hill height under the tower. */
  base: number;
  /** Size factor (1 = a 150 high tower, 52 long blades). */
  s: number;
  layer: number;
  angle: number;
  blink: number;
  speed: number;
}

/** RandomNumberGenerator.randf(): (float)rand() * 2^-32 in single precision. */
function randf(rng: Rng): number {
  return fround(fround(rng.next()) * 2 ** -32);
}

/** Stars and turbines as background.gd _ready() makes them (seed 5, same order). */
export function makeLandscape(): { stars: Star[]; turbines: Turbine[] } {
  const rng = new Rng(5);
  const stars: Star[] = [];
  for (let i = 0; i < 220; i++) {
    const x = randf(rng) * W;
    const y = randf(rng) * 430.0;
    const size = randf(rng) < 0.9 ? 1.0 : 1.8;
    stars.push({ x, y, size, alpha: 0.15 + randf(rng) * 0.45 });
  }
  const turbines: Turbine[] = [];
  LAYERS.forEach((L, li) => {
    for (const tx of L.xs) {
      const base = hill(L, tx);
      const angle = randf(rng) * TAU;
      const blink = randf(rng) * TAU;
      const speed = (randf(rng) * (0.45 - 0.25) + 0.25) * (randf(rng) < 0.7 ? 1.0 : 0.8);
      turbines.push({ x: tx, y: base - L.h, base, s: L.h / 150.0, layer: li, angle, blink, speed });
    }
  });
  return { stars, turbines };
}

/** Light, wind and rotors over time (background.gd _process). */
export class SceneryModel {
  time = 0.0;
  /** Start a bit after noon of the scenery loop, so the start screen is in daylight. */
  phaseOffset = 0.05;
  readonly stars: Star[];
  readonly turbines: Turbine[];
  private _light = 1.0;
  private _wind = 0.5;
  private _easedSim: Sim | null = null;
  private _drawnDay = -1.0;

  constructor() {
    const { stars, turbines } = makeLandscape();
    this.stars = stars;
    this.turbines = turbines;
  }

  /** One frame. sim = null: start screen, own loop and a steady breeze.
   * Returns true when the light moved enough that sky and hills need drawing again. */
  update(delta: number, sim: Sim | null): boolean {
    this.time += delta;
    let light = this.menuDaylight();
    let wind = 0.5;
    if (sim !== null) {
      light = gameDaylight(sim.hourOfDay());
      wind = sim.wind();
    }
    if (sim !== this._easedSim) {
      // A new game: take its light at once (the menu loop says nothing about it).
      this._easedSim = sim;
      this._light = light;
      this._wind = wind;
    } else {
      const k = 1.0 - Math.exp(-delta / EASE_SECONDS);
      this._light = lerpf(this._light, light, k);
      this._wind = lerpf(this._wind, wind, k);
    }
    const spin = rotorSpeed(this._wind);
    for (const t of this.turbines) t.angle = fposmod(t.angle + delta * t.speed * spin, TAU);
    const changed = Math.abs(this._light - this._drawnDay) > REDRAW_STEP;
    if (changed) this._drawnDay = this._light;
    return changed;
  }

  /** 1 = full day, 0 = full night, eased. */
  daylight(): number {
    return this._light;
  }

  /** The light the static layers were last drawn with. */
  drawnDaylight(): number {
    return this._drawnDay;
  }

  wind(): number {
    return this._wind;
  }

  menuDaylight(): number {
    return menuDaylight(this.time, this.phaseOffset);
  }

  /** Aviation light strength 0..1 of a turbine (background.gd _draw_rotor). */
  aviationLight(t: Turbine, day: number): number {
    const blink = 0.5 + 0.5 * Math.sin(this.time * 2.2 + t.blink);
    return blink * (0.2 + 0.8 * (1.0 - day));
  }
}
