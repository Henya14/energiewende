// Which page layout fits the window: the desktop columns, or one of the two
// phone layouts (portrait: status strip, map, tool bar; landscape: tool rail,
// map, status column). Godot shrank its fixed 1280x720 page to half size on a
// phone; here the page is laid out for the screen instead.
import { useEffect, useState } from "preact/hooks";
import { isWide } from "./format";

export type Layout = "desktop" | "portrait" | "landscape";

/** A touch screen whose short side is at most this (CSS px) is a phone. */
export const PHONE_MAX_SHORT_SIDE = 540;

/** `coarse`: the main pointer is a finger ((pointer: coarse)). */
export function pickLayout(w: number, h: number, coarse: boolean): Layout {
  const phone = coarse && Math.min(w, h) <= PHONE_MAX_SHORT_SIDE;
  if (!phone && isWide(w, h)) return "desktop";
  return h > w ? "portrait" : "landscape";
}

function coarseQuery(): MediaQueryList | null {
  return typeof window.matchMedia === "function" ? window.matchMedia("(pointer: coarse)") : null;
}

function current(): Layout {
  return pickLayout(window.innerWidth, window.innerHeight, coarseQuery()?.matches === true);
}

/** The layout now, re-rendering on resize, rotation and a pointer change. */
export function useLayout(): Layout {
  const [layout, setLayout] = useState<Layout>(current);
  useEffect(() => {
    const update = (): void => setLayout(current());
    const mq = coarseQuery();
    window.addEventListener("resize", update);
    mq?.addEventListener("change", update);
    update();
    return () => {
      window.removeEventListener("resize", update);
      mq?.removeEventListener("change", update);
    };
  }, []);
  return layout;
}
