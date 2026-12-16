// The sound lab (sounds.html): every sound in four variants side by side.
// Play-test: "I don't like the music and the sound effects, can we have
// variations and see which fits best?". Each button plays the variant the way
// the game plays it (same volume per row, music through the same low-pass and
// reverb); "Nehmen" stores the pick, and the game plays the picked ones
// (audio/variants.ts, read by GameAudio). Nothing is sent anywhere.
import "../fonts.css";
import "./lab.css";
import { SFX_DB, SoundDirector } from "../audio/director";
import { INSTRUMENT_NAMES, MOODS, MOOD_NAMES, type Mood, PIECES } from "../audio/score";
import { make } from "../audio/synth";
import { DEFAULT_CHOICE, KEYS, ROWS, ROW_TITLES, type Row, type SoundChoice, VARIANT_NAMES, type VariantKey, choiceText, effectVariant, loadChoice, musicPreview, saveChoice } from "../audio/variants";
import { WebAudioOutput, impulse } from "../audio/web_audio";

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

let ctx: AudioContext | null = null;
let fxOut: AudioNode | null = null;
let ambientOut: AudioNode | null = null;
let playing: { src: AudioBufferSourceNode; button: HTMLButtonElement; wind: AudioBufferSourceNode | null } | null = null;

/** Made on the first click (browsers allow audio only after a gesture);
 * the same chain as the game: effects straight out, music through a 1800 Hz
 * low-pass, dry 0.8 and reverb 0.35 (web_audio.ts). */
function audio(): AudioContext {
  if (ctx !== null) return ctx;
  ctx = new AudioContext();
  fxOut = ctx.destination;
  const low = ctx.createBiquadFilter();
  low.type = "lowpass";
  low.frequency.value = 1800;
  low.Q.value = Math.SQRT1_2;
  const dry = ctx.createGain();
  dry.gain.value = 0.8;
  const wet = ctx.createGain();
  wet.gain.value = 0.35;
  const rev = ctx.createConvolver();
  rev.buffer = impulse(ctx, 2.4, 0.6);
  low.connect(dry).connect(ctx.destination);
  low.connect(rev).connect(wet).connect(ctx.destination);
  ambientOut = low;
  return ctx;
}

function stop(): void {
  if (playing === null) return;
  const p = playing;
  playing = null;
  p.button.classList.remove("on");
  p.button.textContent = "▶ Anhören";
  try {
    p.src.stop();
    p.wind?.stop();
  } catch {
    // already ended
  }
}

function bufferOf(c: AudioContext, samples: Float32Array, rate: number): AudioBuffer {
  const b = c.createBuffer(1, samples.length, rate);
  b.getChannelData(0).set(samples);
  return b;
}

function play(row: Row, key: VariantKey, button: HTMLButtonElement): void {
  const same = playing !== null && playing.button === button;
  stop();
  stopMusic();
  if (same) return; // a second click stops it
  const c = audio();
  if (c.state === "suspended") c.resume().catch(() => {});
  const src = c.createBufferSource();
  const gain = c.createGain();
  let wind: AudioBufferSourceNode | null = null;
  if (row === "music") {
    // Music plays with the game's wind under it, as in the game.
    const w = make("wind");
    wind = c.createBufferSource();
    wind.buffer = bufferOf(c, w.samples, w.rate);
    wind.loop = true;
    const wg = c.createGain();
    wg.gain.value = Math.pow(10, -26 / 20);
    wind.connect(wg).connect(ambientOut!);
    const m = musicPreview(key);
    src.buffer = m !== null ? bufferOf(c, m.samples, m.rate) : c.createBuffer(1, Math.trunc(c.sampleRate * 12), c.sampleRate);
    gain.gain.value = 1.0;
    src.connect(gain).connect(ambientOut!);
    wind.start();
  } else {
    const s = effectVariant(row, key);
    src.buffer = bufferOf(c, s.samples, s.rate);
    gain.gain.value = Math.pow(10, (SFX_DB[row] ?? -12) / 20) * 2.0; // a little louder than in the game, to hear the detail
    src.connect(gain).connect(fxOut!);
  }
  src.onended = () => {
    if (playing !== null && playing.src === src) stop();
  };
  button.classList.add("on");
  button.textContent = "■ Stopp";
  playing = { src, button, wind };
  src.start();
}

