import { describe, expect, it } from "vitest";
import { Rng } from "../src/sim/random";
import godot from "./godot_rng_noise.json";

describe("random numbers match Godot exactly", () => {
  for (const [seed, data] of Object.entries(godot as Record<string, { ints: number[]; noise: number[] }>)) {
    it(`seed ${seed}: randi_range`, () => {
      const rng = new Rng(Number(seed));
      const ints = [];
      for (let i = 40; i > 0; i--) ints.push(rng.randiRange(0, i));
      expect(ints).toEqual(data.ints);
    });
  }
});
