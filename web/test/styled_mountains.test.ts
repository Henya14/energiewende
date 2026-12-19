import { describe, expect, it } from "vitest";
import { drawStyledMountains } from "../src/map/styled_mountains";

type Command = [string, ...unknown[]];

function recordingContext(): { ctx: CanvasRenderingContext2D; commands: Command[] } {
  const commands: Command[] = [];
  const target: Record<string, unknown> = {};
  for (const name of ["save", "restore", "beginPath", "moveTo", "lineTo", "closePath", "clip", "fill", "stroke", "fillRect"]) {
    target[name] = (...args: unknown[]) => commands.push([name, ...args]);
  }
  const ctx = new Proxy(target, {
    set(object, name, value) {
      commands.push([String(name), value]);
      object[String(name)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, commands };
}

const land = [[{ x: 0, y: 0 }, { x: 90, y: 0 }, { x: 90, y: 80 }, { x: 0, y: 80 }]];
const mountain = [[{ x: 10, y: 20 }, { x: 80, y: 12 }, { x: 85, y: 50 }, { x: 15, y: 60 }]];

describe("generated mountain rendering", () => {
  it("does not touch the context for original or unrecognised styles", () => {
    const { ctx, commands } = recordingContext();
    expect(drawStyledMountains(ctx, mountain, land, "original")).toBe(false);
    expect(drawStyledMountains(ctx, mountain, land, "unknown")).toBe(false);
    expect(commands).toEqual([]);
  });

  it.each(["cosy", "minimal", "swiss"])("%s clips all artwork to land and each mountain, restoring canvas state", (style) => {
    const { ctx, commands } = recordingContext();
    expect(drawStyledMountains(ctx, mountain, land, style)).toBe(true);
    const names = commands.map(([name]) => name);
    expect(names[0]).toBe("save");
    expect(names.filter((name) => name === "clip")).toHaveLength(2);
    expect(names.indexOf("fill")).toBeGreaterThan(names.lastIndexOf("clip"));
    expect(names[names.length - 1]).toBe("restore");
    expect(commands).toContainEqual(["moveTo", 0, 0]);
    expect(commands).toContainEqual(["moveTo", 10, 20]);
    for (const [name, value] of commands) {
      if (name === "fillStyle" || name === "strokeStyle") expect(String(value)).not.toContain("NaN");
    }
  });

  it("renders distinct, repeatable detail for each style", () => {
    const render = (style: string): Command[] => {
      const { ctx, commands } = recordingContext();
      drawStyledMountains(ctx, mountain, land, style);
      return commands;
    };
    const cosy = render("cosy"), minimal = render("minimal"), swiss = render("swiss");
    expect(render("cosy")).toEqual(cosy);
    expect(cosy.filter(([name]) => name === "fill").length).toBeGreaterThan(1);
    expect(minimal.some(([name]) => name === "fillRect")).toBe(true);
    expect(swiss.some(([name, value]) => name === "lineWidth" && value === 0.8)).toBe(true);
    expect(swiss.some(([name]) => name === "fillRect")).toBe(false);
    expect(minimal).not.toEqual(swiss);
  });

  it("handles islands, multiple pieces, empty land and malformed geometry", () => {
    const { ctx, commands } = recordingContext();
    const island = [{ x: 100, y: 0 }, { x: 130, y: 0 }, { x: 120, y: 30 }];
    drawStyledMountains(ctx, [mountain[0], island, [{ x: NaN, y: 0 }, ...island]], [...land, island], "swiss");
    expect(commands.filter(([name]) => name === "clip")).toHaveLength(4);
    expect(commands).toContainEqual(["moveTo", 100, 0]);
    const empty = recordingContext();
    expect(drawStyledMountains(empty.ctx, mountain, [], "cosy")).toBe(true);
    expect(empty.commands).toEqual([]);
  });
});
