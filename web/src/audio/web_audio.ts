// The SoundDirector's output in the browser: WebAudio nodes in place of
// Godot's players and buses (scripts/audio.gd _ready):
//   effects -> master                      (Godot bus "Sfx", 4 players)
//   pads, wind -> low-pass 1800 Hz -> dry 0.8 + reverb 0.35 -> master
//                                          (Godot bus "Ambient": LowPassFilter, Reverb)
// The AudioContext is made on the first user gesture (browsers refuse audio
// before one) and suspended while the sound is off or the tab is hidden, so
// a muted game does no audio work at all.
import { type EffectName, SILENT_DB, type SoundOutput } from "./director";
import type { Instrument } from "./score";
import { type Sound, type SoundName, make } from "./synth";
import { DEFAULT_CHOICE, type Music, type SoundChoice, effectVariant, melodyNote, musicVariant } from "./variants";

/** Godot has four effect players; a fifth effect stops the oldest. */
const MAX_EFFECTS = 4;
/** Eight pad players: two halves of four voices, crossfading. */
const PAD_VOICES = 8;
/** Melody notes at once; a new one stops the oldest (they are sparse). */
const MAX_NOTES = 8;

function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

interface Voice {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

export class WebAudioOutput implements SoundOutput {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambientIn: AudioNode | null = null;
  private buffers = new Map<SoundName, AudioBuffer>();
  private effects: AudioBufferSourceNode[] = [];
  private pads: (Voice | null)[] = new Array<Voice | null>(PAD_VOICES).fill(null);
  private windVoice: Voice | null = null;
  private loopVoice: Voice | null = null;
  private notes: AudioBufferSourceNode[] = [];
  private noteBuffers = new Map<Instrument, AudioBuffer>();
  private lastWind = [NaN, NaN];
  /** Variant buffers, by "name:variant" (the pick can change between plays). */
  private variantBuffers = new Map<string, AudioBuffer>();
  private music: { key: string; m: Music; pad: AudioBuffer | null; loop: AudioBuffer | null } | null = null;

  /** `choice` reads the picked sound variants (sounds.html), live. */
  constructor(private readonly choice: () => SoundChoice = () => DEFAULT_CHOICE) {}

  /** The AudioContext, made on demand (must first be called in a user gesture). */
  context(): AudioContext | null {
    if (this.ctx !== null) return this.ctx;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctor === undefined) return null;
    const ctx = new Ctor();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.connect(ctx.destination);
    this.master = master;

    // Ambient bus: Godot's AudioEffectLowPassFilter (cutoff 1800 Hz) and
    // AudioEffectReverb (room 0.75, damping 0.6, wet 0.35, dry 0.8).
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 1800;
    low.Q.value = Math.SQRT1_2;
    const dry = ctx.createGain();
    dry.gain.value = 0.8;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    const reverb = ctx.createConvolver();
    reverb.buffer = impulse(ctx, 2.4, 0.6);
    low.connect(dry).connect(master);
    low.connect(reverb).connect(wet).connect(master);
    this.ambientIn = low;
    return ctx;
  }

  /** Resumes the context (in a gesture, or after the tab came back). */
  resume(): void {
    const ctx = this.context();
    if (ctx !== null && ctx.state === "suspended") ctx.resume().catch(() => {});
  }

  /** No audio work while muted or hidden. */
  suspend(): void {
    if (this.ctx !== null && this.ctx.state === "running") this.ctx.suspend().catch(() => {});
  }

  private buffer(name: SoundName): AudioBuffer | null {
    const ctx = this.ctx;
    if (ctx === null) return null;
    let b = this.buffers.get(name);
    if (b === undefined) {
      const s: Sound = make(name);
      b = ctx.createBuffer(1, s.samples.length, s.rate);
      b.getChannelData(0).set(s.samples);
      this.buffers.set(name, b);
    }
    return b;
  }

  private toBuffer(s: Sound): AudioBuffer {
    const b = this.ctx!.createBuffer(1, s.samples.length, s.rate);
    b.getChannelData(0).set(s.samples);
    return b;
  }

  /** The effect in the picked variant (A: the sound as it was). */
  private effectBuffer(name: EffectName): AudioBuffer | null {
    if (this.ctx === null) return null;
    const key = this.choice()[name];
    if (key === "A") return this.buffer(name);
    const id = `${name}:${key}`;
    let b = this.variantBuffers.get(id);
    if (b === undefined) {
      b = this.toBuffer(effectVariant(name, key));
      this.variantBuffers.set(id, b);
    }
    return b;
  }

  /** The picked music, built once per pick. */
  private currentMusic(): { m: Music; pad: AudioBuffer | null; loop: AudioBuffer | null } | null {
    if (this.ctx === null) return null;
    const key = this.choice().music;
    if (this.music === null || this.music.key !== key) {
      const m = musicVariant(key);
      this.music = {
        key,
        m,
        pad: m.kind === "chords" ? (key === "A" ? this.buffer("pad") : this.toBuffer(m.pad)) : null,
        loop: m.kind === "loop" ? this.toBuffer(m.sound) : null,
      };
    }
    return this.music;
  }

  effect(name: EffectName, db: number, pitch: number): void {
    const ctx = this.ctx;
    const buf = this.effectBuffer(name);
    if (ctx === null || buf === null || this.master === null) return;
    if (this.effects.length >= MAX_EFFECTS) this.effects.shift()!.stop();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = pitch;
    const gain = ctx.createGain();
    gain.gain.value = dbToGain(db);
    src.connect(gain).connect(this.master);
    src.onended = () => {
      const i = this.effects.indexOf(src);
      if (i >= 0) this.effects.splice(i, 1);
      gain.disconnect();
    };
    this.effects.push(src);
    src.start();
  }

