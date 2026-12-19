// Flow beads that move smoothly (play-test: "at 2x the energy balls jump").
//
// Godot (world_view.gd _draw_flow_beads) placed bead k at
//   fmod(time * 38, spacing) + k * spacing,  spacing = lerp(46, 16, load)
// and coloured it by k - floor(time * 38 / spacing). The load changes with
// every flow solve (16 per game hour, twice as often per second at 2x), so
// each solve moved every bead at once (far along the line by many pixels)
// and re-coloured them.
//
// Here each bead is a little object: it enters at the start of the line and
// travels at a constant speed to the end. The load only decides how often a
// new bead enters (a fuller line sends them closer together), and the mix of
// that moment decides its colour. So a bead never jumps, never runs back and
// never changes colour.
import { clampf, fposmod, lerpf } from "../sim/gdmath";

export const BEAD_SPEED = 38.0; // design px per real second (as in Godot)
export const SPACING_FULL = 16.0;
export const SPACING_EMPTY = 46.0;

export interface Bead {
  id: number;
  /** Distance from the line's start in travel direction, design px. */
  d: number;
  /** 0 green, 1 storage, 2 coal. */
  color: number;
}

export interface BeadTrack {
  beads: Bead[]; // oldest (furthest along) first
  /** Distance travelled since the last bead entered. */
  sinceEmit: number;
  nextId: number;
  dir: number;
  filled: boolean;
}

export function targetSpacing(load: number): number {
  return lerpf(SPACING_EMPTY, SPACING_FULL, clampf(load, 0.0, 1.0));
}

/** startOffset (0..1) staggers parallel lines so they do not march in step. */
export function newTrack(dir: number, startOffset = 0.0): BeadTrack {
  return { beads: [], sinceEmit: 0.0, nextId: 0, dir, filled: false, ...(startOffset > 0 ? { sinceEmit: startOffset * SPACING_FULL } : {}) };
}

/** Colour of a new bead from the current mix (shares of green, storage, coal);
 * the golden-ratio sequence spreads the colours evenly as in Godot. */
export function pickColor(id: number, mix: readonly number[]): number {
  const total = mix[0] + mix[1] + mix[2];
  if (total <= 0.0) return 0;
  const pick = fposmod(id * 0.618034, 1.0) * total;
  // The first pick is exactly 0: a source that delivers nothing must not take it.
  if (mix[0] > 0 && pick <= mix[0]) return 0;
  if (mix[1] > 0 && pick <= mix[0] + mix[1]) return 1;
  return 2;
}

function emit(t: BeadTrack, d: number, mix: readonly number[]): void {
  const id = t.nextId++;
  t.beads.push({ id, d, color: pickColor(id, mix) });
}

/** Moves the track by dt real seconds and returns its beads. A new track (or
 * one whose flow turned around) starts filled, as the line was already busy. */
export function stepBeads(t: BeadTrack, dt: number, load: number, dir: number, total: number, mix: readonly number[]): readonly Bead[] {
  const spacing = targetSpacing(load);
  if (dir !== t.dir || !t.filled) {
    t.dir = dir;
    t.filled = true;
    t.beads = [];
    // Fill from the far end back to the start, oldest first.
    const first = t.sinceEmit;
    const n = Math.max(0, Math.floor((total - first) / spacing));
    for (let k = n; k >= 0; k--) emit(t, first + k * spacing, mix);
    t.sinceEmit = first;
  }
  const move = Math.max(dt, 0.0) * BEAD_SPEED;
  for (const b of t.beads) b.d += move;
  let gone = 0;
  while (gone < t.beads.length && t.beads[gone].d >= total) gone++;
  if (gone > 0) t.beads.splice(0, gone);
  t.sinceEmit += move;
  while (t.sinceEmit >= spacing) {
    t.sinceEmit -= spacing;
    emit(t, t.sinceEmit, mix);
  }
  return t.beads;
}
