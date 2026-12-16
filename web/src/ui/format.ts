// Pure helpers behind the left panel, the toasts and the dial (hud.gd
// refresh, toast, Dial). No DOM, so the tests run them in Node.
import * as Config from "../sim/config";
import type { Sim } from "../sim/sim";
import { gameDaylight } from "../map/weather";
import { formatFixed, roundi } from "../sim/gdmath";
import { L } from "../i18n";

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/** "Tag 3 / 7". */
export function dayText(day: number): string {
  const d = Math.min(day, Config.DAYS_TO_WIN);
  return L(`Tag ${d} / ${Config.DAYS_TO_WIN}`, `Day ${d} / ${Config.DAYS_TO_WIN}`);
}

/** "07:15 · Sonnenaufgang": minutes in quarter hours, the phase from the light. */
export function clockText(hour: number, sun: number): string {
  const light = gameDaylight(hour);
  let phase = sun <= 0.0 ? L("Nacht", "Night") : L("Tag", "Day");
  if (light > 0.02 && light < 0.98) phase = hour < 12.0 ? L("Sonnenaufgang", "Sunrise") : L("Sonnenuntergang", "Sunset");
  const minutes = Math.floor(Math.floor((hour % 1.0) * 60.0) / 15) * 15;
  return `${pad2(Math.floor(hour))}:${pad2(minutes)} · ${phase}`;
}

/** "40 %" (GDScript roundi). */
export function pct(share: number): string {
  return `${roundi(share * 100)} %`;
}

export interface ToolStock {
  /** -1: the tool has no stock (select, demolish). */
  count: number;
  /** Nothing left: the name is greyed out. */
  empty: boolean;
}

/** hud.gd refresh: stock coins of one tool. */
export function toolStock(sim: Sim | null, key: string): ToolStock {
  if (sim === null || key === "") return { count: -1, empty: false };
  const count = sim.inventory[key] ?? 0;
  return { count, empty: count === 0 };
}

// --- Dial colours (hud.gd Dial) ------------------------------------------------------

type Rgb = [number, number, number];

function hex(c: string): Rgb {
  const n = parseInt(c.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerp(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function rgba(c: Rgb | string, a = 1): string {
  const [r, g, b] = typeof c === "string" ? hex(c) : c;
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Math.round(a * 1000) / 1000})`;
}

export interface DialLook {
  sky: string;
  deep: string;
  /** null when the sun is down. */
  sun: { dy: number; color: string; rays: number } | null;
  /** null by day. */
  moon: { dy: number; alpha: number; sky: string } | null;
}

/** Sky, sun and moon for a daylight value 0 (night) .. 1 (day); offsets in
 * radii of the dial. The sun sinks below the edge, the moon rises. */
export function dialLook(light: number): DialLook {
  const dusk = 1.0 - Math.abs(light * 2.0 - 1.0);
  const skyRgb = lerp(lerp(hex("#26305a"), hex("#6fa8d6"), light), hex("#e8915a"), dusk * 0.7);
  const deep = lerp(hex("#10162a"), hex("#3f79a8"), light);
  let sun: DialLook["sun"] = null;
  if (light > 0.02) {
    const alpha = Math.min(1, Math.max(0, light * 1.5));
    sun = { dy: (1.0 - light) * 0.6, color: rgba(lerp(hex("#ffd76a"), hex("#ff9a4a"), dusk), alpha), rays: light > 0.6 ? (light - 0.6) * 2.5 : 0 };
  }
  let moon: DialLook["moon"] = null;
  if (light < 0.6) moon = { dy: light * 0.6, alpha: Math.min(1, Math.max(0, (0.6 - light) * 2.0)), sky: rgba(skyRgb) };
  return { sky: rgba(skyRgb), deep: rgba(deep), sun, moon };
}

// --- Layout -------------------------------------------------------------------------

/** Below this window width (or upright) the page uses a phone layout (layout.ts). */
export const WIDE_MIN_WIDTH = 1000;

export function isWide(w: number, h: number): boolean {
  return w >= WIDE_MIN_WIDTH && w > h;
}