// --- The music as in the game, endless -------------------------------------
// The game's own SoundDirector and WebAudioOutput (its own AudioContext), so
// what plays here is exactly what plays in the game: pieces one after another,
// melody notes, rests with only the wind. Ticked by a timer, not by frames,
// so it goes on while the page is in the background.

const musicOut = new WebAudioOutput(() => loadChoice(storage()));
const musicDirector = new SoundDirector(musicOut);
musicDirector.setEnabled(false);
musicDirector.moodOverride = "day";
let musicTimer = 0;
/** The player's status refresh (render() runs again on "Alles auf Standard"). */
let playerTimer = 0;
let musicLast = 0;

function musicOn(): boolean {
  return musicDirector.playing();
}

function startMusic(): void {
  stop();
  musicDirector.setEnabled(true);
  musicDirector.unlock();
  musicOut.resume();
  musicLast = performance.now();
  window.clearInterval(musicTimer);
  musicTimer = window.setInterval(() => {
    const now = performance.now();
    // A background tab fires timers late: never jump more than a second.
    musicDirector.tick(Math.min((now - musicLast) / 1000, 1.0));
    musicLast = now;
  }, 50);
  musicDirector.tick(0.0);
}

function stopMusic(): void {
  window.clearInterval(musicTimer);
  musicDirector.setEnabled(false);
}

