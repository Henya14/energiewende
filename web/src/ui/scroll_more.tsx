// The scrolling part of a card: frame and title stay, the content moves, the
// scrollbar is on the card (Henrik, 2026-12-21). A fade and a "mehr" button say
// that there is more below.
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { L } from "../i18n";

/** On a phone the card is the whole screen and scrolls with its title: there
 * the part is no box of its own (style.css) and `.ov-center` scrolls. `own`:
 * scrolls by itself there too (the release note keeps its button in reach). */
export function CardScroll({ own = false, children }: { own?: boolean; children: ComponentChildren }) {
  const part = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const [above, setAbove] = useState(false);
  const [more, setMore] = useState(false);
  const scroller = (): HTMLElement | null => {
    const el = part.current;
    return el !== null && getComputedStyle(el).display === "contents" ? el.closest<HTMLElement>(".ov-center") : el;
  };
  // After every render: another tab of the card has other content, and
  // pictures that load late make it longer.
  useEffect(() => {
    const el = scroller();
    if (el === null || part.current === null) return;
    const check = (): void => {
      setScrolls(el.scrollHeight - el.clientHeight > 4);
      setAbove(el.scrollTop > 4);
      setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
    };
    check();
    el.addEventListener("scroll", check, { passive: true });
    const sizes = new ResizeObserver(check);
    sizes.observe(el);
    for (const c of part.current.children) sizes.observe(c);
    return () => {
      el.removeEventListener("scroll", check);
      sizes.disconnect();
    };
  });
  const down = (): void => {
    const el = scroller();
    el?.scrollBy({ top: el.clientHeight * 0.8, behavior: "smooth" });
  };
  return (
    <div class={own ? "card-scroll own" : "card-scroll"}>
      <div class={`ov-scroll${scrolls ? " scrolls" : ""}${above ? " above" : ""}${more ? " more" : ""}`} ref={part} tabIndex={scrolls ? 0 : undefined}>
        {children}
      </div>
      {more && (
        <div class="ov-more">
          <button class="btn news-more" onClick={down}>
            {L("mehr ▾", "more ▾")}
          </button>
        </div>
      )}
    </div>
  );
}
