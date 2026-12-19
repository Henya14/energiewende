import { useEffect, useRef, useState } from "preact/hooks";
import { WIND_ANCHORS } from "../map/styled_wind";

type ArtSheets = Readonly<Record<"map" | "states" | "symbols" | "cards" | "awards" | "countries" | "extras", string>>
  & { readonly frames: Readonly<Record<string, string>> };
const cache = new Map<string, Promise<ArtSheets>>();

/** How much of its 4x3 cell each sheet's drawings fill after evening out:
 * icons alike, so none looks tiny beside another. `cells` limits it to some
 * cells (the medals; the frames of sheet 04 keep their size). */
const EVEN: Readonly<Record<string, { fill: number; cells?: readonly number[] }>> = {
  "map.png": { fill: 0.86 },
  "states.png": { fill: 0.86 },
  "03-symbols.png": { fill: 0.86 },
  "05-night-numbers-weather.png": { fill: 0.86 },
  "07-countries-and-modes.png": { fill: 0.9 },
  "04-interface-and-medals.png": { fill: 0.92, cells: [9, 10, 11] },
};

/** Medal disc width and disc centre height, as parts of the badge (CSS
 * .badge-art-icon sits on that centre). */
const MEDAL_DISC = 0.84;
const MEDAL_Y = 0.56;

type Box = { left: number; top: number; right: number; bottom: number };

/** The bounds of each 4x3 cell's opaque drawing, read from one pixel pass. */
function cellBoxes(data: Uint8ClampedArray, width: number, height: number): Box[] {
  const w = Math.floor(width / 4), h = Math.floor(height / 3);
  const boxes: Box[] = Array.from({ length: 12 }, () => ({ left: w, top: h, right: -1, bottom: -1 }));
  for (let y = 0; y < h * 3; y++) {
    const row = Math.floor(y / h) * 4, cy = y % h;
    for (let x = 0; x < w * 4; x++) {
      if (data[(y * width + x) * 4 + 3] < 128) continue;
      const box = boxes[row + Math.floor(x / w)], cx = x % w;
      if (cx < box.left) box.left = cx;
      if (cx > box.right) box.right = cx;
      if (cy < box.top) box.top = cy;
      if (cy > box.bottom) box.bottom = cy;
    }
  }
  return boxes;
}

/** The map sheet draws the wind tower (cell 9) and its rotor (cell 10) apart.
 * The interface shows one standing turbine: put the rotor on the tower's hub
 * exactly as the board does (styled_wind.ts), into cell 9. */
function joinTurbine(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, style: string, boxes: Box[], w: number, h: number): void {
  const anchor = WIND_ANCHORS[style];
  const tower = boxes[9], rotor = boxes[10];
  if (!anchor || tower.right < 0 || rotor.right < 0) return;
  const tw = tower.right - tower.left + 1, th = tower.bottom - tower.top + 1;
  const rw = rotor.right - rotor.left + 1, rh = rotor.bottom - rotor.top + 1;
  // Board geometry with the tower at its own pixel size: radius = th / 1.8.
  const radius = Math.max(th / 1.8, tw / 2);
  const towerScale = Math.min(radius * 2 / tw, radius * 1.8 / th);
  const rotorW = radius * 1.8, rotorH = rotorW * rh / rw;
  const hubX = tw * towerScale * anchor.hubX, hubY = th * towerScale * anchor.hubY;
  const rotorX = hubX - rotorW * anchor.rotorX, rotorY = hubY - rotorH * anchor.rotorY;
  const left = Math.min(0, rotorX), top = Math.min(0, rotorY);
  const right = Math.max(tw * towerScale, rotorX + rotorW), bottom = Math.max(th * towerScale, rotorY + rotorH);
  const scale = Math.min(w * 0.86 / (right - left), h * 0.86 / (bottom - top));
  const x0 = (9 % 4) * w + (w - (right - left) * scale) / 2 - left * scale;
  const y0 = Math.floor(9 / 4) * h + (h - (bottom - top) * scale) / 2 - top * scale;
  ctx.clearRect((9 % 4) * w, Math.floor(9 / 4) * h, w, h);
  ctx.drawImage(source, (9 % 4) * w + tower.left, Math.floor(9 / 4) * h + tower.top, tw, th,
    x0, y0, tw * towerScale * scale, th * towerScale * scale);
  ctx.drawImage(source, (10 % 4) * w + rotor.left, Math.floor(10 / 4) * h + rotor.top, rw, rh,
    x0 + rotorX * scale, y0 + rotorY * scale, rotorW * scale, rotorH * scale);
}

