// Godot's FastNoiseLite object as the sim uses it: a seed, a frequency and
// the noise type, settable like the Godot properties (tests set
// `noise.seed = 3` or `noise.frequency = 0.0` on a fresh sim). The defaults
// are Godot's: TYPE_SIMPLEX_SMOOTH, seed 0, frequency 0.01, fractal FBM with
// 5 octaves, lacunarity 2, gain 0.5, weighted strength 0.
//
// The noise itself is a single-precision port of the part of
// thirdparty/misc/FastNoiseLite.h (v1.1.x, as in Godot 4.x) that the wind
// uses: GetNoise(x, y) with OpenSimplex2S and FBm. Godot instantiates it
// with FNfloat = real_t = float, so every operation is rounded with fround,
// ints wrap at 32 bits (Math.imul, | 0). The npm fastnoise-lite package
// computes in doubles and differs from Godot by up to ~2e-6; this port
// matches Godot's get_noise_1d bit for bit (web/test/noise.test.ts).
import { fround } from "./gdmath";

const f = fround;

const PRIME_X = 501125321;
const PRIME_Y = 1136930381;

/** Lookup<float>::Gradients2D, as float32. */
const GRADIENTS_2D = Float32Array.from([
  0.130526192220052, 0.99144486137381, 0.38268343236509, 0.923879532511287, 0.608761429008721, 0.793353340291235, 0.793353340291235, 0.608761429008721,
  0.923879532511287, 0.38268343236509, 0.99144486137381, 0.130526192220051, 0.99144486137381, -0.130526192220051, 0.923879532511287, -0.38268343236509,
  0.793353340291235, -0.60876142900872, 0.608761429008721, -0.793353340291235, 0.38268343236509, -0.923879532511287, 0.130526192220052, -0.99144486137381,
  -0.130526192220052, -0.99144486137381, -0.38268343236509, -0.923879532511287, -0.608761429008721, -0.793353340291235, -0.793353340291235, -0.608761429008721,
  -0.923879532511287, -0.38268343236509, -0.99144486137381, -0.130526192220052, -0.99144486137381, 0.130526192220051, -0.923879532511287, 0.38268343236509,
  -0.793353340291235, 0.608761429008721, -0.608761429008721, 0.793353340291235, -0.38268343236509, 0.923879532511287, -0.130526192220052, 0.99144486137381,
  0.130526192220052, 0.99144486137381, 0.38268343236509, 0.923879532511287, 0.608761429008721, 0.793353340291235, 0.793353340291235, 0.608761429008721,
  0.923879532511287, 0.38268343236509, 0.99144486137381, 0.130526192220051, 0.99144486137381, -0.130526192220051, 0.923879532511287, -0.38268343236509,
  0.793353340291235, -0.60876142900872, 0.608761429008721, -0.793353340291235, 0.38268343236509, -0.923879532511287, 0.130526192220052, -0.99144486137381,
  -0.130526192220052, -0.99144486137381, -0.38268343236509, -0.923879532511287, -0.608761429008721, -0.793353340291235, -0.793353340291235, -0.608761429008721,
  -0.923879532511287, -0.38268343236509, -0.99144486137381, -0.130526192220052, -0.99144486137381, 0.130526192220051, -0.923879532511287, 0.38268343236509,
  -0.793353340291235, 0.608761429008721, -0.608761429008721, 0.793353340291235, -0.38268343236509, 0.923879532511287, -0.130526192220052, 0.99144486137381,
  0.130526192220052, 0.99144486137381, 0.38268343236509, 0.923879532511287, 0.608761429008721, 0.793353340291235, 0.793353340291235, 0.608761429008721,
  0.923879532511287, 0.38268343236509, 0.99144486137381, 0.130526192220051, 0.99144486137381, -0.130526192220051, 0.923879532511287, -0.38268343236509,
  0.793353340291235, -0.60876142900872, 0.608761429008721, -0.793353340291235, 0.38268343236509, -0.923879532511287, 0.130526192220052, -0.99144486137381,
  -0.130526192220052, -0.99144486137381, -0.38268343236509, -0.923879532511287, -0.608761429008721, -0.793353340291235, -0.793353340291235, -0.608761429008721,
  -0.923879532511287, -0.38268343236509, -0.99144486137381, -0.130526192220052, -0.99144486137381, 0.130526192220051, -0.923879532511287, 0.38268343236509,
  -0.793353340291235, 0.608761429008721, -0.608761429008721, 0.793353340291235, -0.38268343236509, 0.923879532511287, -0.130526192220052, 0.99144486137381,
  0.130526192220052, 0.99144486137381, 0.38268343236509, 0.923879532511287, 0.608761429008721, 0.793353340291235, 0.793353340291235, 0.608761429008721,
  0.923879532511287, 0.38268343236509, 0.99144486137381, 0.130526192220051, 0.99144486137381, -0.130526192220051, 0.923879532511287, -0.38268343236509,
  0.793353340291235, -0.60876142900872, 0.608761429008721, -0.793353340291235, 0.38268343236509, -0.923879532511287, 0.130526192220052, -0.99144486137381,
  -0.130526192220052, -0.99144486137381, -0.38268343236509, -0.923879532511287, -0.608761429008721, -0.793353340291235, -0.793353340291235, -0.608761429008721,
  -0.923879532511287, -0.38268343236509, -0.99144486137381, -0.130526192220052, -0.99144486137381, 0.130526192220051, -0.923879532511287, 0.38268343236509,
  -0.793353340291235, 0.608761429008721, -0.608761429008721, 0.793353340291235, -0.38268343236509, 0.923879532511287, -0.130526192220052, 0.99144486137381,
  0.130526192220052, 0.99144486137381, 0.38268343236509, 0.923879532511287, 0.608761429008721, 0.793353340291235, 0.793353340291235, 0.608761429008721,
  0.923879532511287, 0.38268343236509, 0.99144486137381, 0.130526192220051, 0.99144486137381, -0.130526192220051, 0.923879532511287, -0.38268343236509,
  0.793353340291235, -0.60876142900872, 0.608761429008721, -0.793353340291235, 0.38268343236509, -0.923879532511287, 0.130526192220052, -0.99144486137381,
  -0.130526192220052, -0.99144486137381, -0.38268343236509, -0.923879532511287, -0.608761429008721, -0.793353340291235, -0.793353340291235, -0.608761429008721,
  -0.923879532511287, -0.38268343236509, -0.99144486137381, -0.130526192220052, -0.99144486137381, 0.130526192220051, -0.923879532511287, 0.38268343236509,
  -0.793353340291235, 0.608761429008721, -0.608761429008721, 0.793353340291235, -0.38268343236509, 0.923879532511287, -0.130526192220052, 0.99144486137381,
  0.38268343236509, 0.923879532511287, 0.923879532511287, 0.38268343236509, 0.923879532511287, -0.38268343236509, 0.38268343236509, -0.923879532511287,
  -0.38268343236509, -0.923879532511287, -0.923879532511287, -0.38268343236509, -0.923879532511287, 0.38268343236509, -0.38268343236509, 0.923879532511287
]);

