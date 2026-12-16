// The sounds of scripts/audio.gd, built in code (no sound files): the same
// formulas, rates and envelopes, as float samples for a WebAudio buffer.
// No DOM here, so the tests build them in Node.

export const RATE = 22050;
/** Pad and wind are low and soft: half the rate is enough and twice as fast to build. */
export const PAD_RATE = 11025;

export type SoundName = "place" | "line" | "demolish" | "warning" | "chime" | "pad" | "wind";
export const SOUND_NAMES: readonly SoundName[] = ["place", "line", "demolish", "warning", "chime", "pad", "wind"];

export interface Sound {
  /** Mono samples, clamped to -1..1 like Godot's 16 bit WAV. */
  samples: Float32Array;
  rate: number;
  loop: boolean;
}

/** randf_range(-1, 1) from a 0..1 source (Godot's global randf). */
type Random = () => number;

function noise(random: Random): number {
  return random() * 2.0 - 1.0;
}

/** Builds one sound (audio.gd make). */
export function make(sound: SoundName, random: Random = Math.random): Sound {
  switch (sound) {
    case "place":
      // Wooden piece set on the board: a short knock, then a smaller one.
      return wav(mix([knock(0.26, 0.0, 190.0, 1.0, random), knock(0.26, 0.07, 230.0, 0.35, random)]), RATE);
    case "line":
      // Cable pulled tight: two plucked notes, a fifth apart.
      return wav(mix([pluck(0.6, 0.0, 220.0, 0.7, random), pluck(0.6, 0.09, 330.0, 0.5, random)]), RATE);
    case "demolish":
      return wav(mix([thud(0.35, random), knock(0.35, 0.02, 140.0, 0.5, random)]), RATE);
    case "warning":
      // A low, slow two-note hint instead of a beep.
      return wav(mix([tone(0.9, 0.0, 392.0, 0.22, 0.45), tone(0.9, 0.26, 329.6, 0.3, 0.45)]), RATE);
    case "chime":
      return wav(mix([bell(1.8, 0.0, 659.3, 0.45), bell(1.8, 0.13, 784.0, 0.4), bell(1.8, 0.26, 1046.5, 0.38)]), RATE);
    case "pad":
      return wav(pad(), PAD_RATE, true);
    case "wind":
      return wav(wind(random), PAD_RATE, true);
  }
}

/** _wav: clamped like the 16 bit conversion (clampf(v, -1, 1)). */
function wav(samples: Float32Array, rate: number, loop = false): Sound {
  for (let i = 0; i < samples.length; i++) samples[i] = Math.min(1.0, Math.max(-1.0, samples[i]));
  return { samples, rate, loop };
}

function mix(parts: Float32Array[]): Float32Array {
  const out = parts[0];
  for (let k = 1; k < parts.length; k++) {
    const p = parts[k];
    for (let i = 0; i < out.length; i++) out[i] += p[i];
  }
  return out;
}

function buf(seconds: number): Float32Array {
  return new Float32Array(Math.trunc(seconds * RATE));
}

/** Struck wood: a few damped modes and a click of noise. */
function knock(lenS: number, at: number, f: number, amp: number, random: Random): Float32Array {
  const b = buf(lenS);
  const start = Math.trunc(at * RATE);
  let lp = 0.0;
  for (let i = start; i < b.length; i++) {
    const t = (i - start) / RATE;
    let v = Math.sin(Math.PI * 2 * f * t) * Math.exp(-t / 0.045) * 0.7;
    v += Math.sin(Math.PI * 2 * f * 2.31 * t) * Math.exp(-t / 0.025) * 0.35;
    v += Math.sin(Math.PI * 2 * f * 5.4 * t) * Math.exp(-t / 0.01) * 0.2;
    lp += (noise(random) - lp) * 0.35;
    v += lp * Math.exp(-t / 0.004) * 0.25; // less click
    b[i] = v * amp * 0.8;
  }
  return b;
}

/** Karplus-Strong string: noise in a short delay line that averages itself. */
function pluck(lenS: number, at: number, f: number, amp: number, random: Random): Float32Array {
  const b = buf(lenS);
  const n = Math.trunc(RATE / f);
  const ring = new Float32Array(n);
  let lp = 0.0;
  for (let i = 0; i < n; i++) {
    lp += (noise(random) - lp) * 0.3; // darker noise: a softer pluck
    ring[i] = lp * 2.0;
  }
  const start = Math.trunc(at * RATE);
  for (let i = start; i < b.length; i++) {
    const k = (i - start) % n;
    const v = ring[k];
    ring[k] = 0.5 * (v + ring[(k + 1) % n]) * 0.993;
    b[i] = v * amp * 0.5;
  }
  return b;
}

