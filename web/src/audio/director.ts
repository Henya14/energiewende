// What to play when (scripts/audio.gd without the players): the effects
// follow the sim by looking at it once per frame (observe), the music plays
// one piece after another (score.ts: chords, melody notes, a rest with only
// the wind in between), the wind layer follows the game wind. The sound
// itself goes to a SoundOutput (WebAudio in the page, a fake in the tests).
// Nothing plays before the first click or key press (unlock): browsers only
// allow audio after a user gesture.
import * as Config from "../sim/config";
import { lerpf } from "../sim/gdmath";
import type { Sim } from "../sim/sim";
import { END_FADE_SECONDS, type Instrument, type Mood, PIECES, PIECE_SECONDS, REST_SECONDS, between, melody, moodAt, nextChordIndex, pickPiece, voicing } from "./score";
import type { SoundName } from "./synth";

/** The first piece's chords (the ones the game always had), for the lab's
 * 20 s preview: Fmaj7 - C(add9) - Am7 - G6, semitones above A2. */
export const CHORDS: readonly (readonly number[])[] = PIECES[0].chords;
export const FADE_SECONDS = 4.0;
export const PAD_DB = -30.0;
/** Melody notes per instrument (dB), a little under the chords. */
export const NOTE_DB: Readonly<Record<Instrument, number>> = { kalimba: -25.0, marimba: -26.0, bell: -27.0 };
/** At night the melody is a bit softer too. */
export const NIGHT_NOTE_DB = -3.0;
/** Play-test 2: "the sounds are too aggressive, the background is cozy".
 * All effects quieter, the cable and the warning the most. */
export const SFX_DB: Readonly<Record<string, number>> = {
  place: -13.0,
  line: -12.0,
  demolish: -14.0,
  warning: -18.0,
  chime: -16.0,
};
/** A consumer whose blackout ring passes this gets one warning; it is armed
 * again once the ring is nearly empty. */
export const WARN_PRESSURE = 0.35;
export const WARN_REARM = 0.1;
export const WARN_COOLDOWN = 12.0;
/** The chime for a reached achievement: a major third up (2^(4/12)). */
export const ACHIEVEMENT_PITCH = 1.26;
/** Volume of a player that is "off" (Godot's -80 dB start value). */
export const SILENT_DB = -80.0;

export type EffectName = Exclude<SoundName, "pad" | "wind">;

/** Where the decisions go. Only called while enabled and unlocked. */
export interface SoundOutput {
  /** One effect at a volume (dB) and playback rate. */
  effect(name: EffectName, db: number, pitch: number): void;
  /** Ambient on: start the wind loop. Off: stop pads and wind. */
  ambient(on: boolean): void;
  /** Fade in chord `index` on voice half (index % 2), fade out the other half.
   * voices[i] = { semis, db } of voice i of that half; start offset 0..1.5 s. */
  chord(index: number, voices: readonly { semis: number; db: number; offset: number }[]): void;
  /** The wind loop's volume (dB) and playback rate, every frame while ambient. */
  wind(db: number, pitch: number): void;
  /** One melody note: `semis` above A4, at a volume (dB). */
  note(instrument: Instrument, semis: number, db: number): void;
  /** The end of a piece: every chord voice fades out over `seconds`. */
  release(seconds: number): void;
}

/** What the music is doing, for the lab. */
export interface MusicState {
  phase: "off" | "piece" | "rest";
  /** Index into PIECES (-1 before the first). */
  piece: number;
  mood: Mood;
  /** Seconds until the piece fades out, or until the rest ends. */
  left: number;
  /** Chords played in this piece. */
  chords: number;
}

/** linear_to_db. */
export function linearToDb(v: number): number {
  return Math.log(v) * 8.685889638065037;
}

export class SoundDirector {
  enabled = true;
  /** Set by the first user input; before that nothing plays. */
  unlocked = false;
  /** Last effect asked for (also when muted or locked), for the tests. */
  lastEffect = "";
  /** Pitch of the last effect (tests). */
  lastPitch = 1.0;

  /** Fixes the time of day for the music (the lab); null: the game's hour. */
  moodOverride: Mood | null = null;

