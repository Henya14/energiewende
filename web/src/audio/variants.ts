// Sound variations to choose from (play-test: "I don't like the music and the
// sound effects, can we have variations and see which fits best?").
// Variant A of each row is the first sound (synth.ts, from audio.gd); B to D
// are new, built in code the same way (no sound files). DEFAULT_CHOICE is
// what plays unless a player picked something else. The sound lab page
// (sounds.html) plays them side by side and stores the pick; the game reads
// the pick from localStorage and plays the chosen variant.
// No DOM here except the storage passed in, so the tests build them in Node.
import { CHORDS, type EffectName } from "./director";
import type { Instrument } from "./score";
import { PAD_RATE, RATE, type Sound, make } from "./synth";

export type Row = EffectName | "music";
export const ROWS: readonly Row[] = ["place", "line", "demolish", "warning", "chime", "music"];
export type VariantKey = "A" | "B" | "C" | "D";
export const KEYS: readonly VariantKey[] = ["A", "B", "C", "D"];

export const ROW_TITLES: Readonly<Record<Row, string>> = {
  place: "Bauen (Kraftwerk, Umspannwerk)",
  line: "Trasse gebaut",
  demolish: "Abreißen",
  warning: "Warnung (Stadt ohne Strom)",
  chime: "Erfolg, Tagesende",
  music: "Musik im Hintergrund",
};

export const VARIANT_NAMES: Readonly<Record<Row, Readonly<Record<VariantKey, string>>>> = {
  place: { A: "Holzklopfen", B: "Weicher Plopp", C: "Marimba-Ton", D: "Filz, ganz leise" },
  line: { A: "Gezupfte Saite", B: "Aufwärts-Zisch", C: "Marimba, zwei Töne", D: "Strom an (Summen)" },
  demolish: { A: "Dumpfer Schlag", B: "Marimba abwärts", C: "Luftzug", D: "Kurzes Wummern" },
  warning: { A: "Zwei tiefe Töne", B: "Marimba, fragend", C: "Zwei leise Klopfer", D: "Brummen, schwillt an" },
  chime: { A: "Glocken", B: "Marimba-Lauf", C: "Kalimba", D: "Eine weiche Glocke" },
  music: { A: "Wechselnde Stücke", B: "Wechselnde Stücke, wärmer und leiser", C: "Kalimba-Tropfen", D: "Keine Musik, nur Wind" },
};

export type SoundChoice = Record<Row, VariantKey>;
/** The standard for everyone: Henrik's pick from the sound lab (2026-12-16),
 * "Bauen A · Trasse D · Abreißen D · Warnung A · Erfolg B · Musik A". A player's
 * own pick on sounds.html wins over it; a row without one uses this. */
export const DEFAULT_CHOICE: SoundChoice = { place: "A", line: "D", demolish: "D", warning: "A", chime: "B", music: "A" };
export const CHOICE_KEY = "energiewende.sounds.v1";

/** The stored pick; anything unknown falls back to the standard (DEFAULT_CHOICE). */
export function loadChoice(storage: Pick<Storage, "getItem"> | null): SoundChoice {
  const out: SoundChoice = { ...DEFAULT_CHOICE };
  if (storage === null) return out;
  let raw: unknown = null;
  try {
    raw = JSON.parse(storage.getItem(CHOICE_KEY) ?? "null");
  } catch {
    return out;
  }
  if (raw === null || typeof raw !== "object") return out;
  for (const row of ROWS) {
    const v = (raw as Record<string, unknown>)[row];
    if (typeof v === "string" && (KEYS as readonly string[]).includes(v)) out[row] = v as VariantKey;
  }
  return out;
}

/** Stores the pick; false when the browser refuses (private mode, full). */
export function saveChoice(storage: Pick<Storage, "setItem"> | null, choice: SoundChoice): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(CHOICE_KEY, JSON.stringify(choice));
    return true;
  } catch {
    return false;
  }
}

/** "Bauen C · Trasse B · …" for pasting into a chat or feedback. */
export function choiceText(choice: SoundChoice): string {
  const short: Record<Row, string> = { place: "Bauen", line: "Trasse", demolish: "Abreißen", warning: "Warnung", chime: "Erfolg", music: "Musik" };
  return ROWS.map((r) => `${short[r]} ${choice[r]}`).join(" · ");
}

// --- Building blocks -------------------------------------------------------------------

type Random = () => number;
const TAU = Math.PI * 2;

