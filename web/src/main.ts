// The page: the HTML interface (src/ui, Preact) around the map canvas, and
// one requestAnimationFrame loop for everything: game.tick, the map, and a
// Preact render only when the RenderScheduler says so (a discrete change at
// once, moving numbers about four times a second).
//
// Without URL parameters this is the real game: start card -> mode -> play.
// With ?scenario=... (see map/demo.ts) the game starts on a prepared state,
// like Godot's screenshot mode, e.g. ?scenario=play&mode=0&hours=30 ;
// &speed=2 lets it run on, &endless=1 keeps it alive for a week (measuring).
import "./fonts.css";
import "./ui/style.css";
import { h, render } from "preact";
import { Game } from "./game/game";
import { Camera } from "./map/camera";
import { parseArgs } from "./map/demo";
import { CLEAR_COLOR, MapView, canvasMeasure } from "./map/map_view";
import type { Sim } from "./sim/sim";
import { App } from "./ui/app";
import { setupCanvasInput, setupKeys } from "./ui/canvas_input";
import { demoFrame, startDemo } from "./ui/demo_start";
import { RenderScheduler } from "./ui/schedule";
import { installTooltips } from "./ui/tooltip";

/** Upper bound for the canvas size in device pixels (3840 x 2160). */
const MAX_CANVAS_PIXELS = 3840 * 2160;

interface FrameStats {
  /** Frames drawn since the last reset. */
  count: number;
  /** Slowest frame's own work (tick + map + UI), ms. */
  worst: number;
  /** Average frame work, ms. */
  avgMs: number;
  /** Average and slowest time between two frames (requestAnimationFrame), ms. */
  intervalAvgMs: number;
  intervalWorst: number;
  /** UI renders since the last reset. */
  renders: number;
  reset(): void;
}

declare global {
  interface Window {
    __map: { view: MapView; sim: Sim | null; camera: Camera; game: Game };
    __frames: FrameStats;
  }
}

async function main(): Promise<void> {
  const args = parseArgs(location.search);
  const demo = "scenario" in args;
  const root = document.getElementById("app") ?? document.body;
  root.textContent = "";

  // Labels and the balance bar are laid out with measured text: fonts first.
  try {
    await Promise.all(
      ["700 13px Nunito", "800 13px Nunito", "600 13px Nunito", "700 11px Nunito", "600 13px Fraunces", "750 17px Fraunces"].map((f) => document.fonts.load(f)),
    );
  } catch {
    // Without the fonts the fallback font is measured; the game still works.
  }

  const view = new MapView(canvasMeasure());
  const camera = new Camera(800, 600, window.devicePixelRatio || 1);
  view.camera = camera;
  const game = demo ? startDemo(args, view) : new Game(view);
  const fullscreen = typeof document.documentElement.requestFullscreen === "function" && document.fullscreenEnabled !== false;
  const helpOpen = "barhelp" in args;
  const scheduler = new RenderScheduler();
  let refresh = 0;
  const renderApp = (now: number): void => {
    render(h(App, { game, refresh, fullscreen, helpOpen }), root);
    scheduler.mark(game, now);
    stats.renders += 1;
  };

  // Frame timing for measuring (window.__frames).
  let total = 0;
  let intervalTotal = 0;
  const stats: FrameStats = {
    count: 0,
    worst: 0,
    avgMs: 0,
    intervalAvgMs: 0,
    intervalWorst: 0,
    renders: 0,
    reset() {
      stats.count = 0;
      stats.worst = 0;
      stats.avgMs = 0;
      stats.intervalAvgMs = 0;
      stats.intervalWorst = 0;
      stats.renders = 0;
      total = 0;
      intervalTotal = 0;
    },
  };
  window.__frames = stats;

  renderApp(performance.now());
  const canvas = root.querySelector<HTMLCanvasElement>(".ew-stage canvas");
  const stage = root.querySelector<HTMLElement>(".ew-stage");
  if (canvas === null || stage === null) throw new Error("no map canvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  if (ctx === null) throw new Error("no 2d canvas");
  window.__map = {
    view,
    camera,
    game,
    get sim() {
      return game.sim;
    },
  };

  const resize = (): void => {
    const w = Math.max(1, stage.clientWidth);
    const hgt = Math.max(1, stage.clientHeight);
    // The map keeps four cached layers of the canvas size: on very large
    // screens cap the pixel count (about 4K), else memory and fill cost grow.
    const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, w * hgt)));
    camera.resize(w, hgt, dpr);
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(hgt * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
  };
  resize();
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(resize).observe(stage);
  else window.addEventListener("resize", resize);

  setupCanvasInput({ canvas, camera, game });
  setupKeys(game);
  installTooltips();
  if (!demo) {
    // A closing or hidden tab gets no later chance to write the save.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") game.saveNow();
    });
  }
  window.addEventListener("pagehide", () => game.dispose());

  const endless = "endless" in args;
  let last = performance.now();
  const frame = (now: number): void => {
    const interval = now - last;
    const dt = Math.max(0, interval) / 1000;
    last = now;
    const t0 = performance.now();

    const before = game.sim !== null ? game.sim.nodes.size : 0;
    game.tick(dt);
    if (demo && game.sim !== null && game.speed > 0) demoFrame(game, game.sim, before, endless);
    view.update(dt);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = CLEAR_COLOR;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    view.draw(ctx);
    refresh = Math.floor(now / 500);
    if (scheduler.due(game, now)) renderApp(now);

    const work = performance.now() - t0;
    if (stats.count > 0) {
      intervalTotal += interval;
      stats.intervalWorst = Math.max(stats.intervalWorst, interval);
      stats.intervalAvgMs = intervalTotal / stats.count;
    }
    stats.count += 1;
    total += work;
    stats.worst = Math.max(stats.worst, work);
    stats.avgMs = total / stats.count;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

main().catch((err: unknown) => {
  console.error(err);
});
