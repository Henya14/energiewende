// Play-test: "I don't like the music and the sound effects: variations, then
// see which fits best". Every variant builds into a clean sound, the new
// effects are about as loud as the old ones, and the stored pick is read safely.
import { describe, expect, it } from "vitest";
import type { EffectName } from "../src/audio/director";
import { make } from "../src/audio/synth";
import { CHOICE_KEY, DEFAULT_CHOICE, KEYS, ROWS, choiceText, effectVariant, loadChoice, musicPreview, musicVariant, saveChoice, seeded } from "../src/audio/variants";
import { FakeStorage } from "./fakes";

function peak(s: Float32Array): number {
  let p = 0;
  for (const v of s) p = Math.max(p, Math.abs(v));
  return p;
}

describe("sound variants", () => {
  it("every effect variant is a short, finite, unclipped sound at the old one's level", () => {
    for (const row of ROWS) {
      if (row === "music") continue;
      const name = row as EffectName;
      const a = peak(make(name, seeded(1)).samples);
      for (const key of KEYS) {
        const s = effectVariant(name, key, seeded(3));
        expect(s.samples.length, `${name} ${key}`).toBeGreaterThan(1000);
        expect(s.samples.length / s.rate, `${name} ${key} length`).toBeLessThan(3.0);
        expect(s.samples.every(Number.isFinite), `${name} ${key} finite`).toBe(true);
        expect(peak(s.samples), `${name} ${key} not clipped`).toBeLessThanOrEqual(1.0);
        if (key !== "A") expect(peak(s.samples), `${name} ${key} level`).toBeCloseTo(Math.max(0.2, a), 2);
      }
    }
  });

  it("a new variant sounds the same every time (seeded), A keeps its random knock", () => {
    const b1 = effectVariant("demolish", "C").samples;
    const b2 = effectVariant("demolish", "C").samples;
    expect(Array.from(b1.slice(0, 500))).toEqual(Array.from(b2.slice(0, 500)));
  });

  it("music: A and B play chords, C loops, D is only wind; the previews are 20 s", () => {
    expect(musicVariant("A").kind).toBe("chords");
    expect(musicVariant("B").kind).toBe("chords");
    const c = musicVariant("C");
    expect(c.kind).toBe("loop");
    if (c.kind === "loop") {
      expect(c.sound.loop).toBe(true);
      expect(c.sound.samples.length / c.sound.rate).toBeCloseTo(24, 0);
      expect(peak(c.sound.samples)).toBeLessThanOrEqual(1.0);
    }
    expect(musicVariant("D").kind).toBe("none");
    for (const key of ["A", "B", "C"] as const) {
      const p = musicPreview(key)!;
      expect(p.samples.length / p.rate, key).toBeCloseTo(20, 0);
      expect(p.samples.every(Number.isFinite), key).toBe(true);
      expect(peak(p.samples), `${key} audible`).toBeGreaterThan(0.005);
    }
    expect(musicPreview("D")).toBeNull();
  });

  it("the standard is Henrik's pick from the lab", () => {
    expect(choiceText(DEFAULT_CHOICE)).toBe("Bauen A · Trasse D · Abreißen D · Warnung A · Erfolg B · Musik A");
  });

  it("the stored pick: round trip, and anything broken falls back to the standard", () => {
    const st = new FakeStorage();
    expect(loadChoice(st)).toEqual(DEFAULT_CHOICE);
    const pick = { ...DEFAULT_CHOICE, place: "C" as const, music: "D" as const };
    expect(saveChoice(st, pick)).toBe(true);
    expect(loadChoice(st)).toEqual(pick);
    st.setItem(CHOICE_KEY, "{not json");
    expect(loadChoice(st)).toEqual(DEFAULT_CHOICE);
    st.setItem(CHOICE_KEY, JSON.stringify({ place: "Z", line: 3, chime: "B" }));
    expect(loadChoice(st)).toEqual({ ...DEFAULT_CHOICE, chime: "B" });
    expect(loadChoice(null)).toEqual(DEFAULT_CHOICE);
    const full = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
    expect(saveChoice(full, pick)).toBe(false);
    expect(choiceText(pick)).toBe("Bauen C · Trasse D · Abreißen D · Warnung A · Erfolg B · Musik D");
  });
});
