// The background music's pieces (play-test: "the music is too boring after
// hours of play"). Before, four chords looped every 40 s for the whole game.
// Now the director plays one piece for a few minutes, lets it fade out, rests
// with only the wind, and then picks another piece that fits the time of day.
// Each piece has its own chords, speed and melody instrument; the melody notes
// are drawn fresh every time, so no two minutes sound the same.
// Plain data and pure functions: the tests build them in Node.

/** The instruments that play the melody notes (variants.ts builds them). */
export type Instrument = "kalimba" | "marimba" | "bell";
export const INSTRUMENT_NAMES: Readonly<Record<Instrument, string>> = { kalimba: "Kalimba", marimba: "Marimba", bell: "Glocke" };

export type Mood = "morning" | "day" | "evening" | "night";
export const MOODS: readonly Mood[] = ["morning", "day", "evening", "night"];
export const MOOD_NAMES: Readonly<Record<Mood, string>> = { morning: "Morgen", day: "Tag", evening: "Abend", night: "Nacht" };

export interface Piece {
  name: string;
  /** Four voices per chord, semitones above A2 (110 Hz), low to high. */
  chords: readonly (readonly number[])[];
  /** Seconds per chord, min and max. */
  chordSeconds: readonly [number, number];
  instrument: Instrument;
  /** Melody notes, semitones above A4 (440 Hz), low to high. */
  scale: readonly number[];
  /** Seconds between two melody notes of a phrase. */
  beat: number;
  /** Melody phrases per 10 s (before the night makes it sparser). */
  phrases: number;
  moods: readonly Mood[];
}

/** Semitones above A2 for the chord voices: A2=0, C3=3, E3=7, A3=12, C4=15, E4=19. */
export const PIECES: readonly Piece[] = [
  {
    // The chords the game always had (Fmaj7 - C(add9) - Am7 - G6).
    name: "Das erste Lied",
    chords: [
      [-4, 3, 7, 12],
      [3, 10, 17, 19],
      [0, 7, 10, 15],
      [-2, 5, 12, 14],
    ],
    chordSeconds: [9, 11],
    instrument: "kalimba",
    scale: [-9, -7, -5, -2, 0, 3, 5, 7], // C major pentatonic
    beat: 0.55,
    phrases: 0.8,
    moods: ["morning", "day", "evening"],
  },
  {
    name: "Morgenwiese",
    chords: [
      [-7, 9, 12, 19], // D(add9)
      [-2, 9, 14, 17], // Gmaj7
      [2, 9, 12, 17], // Bm7
      [0, 7, 16, 21], // A6
    ],
    chordSeconds: [8, 10],
    instrument: "marimba",
    scale: [-7, -5, -3, 0, 2, 5, 7, 9], // D major pentatonic
    beat: 0.4,
    phrases: 1.2,
    moods: ["morning", "day"],
  },
  {
    name: "Windpark",
    chords: [
      [-2, 5, 10, 14], // G
      [-4, 3, 8, 12], // F
      [-2, 3, 7, 15], // C/G
      [-2, 5, 10, 15], // Gsus4
    ],
    chordSeconds: [7, 9],
    instrument: "marimba",
    scale: [-2, 0, 2, 5, 7, 8, 10, 12], // G mixolydian
    beat: 0.35,
    phrases: 1.4,
    moods: ["day"],
  },
  {
    name: "Rückenwind",
    chords: [
      [1, 8, 12, 17], // Bbmaj7
      [-2, 5, 13, 20], // Gm7
      [-6, 1, 10, 17], // Ebmaj7
      [-4, 3, 12, 17], // F6
    ],
    chordSeconds: [8, 10],
    instrument: "kalimba",
    scale: [-11, -9, -7, -4, -2, 1, 3, 5], // Bb major pentatonic
    beat: 0.45,
    phrases: 1.1,
    moods: ["morning", "day"],
  },
  {
    name: "Abendrot",
    chords: [
      [-5, 10, 14, 21], // Em9
      [3, 10, 14, 19], // Cmaj7
      [-2, 5, 14, 17], // G
      [-3, 5, 12, 21], // D/F#
    ],
    chordSeconds: [10, 12],
    instrument: "kalimba",
    scale: [-5, -2, 0, 2, 5, 7, 10], // E minor pentatonic
    beat: 0.6,
    phrases: 0.8,
    moods: ["evening"],
  },
  {
    name: "Nebel überm Fluss",
    chords: [
      [-3, 4, 7, 12], // F#m7
      [-7, 4, 9, 16], // Dmaj7
      [0, 7, 11, 16], // Amaj7
      [-5, 2, 9, 14], // Esus
    ],
    chordSeconds: [11, 13],
    instrument: "kalimba",
    scale: [-3, 0, 2, 4, 7, 9, 12], // F# minor pentatonic
    beat: 0.7,
    phrases: 0.6,
    moods: ["evening", "night"],
  },
  {
    name: "Nachtwache",
    chords: [
      [0, 7, 15, 19], // Am
      [-4, 3, 7, 12], // Fmaj7
      [-7, 8, 12, 19], // Dm9
      [-5, 5, 7, 12], // Esus4
    ],
    chordSeconds: [13, 16],
    instrument: "bell",
    scale: [-9, -7, -5, -2, 0, 3, 5, 7], // A minor pentatonic
    beat: 0.9,
    phrases: 0.45,
    moods: ["night"],
  },
  {
    name: "Sternenklar",
    chords: [
      [3, 10, 14, 19], // Cmaj9 (no root doubling)
      [0, 7, 15, 17], // Am11
      [-4, 3, 7, 14], // Fmaj7#11
      [-2, 5, 10, 15], // Gsus4
    ],
    chordSeconds: [12, 15],
    instrument: "bell",
    scale: [-9, -7, -5, -2, 0, 3, 5], // C major pentatonic
    beat: 0.85,
    phrases: 0.5,
    moods: ["night", "evening"],
  },
];

