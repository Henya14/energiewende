// The campaign's jury ceremony (Henrik, 2026-12-17): grand titles spin like a
// wheel of fortune, slow down and stop on the joke rank, then confetti.
// The confetti is drawn here on one canvas: no library for one moment.
import { useEffect, useRef, useState } from "preact/hooks";
import type { GameApi } from "../game/api";
import { CAMPAIGN_ORDER, FINALE_RANK, finaleTitles, rouletteDelays } from "../game/campaign";
import { L } from "../i18n";

const CONFETTI_COLOURS = ["#3f9e5e", "#f0a32a", "#2d9cb3", "#c0392b", "#7a5bb5", "#e08a1e", "#fbf3dc"];

function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function FinaleSheet({ game }: { game: GameApi }) {
  const [title, setTitle] = useState("…");
  const [done, setDone] = useState(false);
  const [round, setRound] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    setDone(false);
    const timers: ReturnType<typeof setTimeout>[] = [];
    let stopConfetti = (): void => {};
    const land = (): void => {
      setTitle(FINALE_RANK);
      setDone(true);
      if (canvas.current !== null && !reducedMotion()) stopConfetti = confetti(canvas.current);
    };
    if (reducedMotion()) {
      land();
    } else {
      const titles = finaleTitles();
      const delays = rouletteDelays();
      let t = 900; // a beat for the jury line first
      delays.forEach((d, k) => {
        t += d;
        timers.push(setTimeout(() => (k === delays.length - 1 ? land() : setTitle(titles[k % titles.length])), t));
      });
    }
    return () => {
      timers.forEach(clearTimeout);
      stopConfetti();
    };
  }, [round]);

  const n = CAMPAIGN_ORDER.length;
  return (
    <div class="ov finale" role="dialog" aria-modal="true" aria-label={L("Ehrung", "Ceremony")}>
      <canvas ref={canvas} class="finale-confetti" aria-hidden="true" />
      <div class="finale-card">
        <p class="finale-lead">{L(`Alle ${n} Länder am Netz. Die Jury hat entschieden.`, `All ${n} countries on the grid. The jury has decided.`)}</p>
        <p class="finale-lead">{L("Dein Ehrentitel:", "Your title of honour:")}</p>
        <div class={done ? "finale-rank landed" : "finale-rank"} aria-live="polite">
          {title}
        </div>
        <p class={done ? "finale-sub shown" : "finale-sub"}>{L(`Du hast soeben den Rang „${FINALE_RANK}“ erreicht.`, `You just reached the rank of “${FINALE_RANK}”.`)}</p>
        <div class={done ? "finale-buttons shown" : "finale-buttons"}>
          <button class="btn" onClick={() => setRound((r) => r + 1)} disabled={!done}>
            {L("Nochmal drehen", "Spin again")}
          </button>
          <button class="btn big" onClick={() => game.closeFinale?.()} disabled={!done}>
            {L("Danke, Jury", "Thanks, jury")}
          </button>
        </div>
      </div>
    </div>
  );
}

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  w: number;
  h: number;
  colour: string;
}

/** Bursts from both lower corners and one from the top middle; returns a stop. */
function confetti(cv: HTMLCanvasElement): () => void {
  const ctx = cv.getContext("2d");
  if (ctx === null) return () => {};
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth;
  const H = cv.clientHeight;
  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  ctx.scale(dpr, dpr);
  const bits: Bit[] = [];
  const burst = (x: number, y: number, angle: number, spread: number, count: number, speed: number): void => {
    for (let i = 0; i < count; i++) {
      const a = ((angle + (Math.random() - 0.5) * spread) * Math.PI) / 180;
      const v = speed * (0.55 + Math.random() * 0.6);
      bits.push({ x, y, vx: Math.cos(a) * v, vy: -Math.sin(a) * v, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 0.4, w: 6 + Math.random() * 6, h: 4 + Math.random() * 4, colour: CONFETTI_COLOURS[i % CONFETTI_COLOURS.length] });
    }
  };
  burst(0, H * 0.85, 62, 40, 160, H * 0.022);
  burst(W, H * 0.85, 118, 40, 160, H * 0.022);
  // Three waves: the corners, the top, the corners again (Henrik: "big confetti").
  const later = [
    setTimeout(() => burst(W / 2, H * 0.3, 90, 200, 220, H * 0.012), 350),
    setTimeout(() => {
      burst(0, H * 0.9, 70, 30, 120, H * 0.024);
      burst(W, H * 0.9, 110, 30, 120, H * 0.024);
    }, 1300),
  ];
  let frame = 0;
  const started = performance.now();
  const tick = (): void => {
    ctx.clearRect(0, 0, W, H);
    for (const b of bits) {
      b.vy += 0.32;
      b.vx *= 0.985;
      b.vy *= 0.985;
      b.x += b.vx;
      b.y += b.vy;
      b.rot += b.spin;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot);
      ctx.scale(1, Math.cos(b.rot * 2));
      ctx.fillStyle = b.colour;
      ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      ctx.restore();
    }
    if (performance.now() - started < 6000) frame = requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, W, H);
  };
  frame = requestAnimationFrame(tick);
  return () => {
    later.forEach(clearTimeout);
    cancelAnimationFrame(frame);
    ctx.clearRect(0, 0, W, H);
  };
}
