// The blessing's sound, about 14 s: throat singing and oud (recordings, all
// CC0 from freesound.org: kargyraa 732443 by Hjaarlmarch, cave 816640 by
// ItsThatRoboGuy, oud 172682-172684 by hammondman) with a melody of our own;
// drum, thunder, chord and reverb are generated.
import { BOOM, SPEED } from "../game/blessing";

const FILES = {
  karg: new URL("./karg.m4a", import.meta.url).href,
  cave: new URL("./cave.m4a", import.meta.url).href,
  g2: new URL("./oud_g2.m4a", import.meta.url).href,
  a2: new URL("./oud_a2.m4a", import.meta.url).href,
  c3: new URL("./oud_c3.m4a", import.meta.url).href,
};
type Name = keyof typeof FILES;
export type Samples = Record<Name, AudioBuffer>;

export async function loadSamples(): Promise<Samples> {
  const decoder = new OfflineAudioContext(1, 44100, 44100);
  const all = await Promise.all(
    (Object.keys(FILES) as Name[]).map(async (k) => {
      const r = await fetch(FILES[k]);
      if (!r.ok) throw new Error(`${k}: ${r.status}`);
      return [k, await decoder.decodeAudioData(await r.arrayBuffer())] as const;
    }),
  );
  return Object.fromEntries(all) as Samples;
}

/** Schedules the whole piece on a context (a live one, or an offline one to measure). */
export function schedule(A: BaseAudioContext, S: Samples): void {
  const t0 = A.currentTime + 0.05;
  const gain = (v: number): GainNode => {
    const g = A.createGain();
    g.gain.value = v;
    return g;
  };
  const end = gain(0.6);
  end.connect(A.destination);
  const limit = A.createDynamicsCompressor();
  limit.connect(end);
  const mix = gain(0.85);
  mix.connect(limit);

  const noise = A.createBuffer(1, A.sampleRate * 4, A.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const ir = A.createBuffer(2, Math.floor(A.sampleRate * 3.5), A.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  }
  const room = A.createConvolver();
  room.buffer = ir;
  const wet = gain(0.5);
  room.connect(wet);
  wet.connect(mix);
  const bus = gain(1);
  bus.connect(mix);
  bus.connect(room);

  const sample = (k: Name, at: number, off: number, len: number, vol: number, rate: number, pan: number, fadeIn: number, fadeOut: number): void => {
    const s = A.createBufferSource();
    const g = A.createGain();
    const w = A.createStereoPanner();
    s.buffer = S[k];
    s.playbackRate.value = rate;
    g.gain.setValueAtTime(0, t0 + at);
    g.gain.linearRampToValueAtTime(vol, t0 + at + fadeIn);
    g.gain.setValueAtTime(vol, t0 + at + len - fadeOut);
    g.gain.linearRampToValueAtTime(0, t0 + at + len);
    w.pan.value = pan;
    s.connect(g).connect(w).connect(bus);
    s.start(t0 + at, off);
    s.stop(t0 + at + len);
  };

  // One voice, from the explosion on two (a fifth higher).
  sample("karg", 0, 0.05, 9, 1.15, 1, 0, 0.5, 2);
  sample("karg", 7.3, 0.45, 7, 1.1, 1, -0.1, 0.6, 3);
  sample("cave", 7.6, 0.1, 6.4, 1.3, 1.062, 0.25, 0.8, 2.5);

  // Oud: the string with the nearest pitch, tuned to the voice (69.4 Hz).
  const ROOT = 69.4;
  const SCALE = [1, 16 / 15, 6 / 5, 4 / 3, 3 / 2, 8 / 5, 9 / 5, 2, 32 / 15];
  const BEAT = 0.23;
  const pluck = (at: number, hz: number, vol: number, pan: number): void => {
    const [k, own]: [Name, number] = hz < 104 ? ["g2", 97.8] : hz < 121 ? ["a2", 110.1] : ["c3", 131];
    const rate = hz / own;
    sample(k, at, 0.02, Math.min(1.45, (S[k].duration - 0.05) / rate), vol, rate, pan, 0.004, 0.5);
  };
  const FIRST = [[2, 4], [6, 5], [8, 4], [12, 3], [14, 1], [16, 0], [20, 4], [22, 7], [24, 6], [26, 4], [27, 5]];
  const SECOND = [[0, 7], [3, 8], [4, 7], [8, 5], [10, 4], [12, 3], [16, 1], [18, 0], [22, 1], [24, 0]];
  for (const [b, n] of FIRST) pluck(0.3 + b * BEAT, ROOT * 2 * SCALE[n], 0.34, 0.2);
  for (const [b, n] of SECOND) pluck(7.5 + b * BEAT, ROOT * 2 * SCALE[n], 0.36, 0.2);
  for (const s of [0.3, 7.5]) {
    for (let b = 0; b < 25; b += 8) {
      pluck(s + b * BEAT, ROOT, 0.4, -0.2);
      pluck(s + (b + 3) * BEAT, ROOT * 1.5, 0.2, -0.2);
    }
  }

  const drum = (at: number, vol: number): void => {
    const o = A.createOscillator();
    const g = A.createGain();
    o.frequency.setValueAtTime(120, t0 + at);
    o.frequency.exponentialRampToValueAtTime(48, t0 + at + 0.18);
    g.gain.setValueAtTime(vol, t0 + at);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + at + 0.6);
    o.connect(g).connect(bus);
    o.start(t0 + at);
    o.stop(t0 + at + 0.7);
  };
  for (const [s, from, to] of [[0.3, 8, 28], [7.5, 0, 25]]) {
    for (let b = from; b < to; b += 4) {
      drum(s + b * BEAT, 0.55);
      drum(s + (b + 3) * BEAT, 0.28);
    }
  }

  const thunder = (at: number, vol: number, len: number, hz: number): void => {
    const s = A.createBufferSource();
    const f = A.createBiquadFilter();
    const g = A.createGain();
    s.buffer = noise;
    f.type = "lowpass";
    f.frequency.setValueAtTime(hz, t0 + at);
    f.frequency.exponentialRampToValueAtTime(90, t0 + at + len);
    g.gain.setValueAtTime(vol, t0 + at);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + at + len);
    s.connect(f).connect(g).connect(bus);
    s.start(t0 + at, Math.random() * 0.4);
    s.stop(t0 + at + len);
  };
  const boom = BOOM / SPEED;
  for (let i = 0; i < 16; i++) thunder((6 + i * 0.24) / SPEED, 0.22, 0.4, 5200);
  thunder(boom - 0.03, 1, 3.2, 3000);
  drum(boom, 1.1);
  [349.2, 440, 523.3, 698.5].forEach((hz, i) => {
    const o = A.createOscillator();
    const g = A.createGain();
    o.type = "triangle";
    o.frequency.value = hz;
    g.gain.setValueAtTime(0, t0 + boom + 0.1);
    g.gain.linearRampToValueAtTime(0.07, t0 + boom + 0.8 + i * 0.15);
    g.gain.linearRampToValueAtTime(0, t0 + 17 / SPEED);
    o.connect(g).connect(bus);
    o.start(t0 + boom);
    o.stop(t0 + 17.1 / SPEED);
  });
}