function clock(seconds: number): string {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function musicPlayer(): HTMLElement {
  const box = document.createElement("section");
  box.className = "row player";
  const h2 = document.createElement("h2");
  h2.textContent = "Musik wie im Spiel, endlos";
  const intro = document.createElement("p");
  intro.className = "note";
  intro.textContent =
    "Ein Stück spielt 2 bis 4 Minuten, klingt aus, dann 20 bis 60 Sekunden nur Wind, dann ein anderes Stück, passend zur Tageszeit. Die Melodie-Töne sind jedes Mal neu. Gespielt wird deine Musik-Auswahl unten (A oder B).";

  const controls = document.createElement("div");
  controls.className = "controls";
  const playBtn = document.createElement("button");
  playBtn.className = "big";
  const nextBtn = document.createElement("button");
  nextBtn.textContent = "⏭ Nächstes Stück";
  const moods = document.createElement("div");
  moods.className = "moods";
  const moodBtns = MOODS.map((m: Mood) => {
    const b = document.createElement("button");
    b.textContent = MOOD_NAMES[m];
    b.addEventListener("click", () => {
      musicDirector.moodOverride = m;
      if (musicOn()) musicDirector.skip();
      update();
    });
    moods.append(b);
    return b;
  });
  controls.append(playBtn, nextBtn, moods);

  const status = document.createElement("div");
  status.className = "status";

  const list = document.createElement("div");
  list.className = "pieces";
  const pieceBtns = PIECES.map((p, i) => {
    const b = document.createElement("button");
    const name = document.createElement("b");
    name.textContent = p.name;
    const sub = document.createElement("span");
    sub.textContent = `${INSTRUMENT_NAMES[p.instrument]} · ${p.moods.map((m) => MOOD_NAMES[m]).join(", ")}`;
    b.append(name, sub);
    b.addEventListener("click", () => {
      if (!musicOn()) startMusic();
      musicDirector.skip(i);
      update();
    });
    list.append(b);
    return b;
  });

  const update = (): void => {
    const m = musicDirector.music();
    const on = m.phase !== "off";
    playBtn.textContent = on ? "■ Stopp" : "▶ Musik abspielen";
    playBtn.classList.toggle("on", on);
    nextBtn.disabled = !on;
    moodBtns.forEach((b, i) => b.classList.toggle("on", MOODS[i] === m.mood));
    pieceBtns.forEach((b, i) => b.classList.toggle("on", on && m.phase === "piece" && m.piece === i));
    const kind = loadChoice(storage()).music;
    const warn = kind === "C" || kind === "D" ? " (Deine Musik-Auswahl ist C oder D: dann spielen keine Stücke. Wähle unten A oder B.)" : "";
    if (!on) status.textContent = `Aus.${warn}`;
    else if (m.phase === "rest") status.textContent = `Pause, nur Wind · nächstes Stück in ${clock(m.left)}${warn}`;
    else status.textContent = `Spielt: ${PIECES[m.piece].name} · Akkord ${m.chords} · klingt aus in ${clock(m.left)}${warn}`;
  };
  playBtn.addEventListener("click", () => {
    if (musicOn()) stopMusic();
    else startMusic();
    update();
  });
  nextBtn.addEventListener("click", () => {
    musicDirector.skip();
    update();
  });
  window.clearInterval(playerTimer);
  playerTimer = window.setInterval(update, 250);
  update();

  box.append(h2, intro, controls, status, list);
  return box;
}

function render(root: HTMLElement): void {
  let choice: SoundChoice = loadChoice(storage());
  root.innerHTML = "";
  const h1 = document.createElement("h1");
  h1.textContent = "Klänge ausprobieren";
  const intro = document.createElement("p");
  intro.className = "intro";
  intro.textContent =
    "Jeder Klang in vier Varianten. „Standard“ hören alle, die nichts wählen. Hör sie dir an und tippe bei der besten auf „Nehmen“. Das Spiel spielt dann deine Auswahl, auch in einem schon offenen Spiel beim nächsten Klang (die Musik nach dem nächsten Ton an/aus).";
  root.append(h1, intro, musicPlayer());

  const summary = document.createElement("span");
  summary.className = "summary";
  const refresh = (): void => {
    summary.textContent = `Deine Auswahl: ${choiceText(choice)}`;
  };

  for (const row of ROWS) {
    const box = document.createElement("section");
    box.className = "row";
    const h2 = document.createElement("h2");
    h2.textContent = ROW_TITLES[row];
    const grid = document.createElement("div");
    grid.className = "variants";
    const cards: HTMLElement[] = [];
    for (const key of KEYS) {
      const v = document.createElement("div");
      v.className = choice[row] === key ? "v picked" : "v";
      const name = document.createElement("div");
      name.className = "name";
      const b = document.createElement("b");
      b.textContent = key;
      name.append(b, ` ${VARIANT_NAMES[row][key]}`);
      if (DEFAULT_CHOICE[row] === key) {
        const tag = document.createElement("span");
        tag.className = "std";
        tag.textContent = "Standard";
        name.append(" ", tag);
      }
      const playBtn = document.createElement("button");
      playBtn.className = "play";
      playBtn.textContent = "▶ Anhören";
      playBtn.addEventListener("click", () => play(row, key, playBtn));
      const pick = document.createElement("button");
      pick.className = "pick";
      pick.textContent = choice[row] === key ? "✓ Genommen" : "Nehmen";
      pick.addEventListener("click", () => {
        choice = { ...choice, [row]: key };
        saveChoice(storage(), choice);
        cards.forEach((card, i) => {
          const on = KEYS[i] === key;
          card.className = on ? "v picked" : "v";
          card.querySelector<HTMLButtonElement>("button.pick")!.textContent = on ? "✓ Genommen" : "Nehmen";
        });
        refresh();
      });
      v.append(name, playBtn, pick);
      cards.push(v);
      grid.append(v);
    }
    box.append(h2, grid);
    if (row === "music") {
      const note = document.createElement("p");
      note.className = "note";
      note.textContent = "Hier nur 20 Sekunden vom ersten Stück, mit dem Wind darunter. Alle Stücke hörst du oben im Player. D ist nur der Wind.";
      box.append(note);
    }
    root.append(box);
  }

  const bar = document.createElement("div");
  bar.className = "bar";
  const inner = document.createElement("div");
  inner.className = "inner";
  const copy = document.createElement("button");
  copy.textContent = "Kopieren";
  copy.addEventListener("click", () => {
    navigator.clipboard?.writeText(choiceText(choice)).then(
      () => (copy.textContent = "Kopiert"),
      () => (copy.textContent = "Geht nicht"),
    );
  });
  const reset = document.createElement("button");
  reset.textContent = "Alles auf Standard";
  reset.addEventListener("click", () => {
    stop();
    saveChoice(storage(), { ...DEFAULT_CHOICE });
    render(root);
  });
  const go = document.createElement("a");
  go.className = "go";
  go.href = "./";
  go.textContent = "Im Spiel ausprobieren ›";
  inner.append(summary, copy, reset, go);
  bar.append(inner);
  root.append(bar);
  refresh();
}

render(document.getElementById("lab")!);