/** Small seeded random (mulberry32), so a variant sounds the same every time. */
export function seeded(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buf(seconds: number, rate = RATE): Float32Array {
  return new Float32Array(Math.max(1, Math.trunc(seconds * rate)));
}

function add(into: Float32Array, part: Float32Array, at = 0): Float32Array {
  for (let i = 0; i < part.length && at + i < into.length; i++) into[at + i] += part[i];
  return into;
}

function peak(s: Float32Array): number {
  let p = 0.0;
  for (const v of s) p = Math.max(p, Math.abs(v));
  return p;
}

/** Scales to a peak, so a new variant is about as loud as variant A of its row
 * (the game plays every row at its own fixed volume, director.SFX_DB). */
function toPeak(s: Float32Array, target: number): Float32Array {
  const p = peak(s);
  if (p > 1e-6) for (let i = 0; i < s.length; i++) s[i] *= target / p;
  return s;
}

/** Wooden bar: the fundamental, a quiet 4th harmonic that dies fast, a soft attack. */
function marimba(f: number, len: number, amp: number, decay = 0.32): Float32Array {
  const b = buf(len);
  for (let i = 0; i < b.length; i++) {
    const t = i / RATE;
    const att = Math.min(t / 0.004, 1.0);
    let v = Math.sin(TAU * f * t) * Math.exp(-t / decay);
    v += 0.22 * Math.sin(TAU * f * 3.93 * t) * Math.exp(-t / (decay * 0.18));
    v += 0.06 * Math.sin(TAU * f * 9.2 * t) * Math.exp(-t / 0.012);
    b[i] = v * att * amp;
  }
  return b;
}

/** Thumb piano: round tone, a bright overtone at the start, a long soft tail. */
function kalimba(f: number, len: number, amp: number): Float32Array {
  const b = buf(len);
  for (let i = 0; i < b.length; i++) {
    const t = i / RATE;
    const att = Math.min(t / 0.003, 1.0);
    let v = Math.sin(TAU * f * t) * Math.exp(-t / 0.7);
    v += 0.35 * Math.sin(TAU * f * 5.8 * t) * Math.exp(-t / 0.05);
    v += 0.12 * Math.sin(TAU * f * 2.0 * t) * Math.exp(-t / 0.3);
    b[i] = v * att * amp;
  }
  return b;
}

/** A sine sliding from f0 to f1, short attack, exponential fade. */
function glide(f0: number, f1: number, len: number, slide: number, decay: number, amp: number): Float32Array {
  const b = buf(len);
  let ph = 0.0;
  for (let i = 0; i < b.length; i++) {
    const t = i / RATE;
    const f = f0 + (f1 - f0) * Math.min(t / slide, 1.0);
    ph += (TAU * f) / RATE;
    b[i] = Math.sin(ph) * Math.min(t / 0.005, 1.0) * Math.exp(-t / decay) * amp;
  }
  return b;
}

/** Noise through a low-pass whose opening moves from k0 to k1 (0..1). */
function whoosh(len: number, k0: number, k1: number, amp: number, random: Random): Float32Array {
  const b = buf(len);
  let lp = 0.0;
  let lp2 = 0.0;
  for (let i = 0; i < b.length; i++) {
    const t = i / b.length;
    const k = k0 + (k1 - k0) * t;
    lp += (random() * 2 - 1 - lp) * k;
    lp2 += (lp - lp2) * k;
    const env = Math.sin(Math.PI * Math.min(t * 1.6, 1.0)) * (1.0 - t);
    b[i] = lp2 * env * amp;
  }
  return b;
}

/** Hum: two octaves with a slow swell and a little tremolo. */
function hum(f: number, len: number, swell: number, trem: number, amp: number): Float32Array {
  const b = buf(len);
  for (let i = 0; i < b.length; i++) {
    const t = i / RATE;
    const env = Math.min(t / swell, 1.0) * Math.exp(-Math.max(0, t - swell) / (len * 0.25));
    const tr = 1.0 - 0.25 * (0.5 + 0.5 * Math.sin(TAU * trem * t));
    b[i] = (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * 2 * f * t)) * env * tr * amp;
  }
  return b;
}

/** Soft knock (felt on wood): a low sine and a dark puff. */
function felt(f: number, len: number, amp: number, random: Random): Float32Array {
  const b = buf(len);
  let lp = 0.0;
  for (let i = 0; i < b.length; i++) {
    const t = i / RATE;
    lp += (random() * 2 - 1 - lp) * 0.05;
    b[i] = (Math.sin(TAU * f * t) * Math.exp(-t / 0.05) + lp * 1.5 * Math.exp(-t / 0.02)) * Math.min(t / 0.003, 1.0) * amp;
  }
  return b;
}

const NOTE = (semisFromA4: number): number => 440 * Math.pow(2, semisFromA4 / 12);
const C5 = NOTE(3);
const D5 = NOTE(5);
const E5 = NOTE(7);
const G4 = NOTE(-2);
const G5 = NOTE(10);
const C6 = NOTE(15);
const A4 = NOTE(0);

// --- Effects ---------------------------------------------------------------------------

