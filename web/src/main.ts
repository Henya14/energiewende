// The page: the HTML interface (src/ui, Preact) around the map canvas, the
// landscape behind it (src/scenery), the sound (src/audio), and one
// requestAnimationFrame loop for everything: game.tick, sound, scenery, the map, and a
// Preact render only when the RenderScheduler says so (a discrete change at
// once, moving numbers about four times a second).
//
// Without URL parameters this is the real game: start card -> mode -> play.
// With ?scenario=... (see map/demo.ts) the game starts on a prepared state,
// like Godot's screenshot mode, e.g. ?scenario=play&mode=0&hours=30 ;
// &speed=2 lets it run on, &endless=1 keeps it alive for a week (measuring).
import { decodeSnap, hashOpener } from "./game/share";
import "./fonts.css";
import "./ui/style.css";
import "./ui/style_themes.css";
import "./ui/scrollbars.css";
import { h, render } from "preact";
import { GameAudio } from "./audio/audio";
import { Game } from "./game/game";
import { Camera } from "./map/camera";
import { parseArgs } from "./map/demo";
import { MapView, canvasMeasure } from "./map/map_view";
import { Scenery, createSceneryCanvas } from "./scenery/scenery";
import * as Config from "./sim/config";
import type { Sim } from "./sim/sim";
import { App } from "./ui/app";
import { setupCanvasInput, setupKeys } from "./ui/canvas_input";
import { demoFrame, startDemo } from "./ui/demo_start";
import { RenderScheduler } from "./ui/schedule";
import { installTooltips } from "./ui/tooltip";
import { lang } from "./i18n";

// The page's language for the browser, screen readers and hyphenation.
document.documentElement.lang = lang();

/** Upper bound for the canvas size in device pixels (3840 x 2160). */
const MAX_CANVAS_PIXELS = 3840 * 2160;

interface FrameStats {
  /** Frames drawn since the last reset. */
  count: number;
  /** Slowest frame's own work (tick + sound + scenery + map + UI), ms. */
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

/** The scenery's share of the frame work (also counted in __frames). */
interface SceneryStats {
  count: number;
  avgMs: number;
  worst: number;
  /** Frames in which sky and hills were drawn again (light or size changed). */
  redraws: number;
  reset(): void;
}

declare global {
  interface Window {
    __map: { view: MapView; sim: Sim | null; camera: Camera; game: Game };
    __frames: FrameStats;
    __scenery: SceneryStats;
    __audio: GameAudio;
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

  // The landscape behind the page (background.gd) and the sound (audio.gd).
  const scenery = new Scenery(createSceneryCanvas());
  if ("bg" in args && Number.isFinite(Number(args.bg))) scenery.model.phaseOffset = Number(args.bg);
  const resizeScenery = (): void => scenery.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  resizeScenery();
  scenery.frame(0, null); // at once: a fresh opaque canvas is black until drawn
  window.addEventListener("resize", resizeScenery);

  const view = new MapView(canvasMeasure());
  const camera = new Camera(800, 600, window.devicePixelRatio || 1);
  view.camera = camera;
  const game = demo ? startDemo(args, view) : new Game(view);
  if (demo && "styleguide" in args && window.parent !== window) {
    window.addEventListener("message", (event: MessageEvent<unknown>) => {
      if (event.origin !== location.origin || event.source !== window.parent) return;
      const message = event.data;
      if (typeof message !== "object" || message === null || !("type" in message) || !("style" in message)) return;
      if (message.type === "style-guide:set-style" && typeof message.style === "string") game.setStyle(message.style);
    });
  }
  if (!demo) {
    game.briefingOn = true;
    game.askStyleOnFirstVisit();
  }
  let appliedStyle = "";
  if (!demo) {
    // A shared grid (#netz=... link, share.ts): opened read-only. The code
    // stays in the address bar while it is looked at (a reload shows it
    // again); SharedBar removes it on the way out.
    const openFromHash = hashOpener(decodeSnap, (snap) => game.openShared(snap));
    void openFromHash(location.hash);
    window.addEventListener("hashchange", () => void openFromHash(location.hash));
  }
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
  let sceneryTotal = 0;
  const sceneryStats: SceneryStats = {
    count: 0,
    avgMs: 0,
    worst: 0,
    redraws: 0,
    reset() {
      sceneryStats.count = 0;
      sceneryStats.avgMs = 0;
      sceneryStats.worst = 0;
      sceneryStats.redraws = 0;
      sceneryTotal = 0;
    },
  };
  window.__scenery = sceneryStats;
  // The game's own music rests while the figure sings (blessing.ts).
  const audio = new GameAudio(() => game.settings.sound && game.blessing === null);
  let showFrame: ((now: number) => void) | null = null;
  if (__BLESSING__) {
    // Only switched on once picture and sound are there: without them the
    // game would stand still for 14 s with nothing to see.
    void import("./schabi/show")
      .then(async ({ createShow }) => {
        showFrame = await createShow(game, camera, () => canvas?.getBoundingClientRect() ?? null);
        game.blessingOn = true;
        if ("schabi" in args) {
          game.blessingAgain = true;
          game.startBlessing();
        }
      })
      .catch((err: unknown) => console.error(err));
  }
  window.__audio = audio;

  renderApp(performance.now());
  const canvas = root.querySelector<HTMLCanvasElement>(".ew-stage canvas");
  const stage = root.querySelector<HTMLElement>(".ew-stage");
  if (canvas === null || stage === null) throw new Error("no map canvas");
  // Transparent around the board: the scenery behind the page shows through,
  // as in Godot, where the board is drawn over the background.
  const ctx = canvas.getContext("2d");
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
      if (document.visibilityState === "hidden") {
        game.saveNow();
        game.leave(); // play statistics: what waits goes out now
      }
    });
  }
  window.addEventListener("pagehide", () => {
    if (!demo) game.leave();
    game.dispose();
  });

  const endless = "endless" in args;
  let last = performance.now();
  const frame = (now: number): void => {
    const interval = now - last;
    const dt = Math.max(0, interval) / 1000;
    last = now;
    const t0 = performance.now();

    const before = game.sim !== null ? game.sim.nodes.size : 0;
    game.tick(dt);
    if (game.settings.style !== appliedStyle) {
      appliedStyle = game.settings.style;
      scenery.setStyle(appliedStyle);
      view.setStyle(appliedStyle);
    }
    if (demo && game.sim !== null && game.speed > 0) demoFrame(game, game.sim, before, endless);
    audio.frame(dt, game.sim);
    const s0 = performance.now();
    if (scenery.frame(dt, game.sim)) sceneryStats.redraws += 1;
    const sceneryMs = performance.now() - s0;
    sceneryStats.count += 1;
    sceneryTotal += sceneryMs;
    sceneryStats.avgMs = sceneryTotal / sceneryStats.count;
    sceneryStats.worst = Math.max(sceneryStats.worst, sceneryMs);
    view.flowRate = demo ? Config.SPEEDS[game.speed] : game.flowRate;
    view.update(dt);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    view.draw(ctx);
    refresh = Math.floor(now / 500);
    if (scheduler.due(game, now)) renderApp(now);
    showFrame?.(now);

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
