// The picture of the blessing (game/blessing.ts): a layer over the whole page
// that covers the game while it plays. Driven by game.blessing.t alone, so
// picture, sound and the moment the storage fills stay together. The figure
// is drawn after the Venus of Willendorf (about 29,500 years old).
import { BOOM, LENGTH } from "../game/blessing";
import type { Game } from "../game/game";
import { L } from "../i18n";
import type { Camera } from "../map/camera";
import { Kind } from "../sim/config";
import figure from "./figure.svg?raw";
import "./show.css";
import { loadSamples, schedule } from "./sound";

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const ease = (a: number, b: number, x: number): number => {
  const u = clamp((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
const rnd = (s: number): number => {
  const x = Math.sin(s * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};
/** The bolts strike from here, spread over BOLTS_FOR seconds up to the explosion. */
const BOLTS_AT = 6;
const BOLTS_FOR = 3.8;
const MAX_BOLTS = 16;

type P = [number, number];

/** Loads the sound and builds the layer; the result is called every frame. */
export async function createShow(game: Game, camera: Camera, mapRect: () => DOMRect | null): Promise<(now: number) => void> {
  const samples = await loadSamples();
  const root = document.createElement("div");
  root.className = "schabi";
  root.hidden = true;
  root.innerHTML = `<div class="sb-dim"></div><canvas></canvas><div class="sb-fig">${figure}</div><canvas></canvas><div class="sb-text" role="status"><b></b><span></span></div><button class="btn"></button>`;
  document.body.append(root);
  const el = <T extends Element>(q: string): T => root.querySelector<T>(q)!;
  const dim = el<HTMLElement>(".sb-dim");
  const fig = el<HTMLElement>(".sb-fig");
  const text = el<HTMLElement>(".sb-text");
  const title = el<HTMLElement>("b");
  const line = el<HTMLElement>("span");
  const skip = el<HTMLButtonElement>("button");
  const [back, front] = [...root.querySelectorAll("canvas")];
  const bg = back.getContext("2d")!;
  const fg = front.getContext("2d")!;
  skip.addEventListener("click", () => game.skipBlessing());
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  let current: Game["blessing"] = null;
  let ctx: AudioContext | null = null;
  let targets: P[] = [];
  // The layer is drawn in its own units: 800 high (k CSS px each), w wide.
  let k = 1;
  let w = 1280;
  let h = 800;

  const stopSound = (): void => {
    ctx?.close().catch(() => {});
    ctx = null;
  };

  const start = (): void => {
    current = game.blessing;
    title.textContent = L("Schabis Segen", "Schabi's Blessing");
    const before = Math.round((current?.before ?? 0) * 100);
    line.textContent = L(`Alle Speicher sind voll: ${before} % → 100 %`, `All storage is full: ${before} % → 100 %`);
    skip.textContent = L("Überspringen", "Skip");
    root.hidden = false;
    stopSound();
    if (game.settings.sound) {
      ctx = new AudioContext();
      schedule(ctx, samples);
    }
  };

  /** Storage first (that is what it is about), then homes and industry. */
  const findTargets = (): P[] => {
    const r = mapRect();
    const sim = game.sim;
    if (r === null || sim === null) return [];
    const nodes = [...sim.nodes.values()].filter((n) => n.kind === Kind.BATTERY || n.demand > 0);
    nodes.sort((a, b) => Number(b.kind === Kind.BATTERY) - Number(a.kind === Kind.BATTERY));
    return nodes.slice(0, MAX_BOLTS).map((n) => {
      const [x, y] = camera.toScreen(n.pos.x, n.pos.y);
      return [(x + r.left) / k, (y + r.top) / k];
    });
  };

  const bolt = (from: P, to: P, seed: number, a: number): void => {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const len = Math.hypot(dx, dy) || 1;
    const pts: P[] = [from];
    for (let i = 1; i < 12; i++) {
      const u = i / 12;
      const o = (rnd(seed + i * 3.3) - 0.5) * len * 0.2 * Math.sin(u * Math.PI);
      pts.push([from[0] + dx * u - (dy / len) * o, from[1] + dy * u + (dx / len) * o]);
    }
    pts.push(to);
    fg.lineJoin = "round";
    for (const [width, color, alpha] of [[14, "#ffb52e", 0.22], [6, "#ffe08a", 0.6], [2.4, "#ffffff", 1]] as const) {
      fg.globalAlpha = a * alpha;
      fg.strokeStyle = color;
      fg.lineWidth = width;
      fg.beginPath();
      for (const p of pts) fg.lineTo(p[0], p[1]);
      fg.stroke();
    }
    fg.globalAlpha = 1;
  };

  const glow = (c: CanvasRenderingContext2D, x: number, y: number, r: number, stops: readonly [number, string][]): void => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    for (const [at, color] of stops) g.addColorStop(at, color);
    c.fillStyle = g;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
  };

  const draw = (t: number): void => {
    const cssW = window.innerWidth;
    const cssH = window.innerHeight;
    // At least 620 units wide, so figure and text fit a phone held upright.
    k = Math.min(cssH / 800, cssW / 620);
    w = cssW / k;
    h = cssH / k;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const c of [back, front]) {
      const pw = Math.round(cssW * dpr);
      const ph = Math.round(cssH * dpr);
      if (c.width !== pw || c.height !== ph) {
        c.width = pw;
        c.height = ph;
      }
    }
    for (const c of [bg, fg]) {
      c.setTransform(k * dpr, 0, 0, k * dpr, 0, 0);
      c.clearRect(0, 0, w, h);
    }
    targets = findTargets();

    const cx = w / 2;
    const cy = h / 2 - 70;
    const come = ease(0, 5, t);
    const go = ease(16, 20, t);
    const x = cx + Math.sin(t * 0.9) * 16 * (1 - go) - (1 - come) * 150;
    const y = -330 + (cy + 330) * come - go * (cy + 430) + Math.sin(t * 1.7) * 9;
    const turn = Math.sin(t * 0.8) * 4 * (1 - 0.5 * come) - (1 - come) * 9;
    const size = 0.8 + 0.2 * come + 0.1 * ease(8, 10, t) - 0.1 * ease(10.5, 13, t);
    const aura = ease(3.5, 9.6, t) * (1 - 0.55 * ease(11, 14, t)) * (1 - ease(18.5, 20, t));

    dim.style.opacity = String(ease(0, 3, t) * (1 - ease(BOOM, BOOM + 1.4, t)));
    fig.style.opacity = String(ease(0, 0.8, t) * (1 - ease(19.2, 20.2, t)));
    fig.style.transform = `translate(${x * k}px,${y * k}px) rotate(${turn}deg) scale(${k * size}) translate(-50%,-50%)`;
    fig.style.filter = `drop-shadow(0 0 ${8 + aura * 34}px rgba(255,200,80,${0.35 + aura * 0.6})) brightness(${1 + aura * 0.28})`;

    glow(bg, x, y, 380, [[0, `rgba(255,225,140,${0.75 * aura})`], [0.45, `rgba(255,180,60,${0.28 * aura})`], [0.95, "rgba(255,170,50,0)"]]);
    bg.save();
    bg.translate(x, y);
    bg.rotate(t * 0.14);
    for (let i = 0; i < 18; i++) {
      const len = 300 + 50 * Math.sin(t * 2 + i * 1.7);
      const g = bg.createLinearGradient(0, 60, 0, len);
      g.addColorStop(0, `rgba(255,235,170,${0.42 * aura})`);
      g.addColorStop(1, "rgba(255,220,120,0)");
      bg.rotate(Math.PI / 9);
      bg.fillStyle = g;
      bg.beginPath();
      bg.moveTo(-5, 60);
      bg.lineTo(5, 60);
      bg.lineTo(24, len);
      bg.lineTo(-24, len);
      bg.fill();
    }
    bg.restore();

    for (let i = 0; i < 46; i++) {
      const u = (t * 0.16 + rnd(i)) % 1;
      const a = rnd(i + 50) * 6.283 + t * 0.3;
      const r = 300 * (1 - u) + 60;
      fg.globalAlpha = aura * Math.sin(u * Math.PI) * 0.9;
      fg.fillStyle = "#ffe7a0";
      fg.beginPath();
      fg.arc(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.8, 1.5 + rnd(i + 9) * 2.6, 0, 7);
      fg.fill();
    }
    fg.globalAlpha = 1;

    targets.forEach((q, i) => {
      const d = t - (BOLTS_AT + (i * BOLTS_FOR) / targets.length);
      if (d > 0 && d < 0.55) bolt([x + (q[0] < x ? -70 : 70), y + 40], q, i * 17 + (calm.matches ? 0 : Math.floor(d / 0.14)), (calm.matches ? 0.5 : 1) * (1 - d / 0.55));
      const on = ease(0, 0.3, d) * (1 - ease(13, 15, t));
      if (on > 0) glow(bg, q[0], q[1], 34, [[0, `rgba(255,240,170,${0.85 * on})`], [1, "rgba(255,200,80,0)"]]);
    });

    const e = t - BOOM;
    if (e > -0.25 && e < 3) {
      const a = (calm.matches ? 0.35 : 1) * ease(-0.25, 0.05, e) * (1 - ease(0.15, 1.9, e));
      const far = Math.hypot(w, h);
      glow(fg, x, y, far, [[0, `rgba(255,255,245,${a})`], [clamp(0.3 + e * 0.5, 0.1, 0.9), `rgba(255,226,140,${a * 0.85})`], [1, "rgba(255,190,70,0)"]]);
      for (let i = 0; i < 3; i++) {
        const r = (e - i * 0.22) * 520;
        if (r <= 0) continue;
        fg.globalAlpha = clamp(1 - r / 1000) * 0.8;
        fg.strokeStyle = "#fff2c0";
        fg.lineWidth = 12 - i * 3;
        fg.beginPath();
        fg.arc(x, y, r, 0, 7);
        fg.stroke();
      }
      fg.globalAlpha = 1;
    }

    text.style.top = `${(h / 2 + 130) * k}px`;
    text.style.fontSize = `${k * Math.min(1, w / 760)}px`;
    text.style.opacity = String(ease(10.7, 11.3, t) * (1 - ease(16, 17, t)));
    text.style.transform = `scale(${0.6 + 0.4 * ease(10.6, 11.4, t) + 0.02 * Math.sin(t * 2.5)})`;
  };

  return () => {
    const b = game.blessing;
    if (b !== current) {
      if (b === null) {
        current = null;
        root.hidden = true;
        stopSound();
        return;
      }
      start();
    }
    if (b !== null) draw(Math.min(b.t, LENGTH));
  };
}