/** Peak of variant A per row, measured once: the new ones are scaled to it. */
const peaks = new Map<EffectName, number>();
function peakOfA(name: EffectName): number {
  let p = peaks.get(name);
  if (p === undefined) {
    p = Math.max(0.2, peak(make(name, seeded(1)).samples));
    peaks.set(name, p);
  }
  return p;
}

function effectSamples(name: EffectName, key: Exclude<VariantKey, "A">): Float32Array {
  const r = seeded(7 + name.length * 13 + key.charCodeAt(0));
  switch (name) {
    case "place":
      if (key === "B") return glide(620, 400, 0.2, 0.05, 0.05, 1.0);
      if (key === "C") return add(marimba(C5, 0.6, 1.0), marimba(G5, 0.5, 0.25), Math.trunc(0.0 * RATE));
      return felt(240, 0.25, 0.6, r);
    case "line":
      if (key === "B") return add(glide(330, 700, 0.45, 0.16, 0.12, 0.8), glide(700, 700, 0.3, 0.01, 0.08, 0.2), Math.trunc(0.15 * RATE));
      if (key === "C") return add(marimba(G4, 0.9, 0.9), marimba(D5, 0.7, 0.75), Math.trunc(0.1 * RATE));
      return hum(110, 0.7, 0.12, 9.0, 0.9);
    case "demolish":
      if (key === "B") return add(marimba(D5, 0.8, 0.8), marimba(G4, 0.7, 0.75), Math.trunc(0.11 * RATE));
      if (key === "C") return whoosh(0.45, 0.35, 0.03, 3.0, r);
      return glide(110, 70, 0.3, 0.2, 0.08, 1.0);
    case "warning":
      if (key === "B") return add(marimba(E5, 1.0, 0.7, 0.45), marimba(C5, 0.9, 0.75, 0.5), Math.trunc(0.28 * RATE));
      if (key === "C") return add(felt(520, 0.5, 0.7, r), felt(520, 0.3, 0.6, r), Math.trunc(0.22 * RATE));
      return hum(196, 1.2, 0.5, 5.0, 0.8);
    case "chime": {
      if (key === "B") {
        const out = buf(1.6);
        [C5, E5, G5, C6].forEach((f, i) => add(out, marimba(f, 1.0, 0.7 - i * 0.06, 0.4), Math.trunc(i * 0.11 * RATE)));
        return out;
      }
      if (key === "C") {
        const out = buf(2.2);
        [C5, D5, G5].forEach((f, i) => add(out, kalimba(f, 1.6, 0.6), Math.trunc(i * 0.16 * RATE)));
        return out;
      }
      const out = buf(2.6);
      for (let i = 0; i < out.length; i++) {
        const t = i / RATE;
        let v = Math.sin(TAU * A4 * t) * Math.exp(-t / 1.2);
        v += 0.4 * Math.sin(TAU * A4 * 2.0 * t) * Math.exp(-t / 0.6);
        v += 0.15 * Math.sin(TAU * A4 * 3.01 * t) * Math.exp(-t / 0.25);
        out[i] = v * Math.min(t / 0.01, 1.0);
      }
      return out;
    }
  }
}

/** One effect in the chosen variant (A: the sound as it was). */
export function effectVariant(name: EffectName, key: VariantKey, random: Random = Math.random): Sound {
  if (key === "A") return make(name, random);
  const s = toPeak(effectSamples(name, key), peakOfA(name));
  for (let i = 0; i < s.length; i++) s[i] = Math.min(1.0, Math.max(-1.0, s[i]));
  return { samples: s, rate: RATE, loop: false };
}

// --- Music -----------------------------------------------------------------------------

/** How the music plays in the game:
 * - chords: the pad buffer, pitched per chord by the director (A, B); dbOffset
 *   shifts every voice;
 * - loop: one long buffer that loops (C);
 * - none: only the wind (D). */
export type Music =
  | { kind: "chords"; pad: Sound; dbOffset: number }
  | { kind: "loop"; sound: Sound; db: number }
  | { kind: "none" };

/** B: two plain sines an octave apart, no bright harmonics, a slower beat. */
function warmPad(): Sound {
  const b = new Float32Array(PAD_RATE * 2);
  for (let i = 0; i < b.length; i++) {
    const t = i / PAD_RATE;
    // 110 and 110.5 Hz fit whole cycles in 2 s: the loop has no click.
    b[i] = (Math.sin(TAU * 110 * t) + Math.sin(TAU * 110.5 * t) + 0.12 * Math.sin(TAU * 55 * t)) * 0.45;
  }
  return { samples: b, rate: PAD_RATE, loop: true };
}

/** C: 24 s of kalimba notes on a pentatonic scale, 1.4-3.2 s apart, over a
 * very quiet drone; the tail of the last note wraps into the start. */
