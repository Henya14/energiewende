import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import {
  clearMagentaAndFindBounds,
  createStyledBeadSprites,
  flowBeadAtlasRect,
  FLOW_BEAD_COLORS,
  FLOW_BEAD_GLOWS,
  hasCuratedBeadArtwork,
  isMagentaBackdrop,
  tintBeadPixels,
} from "../src/map/styled_beads";

describe("curated flow-bead artwork", () => {
  it("points at the energy mark cell in the existing states atlas", () => {
    expect(flowBeadAtlasRect(1152, 864)).toEqual({ x: 288, y: 288, width: 288, height: 288 });
  });

  it("recognizes and clears only the magenta atlas key", () => {
    const pixels = new Uint8ClampedArray([
      255, 0, 255, 255,
      60, 200, 150, 255,
      190, 100, 125, 255,
    ]);
    expect(isMagentaBackdrop(255, 0, 255)).toBe(true);
    expect(isMagentaBackdrop(60, 200, 150)).toBe(false);
    expect(clearMagentaAndFindBounds(pixels, 3, 1)).toEqual({ left: 1, top: 0, right: 2, bottom: 0 });
    expect([...pixels.filter((_value, index) => index % 4 === 3)]).toEqual([0, 255, 255]);
  });

  it("de-mattes antialiased magenta edges back to the source colour and coverage", () => {
    const source = [120, 75, 35];
    const alpha = 0.6;
    const blended = source.map((channel, index) => Math.round(channel * alpha + [255, 0, 255][index] * (1 - alpha)));
    const pixels = new Uint8ClampedArray([
      255, 0, 255, 255,
      ...blended, 255,
      ...source, 255,
    ]);

    expect(clearMagentaAndFindBounds(pixels, 3, 1)).toEqual({ left: 1, top: 0, right: 2, bottom: 0 });
    expect([...pixels.slice(4, 8)]).toEqual([...source, 153]);
    expect([...pixels.slice(0, 4)]).toEqual([255, 0, 255, 0]);
  });

  it("preserves magenta-coloured artwork that is not touching the keyed backdrop", () => {
    const artwork = new Uint8ClampedArray(3 * 3 * 4);
    for (let i = 0; i < artwork.length; i += 4) artwork.set([40, 80, 40, 255], i);
    artwork.set([210, 60, 190, 255], (4 * 4));
    clearMagentaAndFindBounds(artwork, 3, 3);
    expect([...artwork.slice(16, 20)]).toEqual([210, 60, 190, 255]);
  });

  it("preserves alpha and style shading while tinting each source distinctly", () => {
    const original = new Uint8ClampedArray([40, 80, 120, 255, 250, 240, 230, 0]);
    tintBeadPixels(original, Config.C_GREEN, 0.5);
    expect([...original]).toEqual([52, 119, 107, 255, 250, 240, 230, 0]);
    expect(FLOW_BEAD_COLORS).toEqual([Config.C_GREEN, Config.C_STORAGE, Config.C_COAL]);
    expect(new Set(FLOW_BEAD_COLORS).size).toBe(3);
    expect(FLOW_BEAD_GLOWS).toEqual(["#3cff7a", "#5cc8ff", "#ff8a3d"]);
  });

  it("uses bespoke artwork for the three curated styles, not Original", () => {
    expect(["cosy", "minimal", "swiss"].every(hasCuratedBeadArtwork)).toBe(true);
    expect(hasCuratedBeadArtwork("original")).toBe(false);
    expect(hasCuratedBeadArtwork("unknown")).toBe(false);
  });

  it("does not create curated sprites for Original or an unsupported style", () => {
    const art = {} as HTMLCanvasElement;
    expect(createStyledBeadSprites("original", 1, art).size).toBe(0);
    expect(createStyledBeadSprites("other", 1, art).size).toBe(0);
  });
});
