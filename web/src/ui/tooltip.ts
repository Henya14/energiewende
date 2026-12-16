// Hover tooltips (hud.gd _tip, Godot's TooltipPanel): any element with a
// data-tip attribute explains itself after a short pause. One listener on the
// document and one floating element, so components only set an attribute and
// a re-render never touches the tooltip.

/** Godot shows a tooltip after about half a second. */
const DELAY_MS = 450;
const OFFSET = 14;

export function installTooltips(root: Document = document): () => void {
  const tip = root.createElement("div");
  tip.className = "tip";
  tip.style.display = "none";
  root.body.appendChild(tip);
  let target: HTMLElement | null = null;
  let timer = 0;
  let x = 0;
  let y = 0;

  const place = (): void => {
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = x + OFFSET;
    let top = y + OFFSET + 4;
    if (left + w > vw - 4) left = Math.max(4, x - OFFSET - w);
    if (top + h > vh - 4) top = Math.max(4, y - OFFSET - h);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };
  const hide = (): void => {
    window.clearTimeout(timer);
    tip.style.display = "none";
    target = null;
  };
  const show = (): void => {
    if (target === null || !target.isConnected) return hide();
    const text = target.dataset.tip ?? "";
    if (text === "") return hide();
    tip.textContent = text;
    tip.style.display = "block";
    place();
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
  root.addEventListener("pointerdown", hide);
  root.addEventListener("keydown", hide);
  return () => {
    hide();
    root.removeEventListener("pointerover", over);
    root.removeEventListener("pointermove", move);
    root.removeEventListener("pointerdown", hide);
    root.removeEventListener("keydown", hide);
    tip.remove();
  };
}
