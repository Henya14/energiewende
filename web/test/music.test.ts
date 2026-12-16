// Play-test: "the music is too boring after hours of play". The director now
// plays pieces (score.ts) one after another with rests in between; these check
// that hours of it really vary and still stay calm.
import { describe, expect, it } from "vitest";
import { SoundDirector } from "../src/audio/director";
import { END_FADE_SECONDS, MOODS, PIECES, PIECE_SECONDS, REST_SECONDS, melody, moodAt, nextChordIndex, pickPiece, voicing } from "../src/audio/score";
import { melodyNote } from "../src/audio/variants";
import * as Config from "../src/sim/config";
import { Sim } from "../src/sim/sim";
import { fakeOutput, seeded } from "./fakes";

/** Plays `seconds` of music at 10 frames per second; returns the log and the pieces in order. */
function listen(seconds: number, seed = 1, setup?: (a: SoundDirector) => void) {
  const log: string[] = [];
  const a = new SoundDirector(fakeOutput([], log), seeded(seed));
  setup?.(a);
  a.unlock();
  const pieces: number[] = [];
  const phases: string[] = [];
  for (let t = 0; t < seconds * 10; t++) {
    a.tick(0.1);
    const m = a.music();
    if (m.phase === "piece" && pieces[pieces.length - 1] !== m.piece) pieces.push(m.piece);
    if (phases[phases.length - 1] !== m.phase) phases.push(m.phase);
    log.push(`@${m.phase}`);
  }
  return { a, log, pieces, phases };
}

