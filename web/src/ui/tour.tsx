// The tour's picture (game/tour.ts): everything dark except one part of the
// page, and a small card next to it.
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { GameApi } from "../game/api";
import { TOUR_STEPS, placeCard, type Box } from "../game/tour";
import { L } from "../i18n";

const PAD = 6;

/** The box around everything visible that matches, or null. */
function litBox(selector: string): Box | null {
  if (selector === "") return null;
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const el of document.querySelectorAll(selector)) {
    const q = el.getBoundingClientRect();
    if (q.width === 0 || q.height === 0) continue;
    l = Math.min(l, q.left);
    t = Math.min(t, q.top);
    r = Math.max(r, q.right);
    b = Math.max(b, q.bottom);
  }
  if (r < l) return null;
  l = Math.max(2, l - PAD);
  t = Math.max(2, t - PAD);
  r = Math.min(window.innerWidth - 2, r + PAD);
  b = Math.min(window.innerHeight - 2, b + PAD);
  return { x: l, y: t, w: r - l, h: b - t };
}

export function TourSheet({ game, step }: { game: GameApi; step: number }) {
  const s = TOUR_STEPS[step];
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ lit: Box | null; x: number; y: number } | null>(null);
  const welcome = step === 0;
  const steps = TOUR_STEPS.length - 1;
  const last = step === TOUR_STEPS.length - 1;
  useLayoutEffect(() => {
    let shown = "";
    const fit = (): void => {
      const el = card.current;
      if (el === null) return;
      const lit = litBox(s.target);
      const view = { w: window.innerWidth, h: window.innerHeight };
      const size = { w: el.offsetWidth, h: el.offsetHeight };
      const spot = lit === null ? { x: (view.w - size.w) / 2, y: (view.h - size.h) / 2 } : placeCard(lit, size, view);
      const now = { lit, ...spot };
      const key = JSON.stringify(now);
      if (key === shown) return;
      shown = key;
      setAt(now);
    };
    // On a phone the tools scroll sideways: bring the one meant into view.
    // The last step asks for a wind farm, so back to that one.
    const tool = s.target.startsWith("[data-tool") ? s.target : '[data-tool="wind"]';
    document.querySelector(tool)?.scrollIntoView({ block: "nearest", inline: "center" });
    fit();
    next.current?.focus({ preventScroll: true });
    // The page still moves under the tour: a style's pictures and fonts load,
    // the phone is turned. So look again a few times a second.
    const timer = window.setInterval(fit, 200);
    return () => window.clearInterval(timer);
  }, [step]);
  return (
    <div class={at !== null && at.lit === null ? `tour dark${welcome ? " welcome" : ""}` : "tour"} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text">
      {at?.lit != null && <div class="tour-lit" style={{ left: `${at.lit.x}px`, top: `${at.lit.y}px`, width: `${at.lit.w}px`, height: `${at.lit.h}px` }} />}
      <div class="tour-card" ref={card} style={at === null ? { visibility: "hidden" } : { left: `${at.x}px`, top: `${at.y}px` }}>
        {!welcome && <div class="tour-count">{L(`${step} von ${steps}`, `${step} of ${steps}`)}</div>}
        <h2 id="tour-title">{s.title}</h2>
        <div id="tour-text">
          <p>{s.text}</p>
          {s.warn !== undefined && <p class="tour-warn">{s.warn}</p>}
        </div>
        <div class="tour-row">
          {!last && (
            <button class="btn" onClick={() => game.endTour()}>
              {welcome ? L("Nein, danke", "No, thanks") : L("Überspringen", "Skip")}
            </button>
          )}
          <span class="tour-gap" />
          {step > 1 && (
            <button class="btn" onClick={() => game.tourStep(step - 1)}>
              {L("Zurück", "Back")}
            </button>
          )}
          <button class="btn on" ref={next} onClick={() => (last ? game.endTour() : game.tourStep(step + 1))}>
            {last ? L("Los geht's", "Let's go") : welcome ? L("Zeig's mir", "Show me") : L("Weiter", "Next")}
          </button>
        </div>
      </div>
    </div>
  );
}
