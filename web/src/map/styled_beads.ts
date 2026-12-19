import * as Config from "../sim/config";
import { circle, context2d, makeCanvas, withAlpha } from "./draw";

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

export const FLOW_BEAD_COLORS = [Config.C_GREEN, Config.C_STORAGE, Config.C_COAL] as const;
export const FLOW_BEAD_GLOWS = ["#3cff7a", "#5cc8ff", "#ff8a3d"] as const;
const BEAD_UNITS = 14;
const BEAD_RADIUS = 4;

const CURATED_STYLES: Readonly<Record<string, { tint: number; pixelated: boolean }>> = {
  cosy: { tint: 0.34, pixelated: true },
  minimal: { tint: 0.4, pixelated: true },
  swiss: { tint: 0.3, pixelated: false },
};

export interface AtlasRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PixelBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The curated energy-bead artwork is cell 6 (second column, second row). */
export function flowBeadAtlasRect(width: number, height: number): AtlasRect {
  return { x: width / 4, y: height / 3, width: width / 4, height: height / 3 };
}

export function isMagentaBackdrop(r: number, g: number, b: number): boolean {
  return r > 190 && b > 165 && g < 95 && r - g > 120 && b - g > 110;
}

function isMagentaFringe(r: number, g: number, b: number): boolean {
  return r > 100 && b > 100 && r - g > 24 && b - g > 24;
}

function nearbyKey(keyMask: Uint8Array, width: number, height: number, x: number, y: number, radius: number): boolean {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      if (keyMask[ny * width + nx]) return true;
    }
  }
  return false;
}

function unmatteAgainstKey(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  radius: number,
): { rgb: [number, number, number]; alpha: number } | null {
  const offset = (y * width + x) * 4;
  const observed = [data[offset], data[offset + 1], data[offset + 2]];
  const key = [255, 0, 255];
  let best: { error: number; alpha: number; rgb: [number, number, number] } | null = null;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const neighbour = (ny * width + nx) * 4;
      const foreground = [data[neighbour], data[neighbour + 1], data[neighbour + 2]];
      if (isMagentaBackdrop(foreground[0], foreground[1], foreground[2]) || isMagentaFringe(foreground[0], foreground[1], foreground[2])) continue;
      const vector = foreground.map((channel, i) => channel - key[i]);
      const delta = observed.map((channel, i) => channel - key[i]);
      const length = vector.reduce((sum, channel) => sum + channel * channel, 0);
      if (length === 0) continue;
      const alpha = delta.reduce((sum, channel, i) => sum + channel * vector[i], 0) / length;
      if (alpha <= 0.04 || alpha >= 1) continue;
      const reconstructed = observed.map((channel, i) => Math.max(0, Math.min(255, Math.round((channel - (1 - alpha) * key[i]) / alpha)))) as [number, number, number];
      const predicted = foreground.map((channel, i) => alpha * channel + (1 - alpha) * key[i]);
      const error = Math.sqrt(predicted.reduce((sum, channel, i) => sum + (channel - observed[i]) ** 2, 0) / 3);
      if (error <= 18 && (best === null || error < best.error)) best = { error, alpha, rgb: reconstructed };
    }
  }
  return best === null ? null : { rgb: best.rgb, alpha: best.alpha };
}

/**
 * Removes the magenta atlas key and de-mattes antialiased boundary pixels.
 * The nearby unkeyed artwork supplies the foreground colour used to recover
 * the original edge colour and coverage instead of retaining a pink fringe.
 */
export function clearMagentaAndFindBounds(data: Uint8ClampedArray, width: number, height: number): PixelBounds | null {
  const original = new Uint8ClampedArray(data);
  const keyMask = new Uint8Array(width * height);
  const queue: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      if (!isMagentaBackdrop(original[offset], original[offset + 1], original[offset + 2])) continue;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        const pixel = y * width + x;
        keyMask[pixel] = 1;
        queue.push(pixel);
      }
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const pixel = queue[head];
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const neighbour = ny * width + nx;
      if (keyMask[neighbour]) continue;
      const offset = neighbour * 4;
      if (!isMagentaBackdrop(original[offset], original[offset + 1], original[offset + 2])) continue;
      keyMask[neighbour] = 1;
      queue.push(neighbour);
    }
  }
  for (let pixel = 0; pixel < keyMask.length; pixel++) {
    if (keyMask[pixel]) data[pixel * 4 + 3] = 0;
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = y * width + x;
      if (keyMask[pixel]) continue;
      const offset = pixel * 4;
      if (!isMagentaFringe(original[offset], original[offset + 1], original[offset + 2])) continue;
      if (!nearbyKey(keyMask, width, height, x, y, 2)) continue;
      const edge = unmatteAgainstKey(original, width, height, x, y, 3);
      if (edge === null) continue;
      data[offset] = edge.rgb[0];
      data[offset + 1] = edge.rgb[1];
      data[offset + 2] = edge.rgb[2];
      data[offset + 3] = Math.round(original[offset + 3] * edge.alpha);
    }
  }

  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      if (data[offset + 3] > 0) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  }
  return right < left || bottom < top ? null : { left, top, right, bottom };
}

