// What to play when (scripts/audio.gd without the players): the effects
// follow the sim by looking at it once per frame (observe), the ambient pad
// steps through its chords, the wind layer follows the game wind. The sound
// itself goes to a SoundOutput (WebAudio in the page, a fake in the tests).
// Nothing plays before the first click or key press (unlock): browsers only
// allow audio after a user gesture.
import * as Config from "../sim/config";
import { lerpf } from "../sim/gdmath";
import type { Sim } from "../sim/sim";
import type { SoundName } from "./synth";

/** Semitones above A2 (110 Hz), four voices each, 10 s per chord:
 * Fmaj7 - C(add9) - Am7 - G6. */
export const CHORDS: readonly (readonly number[])[] = [
  [-4, 3, 7, 12],
  [3, 10, 17, 19],
  [0, 7, 10, 15],
  [-2, 5, 12, 14],
];
export const CHORD_SECONDS = 10.0;
export const FADE_SECONDS = 4.0;
export const PAD_DB = -30.0;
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

  private ambientOn = false;
  private chordIndex = -1;
  private chordLeft = 0.0;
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

  /** The chord now sounding (-1 before the first), for the tests. */
  chord(): number {
    return this.chordIndex;
  }

  private updateAmbient(): void {
    const want = this.enabled && this.unlocked;
    if (want === this.ambientOn) return;
    this.ambientOn = want;
    this.out.ambient(want);
    if (want) {
      this.chordIndex = -1;
      this.chordLeft = 0.0;
    }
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
    this.chordLeft -= delta;
    if (this.chordLeft <= 0.0) {
      this.chordLeft = CHORD_SECONDS;
      this.nextChord();
    }
    // Wind layer follows the wind in the game, slowly.
    const target = linearToDb(0.012 + 0.06 * this.windTarget);
    this.windDb = lerpf(this.windDb, target, Math.min(Math.max(delta * 0.5, 0.0), 1.0));
    this.windPitch = lerpf(this.windPitch, 0.85 + 0.3 * this.windTarget, Math.min(Math.max(delta * 0.3, 0.0), 1.0));
    this.out.wind(this.windDb, this.windPitch);
  }

  /** Fades the old chord out and the next one in, on the other half of the voices. */
  private nextChord(): void {
    this.chordIndex = (this.chordIndex + 1) % CHORDS.length;
    // Higher voices softer, so the chord sits low and calm.
    const voices = CHORDS[this.chordIndex].map((semis, i) => ({ semis, db: PAD_DB - 1.5 * i, offset: this.random() * 1.5 }));
    this.out.chord(this.chordIndex, voices);
  }
}
