// The sound lab (sounds.html): every sound in four variants side by side.
// Play-test: "I don't like the music and the sound effects, can we have
// variations and see which fits best?". Each button plays the variant the way
// the game plays it (same volume per row, music through the same low-pass and
// reverb); "Nehmen" stores the pick, and the game plays the picked ones
// (audio/variants.ts, read by GameAudio). Nothing is sent anywhere.
import "../fonts.css";
import "./lab.css";
import { SFX_DB } from "../audio/director";
import { make } from "../audio/synth";
import { DEFAULT_CHOICE, KEYS, ROWS, ROW_TITLES, type Row, type SoundChoice, VARIANT_NAMES, type VariantKey, choiceText, effectVariant, loadChoice, musicPreview, saveChoice } from "../audio/variants";
import { impulse } from "../audio/web_audio";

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

function render(root: HTMLElement): void {
  let choice: SoundChoice = loadChoice(storage());
  root.innerHTML = "";
  const h1 = document.createElement("h1");
  h1.textContent = "Klänge ausprobieren";
  const intro = document.createElement("p");
  intro.className = "intro";
  intro.textContent =
    "Jeder Klang in vier Varianten. „Standard“ hören alle, die nichts wählen. Hör sie dir an und tippe bei der besten auf „Nehmen“. Das Spiel spielt dann deine Auswahl, auch in einem schon offenen Spiel beim nächsten Klang (die Musik nach dem nächsten Ton an/aus).";
  root.append(h1, intro);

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
      note.textContent = "Die Musik spielt hier 20 Sekunden mit dem Wind darunter, wie im Spiel. D ist nur der Wind.";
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
