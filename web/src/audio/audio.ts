// The page's sound: SoundDirector (decisions) + WebAudioOutput (WebAudio),
// unlocked by the first user gesture, following the sound setting live and
// quiet while the tab is hidden. main.ts calls frame() once per frame.
import type { Sim } from "../sim/sim";
import { SoundDirector } from "./director";
import { loadChoice } from "./variants";
import { WebAudioOutput } from "./web_audio";

/** localStorage, or null where the browser blocks it. */
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Events that count as a user gesture for the autoplay rules (pointerdown
 * is not one for touch in every browser, pointerup / touchend / click are). */
const GESTURES = ["pointerdown", "pointerup", "touchend", "keydown", "click"] as const;

export class GameAudio {
  // The sound picked on sounds.html, read live (the lab may be open in
  // another tab; a new pick is heard at the next effect).
  readonly output = new WebAudioOutput(() => loadChoice(storage()));
  readonly director = new SoundDirector(this.output);
  private readonly onGesture = (e: Event): void => this.gesture(e.type as (typeof GESTURES)[number]);
  private starting: ReturnType<typeof setTimeout> | null = null;
  private readonly onVisibility = (): void => this.visibility();

  /** soundOn reads the sound setting (game.settings.sound), live. */
  constructor(private readonly soundOn: () => boolean) {
    this.director.setEnabled(soundOn());
    // Bubble phase on window: a click on the sound switch has already
    // changed the setting when this runs, so switching sound on resumes the
    // context inside that same gesture (Safari requires that).
    for (const type of GESTURES) window.addEventListener(type, this.onGesture, { passive: true });
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  private gesture(type: (typeof GESTURES)[number]): void {
    this.director.setEnabled(this.soundOn());
    if (this.director.unlocked) return this.resumeIfPlaying();
    // The first press starts the browser's audio system, which blocks for
    // about 200 ms. Wait until the click is over and drawn, or it feels stuck.
    // pointerdown is skipped so the rest of this click is not held up. A
    // browser that wants resume() inside a gesture gets it on the next one.
    if (type === "pointerdown" || this.starting !== null) return;
    this.starting = setTimeout(() => {
      this.starting = null;
      this.director.unlock();
      this.resumeIfPlaying();
    }, 60);
  }

  private resumeIfPlaying(): void {
    if (this.director.playing() && document.visibilityState !== "hidden") this.output.resume();
  }

  private visibility(): void {
    if (document.visibilityState === "hidden") this.output.suspend();
    else if (this.director.playing()) this.output.resume();
  }

  /** Once per frame: effects from what changed in the sim, chords, wind. */
  frame(delta: number, sim: Sim | null): void {
    this.director.setEnabled(this.soundOn());
    this.director.observe(sim);
    this.director.tick(delta);
  }

  dispose(): void {
    if (this.starting !== null) clearTimeout(this.starting);
    for (const type of GESTURES) window.removeEventListener(type, this.onGesture);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.output.suspend();
  }
}
