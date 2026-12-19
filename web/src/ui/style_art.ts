import { useEffect, useRef, useState } from "preact/hooks";

type ArtSheets = Readonly<Record<"map" | "states" | "symbols" | "cards" | "awards" | "countries", string>>;
const cache = new Map<string, Promise<ArtSheets>>();

function cleanSheet(style: string, file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onerror = () => reject(new Error(`Could not load ${file} for style ${style}`));
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("Could not create style artwork canvas");
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        for (let i = 0; i < pixels.data.length; i += 4) {
          const r = pixels.data[i], g = pixels.data[i + 1], b = pixels.data[i + 2];
          if (r > 190 && b > 165 && g < 95 && r - g > 120 && b - g > 110) pixels.data[i + 3] = 0;
        }
        ctx.putImageData(pixels, 0, 0);
        resolve(canvas.toDataURL("image/png"));
      } catch (error) {
        reject(error);
      }
    };
    image.src = `${import.meta.env.BASE_URL}styles/${style}/${file}`;
  });
}

export function loadUiStyleArt(style: string): Promise<ArtSheets> {
  let promise = cache.get(style);
  if (!promise) {
    promise = Promise.all([
      cleanSheet(style, "map.png"), cleanSheet(style, "states.png"),
      cleanSheet(style, "03-symbols.png"), cleanSheet(style, "06-evening-cards.png"),
      cleanSheet(style, "04-interface-and-medals.png"), cleanSheet(style, "07-countries-and-modes.png"),
    ]).then(([map, states, symbols, cards, awards, countries]) => ({ map, states, symbols, cards, awards, countries }));
    cache.set(style, promise);
    void promise.catch(() => cache.delete(style));
  }
  return promise;
}

/** CSS variables stay on the game root, so preview pages do not alter the game. */
export function useUiStyleArt(style: string) {
  const root = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let active = true;
    element.removeAttribute("data-art-ready");
    setFailed(false);
    if (style !== "original") {
      void loadUiStyleArt(style).then((art) => {
        if (!active) return;
        for (const [name, url] of Object.entries(art)) element.style.setProperty(`--art-${name}`, `url("${url}")`);
        element.setAttribute("data-art-ready", "true");
      }).catch((error: unknown) => {
        if (!active) return;
        console.error("Could not load interface artwork", error);
        setFailed(true);
      });
    }
    return () => { active = false; };
  }, [style]);
  return { root, failed };
}
