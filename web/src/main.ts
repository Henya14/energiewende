// The page: a full-window canvas that shows the map like Godot's screenshot
// mode. URL parameters (see map/demo.ts) build the game state, e.g.
// ?scenario=play&mode=0&hours=30 ; &speed=2 lets the game run on in real time.
// Mouse wheel zooms at the cursor, drag pans, two fingers pinch; hover lights
// up places and lines. The scenery and the HUD come in later milestones.
import "./fonts.css";
import { Camera } from "./map/camera";
import { advanceDemo, parseArgs, runScenario } from "./map/demo";
import { CLEAR_COLOR, MapView, canvasMeasure } from "./map/map_view";
import type { Sim } from "./sim/sim";
import { Vec2 } from "./sim/vec2";

/** main.gd TOUCH_PAD: extra reach for a finger. */
const TOUCH_PAD = 10.0;
/** Upper bound for the canvas size in device pixels (3840 x 2160). */
const MAX_CANVAS_PIXELS = 3840 * 2160;

interface FrameStats {
  /** Frames drawn since the last reset. */
  count: number;
  /** Slowest frame's own work (update + draw), ms. */
  worst: number;
  /** Average frame work, ms. */
  avgMs: number;
  /** Average and slowest time between two frames (requestAnimationFrame), ms. */
  intervalAvgMs: number;
  intervalWorst: number;
  reset(): void;
}

declare global {
  interface Window {
    __map: { view: MapView; sim: Sim | null; camera: Camera };
    __frames: FrameStats;
  }
}

async function main(): Promise<void> {
  const args = parseArgs(location.search);
  document.documentElement.style.background = CLEAR_COLOR;
  document.body.style.margin = "0";
  document.body.style.overflow = "hidden";
  document.body.style.background = CLEAR_COLOR;
  const app = document.getElementById("app");
  if (app) app.textContent = "";
  const canvas = document.createElement("canvas");
  Object.assign(canvas.style, { position: "fixed", left: "0", top: "0", width: "100vw", height: "100vh", display: "block", touchAction: "none" });
  (app ?? document.body).appendChild(canvas);
  const ctx = canvas.getContext("2d", { alpha: false });
  if (ctx === null) throw new Error("no 2d canvas");

  // Labels are laid out with measured text: wait for the fonts first.
  try {
    await Promise.all(
      ["700 13px Nunito", "800 13px Nunito", "700 12px Nunito", "700 11px Nunito", "600 13px Fraunces"].map((f) => document.fonts.load(f)),
    );
  } catch {
    // Without the fonts the fallback font is measured; the map still works.
  }

  const camera = new Camera(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  const view = new MapView(canvasMeasure());
  view.camera = camera;
  const sim = runScenario(args, view);
  view.sim = sim;
  if ("tool" in args && args.tool === "demolish") demolish = true;
  const speed = parseFloat(args.speed ?? "0") || 0;
  window.__map = { view, sim, camera };

  const resize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    // The map keeps four cached layers of the window's size: on very large
    // screens cap the pixel count (about 4K), else memory and fill cost grow.
    const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, w * h)));
    camera.resize(w, h, dpr);
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
  };
  resize();
  window.addEventListener("resize", resize);

  setupInput(canvas, view, camera);

  // Frame timing for measuring (window.__frames).
  let total = 0;
  let intervalTotal = 0;
  const stats: FrameStats = {
    count: 0,
    worst: 0,
    avgMs: 0,
    intervalAvgMs: 0,
    intervalWorst: 0,
    reset() {
      stats.count = 0;
      stats.worst = 0;
      stats.avgMs = 0;
      stats.intervalAvgMs = 0;
      stats.intervalWorst = 0;
      total = 0;
      intervalTotal = 0;
    },
  };
  window.__frames = stats;

  let last = performance.now();
  const frame = (now: number): void => {
    const interval = now - last;
    const dt = Math.max(0, interval) / 1000;
    last = now;
    const t0 = performance.now();
    if (sim !== null) advanceDemo(sim, view, dt, speed, "endless" in args);
    view.update(dt);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = CLEAR_COLOR;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    view.draw(ctx);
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

/** demolish tool: hovered lines get the red highlight (main.gd _on_move). */
let demolish = false;

function setupInput(canvas: HTMLCanvasElement, view: MapView, camera: Camera): void {
  const pointers = new Map<number, { x: number; y: number }>();
  let panning = false;
  let downAt: { x: number; y: number } | null = null;
  let pinch: { dist: number; mx: number; my: number } | null = null;

  const hoverAt = (sx: number, sy: number): void => {
    if (view.sim === null) return;
    const [x, y] = camera.toDesign(sx, sy);
    const p = new Vec2(x, y);
    const n = view.nodeAt(p);
    view.hoverNode = n;
    const hl = n === -1 ? view.lineAt(p) : -1;
    // Select mode: the hovered line shows its numbers; the demolish tool also
    // gives it the red highlight.
    view.hoverLine = demolish ? hl : -1;
    view.infoLine = hl;
  };
  const clearHover = (): void => {
    view.hoverNode = -1;
    view.hoverLine = -1;
    view.infoLine = -1;
  };
  const pinchState = (): { dist: number; mx: number; my: number } => {
    const [a, b] = [...pointers.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  };

  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    view.touchPad = e.pointerType === "touch" ? TOUCH_PAD : 0.0;
    if (pointers.size === 1) {
      downAt = { x: e.clientX, y: e.clientY };
      panning = false;
    } else if (pointers.size === 2) {
      pinch = pinchState();
      panning = true;
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (prev === undefined) {
      if (e.pointerType === "mouse") hoverAt(e.clientX, e.clientY);
      return;
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2 && pinch !== null) {
      const now = pinchState();
      if (pinch.dist > 0) camera.zoomAt(now.mx, now.my, now.dist / pinch.dist);
      camera.panBy(now.mx - pinch.mx, now.my - pinch.my);
      pinch = now;
      return;
    }
    if (downAt !== null && !panning && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4) panning = true;
    if (panning) camera.panBy(e.clientX - prev.x, e.clientY - prev.y);
    else if (e.pointerType === "mouse") hoverAt(e.clientX, e.clientY);
  });
  const up = (e: PointerEvent): void => {
    const wasTap = pointers.size === 1 && !panning;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) {
      // A tap (finger or click) shows what is there, like hovering.
      if (wasTap) hoverAt(e.clientX, e.clientY);
      panning = false;
      downAt = null;
    }
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("pointerleave", (e) => {
    if (e.pointerType === "mouse" && pointers.size === 0) clearHover();
  });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      // Trackpad pinch arrives as a wheel event with ctrlKey.
      const k = e.ctrlKey ? 0.01 : e.deltaMode === 1 ? 0.05 : 0.0015;
      camera.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * k));
    },
    { passive: false },
  );
  window.addEventListener("keydown", (e) => {
    if (e.key === "Tab") {
      // Tab toggles numbers on every line (main.gd).
      e.preventDefault();
      view.showAllNumbers = !view.showAllNumbers;
    }
  });
}

main().catch((err: unknown) => {
  console.error(err);
});
