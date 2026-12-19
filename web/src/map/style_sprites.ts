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
export function extractSprites(image: HTMLImageElement, cells: readonly (number | null)[] = MAP_CELLS): SpriteSet {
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
    sprites.set(kind, sprite);
  });
  return sprites;
}

export function loadStyleSprites(style: string): Promise<SpriteSet> {
  const load = (name: string, cells: readonly (number | null)[]): Promise<SpriteSet> =>
    new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        try { resolve(extractSprites(image, cells)); }
        catch (error) { reject(error); }
      };
      image.onerror = () => reject(new Error(`Failed to load ${name} artwork for style ${style}`));
      image.src = `${import.meta.env.BASE_URL}styles/${style}/${name}.png`;
    });
  return Promise.all([load("map", MAP_CELLS), load("states", STATE_CELLS)])
    .then(([map, states]) => new Map([...map, ...states]));
}