describe("music", () => {
  it("every piece is well formed", () => {
    for (const p of PIECES) {
      expect(p.chords.length, p.name).toBeGreaterThanOrEqual(3);
      for (const c of p.chords) {
        expect(c.length, p.name).toBe(4);
        expect([...c].sort((x, y) => x - y), `${p.name} voices low to high`).toEqual([...c]);
        expect(Math.min(...c), p.name).toBeGreaterThanOrEqual(-8);
        expect(Math.max(...c), p.name).toBeLessThanOrEqual(24);
      }
      expect(p.chordSeconds[0], p.name).toBeLessThanOrEqual(p.chordSeconds[1]);
      expect(p.moods.length, p.name).toBeGreaterThan(0);
    }
    expect(new Set(PIECES.map((p) => p.name)).size).toBe(PIECES.length);
    for (const mood of MOODS) expect(PIECES.filter((p) => p.moods.includes(mood)).length, `${mood} has a choice`).toBeGreaterThanOrEqual(2);
  });

  it("time of day from the game hour", () => {
    expect([4.9, 5, 9.9, 10, 16.9, 17, 20.9, 21, 23, 0, 31].map(moodAt)).toEqual([
      "night", "morning", "morning", "day", "day", "evening", "evening", "night", "night", "night", "morning",
    ]);
  });

  it("a pick fits the time of day, is none of the last three if it can be, never the last one", () => {
    const r = seeded(4);
    for (const mood of MOODS) {
      for (let k = 0; k < 50; k++) {
        const recent = [Math.floor(r() * PIECES.length)];
        const i = pickPiece(mood, recent, r);
        expect(i).not.toBe(recent[0]);
        if (PIECES.some((p, j) => j !== recent[0] && p.moods.includes(mood))) expect(PIECES[i].moods, mood).toContain(mood);
      }
    }
    // All night pieces were played lately: the one longest ago, not another mood.
    const night = PIECES.map((p, i) => (p.moods.includes("night") ? i : -1)).filter((i) => i >= 0);
    expect(pickPiece("night", [...night], r)).toBe(night[0]);
    expect(pickPiece("night", [night[1], night[2], night[0]], r)).toBe(night[1]);
  });

  it("chords mostly go on in order, sometimes jump, never repeat; inversions stay in range", () => {
    const r = seeded(9);
    const p = PIECES[0];
    let inOrder = 0;
    let cur = 0;
    for (let k = 0; k < 400; k++) {
      const next = nextChordIndex(p, cur, r);
      expect(next).not.toBe(cur);
      if (next === (cur + 1) % p.chords.length) inOrder += 1;
      cur = next;
      const v = voicing(p.chords[cur], r);
      expect(v.length).toBe(4);
      expect(Math.max(...v)).toBeLessThanOrEqual(24);
    }
    expect(inOrder / 400).toBeGreaterThan(0.7);
    expect(inOrder / 400).toBeLessThan(0.95);
  });

  it("melody notes come from the scale, inside the chord, sparser at night", () => {
    const r = seeded(11);
    let day = 0;
    let night = 0;
    for (const p of PIECES) {
      for (let k = 0; k < 40; k++) {
        const notes = melody(p, 10, "day", r);
        day += notes.length;
        for (const n of notes) {
          expect(p.scale, p.name).toContain(n.semis);
          expect(n.at).toBeGreaterThan(0);
          expect(n.at).toBeLessThan(10);
          expect(n.db).toBeLessThanOrEqual(0);
        }
        night += melody(p, 10, "night", r).length;
      }
    }
    expect(night).toBeLessThan(day * 0.7);
  });

  it("two hours: many different pieces, never one twice in a row, rests with only the wind", () => {
    const { log, pieces, phases } = listen(2 * 3600);
    const minLen = PIECE_SECONDS[0] + END_FADE_SECONDS + REST_SECONDS[0];
    const maxLen = PIECE_SECONDS[1] + 16 + END_FADE_SECONDS + REST_SECONDS[1];
    expect(pieces.length).toBeGreaterThanOrEqual(Math.floor(7200 / maxLen));
    expect(pieces.length).toBeLessThanOrEqual(Math.ceil(7200 / minLen) + 1);
    for (let i = 1; i < pieces.length; i++) expect(pieces[i], `piece ${i}`).not.toBe(pieces[i - 1]);
    // Day is the default hour (7 h: morning): every morning piece comes up.
    const morning = PIECES.map((p, i) => (p.moods.includes("morning") ? i : -1)).filter((i) => i >= 0);
    expect(new Set(pieces)).toEqual(new Set(morning));
    expect(phases.filter((p) => p === "rest").length).toBeGreaterThanOrEqual(pieces.length - 1);
    // Every rest starts with a release, and nothing new plays during it.
    let inRest = false;
    for (const l of log) {
      if (l === "@rest") inRest = true;
      else if (l === "@piece") inRest = false;
      else if (inRest) expect(l.startsWith("chord:") || l.startsWith("note:"), `${l} during a rest`).toBe(false);
    }
    expect(log.filter((l) => l === "release").length).toBeGreaterThanOrEqual(pieces.length - 1);
    const notes = log.filter((l) => l.startsWith("note:")).length;
    expect(notes / 7200, "a few melody notes per 10 s").toBeGreaterThan(0.1);
    expect(notes / 7200, "but sparse").toBeLessThan(1.5);
  });

  it("the game hour picks the pieces: an evening game hears evening pieces", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3);
    s.hourTotal = 19.0;
    const { pieces, a } = listen(3600, 2, (d) => d.observe(s));
    expect(a.mood()).toBe("evening");
    for (const i of pieces) expect(PIECES[i].moods, PIECES[i].name).toContain("evening");
    const night = listen(1800, 3, (d) => (d.moodOverride = "night"));
    for (const i of night.pieces) expect(PIECES[i].moods, PIECES[i].name).toContain("night");
  });

  it("skip starts the asked piece at once, fading the old one", () => {
    const log: string[] = [];
    const a = new SoundDirector(fakeOutput([], log), seeded(5));
    a.skip(3);
    expect(log.length, "nothing while locked").toBe(0);
    a.unlock();
    a.tick(0.1);
    a.skip(3);
    a.tick(0.1);
    expect(a.music().piece).toBe(3);
    expect(a.chord()).toBe(0);
    expect(log.filter((l) => l === "release").length).toBe(1);
    const before = a.music().piece;
    a.skip();
    expect(a.music().piece).not.toBe(before);
  });

  it("melody note sounds are short, clean and end in silence", () => {
    for (const inst of ["kalimba", "marimba", "bell"] as const) {
      const s = melodyNote(inst);
      let peak = 0;
      for (const v of s.samples) peak = Math.max(peak, Math.abs(v));
      expect(peak, inst).toBeCloseTo(0.8, 3);
      expect(s.samples.every(Number.isFinite), inst).toBe(true);
      expect(Math.abs(s.samples[s.samples.length - 1]), `${inst} ends at zero`).toBeLessThan(1e-3);
      expect(s.samples.length / s.rate, inst).toBeLessThanOrEqual(3.0);
    }
  });
});