/** Low falling thump with a puff of noise: something taken off the board. */
function thud(lenS: number, random: Random): Float32Array {
  const b = buf(lenS);
  let phase = 0.0;
  let lp = 0.0;
  for (let i = 0; i < b.length; i++) {
    const t = i / RATE;
    const f = 150.0 + (70.0 - 150.0) * Math.min(t / 0.2, 1.0);
    phase += (Math.PI * 2 * f) / RATE;
    lp += (noise(random) - lp) * 0.08;
    b[i] = (Math.sin(phase) * Math.exp(-t / 0.09) * 0.8 + lp * Math.exp(-t / 0.06) * 1.2) * 0.8;
  }
  return b;
}

/** Soft sine with a gentle attack and a little third harmonic. */
function tone(lenS: number, at: number, f: number, dur: number, amp: number): Float32Array {
  const b = buf(lenS);
  const start = Math.trunc(at * RATE);
  const end = Math.min(b.length, start + Math.trunc((dur + 0.5) * RATE));
  for (let i = start; i < end; i++) {
    const t = (i - start) / RATE;
    const env = Math.min(t / 0.06, 1.0) * (t < dur ? 1.0 : Math.exp(-(t - dur) / 0.12));
    b[i] = (Math.sin(Math.PI * 2 * f * t) + 0.05 * Math.sin(Math.PI * 2 * f * 2.0 * t)) * env * amp;
  }
  return b;
}

const PARTIALS: readonly (readonly [number, number, number])[] = [
  [1.0, 1.0, 0.9],
  [2.0, 0.5, 0.5],
  [2.76, 0.35, 0.3],
  [5.4, 0.15, 0.12],
];

/** Bell: inharmonic partials, the high ones die first. */
function bell(lenS: number, at: number, f: number, amp: number): Float32Array {
  const b = buf(lenS);
  const start = Math.trunc(at * RATE);
  for (let i = start; i < b.length; i++) {
    const t = (i - start) / RATE;
    let v = 0.0;
    for (const [m, a, d] of PARTIALS) v += Math.sin(Math.PI * 2 * f * m * t) * a * Math.exp(-t / d);
    b[i] = v * amp * Math.min(t / 0.003, 1.0) * 0.6;
  }
  return b;
}

/** Two seconds of a soft A2, two slightly detuned voices (slow beating).
 * 110 Hz and 110.5 Hz both fit a whole number of cycles in 2 s, so the loop
 * has no click. */
function pad(): Float32Array {
  const b = new Float32Array(PAD_RATE * 2);
  for (let i = 0; i < b.length; i++) {
    const t = i / PAD_RATE;
    let v = 0.0;
    for (const f of [110.0, 110.5]) {
      v += Math.sin(Math.PI * 2 * f * t) + 0.22 * Math.sin(Math.PI * 2 * 2.0 * f * t) + 0.06 * Math.sin(Math.PI * 2 * 3.0 * f * t);
    }
    b[i] = v * 0.4;
  }
  return b;
}

/** Four seconds of filtered noise; the end fades into the start so it loops. */
function wind(random: Random): Float32Array {
  const n = PAD_RATE * 4;
  const fade = Math.trunc(PAD_RATE / 2);
  const raw = new Float32Array(n + fade);
  let a = 0.0;
  let c = 0.0;
  for (let i = 0; i < raw.length; i++) {
    a += (noise(random) - a) * 0.06;
    c += (a - c) * 0.12;
    const gust = 0.75 + 0.25 * Math.sin(((Math.PI * 2 * i) / (n + fade)) * 3.0);
    raw[i] = c * 3.0 * gust;
  }
  const out = raw.slice(0, n);
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    out[i] = raw[i] * t + raw[n + i] * (1.0 - t);
  }
  // Random noise could now and then reach full scale and clip: scale the
  // loudest sample to 0.8 (the level is set by the player volume anyway).
  let peak = 0.001;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i] *= 0.8 / peak;
  return out;
}
