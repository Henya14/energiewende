// GDScript's built-in math and formatting, reproduced exactly as Godot 4
// implements them (core/math/math_funcs.h, core/typedefs.h,
// core/string/ustring.cpp), so the port computes the same numbers and texts.
//
// GDScript `float` is a 64-bit double, the same as a JS number. GDScript
// `int` is 64-bit; the sim only uses small ints, which a JS number holds
// exactly, but integer division and `%` truncate toward zero.

export const PI = Math.PI;
export const TAU = 2 * Math.PI;
/** core/math/math_defs.h */
export const CMP_EPSILON = 0.00001;

export const fround = Math.fround;

/** CLAMP(m_a, m_min, m_max) from typedefs.h (NaN passes through). */
export function clampf(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
export const clampi = clampf;

/** MIN / MAX from typedefs.h: `a < b ? a : b`, `a > b ? a : b`. */
export function minf(a: number, b: number): number {
  return a < b ? a : b;
}
export function maxf(a: number, b: number): number {
  return a > b ? a : b;
}
export const mini = minf;
export const maxi = maxf;

export function absf(x: number): number {
  return Math.abs(x);
}

/** SIGN(m_v): `v == 0 ? 0 : (v < 0 ? -1 : +1)`. */
export function signf(x: number): number {
  return x === 0 ? 0 : x < 0 ? -1 : 1;
}

/** Math::lerp(double): p_from + (p_to - p_from) * p_weight. */
export function lerpf(from: number, to: number, weight: number): number {
  return from + (to - from) * weight;
}

/** Math::is_equal_approx(double). */
export function isEqualApprox(a: number, b: number): boolean {
  if (a === b) return true;
  let tolerance = CMP_EPSILON * Math.abs(a);
  if (tolerance < CMP_EPSILON) tolerance = CMP_EPSILON;
  return Math.abs(a - b) < tolerance;
}

/** Math::is_equal_approx(float): the same in single precision (used by Vector2). */
export function isEqualApproxF(a: number, b: number): boolean {
  if (a === b) return true;
  const eps = fround(CMP_EPSILON);
  let tolerance = fround(eps * Math.abs(a));
  if (tolerance < eps) tolerance = eps;
  return Math.abs(fround(a - b)) < tolerance;
}

/** Math::smoothstep(double), Godot 4.3+ (from == to handled as a step). */
export function smoothstep(from: number, to: number, s: number): number {
  if (isEqualApprox(from, to)) {
    if (from <= to) return s <= from ? 0.0 : 1.0;
    return s <= to ? 1.0 : 0.0;
  }
  const t = clampf((s - from) / (to - from), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

/** C fmod: JS `%` on numbers is exactly fmod (sign of the dividend). */
export function fmod(a: number, b: number): number {
  return a % b;
}

/** Math::fposmod(double). */
export function fposmod(x: number, y: number): number {
  let value = x % y;
  if ((value < 0 && y > 0) || (value > 0 && y < 0)) value += y;
  value += 0.0;
  return value;
}

/** Math::posmod(int64). */
export function posmod(x: number, y: number): number {
  let value = intMod(x, y);
  if ((value < 0 && y > 0) || (value > 0 && y < 0)) value += y;
  return value;
}

/** Math::snapped(double). */
export function snapped(value: number, step: number): number {
  if (step !== 0) value = Math.floor(value / step + 0.5) * step;
  return value;
}

/** int(x) for a float: truncates toward zero. */
export function toInt(x: number): number {
  return Math.trunc(x) + 0; // + 0 turns -0 into 0
}

/** GDScript int / int: truncates toward zero. */
export function intDiv(a: number, b: number): number {
  return Math.trunc(a / b) + 0;
}

/** GDScript int % int: truncates toward zero (sign of the dividend). */
export function intMod(a: number, b: number): number {
  return (a % b) + 0;
}

export function floorf(x: number): number {
  return Math.floor(x);
}
export function ceilf(x: number): number {
  return Math.ceil(x);
}
/** ceili(x) = int(ceil(x)). */
export function ceili(x: number): number {
  return Math.ceil(x) + 0;
}
/** floori(x) = int(floor(x)). */
export function floori(x: number): number {
  return Math.floor(x) + 0;
}
/** Math::round (C round): halves go away from zero. */
export function roundf(x: number): number {
  return x < 0 ? -Math.round(-x) : Math.round(x);
}
export function roundi(x: number): number {
  return roundf(x) + 0;
}

// --- Formatting -------------------------------------------------------------

const f64 = new Float64Array(1);
const u64 = new BigUint64Array(f64.buffer);

/**
 * `"%.Nf" % x` as Godot formats it: String::num(|x|, N) is C snprintf
 * "%.Nlf" (exact decimal value of the double, ties to even), trailing zeros
 * stripped and padded back by pad_decimals, then the sign from signbit.
 * The net result equals C printf("%.Nf", x); JS toFixed differs on exact
 * ties (0.25 -> "0.3" in JS, "0.2" in C), so this works on the exact bits.
 */
export function formatFixed(x: number, decimals: number): string {
  if (Number.isNaN(x)) return "nan";
  const negative = x < 0 || Object.is(x, -0);
  const a = Math.abs(x);
  let body: string;
  if (!Number.isFinite(a)) {
    body = "inf";
  } else {
    f64[0] = a;
    const bits = u64[0];
    const expBits = Number((bits >> 52n) & 0x7ffn);
    let mant = bits & ((1n << 52n) - 1n);
    let exp: number;
    if (expBits === 0) {
      exp = -1074;
    } else {
      mant |= 1n << 52n;
      exp = expBits - 1075;
    }
    // a = mant * 2^exp exactly. Scaled = a * 10^decimals, rounded half to even.
    const scale = 10n ** BigInt(decimals);
    let q: bigint;
    if (exp >= 0) {
      q = (mant << BigInt(exp)) * scale;
    } else {
      const num = mant * scale;
      const den = 1n << BigInt(-exp);
      q = num / den;
      const r2 = (num % den) * 2n;
      if (r2 > den || (r2 === den && (q & 1n) === 1n)) q += 1n;
    }
    let digits = q.toString();
    if (decimals > 0) {
      digits = digits.padStart(decimals + 1, "0");
      body = digits.slice(0, digits.length - decimals) + "." + digits.slice(digits.length - decimals);
    } else {
      body = digits;
    }
  }
  return (negative ? "-" : "") + body;
}

/** `"%d" % x`: a float is truncated to int64 first. */
export function formatD(x: number): string {
  return String(toInt(x));
}

// --- Arrays -------------------------------------------------------------------

/**
 * Array.sort_custom(func) exactly as Godot runs it: SortArray
 * (core/templates/sort_array.h), an introsort with median-of-3 pivots, a
 * heapsort fallback and a final insertion sort. Not stable, so with ties the
 * order only matches Godot if the very same algorithm runs; this is it.
 * `less(a, b)` is the GDScript comparator (true if a goes before b).
 * Sorts in place and returns the array.
 */
export function sortCustom<T>(arr: T[], less: (a: T, b: T) => boolean): T[] {
  const THRESHOLD = 16;
  const a = arr;

  const medianOf3Index = (ia: number, ib: number, ic: number): number => {
    const x = a[ia];
    const y = a[ib];
    const z = a[ic];
    if (less(x, y)) {
      if (less(y, z)) return ib;
      if (less(x, z)) return ic;
      return ia;
    }
    if (less(x, z)) return ia;
    if (less(y, z)) return ic;
    return ib;
  };
  const bitlog = (n: number): number => {
    let k = 0;
    for (; n !== 1; n = Math.floor(n / 2)) k++;
    return k;
  };
  const pushHeap = (first: number, holeIdx: number, topIndex: number, value: T): void => {
    let parent = Math.trunc((holeIdx - 1) / 2);
    while (holeIdx > topIndex && less(a[first + parent], value)) {
      a[first + holeIdx] = a[first + parent];
      holeIdx = parent;
      parent = Math.trunc((holeIdx - 1) / 2);
    }
    a[first + holeIdx] = value;
  };
  const adjustHeap = (first: number, holeIdx: number, len: number, value: T): void => {
    const topIndex = holeIdx;
    let secondChild = 2 * holeIdx + 2;
    while (secondChild < len) {
      if (less(a[first + secondChild], a[first + (secondChild - 1)])) secondChild--;
      a[first + holeIdx] = a[first + secondChild];
      holeIdx = secondChild;
      secondChild = 2 * (secondChild + 1);
    }
    if (secondChild === len) {
      a[first + holeIdx] = a[first + (secondChild - 1)];
      holeIdx = secondChild - 1;
    }
    pushHeap(first, holeIdx, topIndex, value);
  };
  const popHeapTo = (first: number, last: number, result: number, value: T): void => {
    a[result] = a[first];
    adjustHeap(first, 0, last - first, value);
  };
  const popHeap = (first: number, last: number): void => {
    popHeapTo(first, last - 1, last - 1, a[last - 1]);
  };
  const sortHeap = (first: number, last: number): void => {
    while (last - first > 1) popHeap(first, last--);
  };
  const makeHeap = (first: number, last: number): void => {
    if (last - first < 2) return;
    const len = last - first;
    let parent = Math.trunc((len - 2) / 2);
    for (;;) {
      adjustHeap(first, parent, len, a[first + parent]);
      if (parent === 0) return;
      parent--;
    }
  };
  const partialSort = (first: number, last: number, middle: number): void => {
    makeHeap(first, middle);
    for (let i = middle; i < last; i++) {
      if (less(a[i], a[first])) popHeapTo(first, middle, i, a[i]);
    }
    sortHeap(first, middle);
  };
  const partitioner = (first: number, last: number, pivot: number): number => {
    let pivotLoc = pivot; // pivot_element_location: moves when swapped
    for (;;) {
      while (first !== pivot && less(a[first], a[pivotLoc])) first++;
      last--;
      while (last !== pivot && less(a[pivotLoc], a[last])) last--;
      if (first >= last) return first;
      if (pivotLoc === first) pivotLoc = last;
      else if (pivotLoc === last) pivotLoc = first;
      const tmp = a[first];
      a[first] = a[last];
      a[last] = tmp;
      first++;
    }
  };
  const introsort = (first: number, last: number, maxDepth: number): void => {
    while (last - first > THRESHOLD) {
      if (maxDepth === 0) {
        partialSort(first, last, last);
        return;
      }
      maxDepth--;
      const cut = partitioner(first, last, medianOf3Index(first, first + Math.trunc((last - first) / 2), last - 1));
      introsort(cut, last, maxDepth);
      last = cut;
    }
  };
  const unguardedLinearInsert = (last: number, value: T): void => {
    let next = last - 1;
    while (less(value, a[next])) {
      a[last] = a[next];
      last = next;
      next--;
    }
    a[last] = value;
  };
  const linearInsert = (first: number, last: number): void => {
    const val = a[last];
    if (less(val, a[first])) {
      for (let i = last; i > first; i--) a[i] = a[i - 1];
      a[first] = val;
    } else {
      unguardedLinearInsert(last, val);
    }
  };
  const insertionSort = (first: number, last: number): void => {
    if (first === last) return;
    for (let i = first + 1; i !== last; i++) linearInsert(first, i);
  };
  const unguardedInsertionSort = (first: number, last: number): void => {
    for (let i = first; i !== last; i++) unguardedLinearInsert(i, a[i]);
  };
  const finalInsertionSort = (first: number, last: number): void => {
    if (last - first > THRESHOLD) {
      insertionSort(first, first + THRESHOLD);
      unguardedInsertionSort(first + THRESHOLD, last);
    } else {
      insertionSort(first, last);
    }
  };

  const len = a.length;
  if (len !== 0) {
    introsort(0, len, bitlog(len) * 2);
    finalInsertionSort(0, len);
  }
  return a;
}

/** Array.sort() on numbers (or on strings): ascending. */
export function sortNumbers(arr: number[]): number[] {
  return arr.sort((x, y) => x - y);
}