  ambient(on: boolean): void {
    if (on) {
      this.resume();
      const ctx = this.ctx;
      const buf = this.buffer("wind");
      if (ctx === null || buf === null || this.ambientIn === null) return;
      this.windVoice?.src.stop();
      this.windVoice = this.voice(buf, 0, SILENT_DB, 1.0);
      this.lastWind = [NaN, NaN];
      // Music C is one long loop instead of the director's chords.
      this.loopVoice?.src.stop();
      this.loopVoice = null;
      const music = this.currentMusic();
      if (music !== null && music.m.kind === "loop" && music.loop !== null) {
        this.loopVoice = this.voice(music.loop, 0, -60.0, 1.0);
        this.loopVoice.gain.gain.exponentialRampToValueAtTime(dbToGain(music.m.db), ctx.currentTime + 4.0);
      }
    } else {
      this.loopVoice?.src.stop();
      this.loopVoice = null;
      for (const n of this.notes) n.stop();
      this.notes = [];
      for (let i = 0; i < PAD_VOICES; i++) {
        this.pads[i]?.src.stop();
        this.pads[i] = null;
      }
      this.windVoice?.src.stop();
      this.windVoice = null;
      this.suspend();
    }
  }

  chord(index: number, voices: readonly { semis: number; db: number; offset: number }[]): void {
    const ctx = this.ctx;
    const music = this.currentMusic();
    // Music C (loop) and D (none) have no chords; the director still counts them.
    if (ctx === null || music === null || music.m.kind !== "chords" || music.pad === null) return;
    const buf = music.pad;
    const dbOffset = music.m.dbOffset;
    const now = ctx.currentTime;
    const half = (index % 2) * 4;
    for (let i = 0; i < PAD_VOICES; i++) {
      const old = this.pads[i];
      if (i >= half && i < half + 4) {
        old?.src.stop();
        const v = voices[i - half];
        // Godot tweens volume_db linearly: an exponential gain ramp is the same.
        const voice = this.voice(buf, v.offset, -60.0, Math.pow(2.0, v.semis / 12.0));
        voice.gain.gain.exponentialRampToValueAtTime(dbToGain(v.db + dbOffset), now + 4.0);
        this.pads[i] = voice;
      } else if (old !== null) {
        old.gain.gain.cancelScheduledValues(now);
        old.gain.gain.setValueAtTime(Math.max(old.gain.gain.value, 1e-4), now);
        old.gain.gain.exponentialRampToValueAtTime(dbToGain(-60.0), now + 4.0);
        old.src.stop(now + 4.0);
        this.pads[i] = null;
      }
    }
  }

  note(instrument: Instrument, semis: number, db: number): void {
    const ctx = this.ctx;
    const music = this.currentMusic();
    // Notes belong to the chord music (A, B); C has its own loop, D is only wind.
    if (ctx === null || music === null || music.m.kind !== "chords" || this.ambientIn === null) return;
    let buf = this.noteBuffers.get(instrument);
    if (buf === undefined) {
      buf = this.toBuffer(melodyNote(instrument));
      this.noteBuffers.set(instrument, buf);
    }
    if (this.notes.length >= MAX_NOTES) this.notes.shift()!.stop();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = Math.pow(2.0, semis / 12.0);
    const gain = ctx.createGain();
    gain.gain.value = dbToGain(db + music.m.dbOffset);
    src.connect(gain).connect(this.ambientIn);
    src.onended = () => {
      const i = this.notes.indexOf(src);
      if (i >= 0) this.notes.splice(i, 1);
      gain.disconnect();
    };
    this.notes.push(src);
    src.start();
  }

  release(seconds: number): void {
    const ctx = this.ctx;
    if (ctx === null) return;
    const now = ctx.currentTime;
    for (let i = 0; i < PAD_VOICES; i++) {
      const old = this.pads[i];
      if (old === null) continue;
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setValueAtTime(Math.max(old.gain.gain.value, 1e-4), now);
      old.gain.gain.exponentialRampToValueAtTime(dbToGain(-60.0), now + seconds);
      old.src.stop(now + seconds);
      this.pads[i] = null;
    }
  }

  wind(db: number, pitch: number): void {
    const w = this.windVoice;
    if (w === null || this.ctx === null) return;
    // The director eases every frame; only pass on audible steps.
    if (Math.abs(db - this.lastWind[0]) < 0.05 && Math.abs(pitch - this.lastWind[1]) < 0.001) return;
    this.lastWind = [db, pitch];
    const now = this.ctx.currentTime;
    w.gain.gain.setTargetAtTime(dbToGain(db), now, 0.05);
    w.src.playbackRate.setTargetAtTime(pitch, now, 0.05);
  }

  /** A looping voice into the ambient bus, started at once. */
  private voice(buf: AudioBuffer, offset: number, db: number, rate: number): Voice {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(dbToGain(db), ctx.currentTime);
    src.connect(gain).connect(this.ambientIn!);
    src.onended = () => gain.disconnect();
    src.start(ctx.currentTime, offset % buf.duration);
    return { src, gain };
  }
}

/** Stereo reverb tail: decaying noise, darker as it fades (damping). */
export function impulse(ctx: BaseAudioContext, seconds: number, damping: number): AudioBuffer {
  const n = Math.max(1, Math.round(seconds * ctx.sampleRate));
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let lp = 0.0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      // The low-pass closes over the tail: high frequencies die first.
      const k = 1.0 - damping * 0.9 * t;
      lp += ((Math.random() * 2 - 1) - lp) * k;
      d[i] = lp * Math.pow(1.0 - t, 2.5) * 0.5;
    }
  }
  return b;
}