// const FNfloat SQRT3 = (FNfloat)1.7320508075688772935274463415059;
const SQRT3 = f(1.7320508075688772935274463415059);
// const FNfloat F2 = 0.5f * (SQRT3 - 1);
const F2 = f(0.5 * f(SQRT3 - 1));
// const FNfloat G2 = (3 - SQRT3) / 6;
const G2 = f(f(3 - SQRT3) / 6);
const TWO_THIRDS = f(2.0 / 3.0);
// (float)(2 * (1 - 2 * G2) * (1 / G2 - 2))
const A1_T = f(f(2 * f(1 - f(2 * G2))) * f(f(1 / G2) - 2));
// (float)(-2 * (1 - 2 * G2) * (1 - 2 * G2))
const A1_C = f(f(-2 * f(1 - f(2 * G2))) * f(1 - f(2 * G2)));
const ONE_MINUS_2G2 = f(1 - f(2 * G2));
const G2_3_MINUS_2 = f(f(3 * G2) - 2);
const G2_3_MINUS_1 = f(f(3 * G2) - 1);
const G2_MINUS_1 = f(G2 - 1);
const ONE_MINUS_G2 = f(1 - G2);
const SCALE = f(18.24196194486065);

/** FastFloor: f >= 0 ? (int)f : (int)f - 1 */
function fastFloor(x: number): number {
  return x >= 0 ? Math.trunc(x) | 0 : (Math.trunc(x) - 1) | 0;
}

