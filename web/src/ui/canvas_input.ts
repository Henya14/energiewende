// Pointer input on the map canvas: screen -> design coordinates with the
// camera, then GameApi.pointerMove/Down/Up. Panning and building share the
// mouse without fighting:
//  - a line tool: the drag draws the line (the game gets down, moves, up);
//  - any other tool: a drag pans the map, a click (no movement) reaches the
//    game as down + up at the release point;
//  - middle button drag and two fingers always pan (and pinch zooms);
//  - right button: the game's right click (demolish), no context menu.
// The mouse wheel zooms at the cursor.
import type { GameApi, Tool } from "../game/api";
import type { Camera } from "../map/camera";
import { Vec2 } from "../sim/vec2";

/** main.gd TOUCH_PAD: extra reach for a finger. */
export const TOUCH_PAD = 10.0;
/** Movement (CSS px) after which a press is a drag, not a click. */
export const DRAG_SLOP_MOUSE = 4;
export const DRAG_SLOP_TOUCH = 8;
/** Far outside the board: moving the pointer here clears the hover. */
const NOWHERE = new Vec2(-1e5, -1e5);

export function drawsLines(tool: Tool): boolean {
  return tool === "line_small" || tool === "line_big";
}

type Mode = "none" | "pending" | "pan" | "line" | "pinch";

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
  };

  const onDown = (e: PointerEvent): void => {
    rect = canvas.getBoundingClientRect();
    const p = local(e);
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, p);
    game.view.touchPad = e.pointerType === "touch" ? TOUCH_PAD : 0.0;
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
      if (drawsLines(game.tool)) {
        mode = "line";
        game.pointerMove(design(p));
        game.pointerDown(design(p), 0);
      } else {
        mode = "pending";
      }
    }
  };

  const onMove = (e: PointerEvent): void => {
    const p = local(e);
    const prev = pointers.get(e.pointerId);
    if (prev === undefined) {
      if (e.pointerType === "mouse") game.pointerMove(design(p));
      return;
    }
    pointers.set(e.pointerId, p);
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
        game.pointerMove(design(p));
        return;
    }
  };

  const onUp = (e: PointerEvent): void => {
    const p = local(e);
    const had = pointers.delete(e.pointerId);
    if (!had) return;
    if (mode === "pinch") {
      if (pointers.size === 0) {
        mode = "none";
        pinch = null;
      }
      return;
    }
    if (mode === "pending" && e.button === 0) {
      // A click: hover first (a finger has no hover), then the press.
      game.pointerMove(design(p));
      game.pointerDown(design(p), 0);
      game.pointerUp(design(p), 0);
    } else if (mode === "line") {
      game.pointerMove(design(p));
      game.pointerUp(design(p), 0);
    } else if (mode === "pan" && e.pointerType === "mouse") {
      game.pointerMove(design(p));
    }
    mode = "none";
  };

  const onCancel = (e: PointerEvent): void => {
    if (!pointers.delete(e.pointerId)) return;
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