  private ambientOn = false;
  /** Chords sent to the output since the music started (the voice half alternates). */
  private chordCount = -1;
  private chordIndex = -1;
  private chordLeft = 0.0;
  private phase: "piece" | "rest" = "piece";
  private pieceIndex = -1;
  private pieceLeft = 0.0;
  private pieceChords = 0;
  private restLeft = 0.0;
  private recent: number[] = [];
  private notes: { at: number; semis: number; db: number }[] = [];
  private chordTime = 0.0;
  private hour = 7.0;
  private windTarget = 0.4;
  private warnLeft = 0.0;
  private windDb = SILENT_DB;
  private windPitch = 1.0;

  // What observe() saw last frame.
  private seen: Sim | null = null;
  private built = 0;
  private lines = 0;
  private big = 0;
  private state = "";
  private achieved = 0;
  private warned = new Set<number>();

  constructor(
    private readonly out: SoundOutput,
    private readonly random: () => number = Math.random,
  ) {}

  /** The first click or key press. */
  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    this.updateAmbient();
  }

  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    this.enabled = on;
    this.updateAmbient();
  }

  /** Ambient (pad and wind) runs while enabled and unlocked. */
  playing(): boolean {
    return this.ambientOn;
  }

  /** The chord of the piece now sounding (-1 before the first), for the tests. */
  chord(): number {
    return this.chordIndex;
  }

  mood(): Mood {
    return this.moodOverride ?? moodAt(this.hour);
  }

  music(): MusicState {
    if (!this.ambientOn) return { phase: "off", piece: this.pieceIndex, mood: this.mood(), left: 0, chords: 0 };
    const piece = this.phase === "piece";
    return { phase: this.phase, piece: this.pieceIndex, mood: this.mood(), left: Math.max(0, piece ? this.pieceLeft : this.restLeft), chords: this.pieceChords };
  }

  /** Ends the current piece or rest at once and starts a piece: `index`, or
   * the next pick for the time of day (the lab's "next piece"). */
  skip(index?: number): void {
    if (!this.ambientOn) return;
    this.out.release(FADE_SECONDS);
    this.startPiece(index);
  }

  private updateAmbient(): void {
    const want = this.enabled && this.unlocked;
    if (want === this.ambientOn) return;
    this.ambientOn = want;
    this.out.ambient(want);
    if (want) {
      this.chordCount = -1;
      this.chordIndex = -1;
      this.pieceIndex = -1;
      this.startPiece();
    }
  }

  private startPiece(index?: number): void {
    const i = index ?? pickPiece(this.mood(), this.recent, this.random);
    this.pieceIndex = i;
    this.recent = [...this.recent, i].slice(-PIECES.length);
    this.phase = "piece";
    this.pieceLeft = between(PIECE_SECONDS, this.random);
    this.pieceChords = 0;
    this.chordIndex = -1;
    this.chordLeft = 0.0;
    this.notes = [];
  }

  play(effect: EffectName, pitch?: number): void {
    this.lastEffect = effect;
    this.lastPitch = pitch ?? 1.0;
    if (!(this.enabled && this.unlocked)) return;
    const p = pitch ?? (effect === "place" || effect === "line" || effect === "demolish" ? 0.96 + this.random() * 0.08 : 1.0);
    this.out.effect(effect, SFX_DB[effect] ?? -12.0, p);
  }

  // --- Watching the sim ---------------------------------------------------

  /** Plays the effect for what changed since the last frame. A new sim (new
   * game or loaded game) only sets the baseline. */
  observe(sim: Sim | null): void {
    if (sim === null) return;
    let built = 0;
    let lines = 0;
    let big = 0;
    for (const n of sim.nodes.values()) if (!n.isConsumer()) built += 1;
    for (const l of sim.lines.values()) {
      if (l.auto) continue;
      lines += 1;
      if (l.size === Config.LineSize.BIG) big += 1;
    }
    const fresh = sim !== this.seen;
    if (!fresh) {
      if (built > this.built) this.play("place");
      else if (lines > this.lines || (lines === this.lines && big > this.big)) this.play("line");
      else if (built < this.built || lines < this.lines) this.play("demolish");
      if (sim.state !== this.state && (sim.state === "upgrade" || sim.state === "won")) this.play("chime");
      // Play-test 4: a reached achievement is heard too, a major third above the day-end chime.
      else if (sim.achieved.length > this.achieved) this.play("chime", ACHIEVEMENT_PITCH);
    }
    this.achieved = sim.achieved.length;
    this.seen = sim;
    this.built = built;
    this.lines = lines;
    this.big = big;
    this.state = sim.state;
    if (fresh) this.warned.clear();
    this.checkWarnings(sim, fresh);
    this.windTarget = sim.state === "running" ? sim.wind() : 0.3;
    this.hour = sim.hourOfDay();
  }

  private checkWarnings(sim: Sim, quiet: boolean): void {
    let warn = false;
    for (const n of sim.nodes.values()) {
      if (!n.isConsumer()) continue;
      if (n.pressure >= WARN_PRESSURE && !this.warned.has(n.id)) {
        this.warned.add(n.id);
        warn = true;
      } else if (n.pressure < WARN_REARM) {
        this.warned.delete(n.id);
      }
    }
    if (warn && !quiet && this.warnLeft <= 0.0) {
      this.warnLeft = WARN_COOLDOWN;
      this.play("warning");
    }
  }

  /** Every frame (audio.gd _process). */
  tick(delta: number): void {
    this.warnLeft -= delta;
    if (!this.ambientOn) return;
    this.stepMusic(delta);
    // Wind layer follows the wind in the game, slowly.
    const target = linearToDb(0.012 + 0.06 * this.windTarget);
    this.windDb = lerpf(this.windDb, target, Math.min(Math.max(delta * 0.5, 0.0), 1.0));
    this.windPitch = lerpf(this.windPitch, 0.85 + 0.3 * this.windTarget, Math.min(Math.max(delta * 0.3, 0.0), 1.0));
    this.out.wind(this.windDb, this.windPitch);
  }

  /** A piece: chords one after another with their melody notes, until its
   * time is up; then the last chord fades and the wind plays alone. */
  private stepMusic(delta: number): void {
    if (this.phase === "rest") {
      this.restLeft -= delta;
      if (this.restLeft <= 0.0) this.startPiece();
      return;
    }
    this.pieceLeft -= delta;
    this.chordLeft -= delta;
    this.chordTime += delta;
    while (this.notes.length > 0 && this.notes[0].at <= this.chordTime) {
      const n = this.notes.shift()!;
      const inst = PIECES[this.pieceIndex].instrument;
      this.out.note(inst, n.semis, NOTE_DB[inst] + n.db + (this.mood() === "night" ? NIGHT_NOTE_DB : 0.0));
    }
    if (this.chordLeft > 0.0) return;
    if (this.pieceLeft <= 0.0 && this.pieceChords > 0) {
      this.out.release(END_FADE_SECONDS);
      this.phase = "rest";
      this.restLeft = END_FADE_SECONDS + between(REST_SECONDS, this.random);
      this.notes = [];
      return;
    }
    this.nextChord();
  }

  /** Fades the old chord out and the next one in, on the other half of the
   * voices, and lays out the melody over it (none over a piece's first chord:
   * the chords come in first). */
  private nextChord(): void {
    const piece = PIECES[this.pieceIndex];
    this.chordIndex = nextChordIndex(piece, this.chordIndex, this.random);
    this.chordCount += 1;
    const seconds = between(piece.chordSeconds, this.random);
    this.chordLeft = seconds;
    this.chordTime = 0.0;
    this.notes = this.pieceChords === 0 ? [] : melody(piece, seconds, this.mood(), this.random);
    this.pieceChords += 1;
    // Higher voices softer, so the chord sits low and calm.
    const voices = voicing(piece.chords[this.chordIndex], this.random).map((semis, i) => ({ semis, db: PAD_DB - 1.5 * i, offset: this.random() * 1.5 }));
    this.out.chord(this.chordCount, voices);
  }
}