function kalimbaLoop(): Sound {
  const len = 24.0;
  const n = Math.trunc(len * RATE);
  const out = new Float32Array(n);
  const r = seeded(2024);
  const scale = [-9, -7, -5, -2, 0, 3, 5, 7].map((s) => NOTE(s)); // C D E G A C D E around A4
  let t = 0.3;
  while (t < len - 0.2) {
    const f = scale[Math.floor(r() * scale.length)];
    const note = kalimba(f * 0.5, 2.4, 0.35 + r() * 0.15);
    const at = Math.trunc(t * RATE);
    for (let i = 0; i < note.length; i++) out[(at + i) % n] += note[i];
    t += 1.4 + r() * 1.8;
  }
  for (let i = 0; i < n; i++) {
    const tt = i / RATE;
    // 55 Hz fits whole cycles in 24 s: no click at the loop.
    out[i] += 0.05 * Math.sin(TAU * 55 * tt) * (0.8 + 0.2 * Math.sin((TAU * tt) / len));
  }
  return { samples: toPeak(out, 0.8), rate: RATE, loop: true };
}

/** Soft bell for the night pieces: the octave and an inharmonic partial die early. */
function softBell(f: number, len: number, amp: number): Float32Array {
  const b = buf(len);
  for (let i = 0; i < b.length; i++) {
    const t = i / RATE;
    let v = Math.sin(TAU * f * t) * Math.exp(-t / 1.1);
    v += 0.3 * Math.sin(TAU * f * 2.0 * t) * Math.exp(-t / 0.5);
    v += 0.1 * Math.sin(TAU * f * 2.76 * t) * Math.exp(-t / 0.2);
    b[i] = v * Math.min(t / 0.006, 1.0) * amp;
  }
  return b;
}

/** One melody note at A4 (the output pitches it by playback rate), peak 0.8,
 * silent at the end so it can just stop. */
export function melodyNote(instrument: Instrument): Sound {
  const len = instrument === "bell" ? 3.0 : instrument === "kalimba" ? 2.4 : 1.4;
  const s = instrument === "bell" ? softBell(A4, len, 1.0) : instrument === "kalimba" ? kalimba(A4, len, 1.0) : marimba(A4, len, 1.0, 0.4);
  // Last 0.1 s fades to zero: no click when the buffer ends mid-tail.
  const fade = Math.trunc(0.1 * RATE);
  for (let i = 0; i < fade; i++) s[s.length - 1 - i] *= i / fade;
  return { samples: toPeak(s, 0.8), rate: RATE, loop: false };
}

export function musicVariant(key: VariantKey): Music {
  switch (key) {
    case "A":
      return { kind: "chords", pad: make("pad"), dbOffset: 0.0 };
    case "B":
      return { kind: "chords", pad: warmPad(), dbOffset: -4.0 };
    case "C":
      return { kind: "loop", sound: kalimbaLoop(), db: -22.0 };
    case "D":
      return { kind: "none" };
  }
}

/** For the lab: 20 s of the music as it sounds in the game (chords A and B
 * like the director plays them: 10 s per chord, 4 s crossfade, -30 dB per voice
 * and 1.5 dB softer per higher voice), mixed down; null for "none". The lab
 * plays it through the same low-pass and reverb as the game. */
export function musicPreview(key: VariantKey): Sound | null {
  const m = musicVariant(key);
  if (m.kind === "none") return null;
  if (m.kind === "loop") {
    const s = m.sound.samples.slice(0, Math.trunc(20 * m.sound.rate));
    const g = Math.pow(10, m.db / 20);
    for (let i = 0; i < s.length; i++) s[i] *= g;
    return { samples: s, rate: m.sound.rate, loop: false };
  }
  const rate = PAD_RATE;
  const len = 20.0;
  const out = new Float32Array(Math.trunc(len * rate));
  const pad = m.pad.samples;
  for (let c = 0; c < 3; c++) {
    const start = c * 10.0 - (c === 0 ? 0 : 0);
    const chord = CHORDS[c % CHORDS.length];
    chord.forEach((semis, v) => {
      const gain = Math.pow(10, (-30.0 - 1.5 * v + m.dbOffset) / 20);
      const step = Math.pow(2, semis / 12);
      for (let i = 0; i < out.length; i++) {
        const t = i / rate;
        if (t < start) continue;
        const into = t - start;
        const fadeIn = Math.min(into / 4.0, 1.0);
        const fadeOut = t > start + 10.0 ? Math.max(0, 1.0 - (t - start - 10.0) / 4.0) : 1.0;
        if (fadeOut <= 0) continue;
        const pos = (into * step * rate) % pad.length;
        out[i] += pad[Math.trunc(pos)] * gain * fadeIn * fadeOut;
      }
    });
  }
  return { samples: out, rate, loop: false };
}
