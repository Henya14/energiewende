import { afterEach, describe, expect, it, vi } from "vitest";
import { H, LAYERS, W, hill, minimalCelestialPosition, minimalIsSun, skyColors, sceneryHour } from "../src/scenery/model";
import { Scenery } from "../src/scenery/scenery";
import type { Sim } from "../src/sim/sim";

type Call = { name: string; args: number[]; style: unknown; alpha: number };

function context() {
  const calls: Call[] = [];
  const ctx = {
    fillStyle: "" as unknown,
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    createLinearGradient: () => ({ addColorStop: () => {} }),
  } as Record<string, unknown>;
  for (const name of ["setTransform", "clearRect", "drawImage", "save", "restore", "beginPath", "rect", "clip", "moveTo", "lineTo", "closePath", "fill", "fillRect", "arc", "quadraticCurveTo", "stroke"]) {
    ctx[name] = (...args: number[]) => calls.push({ name, args, style: ctx.fillStyle, alpha: ctx.globalAlpha as number });
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

function canvas() {
  const result = context();
  return {
    width: 300, height: 150,
    getContext: () => result.ctx,
    addEventListener: () => {},
    ...result,
  };
}

type Internals = {
  drawSky(ctx: CanvasRenderingContext2D, day: number): void;
  drawTowers(ctx: CanvasRenderingContext2D, layer: number, col: readonly [number, number, number, number], day: number): void;
  drawBackground(image: HTMLImageElement, day: number): void;
  hillPoints(layer: number): number[];
  drawMinimalCelestial(ctx: CanvasRenderingContext2D): void;
};

function setup(style: string) {
  vi.stubGlobal("document", { createElement: () => canvas() });
  const surface = canvas();
  const scenery = new Scenery(surface as unknown as HTMLCanvasElement, style);
  scenery.resize(W, H, 1);
  return { scenery, surface, internal: scenery as unknown as Internals };
}

afterEach(() => vi.unstubAllGlobals());

describe("scenery rendering", () => {
  it("never draws both original celestial bodies, including during transitions", () => {
    const { internal } = setup("original");
    for (const day of [0, 0.25, 0.49, 0.5, 0.51, 0.75, 1]) {
      const { ctx, calls } = context();
      internal.drawSky(ctx, day);
      const radii = calls.filter((call) => call.name === "arc").map((call) => call.args[2]);
      expect(radii.includes(22)).toBe(day > 0.5);
      expect(radii.includes(20)).toBe(day < 0.5);
    }
  });

  it("draws dithered pixel skies that change with the hour, over stepped hills", () => {
    for (const style of ["cosy", "minimal"]) {
      const skies: unknown[][] = [];
      for (const hour of [0, 6, 12, 18]) {
        const { scenery, internal } = setup(style);
        scenery.frame(0, { hourOfDay: () => hour, wind: () => 0.5 } as Sim);
        const { ctx, calls } = context();
        internal.drawSky(ctx, 1);
        const fills = calls.filter((call) => call.name === "fillRect");
        expect(fills.filter((call) => call.args[2] === 3 && call.args[3] === 3).length).toBeGreaterThan(200);
        skies.push(fills.slice(0, 7).map((call) => call.style));
        expect(internal.hillPoints(0).filter((_, i) => i % 2 === 1).every((y) => y % 4 === 0)).toBe(true);
      }
      expect(new Set(skies.map((sky) => sky.join())).size).toBe(4);
    }
  });

  it("draws one moving pixel body with a circular dither halo", () => {
    const { scenery, internal } = setup("minimal");
    for (const [hour, sun] of [[8, true], [12, true], [22, false], [2, false]] as const) {
      const sim = { hourOfDay: () => hour, wind: () => 0.5 } as Sim;
      scenery.frame(0, sim);
      const { ctx, calls } = context();
      internal.drawMinimalCelestial(ctx);
      const pixels = calls.filter((call) => call.name === "fillRect" || call.name === "rect");
      const pos = minimalCelestialPosition(hour, sun);
      expect(pixels.some((call) => call.args[2] === 1)).toBe(true);
      expect(pixels.some((call) => call.name === "rect")).toBe(true);
      expect(pixels.every((call) => (call.style as string).startsWith(sun ? "rgba(255,233,155," : "rgba(232,236,216,"))).toBe(true);
      expect(pixels.every((call) => Math.hypot(call.args[0] - pos.x, call.args[1] - pos.y) <= 50)).toBe(true);
    }
  });

  it("repaints as the clock moves and keeps the clouds drifting in between", () => {
    const { scenery, surface } = setup("minimal");
    let hour = 9;
    const sim = { hourOfDay: () => hour, wind: () => 0.5 } as Sim;
    expect(scenery.frame(0, sim)).toBe(true);
    surface.calls.length = 0;
    expect(scenery.frame(0.1, sim)).toBe(false);
    expect(surface.calls.some((call) => call.name === "drawImage")).toBe(true);
    hour = 15;
    expect(scenery.frame(0, sim)).toBe(true);
    expect(minimalCelestialPosition(9, true)).not.toEqual(minimalCelestialPosition(15, true));
    expect(minimalCelestialPosition(22, false)).not.toEqual(minimalCelestialPosition(2, false));
    expect(sceneryHour(0, 0, null)).toBe(12);
    expect(sceneryHour(0, 0.5, null)).toBe(0);
  });

  it("keeps the outgoing and incoming bodies outside the viewport at handover", () => {
    for (const hour of [5.5, 18.5]) {
      const { scenery, internal } = setup("minimal");
      scenery.frame(0, { hourOfDay: () => hour, wind: () => 0.5 } as Sim);
      const { ctx, calls } = context();
      internal.drawMinimalCelestial(ctx);
      expect(calls.filter((call) => call.name === "rect" || call.name === "fillRect")
        .every((call) => call.args[1] > H)).toBe(true);
    }
  });

  it("changes the sky colours without a jump, midnight included", () => {
    const channels = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    for (const style of ["cosy", "minimal"] as const) {
      for (let hour = 0; hour < 24; hour += 1 / 12) {
        const now = skyColors(style, hour).flatMap(channels), next = skyColors(style, hour + 1 / 12).flatMap(channels);
        now.forEach((value, i) => expect(Math.abs(next[i] - value)).toBeLessThan(16));
      }
    }
  });

  it("takes opposite sunrise and sunset paths and exits before the other body rises", () => {
    expect(minimalIsSun(5.49)).toBe(false);
    expect(minimalIsSun(5.5)).toBe(true);
    expect(minimalIsSun(18.49)).toBe(true);
    expect(minimalIsSun(18.5)).toBe(false);
    expect(minimalCelestialPosition(5.5, true).y).toBeGreaterThan(H + 50);
    expect(minimalCelestialPosition(6, true).y).toBeGreaterThan(minimalCelestialPosition(7, true).y);
    expect(minimalCelestialPosition(17, true).y).toBeLessThan(minimalCelestialPosition(18, true).y);
    expect(minimalCelestialPosition(18.5, true).y).toBeGreaterThan(H + 50);
    expect(minimalCelestialPosition(18.5, false).y).toBeGreaterThan(H + 50);
    expect(minimalCelestialPosition(19, false).y).toBeGreaterThan(minimalCelestialPosition(20, false).y);
    expect(minimalCelestialPosition(4, false).y).toBeLessThan(minimalCelestialPosition(5, false).y);
    expect(minimalCelestialPosition(5.5, false).y).toBeGreaterThan(H + 50);
  });

  it("invalidates the cached sky on clock changes even at identical daylight", () => {
    const { scenery } = setup("minimal");
    let hour = 16;
    const sim = { hourOfDay: () => hour, wind: () => 0.5 } as Sim;
    expect(scenery.frame(0, sim)).toBe(true);
    expect(scenery.frame(0, sim)).toBe(false);
    hour = 17;
    expect(scenery.frame(0, sim)).toBe(true);
    expect(scenery.frame(0, sim)).toBe(false);
    hour = 7;
    expect(scenery.frame(0, sim)).toBe(true);
  });

  it("turns the Swiss paper navy at night and moves one body along the arc", () => {
    const bodies: number[][] = [];
    const papers: unknown[] = [];
    for (const hour of [8, 16, 23]) {
      const { scenery, surface } = setup("swiss");
      scenery.frame(0, { hourOfDay: () => hour, wind: () => 0.5 } as Sim);
      papers.push(surface.calls.find((call) => call.name === "fillRect")!.style);
      bodies.push(surface.calls.filter((call) => call.name === "arc" && call.args[2] > 8).at(hour === 23 ? -2 : -1)!.args);
    }
    expect(papers[2]).not.toEqual(papers[0]);
    expect(bodies[1][0]).toBeGreaterThan(bodies[0][0]);
  });

  it("roots each tower in its own hill and reuses cached layers after resizing", () => {
    const { scenery, internal, surface } = setup("minimal");
    for (let layer = 0; layer < LAYERS.length; layer++) {
      const { ctx, calls } = context();
      internal.drawTowers(ctx, layer, [1, 1, 1, 1], 1);
      const starts = calls.filter((call) => call.name === "moveTo");
      const turbines = scenery.model.turbines.filter((t) => t.layer === layer);
      expect(starts).toHaveLength(turbines.length);
      starts.forEach((start, i) => {
        expect(start.args[1]).toBeGreaterThan(hill(LAYERS[layer], turbines[i].x) + 2);
      });
    }
    expect(scenery.frame(0.016, null)).toBe(true);
    surface.calls.length = 0;
    scenery.resize(W, H, 1);
    expect(scenery.frame(0.016, null)).toBe(false);
    expect(surface.calls.some((call) => call.name === "clip")).toBe(true);
    scenery.resize(390, 844, 3);
    expect(scenery.frame(0.016, null)).toBe(true);
    scenery.resize(2400, 720, 1);
    expect(scenery.frame(0.016, null)).toBe(true);
    scenery.setStyle("original");
    expect(scenery.frame(0.016, null)).toBe(true);
    scenery.setStyle("minimal");
    expect(scenery.frame(0.016, null)).toBe(true);
    expect(scenery.frame(0.016, null)).toBe(false);
  });
});
