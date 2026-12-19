import { Kind } from "../sim/config";

type SpriteCanvas = HTMLCanvasElement;
export type SpriteSet = ReadonlyMap<number, SpriteCanvas>;

export const MapSprite = {
  ROTOR: -1,
  ROOFTOP_SOLAR: -2,
  SOLAR_NIGHT: -3,
  LINE_SMALL: -4,
  LINE_MEDIUM: -5,
  LINE_BIG: -6,
  LINE_BROKEN: -7,
  PLANT_BROKEN: -8,
  DEMAND_WARNING: -9,
  HOUSING_DARK: -10,
} as const;

export function batteryChargeFraction(stored: number, capacity: number): number {
  if (!Number.isFinite(stored) || !Number.isFinite(capacity) || capacity <= 0) return 0;
  return Math.max(0, Math.min(1, stored / capacity));
}

const MAP_CELLS = [
  Kind.INDUSTRY, Kind.HOUSING, Kind.COAL, Kind.GAS,
  Kind.NUCLEAR, Kind.BATTERY, Kind.HUB, Kind.ELECTROLYSER,
  Kind.IMPORT, Kind.WIND, MapSprite.ROTOR, Kind.SOLAR,
];

const TOWN_CELLS: readonly number[] = [Kind.HOUSING, Kind.INDUSTRY, Kind.COAL, Kind.GAS];

const STATE_CELLS: readonly (number | null)[] = [
  MapSprite.ROOFTOP_SOLAR, MapSprite.SOLAR_NIGHT, MapSprite.LINE_SMALL, MapSprite.LINE_MEDIUM,
  MapSprite.LINE_BIG, null, null, null,
  MapSprite.LINE_BROKEN, MapSprite.PLANT_BROKEN, MapSprite.DEMAND_WARNING, MapSprite.HOUSING_DARK,
];

export function nodeSpriteKey(kind: number, rooftopPv: number, demand: number, delivered: number): number {
  if (kind === Kind.HOUSING) {
    if (rooftopPv > 0) return MapSprite.ROOFTOP_SOLAR;
    if (demand > 0.001 && delivered <= 0.001) return MapSprite.HOUSING_DARK;
  }
  return kind;
}

/** Split the generated 4x3 sheet and remove its magenta backdrop. */
export function extractSprites(image: HTMLImageElement, cells: readonly (number | null)[] = MAP_CELLS, fringe = false): SpriteSet {
  const source = document.createElement("canvas");
  source.width = image.naturalWidth;
  source.height = image.naturalHeight;
  const ctx = source.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Cannot create sprite extraction canvas");
  ctx.drawImage(image, 0, 0);
  const cellW = Math.floor(source.width / 4);
  const cellH = Math.floor(source.height / 3);
  const sprites = new Map<number, SpriteCanvas>();
  cells.forEach((kind, index) => {
    if (kind === null) return;
    const data = ctx.getImageData(index % 4 * cellW, Math.floor(index / 4) * cellH, cellW, cellH);
    let left = cellW, right = -1, top = cellH, bottom = -1;
    for (let y = 0; y < cellH; y++) {
      for (let x = 0; x < cellW; x++) {
        const offset = (y * cellW + x) * 4;
        const [r, g, b] = data.data.subarray(offset, offset + 3);
        if (r > 190 && b > 165 && g < 95 && r - g > 120 && b - g > 110) {
          data.data[offset + 3] = 0;
        } else {
          left = Math.min(left, x); right = Math.max(right, x);
          top = Math.min(top, y); bottom = Math.max(bottom, y);
        }
      }
    }
    if (right < left || bottom < top) throw new Error(`Sprite ${index + 1} is empty`);
    const full = document.createElement("canvas");
    full.width = cellW; full.height = cellH;
    const fullCtx = full.getContext("2d");
    if (!fullCtx) throw new Error("Cannot create sprite canvas");
    fullCtx.putImageData(data, 0, 0);
    const sprite = document.createElement("canvas");
    sprite.width = right - left + 1;
    sprite.height = bottom - top + 1;
    const spriteCtx = sprite.getContext("2d");
    if (!spriteCtx) throw new Error("Cannot create sprite canvas");
    spriteCtx.drawImage(full, left, top, sprite.width, sprite.height, 0, 0, sprite.width, sprite.height);
    if (fringe) dropEdgeFringe(sprite);
    measureAnchor(sprite);
    sprites.set(kind, sprite);
  });
  return sprites;
}