/** Tints the artwork without flattening its original shading or transparent edge. */
export function tintBeadPixels(data: Uint8ClampedArray, color: string, amount: number): void {
  const match = /^#([0-9a-f]{6})$/i.exec(color);
  if (!match) throw new Error(`Invalid bead source colour: ${color}`);
  const rgb = [0, 2, 4].map((offset) => Number.parseInt(match[1].slice(offset, offset + 2), 16));
  const tint = Math.max(0, Math.min(1, amount));
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    for (let channel = 0; channel < 3; channel++) {
      data[i + channel] = Math.round(data[i + channel] * (1 - tint) + rgb[channel] * tint);
    }
  }
}

/** Extracts the style's curated energy mark from its existing states atlas. */
export function extractFlowBeadArtwork(sheet: HTMLCanvasElement): HTMLCanvasElement {
  const rect = flowBeadAtlasRect(sheet.width, sheet.height);
  const source = context2d(sheet);
  const cell = source.getImageData(rect.x, rect.y, rect.width, rect.height);
  const bounds = clearMagentaAndFindBounds(cell.data, cell.width, cell.height);
  if (bounds === null) throw new Error("The curated energy-bead artwork is empty");
  const cropped = source.createImageData(bounds.right - bounds.left + 1, bounds.bottom - bounds.top + 1);
  for (let y = 0; y < cropped.height; y++) {
    const from = ((bounds.top + y) * cell.width + bounds.left) * 4;
    cropped.data.set(cell.data.subarray(from, from + cropped.width * 4), y * cropped.width * 4);
  }
  const output = makeCanvas(cropped.width, cropped.height) as HTMLCanvasElement;
  context2d(output).putImageData(cropped, 0, 0);
  return output;
}

/** Loads one of the three curated motifs from the already-shipped state sheets. */
export function loadFlowBeadArtwork(style: string): Promise<HTMLCanvasElement | null> {
  if (!CURATED_STYLES[style] || typeof Image === "undefined") return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const sheet = makeCanvas(image.naturalWidth, image.naturalHeight) as HTMLCanvasElement;
        context2d(sheet).drawImage(image, 0, 0);
        resolve(extractFlowBeadArtwork(sheet));
      } catch (error) {
        reject(error);
      }
    };
    image.onerror = () => reject(new Error(`Failed to load energy-bead artwork for style ${style}`));
    image.src = `${import.meta.env.BASE_URL}styles/${style}/states.png`;
  });
}

function tintedArtwork(artwork: HTMLCanvasElement, color: string, tint: number): HTMLCanvasElement {
  const canvas = makeCanvas(artwork.width, artwork.height) as HTMLCanvasElement;
  const ctx = context2d(canvas);
  ctx.drawImage(artwork, 0, 0);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  tintBeadPixels(image.data, color, tint);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Renders the curated style motif as three source-coloured sprites. The source
 * artwork remains visible under a restrained tint, with its own colour glow.
 */
export function createStyledBeadSprites(style: string, scale: number, artwork: HTMLCanvasElement): Map<string, AnyCanvas> {
  const presentation = CURATED_STYLES[style];
  if (!presentation) return new Map();
  const px = Math.max(4, Math.ceil(BEAD_UNITS * scale));
  const q = px / BEAD_UNITS;
  const maxArtSize = style === "swiss" ? 9.5 : 8.5;
  const artScale = maxArtSize / Math.max(artwork.width, artwork.height);
  const artWidth = artwork.width * artScale;
  const artHeight = artwork.height * artScale;
  const sprites = new Map<string, AnyCanvas>();
  for (let i = 0; i < FLOW_BEAD_COLORS.length; i++) {
    const source = FLOW_BEAD_COLORS[i];
    const glow = FLOW_BEAD_GLOWS[i];
    const canvas = makeCanvas(px, px);
    const ctx = context2d(canvas);
    ctx.setTransform(q, 0, 0, q, 0, 0);
    const center = BEAD_UNITS / 2;
    for (let ring = 5; ring >= 1; ring--) {
      circle(ctx, center, center, BEAD_RADIUS + ring * 0.65, withAlpha(glow, 0.07 + (5 - ring) * 0.025));
    }
    ctx.save();
    ctx.imageSmoothingEnabled = !presentation.pixelated;
    ctx.drawImage(tintedArtwork(artwork, source, presentation.tint), center - artWidth / 2, center - artHeight / 2, artWidth, artHeight);
    ctx.restore();
    sprites.set(source, canvas);
  }
  return sprites;
}

export function hasCuratedBeadArtwork(style: string): boolean {
  return Object.hasOwn(CURATED_STYLES, style);
}
