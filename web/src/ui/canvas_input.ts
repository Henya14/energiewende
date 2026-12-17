// Pointer input on the map canvas: screen -> design coordinates with the
// camera, then GameApi.pointerMove/Down/Up. Panning and building share the
// mouse without fighting:
//  - a line tool: the drag draws the line (the game gets down, moves, up);
//  - any other tool: a drag pans the map, a click (no movement) reaches the
//    game as down + up at the release point;
//  - middle button drag and two fingers always pan (and pinch zooms);
//  - right button: the game's right click (demolish), no context menu.
// The mouse wheel zooms at the cursor.
// A finger works the same, with three differences:
//  - a long press (LONG_PRESS_MS, no movement) is the right click, with a
//    ring under the finger that fills while it is held;
//  - with a line tool only a drag that starts on a place draws a line,
//    elsewhere it pans (a finger has no middle button);
//  - the hit radius grows by about a fingertip (touchPadFor).
// With the select tool a drag that starts on a built piece moves it
// (GameApi.canDragMove): the game gets the moves and the release.
import type { GameApi, Tool } from "../game/api";
import type { Camera } from "../map/camera";
import { Vec2 } from "../sim/vec2";

/** main.gd TOUCH_PAD: extra reach for a finger (design px). */
export const TOUCH_PAD = 10.0;
/** A finger also reaches at least this far on screen (CSS px), however
 * small the map is drawn (Godot's pad shrank with its half-size page). */
export const FINGER_PAD_PX = 12;
/** Touch: holding this long without moving is a right click (demolish). */
export const LONG_PRESS_MS = 500;
/** Movement (CSS px) after which a press is a drag, not a click. */
export const DRAG_SLOP_MOUSE = 4;
export const DRAG_SLOP_TOUCH = 8;
/** Far outside the board: moving the pointer here clears the hover. */
const NOWHERE = new Vec2(-1e5, -1e5);

export function drawsLines(tool: Tool): boolean {
  return tool === "line_small" || tool === "line_medium" || tool === "line_big";
}

/** Extra hit reach of a finger in design px at camera `scale` (CSS px per design px). */
export function touchPadFor(scale: number): number {
  return Math.max(TOUCH_PAD, scale > 0 ? FINGER_PAD_PX / scale : TOUCH_PAD);
}

/** The ring under a long-pressing finger (one element, outside Preact's tree). */
function pressRing(): { charge(x: number, y: number): void; fire(): void; stop(): void } {
  let el: HTMLDivElement | null = null;
  const get = (): HTMLDivElement => {
    if (el === null || !el.isConnected) {
      el = document.createElement("div");
      el.className = "touch-ring";
      el.setAttribute("aria-hidden", "true");
      document.body.appendChild(el);
    }
    return el;
  };
  const restart = (cls: string): void => {
    const r = get();
    r.className = "touch-ring";
    void r.offsetWidth; // restart the CSS animation
    r.className = `touch-ring ${cls}`;
  };
  return {
    charge(x, y) {
      const r = get();
      r.style.left = `${x}px`;
      r.style.top = `${y}px`;
      restart("charging");
    },
    fire() {
      restart("fired");
    },
    stop() {
      if (el !== null && el.classList.contains("charging")) el.className = "touch-ring";
    },
  };
}

type Mode = "none" | "pending" | "pan" | "line" | "pinch" | "grab" | "move";

export interface CanvasInputDeps {
  canvas: HTMLCanvasElement;
  camera: Camera;
  game: GameApi;
}

