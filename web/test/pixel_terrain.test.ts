import { describe, expect, it } from "vitest";
import { pixelLand } from "../src/map/pixel_terrain";

describe("pixel map terrain", () => {
  it("snaps outlines without changing the source or losing tiny islands", () => {
    const large = [{ x: 1, y: 1 }, { x: 30, y: 2 }, { x: 28, y: 30 }];
    const island = [{ x: 1, y: 1 }, { x: 3, y: 2 }, { x: 2, y: 4 }];
    const [outline, small] = pixelLand([large, island, []]);
    expect(outline[0]).toEqual({ x: 0, y: 0 });
    expect(outline).toContainEqual({ x: 32, y: 4 });
    expect(outline).toContainEqual({ x: 28, y: 32 });
    expect(outline.every((p, i) => i === 0 || p.x === outline[i - 1].x || p.y === outline[i - 1].y)).toBe(true);
    expect(large[0]).toEqual({ x: 1, y: 1 });
    expect(small).toEqual(island);
  });
});