/** Where each sprite's drawing has its weight (alpha-weighted centre of its
 * pixels), in sprite pixels. Pictures are placed by this point, not by their
 * box: a tall chimney or a coal heap no longer pushes the building off the
 * middle of its ring, glow and line ends. */
const ANCHORS = new WeakMap<SpriteCanvas, { x: number; y: number }>();

export function spriteAnchor(sprite: SpriteCanvas): { x: number; y: number } {
  return ANCHORS.get(sprite) ?? { x: sprite.width / 2, y: sprite.height / 2 };
}

function measureAnchor(sprite: SpriteCanvas): void {
  const ctx = sprite.getContext("2d", { willReadFrequently: true });
  if (!ctx || sprite.width === 0 || sprite.height === 0) return;
  const data = ctx.getImageData(0, 0, sprite.width, sprite.height).data;
  let sx = 0, sy = 0, sum = 0;
  for (let y = 0; y < sprite.height; y++) {
    for (let x = 0; x < sprite.width; x++) {
      const a = data[(y * sprite.width + x) * 4 + 3];
      if (a === 0) continue;
      sx += (x + 0.5) * a; sy += (y + 0.5) * a; sum += a;
    }
  }
  if (sum > 0) ANCHORS.set(sprite, { x: sx / sum, y: sy / sum });
}

/** The generated sheets blur their magenta backdrop into a purple rim: peel
 * pinkish pixels that touch the outside, a few layers deep. Purple inside a
 * picture stays, as it does not touch the outside. */
function dropEdgeFringe(sprite: SpriteCanvas, layers = 3): void {
  const ctx = sprite.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  const { width, height } = sprite;
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  const clear = (x: number, y: number) => x < 0 || y < 0 || x >= width || y >= height || data[(y * width + x) * 4 + 3] === 0;
  for (let layer = 0; layer < layers; layer++) {
    const peel: number[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (data[i + 3] === 0) continue;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if (!(r - g > 28 && b - g > 28)) continue;
        if (clear(x - 1, y) || clear(x + 1, y) || clear(x, y - 1) || clear(x, y + 1)) peel.push(i);
      }
    }
    if (peel.length === 0) break;
    for (const i of peel) data[i + 3] = 0;
  }
  ctx.putImageData(image, 0, 0);
}

/** JPEG sheets blur the magenta backdrop into the outline: drop those pinkish
 * pixels. Only for art with no purple of its own (the mountains). */
export function dropFringe(sprite: SpriteCanvas): SpriteCanvas {
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;
  const data = ctx.getImageData(0, 0, sprite.width, sprite.height);
  for (let i = 0; i < data.data.length; i += 4) {
    const [r, g, b] = data.data.subarray(i, i + 3);
    if (r - g > 28 && b - g > 28) data.data[i + 3] = 0;
  }
  ctx.putImageData(data, 0, 0);
  return sprite;
}

export function loadStyleSprites(style: string): Promise<SpriteSet> {
  const load = (name: string, cells: readonly (number | null)[], fringe = false): Promise<SpriteSet> =>
    new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        try { resolve(extractSprites(image, cells, fringe)); }
        catch (error) { reject(error); }
      };
      image.onerror = () => reject(new Error(`Failed to load ${name} artwork for style ${style}`));
      image.src = `${import.meta.env.BASE_URL}styles/${style}/${name}.png`;
    });
  // Minimal's concept map shows whole streets and works, from the numbers sheet.
  const towns = style === "minimal" ? load("05-night-numbers-weather", TOWN_CELLS, true) : Promise.resolve(new Map<number, SpriteCanvas>());
  // The sheets' magenta backdrop bleeds a purple rim into every outline.
  return Promise.all([load("map", MAP_CELLS, true), load("states", STATE_CELLS), towns])
    .then(([map, states, detailed]) => new Map([...map, ...states, ...detailed]));
}