/** Scale each chosen cell's drawing to fill its cell alike, centred. */
function evenOut(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, boxes: Box[], fill: number, cells: readonly number[], style: string, file: string): void {
  const w = Math.floor(canvas.width / 4), h = Math.floor(canvas.height / 3);
  // One copy of the sheet to draw from while the cells are redrawn in place.
  const source = document.createElement("canvas");
  source.width = canvas.width;
  source.height = canvas.height;
  source.getContext("2d")?.drawImage(canvas, 0, 0);
  for (const i of cells) {
    const box = boxes[i];
    if (box.right < 0) continue;
    if (file === "map.png" && i === 10) continue;
    if (file === "map.png" && i === 9) {
      joinTurbine(ctx, source, style, boxes, w, h);
      continue;
    }
    const x0 = (i % 4) * w, y0 = Math.floor(i / 4) * h;
    const sw = box.right - box.left + 1, sh = box.bottom - box.top + 1;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, w, h);
    ctx.clip();
    ctx.clearRect(x0, y0, w, h);
    if (file.startsWith("04-")) {
      // A medal: its disc as wide as the empty badge's, a little below the
      // middle where the badge draws the family's picture; the ribbon above
      // may run out of the cell.
      const scale = w * MEDAL_DISC / sw;
      const disc = sh - sw / 2;
      ctx.drawImage(source, x0 + box.left, y0 + box.top, sw, sh, x0 + (w - sw * scale) / 2, y0 + h * MEDAL_Y - disc * scale, sw * scale, sh * scale);
    } else {
      const scale = Math.min(w * fill / sw, h * fill / sh);
      ctx.drawImage(source, x0 + box.left, y0 + box.top, sw, sh, x0 + (w - sw * scale) / 2, y0 + (h - sh * scale) / 2, sw * scale, sh * scale);
    }
    ctx.restore();
  }
}

/** A blob URL for the canvas: encoding runs off the main thread, and the CSS
 * variables hold a short URL instead of megabytes of base64. */