export function setupCanvasInput({ canvas, camera, game }: CanvasInputDeps): () => void {
  const pointers = new Map<number, { x: number; y: number }>();
  let mode: Mode = "none";
  let downAt = { x: 0, y: 0 };
  let pinch: { dist: number; mx: number; my: number } | null = null;
  let rect = canvas.getBoundingClientRect();
  let pressTimer = 0;
  const ring = pressRing();
  const cancelPress = (): void => {
    if (pressTimer !== 0) window.clearTimeout(pressTimer);
    pressTimer = 0;
    ring.stop();
  };

  /** Canvas-local CSS px. The rect is read once per press or hover entry,
   * not on every move (reading it can force a layout). */
  const local = (e: PointerEvent | WheelEvent): { x: number; y: number } => ({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  const design = (p: { x: number; y: number }): Vec2 => {
    const [x, y] = camera.toDesign(p.x, p.y);
    return new Vec2(x, y);
  };
  const pinchState = (): { dist: number; mx: number; my: number } => {
    const [a, b] = [...pointers.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  };
  /** Ends a line drag without building: released on its own start. */
  const abortLine = (): void => {
    if (mode === "line") game.pointerUp(design(downAt), 0);
    if (mode === "move") game.cancelMove(); // a second finger or a lost pointer: no move
  };

  const onDown = (e: PointerEvent): void => {
    rect = canvas.getBoundingClientRect();
    const p = local(e);
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, p);
    const touch = e.pointerType === "touch";
    game.view.touchPad = touch ? touchPadFor(camera.scale) : 0.0;
    cancelPress();
    if (pointers.size === 2) {
      abortLine();
      mode = "pinch";
      pinch = pinchState();
      return;
    }
    if (pointers.size > 2) return;
    downAt = p;
    if (e.button === 1) {
      e.preventDefault();
      mode = "pan";
    } else if (e.button === 2) {
      mode = "none";
      game.pointerMove(design(p));
      game.pointerDown(design(p), 2);
    } else if (e.button === 0) {
      // A finger has no middle button: with a line tool, a drag from an
      // empty spot pans.
      if (game.canDragMove(design(p))) {
        mode = "grab"; // a click if it stays put, a move once it travels
      } else if (drawsLines(game.tool) && (!touch || game.view.nodeAt(design(p)) !== -1)) {
        mode = "line";
        game.pointerMove(design(p));
        game.pointerDown(design(p), 0);
      } else {
        mode = "pending";
      }
      if (touch) {
        const id = e.pointerId;
        ring.charge(e.clientX, e.clientY);
        pressTimer = window.setTimeout(() => longPress(id), LONG_PRESS_MS);
      }
    }
  };

  /** The finger stayed put: the game's right click where it went down. */
  const longPress = (id: number): void => {
    pressTimer = 0;
    if (pointers.size !== 1 || !pointers.has(id) || (mode !== "pending" && mode !== "line" && mode !== "grab")) return ring.stop();
    abortLine();
    mode = "none";
    ring.fire();
    game.pointerMove(design(downAt));
    game.pointerDown(design(downAt), 2);
  };

  const onMove = (e: PointerEvent): void => {
    const p = local(e);
    const prev = pointers.get(e.pointerId);
    if (prev === undefined) {
      if (e.pointerType === "mouse") game.pointerMove(design(p));
      return;
    }
    pointers.set(e.pointerId, p);
    if (pressTimer !== 0 && Math.hypot(p.x - downAt.x, p.y - downAt.y) > DRAG_SLOP_TOUCH) cancelPress();
    switch (mode) {
      case "pinch":
        if (pointers.size >= 2 && pinch !== null) {
          const now = pinchState();
          if (pinch.dist > 0) camera.zoomAt(now.mx, now.my, now.dist / pinch.dist);
          camera.panBy(now.mx - pinch.mx, now.my - pinch.my);
          pinch = now;
        }
        return;
      case "pan":
        camera.panBy(p.x - prev.x, p.y - prev.y);
        return;
      case "pending": {
        const slop = e.pointerType === "touch" ? DRAG_SLOP_TOUCH : DRAG_SLOP_MOUSE;
        if (Math.hypot(p.x - downAt.x, p.y - downAt.y) > slop) {
          mode = "pan";
          game.pointerMove(NOWHERE);
          camera.panBy(p.x - downAt.x, p.y - downAt.y);
        }
        return;
      }
      case "line":
      case "move":
        game.pointerMove(design(p));
        return;
      case "grab": {
        const slop = e.pointerType === "touch" ? DRAG_SLOP_TOUCH : DRAG_SLOP_MOUSE;
        if (Math.hypot(p.x - downAt.x, p.y - downAt.y) > slop) {
          mode = "move";
          game.startDragMove(design(downAt));
          game.pointerMove(design(p));
        }
        return;
      }
    }
  };

  const onUp = (e: PointerEvent): void => {
    const p = local(e);
    const had = pointers.delete(e.pointerId);
    if (!had) return;
    cancelPress();
    if (mode === "pinch") {
      if (pointers.size === 0) {
        mode = "none";
        pinch = null;
      }
      return;
    }
    if ((mode === "pending" || mode === "grab") && e.button === 0) {
      // A click: hover first (a finger has no hover), then the press.
      game.pointerMove(design(p));
      game.pointerDown(design(p), 0);
      game.pointerUp(design(p), 0);
    } else if (mode === "line" || mode === "move") {
      game.pointerMove(design(p));
      game.pointerUp(design(p), 0);
    } else if (mode === "pan" && e.pointerType === "mouse") {
      game.pointerMove(design(p));
    }
    mode = "none";
  };

  const onCancel = (e: PointerEvent): void => {
    if (!pointers.delete(e.pointerId)) return;
    cancelPress();
    abortLine();
    if (pointers.size === 0) {
      mode = "none";
      pinch = null;
    }
  };

  const onLeave = (e: PointerEvent): void => {
    if (e.pointerType === "mouse" && pointers.size === 0) game.pointerMove(NOWHERE);
  };
  const onEnter = (): void => {
    rect = canvas.getBoundingClientRect();
  };

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const p = local(e);
    // Trackpad pinch arrives as a wheel event with ctrlKey.
    const k = e.ctrlKey ? 0.01 : e.deltaMode === 1 ? 0.05 : 0.0015;
    camera.zoomAt(p.x, p.y, Math.exp(-e.deltaY * k));
  };
  const noMenu = (e: Event): void => e.preventDefault();

  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onCancel);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("pointerenter", onEnter);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", noMenu);
  return () => {
    cancelPress();
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("pointermove", onMove);
    canvas.removeEventListener("pointerup", onUp);
    canvas.removeEventListener("pointercancel", onCancel);
    canvas.removeEventListener("pointerleave", onLeave);
    canvas.removeEventListener("pointerenter", onEnter);
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("contextmenu", noMenu);
  };
}

/** Keyboard: every key goes to the game, except while typing in a text field
 * (Esc there leaves the field and works as usual). */
export function setupKeys(game: GameApi): () => void {
  const onKey = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    const typing = t !== null && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable);
    if (typing && e.key !== "Escape") return;
    if (typing) t.blur();
    if (game.key(e.key)) e.preventDefault();
  };
  // Buttons keep no focus (Godot: FOCUS_NONE), so Space never "clicks" the
  // last pressed button again instead of pausing.
  const onPointerUp = (): void => {
    const a = document.activeElement as HTMLElement | null;
    if (a !== null && a.tagName === "BUTTON") a.blur();
  };
  window.addEventListener("keydown", onKey);
  document.addEventListener("pointerup", onPointerUp);
  return () => {
    window.removeEventListener("keydown", onKey);
    document.removeEventListener("pointerup", onPointerUp);
  };
}