function hash(seed: number, xPrimed: number, yPrimed: number): number {
  return Math.imul(seed ^ xPrimed ^ yPrimed, 0x27d4eb2d);
}

function gradCoord(seed: number, xPrimed: number, yPrimed: number, xd: number, yd: number): number {
  let h = hash(seed, xPrimed, yPrimed);
  h ^= h >> 15;
  h &= 127 << 1;
  const xg = GRADIENTS_2D[h];
  const yg = GRADIENTS_2D[h | 1];
  return f(f(xd * xg) + f(yd * yg));
}

/** (a * a) * (a * a) * grad */
function contrib(a: number, grad: number): number {
  const a2 = f(a * a);
  return f(f(a2 * a2) * grad);
}

/** 2/3 - x * x - y * y */
function falloff(x: number, y: number): number {
  return f(f(TWO_THIRDS - f(x * x)) - f(y * y));
}

/** SingleOpenSimplex2S(seed, x, y) for float x, y (already skewed). */
function singleOpenSimplex2S(seed: number, x: number, y: number): number {
  let i = fastFloor(x);
  let j = fastFloor(y);
  const xi = f(x - i);
  const yi = f(y - j);

  i = Math.imul(i, PRIME_X);
  j = Math.imul(j, PRIME_Y);
  const i1 = (i + PRIME_X) | 0;
  const j1 = (j + PRIME_Y) | 0;

  const t = f(f(xi + yi) * G2);
  const x0 = f(xi - t);
  const y0 = f(yi - t);

  const a0 = falloff(x0, y0);
  let value = contrib(a0, gradCoord(seed, i, j, x0, y0));

  const a1 = f(f(A1_T * t) + f(A1_C + a0));
  const x1 = f(x0 - ONE_MINUS_2G2);
  const y1 = f(y0 - ONE_MINUS_2G2);
  value = f(value + contrib(a1, gradCoord(seed, i1, j1, x1, y1)));

  // Nested conditionals were faster than compact bit logic/arithmetic.
  const xmyi = f(xi - yi);
  if (t > G2) {
    if (f(xi + xmyi) > 1) {
      const x2 = f(x0 + G2_3_MINUS_2);
      const y2 = f(y0 + G2_3_MINUS_1);
      const a2 = falloff(x2, y2);
      if (a2 > 0) value = f(value + contrib(a2, gradCoord(seed, (i + (PRIME_X << 1)) | 0, (j + PRIME_Y) | 0, x2, y2)));
    } else {
      const x2 = f(x0 + G2);
      const y2 = f(y0 + G2_MINUS_1);
      const a2 = falloff(x2, y2);
      if (a2 > 0) value = f(value + contrib(a2, gradCoord(seed, i, (j + PRIME_Y) | 0, x2, y2)));
    }

    if (f(yi - xmyi) > 1) {
      const x3 = f(x0 + G2_3_MINUS_1);
      const y3 = f(y0 + G2_3_MINUS_2);
      const a3 = falloff(x3, y3);
      if (a3 > 0) value = f(value + contrib(a3, gradCoord(seed, (i + PRIME_X) | 0, (j + (PRIME_Y << 1)) | 0, x3, y3)));
    } else {
      const x3 = f(x0 + G2_MINUS_1);
      const y3 = f(y0 + G2);
      const a3 = falloff(x3, y3);
      if (a3 > 0) value = f(value + contrib(a3, gradCoord(seed, (i + PRIME_X) | 0, j, x3, y3)));
    }
  } else {
    if (f(xi + xmyi) < 0) {
      const x2 = f(x0 + ONE_MINUS_G2);
      const y2 = f(y0 - G2);
      const a2 = falloff(x2, y2);
      if (a2 > 0) value = f(value + contrib(a2, gradCoord(seed, (i - PRIME_X) | 0, j, x2, y2)));
    } else {
      const x2 = f(x0 + G2_MINUS_1);
      const y2 = f(y0 + G2);
      const a2 = falloff(x2, y2);
      if (a2 > 0) value = f(value + contrib(a2, gradCoord(seed, (i + PRIME_X) | 0, j, x2, y2)));
    }

    if (yi < xmyi) {
      const x2 = f(x0 - G2);
      const y2 = f(y0 - G2_MINUS_1);
      const a2 = falloff(x2, y2);
      if (a2 > 0) value = f(value + contrib(a2, gradCoord(seed, i, (j - PRIME_Y) | 0, x2, y2)));
    } else {
      const x2 = f(x0 + G2);
      const y2 = f(y0 + G2_MINUS_1);
      const a2 = falloff(x2, y2);
      if (a2 > 0) value = f(value + contrib(a2, gradCoord(seed, i, (j + PRIME_Y) | 0, x2, y2)));
    }
  }

  return f(value * SCALE);
}

