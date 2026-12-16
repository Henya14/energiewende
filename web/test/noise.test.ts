import { describe, expect, it } from "vitest";
import { GodotNoise } from "../src/sim/noise";
import godot from "./godot_rng_noise.json";

// The wind noise in single precision matches Godot's get_noise_1d exactly
// (the npm fastnoise-lite package in random.ts only to about 1e-6).
describe("wind noise matches Godot bit for bit", () => {
  for (const [seed, data] of Object.entries(godot as Record<string, { ints: number[]; noise: number[] }>)) {
    it(`seed ${seed}`, () => {
      const n = new GodotNoise();
      n.seed = Number(seed);
      n.frequency = 0.035;
      const got = data.noise.map((_v, k) => n.getNoise1d(7.0 + k * 0.8125));
      // The fixture prints 15 digits; fround gives back Godot's float32 exactly.
      expect(got).toEqual(data.noise.map(Math.fround));
    });
  }
});
