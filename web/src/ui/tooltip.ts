// Hover tooltips (hud.gd _tip, Godot's TooltipPanel): any element with a
// data-tip attribute explains itself after a short pause. One listener on the
// document and one floating element, so components only set an attribute and
// a re-render never touches the tooltip.
// A finger has no hover: on touch the tip comes up on a long press instead
// (above the finger), and the click that would follow the press is dropped.

/** Godot shows a tooltip after about half a second. */
const DELAY_MS = 450;
const OFFSET = 14;
/** Touch: hold this long for the tip. */
export const TIP_PRESS_MS = 500;
/** Touch: the tip stays this long after the finger lifts. */
const TIP_LINGER_MS = 1500;
/** Touch: moving farther than this (CSS px) is a scroll, not a press. */
const PRESS_SLOP = 10;

export function installTooltips(root: Document = document): () => void {
  const tip = root.createElement("div");
  tip.className = "tip";
  tip.style.display = "none";
  root.body.appendChild(tip);
  let target: HTMLElement | null = null;
  let timer = 0;
  let x = 0;
  let y = 0;
  /** The tip came from a long press: shown above the finger. */
  let byTouch = false;
  let pressTimer = 0;
  let pressAt = { x: 0, y: 0 };
  /** A long press showed the tip: the click it ends in does nothing. */
  let eatClick = false;
  let lastTouch = false;

  const place = (): void => {
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = x + OFFSET;
    let top = y + OFFSET + 4;
    if (byTouch) {
      // Above the finger, which would cover it.
      left = Math.min(vw - 4 - w, Math.max(4, x - w / 2));
      top = y - h - 36;
      if (top < 4) top = Math.min(vh - 4 - h, y + 36);
    } else {
      if (left + w > vw - 4) left = Math.max(4, x - OFFSET - w);
      if (top + h > vh - 4) top = Math.max(4, y - OFFSET - h);
    }
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };
  const hide = (): void => {
    window.clearTimeout(timer);
    tip.style.display = "none";
    target = null;
    byTouch = false;
  };
  const show = (): void => {
    if (target === null || !target.isConnected) return hide();
    const text = target.dataset.tip ?? "";
    if (text === "") return hide();
    tip.textContent = text;
    tip.style.display = "block";
    place();
  };
  const cancelPress = (): void => {
    window.clearTimeout(pressTimer);
    pressTimer = 0;
  };

  const down = (e: PointerEvent): void => {
    hide();
    cancelPress();
    eatClick = false;
    lastTouch = e.pointerType === "touch";
    if (!lastTouch) return;
    const el = (e.target as Element | null)?.closest?.("[data-tip]") as HTMLElement | null;
    // The map has its own long press (demolish).
    if (el === null || el.tagName === "CANVAS" || (el.dataset.tip ?? "") === "") return;
    pressAt = { x: e.clientX, y: e.clientY };
    pressTimer = window.setTimeout(() => {
      pressTimer = 0;
      target = el;
      x = pressAt.x;
      y = pressAt.y;
      byTouch = true;
      eatClick = true;
      show();
    }, TIP_PRESS_MS);
  };
  const touchMove = (e: PointerEvent): void => {
    if (pressTimer !== 0 && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > PRESS_SLOP) cancelPress();
  };
  const up = (e: PointerEvent): void => {
    if (e.pointerType !== "touch") return;
    cancelPress();
    if (byTouch) {
      window.clearTimeout(timer);
      timer = window.setTimeout(hide, TIP_LINGER_MS);
    }
  };
  const click = (e: MouseEvent): void => {
    if (!eatClick) return;
    eatClick = false;
    e.preventDefault();
    e.stopPropagation();
  };
  /** No "copy / open in new tab" menu on a long-pressed button. */
  const menu = (e: Event): void => {
    if (lastTouch) e.preventDefault();
  };

  const over = (e: PointerEvent): void => {
    if (e.pointerType === "touch") return;
    const el = (e.target as Element | null)?.closest?.("[data-tip]") as HTMLElement | null;
    x = e.clientX;
    y = e.clientY;
    if (el === target) return;
    hide();
    if (el === null) return;
    target = el;
    timer = window.setTimeout(show, DELAY_MS);
  };
  const move = (e: PointerEvent): void => {
    if (e.pointerType === "touch") return touchMove(e);
    x = e.clientX;
    y = e.clientY;
    if (target === null) return;
    // The text can depend on the spot (balance bar parts): follow it.
    if (tip.style.display === "block") {
      const text = target.dataset.tip ?? "";
      if (text !== tip.textContent) {
        if (text === "") return hide();
        tip.textContent = text;
      }
      place();
    }
  };
  root.addEventListener("pointerover", over);
  root.addEventListener("pointermove", move);
  root.addEventListener("pointerdown", down);
  root.addEventListener("pointerup", up);
  root.addEventListener("pointercancel", up);
  root.addEventListener("click", click, true);
  root.addEventListener("contextmenu", menu);
  root.addEventListener("keydown", hide);
  return () => {
    hide();
    cancelPress();
    root.removeEventListener("pointerover", over);
    root.removeEventListener("pointermove", move);
    root.removeEventListener("pointerdown", down);
    root.removeEventListener("pointerup", up);
    root.removeEventListener("pointercancel", up);
    root.removeEventListener("click", click, true);
    root.removeEventListener("contextmenu", menu);
    root.removeEventListener("keydown", hide);
    tip.remove();
  };
}
