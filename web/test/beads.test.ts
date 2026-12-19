// Play-test: "at 2x the energy balls jump / are choppy". The old bead rule
// (Godot's) moved every bead whenever a flow solve changed the line load; the
// tracks in src/map/beads.ts only move beads forward, a little per frame.
import { describe, expect, it } from "vitest";
import { pickColor, BEAD_SPEED, newTrack, stepBeads } from "../src/map/beads";
import { fmod, fposmod, lerpf } from "../src/sim/gdmath";

const FPS = 60;
const DT = 1 / FPS;
const TOTAL = 400; // a long line, design px
// At 2x the sim solves 16 times per game hour; a game day is 75 real s at 2x,
// so a solve every 75 / 24 / 16 = 0.195 s. The load wanders like in a game.
const SOLVE_EVERY = 75 / 24 / 16;
const loadAt = (solve: number) => 0.55 + 0.35 * Math.sin(solve * 1.7) * Math.cos(solve * 0.45);
const mixAt = (solve: number) => [3 + Math.sin(solve), 1 + 0.8 * Math.cos(solve * 0.7), 2];

/** The old rule: positions by bead id, recomputed from scratch every frame. */
function oldBeads(time: number, load: number, mix: number[]) {
  const spacing = lerpf(46.0, 16.0, load);
  const travelled = time * 38.0;
  const offset = fmod(travelled, spacing);
  const base = Math.floor(travelled / spacing);
  const out: { id: number; d: number; color: number }[] = [];
  for (let d = offset, k = 0; d < TOTAL; d += spacing, k++) {
    const id = k - base;
    const total = mix[0] + mix[1] + mix[2];
    const pick = fposmod(id * 0.618034, 1.0) * total;
    out.push({ id, d, color: pick <= mix[0] ? 0 : pick <= mix[0] + mix[1] ? 1 : 2 });
  }
  return out;
}

interface Run {
  /** Largest move of one bead between two frames, design px. */
  maxStep: number;
  /** Beads that moved backwards between two frames. */
  backwards: number;
  /** Beads that changed colour while on the line. */
  recolored: number;
}

function measure(frames: (frame: number, load: number, mix: number[]) => { id: number; d: number; color: number }[]): Run {
  let prev = new Map<number, { d: number; color: number }>();
  const run: Run = { maxStep: 0, backwards: 0, recolored: 0 };
  for (let f = 0; f < FPS * 30; f++) {
    const solve = Math.floor((f * DT) / SOLVE_EVERY);
    const beads = frames(f, loadAt(solve), mixAt(solve));
    const now = new Map<number, { d: number; color: number }>();
    for (const b of beads) {
      now.set(b.id, b);
      const p = prev.get(b.id);
      if (p === undefined) continue;
      const step = b.d - p.d;
      if (step < -1e-9) run.backwards += 1;
      run.maxStep = Math.max(run.maxStep, Math.abs(step));
      if (p.color !== b.color) run.recolored += 1;
    }
    prev = now;
  }
  return run;
}

describe("flow beads at 2x", () => {
  it("the old rule makes beads jump and change colour (the play-test report)", () => {
    const old = measure((f, load, mix) => oldBeads(f * DT, load, mix));
    // One frame of smooth movement is 38 / 60 = 0.63 px.
    expect(old.maxStep).toBeGreaterThan(20);
    expect(old.recolored).toBeGreaterThan(100);
  });

  it("tracks move every bead forward by about one frame of speed, never back, never recolour", () => {
    const track = newTrack(1);
    const run = measure((_f, load, mix) => stepBeads(track, DT, load, 1, TOTAL, mix).map((b) => ({ ...b })));
    expect(run.backwards).toBe(0);
    expect(run.recolored).toBe(0);
    // Every bead moves exactly one frame of speed (38 / 60 = 0.63 px).
    expect(run.maxStep).toBeCloseTo(BEAD_SPEED / FPS, 6);
  });

  it("a fuller line packs the beads closer, smoothly", () => {
    const track = newTrack(1);
    const sparse = stepBeads(track, DT, 0.0, 1, TOTAL, [1, 0, 0]).length;
    // The line is 400 px: after 11 s at 38 px/s all beads are new ones.
    for (let i = 0; i < FPS * 11; i++) stepBeads(track, DT, 1.0, 1, TOTAL, [1, 0, 0]);
    const dense = stepBeads(track, DT, 1.0, 1, TOTAL, [1, 0, 0]).length;
    expect(dense).toBeGreaterThan(sparse * 2);
  });

  it("a new bead takes the mix of its moment: an all-coal line gets coal beads", () => {
    const track = newTrack(1);
    stepBeads(track, DT, 0.5, 1, TOTAL, [5, 0, 0]);
    for (let i = 0; i < FPS * 20; i++) stepBeads(track, DT, 0.5, 1, TOTAL, [0, 0, 5]);
    const beads = stepBeads(track, DT, 0.5, 1, TOTAL, [0, 0, 5]);
    expect(beads.every((b) => b.color === 2)).toBe(true);
  });

  it("flow turning around starts over instead of running beads backwards", () => {
    const track = newTrack(1);
    for (let i = 0; i < 30; i++) stepBeads(track, DT, 0.5, 1, TOTAL, [1, 1, 1]);
    const after = stepBeads(track, DT, 0.5, -1, TOTAL, [1, 1, 1]);
    expect(track.dir).toBe(-1);
    expect(after.length).toBeGreaterThan(0);
  });

  it("memory stays bounded on a long run", () => {
    const track = newTrack(1);
    for (let i = 0; i < FPS * 600; i++) stepBeads(track, DT, 0.5, 1, TOTAL, [1, 1, 1]);
    expect(track.beads.length).toBeLessThan(TOTAL / 16 + 2);
  });
});

// Henrik: a green bead ran on a line fed by coal alone.
describe("a source that delivers nothing gets no bead", () => {
  it("colours no bead for an absent source, the first one included", () => {
    for (let id = 0; id < 200; id++) {
      expect(pickColor(id, [0, 0, 5])).toBe(2);
      expect(pickColor(id, [0, 3, 2])).not.toBe(0);
      expect(pickColor(id, [4, 0, 1])).not.toBe(1);
    }
  });
});