/** Single-precision FastNoiseLite, OpenSimplex2S + FBm, 2D only. */
export class FastNoise32 {
  private readonly bounding: number;

  constructor(
    readonly seed: number,
    readonly frequency: number,
    readonly octaves = 5,
    readonly lacunarity = 2.0,
    readonly gain = 0.5,
    readonly weightedStrength = 0.0,
  ) {
    this.frequency = f(frequency);
    this.lacunarity = f(lacunarity);
    this.gain = f(gain);
    this.weightedStrength = f(weightedStrength);
    // CalculateFractalBounding()
    const g = Math.abs(this.gain);
    let amp = g;
    let ampFractal = 1.0;
    for (let i = 1; i < octaves; i++) {
      ampFractal = f(ampFractal + amp);
      amp = f(amp * g);
    }
    this.bounding = f(1 / ampFractal);
  }

  /** GetNoise(x, y): TransformNoiseCoordinate, then GenFractalFBm. */
  getNoise(x: number, y: number): number {
    x = f(f(x) * this.frequency);
    y = f(f(y) * this.frequency);
    const t = f(f(x + y) * F2);
    x = f(x + t);
    y = f(y + t);

    let seed = this.seed | 0;
    let sum = 0;
    let amp = this.bounding;
    for (let i = 0; i < this.octaves; i++) {
      const noise = singleOpenSimplex2S(seed, x, y);
      seed = (seed + 1) | 0;
      sum = f(sum + f(noise * amp));
      // Lerp(1.0f, FastMin(noise + 1, 2) * 0.5f, mWeightedStrength) = a + t * (b - a)
      const nb = f(noise + 1);
      const b = f((nb < 2 ? nb : 2) * 0.5);
      amp = f(amp * f(1.0 + f(this.weightedStrength * f(b - 1.0))));
      x = f(x * this.lacunarity);
      y = f(y * this.lacunarity);
      amp = f(amp * this.gain);
    }
    return sum;
  }
}

export class GodotNoise {
  /** FastNoiseLite.NoiseType values. Only TYPE_SIMPLEX_SMOOTH is implemented. */
  static readonly TYPE_SIMPLEX = 0;
  static readonly TYPE_SIMPLEX_SMOOTH = 1;

  private _seed = 0;
  private _frequency = fround(0.01);
  private _noiseType = GodotNoise.TYPE_SIMPLEX_SMOOTH;
  private _impl: FastNoise32 | null = null;

  get seed(): number {
    return this._seed;
  }
  set seed(v: number) {
    this._seed = v;
    this._impl = null;
  }
  /** real_t in Godot: stored as float32. */
  get frequency(): number {
    return this._frequency;
  }
  set frequency(v: number) {
    this._frequency = fround(v);
    this._impl = null;
  }
  get noiseType(): number {
    return this._noiseType;
  }
  set noiseType(v: number) {
    if (v !== GodotNoise.TYPE_SIMPLEX_SMOOTH) throw new Error(`noise type ${v} is not ported`);
    this._noiseType = v;
    this._impl = null;
  }

  /** get_noise_1d(x) = get_noise_2d(x, 0): the argument is real_t (float32)
   * and so is the result, widened to double when GDScript stores it. */
  getNoise1d(x: number): number {
    if (this._impl === null) this._impl = new FastNoise32(this._seed, this._frequency);
    return this._impl.getNoise(fround(x), 0.0);
  }
}