function blobUrl(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(URL.createObjectURL(blob)) : reject(new Error("Could not encode style artwork")), "image/png");
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${src}`));
    image.src = src;
  });
}

/** Draw a sheet, drop its magenta backdrop and even out its cells. One pixel
 * read and one write per sheet. */
async function cleanSheet(file: string, loading: Promise<HTMLImageElement>): Promise<{ canvas: HTMLCanvasElement; pixels: ImageData }> {
  const image = await loading;
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Could not create style artwork canvas");
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data;
  // The country paintings and the frames blur the backdrop into their edges.
  const blurred = file.startsWith("07-") || file.startsWith("04-");
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (r > 190 && b > 165 && g < 95 && r - g > 120 && b - g > 110) data[i + 3] = 0;
    else if (blurred && r > 150 && b > 120 && r - g > 60 && b - g > 50) data[i + 3] = 0;
  }
  ctx.putImageData(pixels, 0, 0);
  return { canvas, pixels };
}

async function sheetUrl(style: string, file: string, loading: Promise<HTMLImageElement>): Promise<string> {
  const { canvas, pixels } = await cleanSheet(file, loading);
  const even = EVEN[file];
  if (even) {
    const ctx = canvas.getContext("2d");
    if (ctx) evenOut(ctx, canvas, cellBoxes(pixels.data, canvas.width, canvas.height), even.fill, even.cells ?? [...Array(12).keys()], style, file);
  }
  return blobUrl(canvas);
}

/** The frames and buttons of sheet 04, in cell order (4x3, the medals follow). */
const FRAMES = ["panel", "card", "slot", "slot-alert", "btn-primary", "btn-dark", "btn-light", "plate"] as const;

function longestRun(length: number, filled: (i: number) => boolean): [number, number] {
  let best: [number, number] = [0, -1];
  let start = -1;
  for (let i = 0; i <= length; i++) {
    const on = i < length && filled(i);
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      if (i - start > best[1] - best[0] + 1) best = [start, i - 1];
      start = -1;
    }
  }
  return best;
}

/** Cut each frame to its own picture, for CSS border-image (--ui-panel, ...),
 * from the cleaned sheet's pixels before its medals are evened out. */
function cutFrames(canvas: HTMLCanvasElement, pixels: ImageData): Promise<Record<string, string>> {
  const w = Math.floor(canvas.width / 4);
  const h = Math.floor(canvas.height / 3);
  // Some pieces reach a little past their grid cell, so look around it.
  const pad = 12;
  const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < canvas.width && y < canvas.height
    && pixels.data[(y * canvas.width + x) * 4 + 3] >= 128;
  return Promise.all(FRAMES.map(async (name, i): Promise<[string, string] | null> => {
    const x0 = (i % 4) * w - pad, y0 = Math.floor(i / 4) * h - pad;
    const cw = w + 2 * pad, ch = h + 2 * pad;
    // The piece is the widest unbroken run; a neighbour's sliver is narrow.
    const [left, right] = longestRun(cw, (x) => { for (let y = 0; y < ch; y++) if (opaque(x0 + x, y0 + y)) return true; return false; });
    const [top, bottom] = longestRun(ch, (y) => { for (let x = left; x <= right; x++) if (opaque(x0 + x, y0 + y)) return true; return false; });
    if (right < left || bottom < top) return null;
    const out = document.createElement("canvas");
    out.width = right - left + 1;
    out.height = bottom - top + 1;
    out.getContext("2d")?.drawImage(canvas, x0 + left, y0 + top, out.width, out.height, 0, 0, out.width, out.height);
    return [name, await blobUrl(out)];
  })).then((pairs) => Object.fromEntries(pairs.filter((pair): pair is [string, string] => pair !== null)));
}

/** The interface sheet: frames cut first, then the medals evened out. */
async function awardSheet(style: string, loading: Promise<HTMLImageElement>): Promise<{ awards: string; frames: Record<string, string> }> {
  const file = "04-interface-and-medals.png";
  const { canvas, pixels } = await cleanSheet(file, loading);
  const frames = await cutFrames(canvas, pixels);
  const ctx = canvas.getContext("2d");
  const even = EVEN[file];
  if (ctx) evenOut(ctx, canvas, cellBoxes(pixels.data, canvas.width, canvas.height), even.fill, even.cells ?? [], style, file);
  return { awards: await blobUrl(canvas), frames };
}

/** Each sheet waits for the next frame, so switching style never holds the
 * page for all seven pixel passes at once. */
const nextFrame = (): Promise<void> => new Promise((resolve) => {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => resolve());
  else setTimeout(resolve, 0);
});

const SHEET_FILES = ["map.png", "states.png", "03-symbols.png", "06-evening-cards.png", "04-interface-and-medals.png",
  "07-countries-and-modes.png", "05-night-numbers-weather.png"];

export function loadUiStyleArt(style: string): Promise<ArtSheets> {
  let promise = cache.get(style);
  if (!promise) {
    // All pictures download at once; the pixel work then runs one sheet per frame.
    const images = new Map(SHEET_FILES.map((file) => {
      const loading = loadImage(`${import.meta.env.BASE_URL}styles/${style}/${file}`);
      loading.catch(() => undefined);
      return [file, loading] as const;
    }));
    const image = (file: string) => images.get(file) ?? loadImage(`${import.meta.env.BASE_URL}styles/${style}/${file}`);
    promise = (async () => {
      const sheet = async (file: string) => { await nextFrame(); return sheetUrl(style, file, image(file)); };
      const map = await sheet("map.png");
      const states = await sheet("states.png");
      const symbols = await sheet("03-symbols.png");
      const cards = await sheet("06-evening-cards.png");
      await nextFrame();
      const { awards, frames } = await awardSheet(style, image("04-interface-and-medals.png"));
      const countries = await sheet("07-countries-and-modes.png");
      const extras = await sheet("05-night-numbers-weather.png");
      return { map, states, symbols, cards, awards, countries, extras, frames };
    })();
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
        const { frames, ...sheets } = art;
        for (const [name, url] of Object.entries(sheets)) element.style.setProperty(`--art-${name}`, `url("${url}")`);
        for (const [name, url] of Object.entries(frames)) element.style.setProperty(`--ui-${name}`, `url("${url}")`);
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
