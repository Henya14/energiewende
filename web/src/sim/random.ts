// Godot's RandomNumberGenerator (PCG32, core/math/random_pcg.h), reproduced
// exactly (the wind noise is in noise.ts) so that a
// seed plays the same game as in the Godot version (golden master).

const MASK64 = (1n << 64n) - 1n;
const MULT = 6364136223846793005n;
const DEFAULT_INC = 1442695040888963407n;

export class Rng {
  private state = 0n;
  private inc = 0n;
  private currentSeed = 0;

  constructor(seed = 0) {
    this.seed(seed);
  }

  /** pcg32_srandom_r(seed, DEFAULT_INC), as RandomNumberGenerator.seed = s. */
  seed(seed: number): void {
    this.currentSeed = seed;
    this.state = 0n;
    this.inc = ((DEFAULT_INC << 1n) | 1n) & MASK64;
    this.next();
    this.state = (this.state + BigInt.asUintN(64, BigInt(seed))) & MASK64;
    this.next();
  }

  /** The last seed set (RandomNumberGenerator.seed as a property). */
  getSeed(): number {
    return this.currentSeed;
  }

  /** RandomNumberGenerator.state: the PCG state, for saving and loading. */
  getState(): bigint {
    return this.state;
  }

  /** RandomNumberGenerator.state = s: sets the PCG state, the stream stays. */
  setState(state: bigint): void {
    this.state = BigInt.asUintN(64, state);
  }

  /** pcg32_random_r: one 32-bit value. */
  next(): number {
    const old = this.state;
    this.state = (old * MULT + this.inc) & MASK64;
    const xorshifted = Number((((old >> 18n) ^ old) >> 27n) & 0xffffffffn);
    const rot = Number(old >> 59n);
    return ((xorshifted >>> rot) | (xorshifted << ((32 - rot) & 31))) >>> 0;
  }

  /** pcg32_boundedrand_r: unbiased value in [0, bound). */
  bounded(bound: number): number {
    const threshold = (0x100000000 - bound) % bound;
    for (;;) {
      const r = this.next();
      if (r >= threshold) return r % bound;
    }
  }

  /** RandomNumberGenerator.randi_range(from, to), both ends included. */
  randiRange(from: number, to: number): number {
    if (from === to) return from;
    const min = Math.min(from, to);
    const diff = Math.max(from, to) - min;
    return this.bounded(diff + 1) + min;
  }
}