/** How long a piece plays before it fades out, seconds. */
export const PIECE_SECONDS: readonly [number, number] = [120, 240];
/** Rest after a piece: only the wind, seconds (after the fade). */
export const REST_SECONDS: readonly [number, number] = [20, 60];
/** The last chord fades out over this. */
export const END_FADE_SECONDS = 8.0;
/** A piece played this recently is not picked again (if another fits). */
export const RECENT = 3;

/** The time of day of a game hour (0..24). */
export function moodAt(hour: number): Mood {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 5 && h < 10) return "morning";
  if (h >= 10 && h < 17) return "day";
  if (h >= 17 && h < 21) return "evening";
  return "night";
}

/** The next piece for this mood: one that fits and was not among the last
 * RECENT; if all that fit were, the one that fits and was played longest
 * ago. Never the one just played. */
export function pickPiece(mood: Mood, recent: readonly number[], random: () => number): number {
  const last = recent.length > 0 ? recent[recent.length - 1] : -1;
  const any = PIECES.map((_, i) => i).filter((i) => i !== last);
  const fits = any.filter((i) => PIECES[i].moods.includes(mood));
  if (fits.length === 0) return any[Math.min(any.length - 1, Math.floor(random() * any.length))];
  const fresh = fits.filter((i) => !recent.slice(-RECENT).includes(i));
  if (fresh.length > 0) return fresh[Math.min(fresh.length - 1, Math.floor(random() * fresh.length))];
  // lastIndexOf -1 (never played) sorts first.
  return [...fits].sort((x, y) => recent.lastIndexOf(x) - recent.lastIndexOf(y))[0];
}

/** The chord after `cur`: mostly the next one, now and then another. */
export function nextChordIndex(piece: Piece, cur: number, random: () => number): number {
  const n = piece.chords.length;
  if (cur < 0) return 0;
  if (random() < 0.75) return (cur + 1) % n;
  const other = Math.floor(random() * (n - 1));
  return other >= cur ? other + 1 : other;
}

/** The chord as played: now and then the lowest voice goes up an octave
 * (an inversion), so a chord that comes back does not sound the same. */
export function voicing(chord: readonly number[], random: () => number): number[] {
  const v = [...chord];
  if (random() < 0.25 && v[0] + 12 <= 24) {
    v[0] += 12;
    v.sort((a, b) => a - b);
  }
  return v;
}

export interface MelodyNote {
  /** Seconds after the chord started. */
  at: number;
  /** Semitones above A4. */
  semis: number;
  /** Softer than the instrument's level by this (dB, 0 or less). */
  db: number;
}

/** The melody over one chord of `seconds`: a few short phrases that walk up
 * and down the piece's scale, at random places. Sparser at night. */
export function melody(piece: Piece, seconds: number, mood: Mood, random: () => number): MelodyNote[] {
  const rate = piece.phrases * (mood === "night" ? 0.5 : 1.0);
  const expected = (rate * seconds) / 10.0;
  // A whole number of phrases with the right average: the integer part, plus one more by chance.
  const count = Math.floor(expected) + (random() < expected - Math.floor(expected) ? 1 : 0);
  const out: MelodyNote[] = [];
  const scale = piece.scale;
  for (let p = 0; p < count; p++) {
    const len = 2 + Math.floor(random() * 4); // 2..5 notes
    let t = 0.8 + random() * Math.max(0.1, seconds - 2.5);
    let idx = Math.floor(scale.length * 0.3 + random() * scale.length * 0.5);
    for (let k = 0; k < len && t < seconds - 0.3; k++) {
      out.push({ at: t, semis: scale[idx], db: -random() * 3.0 - (k === len - 1 ? 2.0 : 0.0) });
      const step = [-2, -1, -1, 1, 1, 2, 0][Math.floor(random() * 7)];
      idx = Math.min(scale.length - 1, Math.max(0, idx + step));
      t += piece.beat * (random() < 0.25 ? 2 : 1);
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** A number between lo and hi. */
export function between(range: readonly [number, number], random: () => number): number {
  return range[0] + (range[1] - range[0]) * random();
}
