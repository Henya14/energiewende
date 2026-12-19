import { describe, expect, it } from "vitest";
import { Game } from "../src/game/game";
import { loadSettings, SAVE_KEY, SETTINGS_KEY } from "../src/game/storage";
import { MapView } from "../src/map/map_view";
import { batteryChargeFraction, MapSprite, nodeSpriteKey } from "../src/map/style_sprites";
import { windSpriteLayout } from "../src/map/styled_wind";
import { drawStyledLine } from "../src/map/styled_line";
import { PICKABLE_STYLES, getStyle } from "../src/scenery/styles";
import { Kind, LineSize } from "../src/sim/config";
import { FakeStorage, seeded } from "./fakes";

describe("visual styles", () => {
  it("offers the original game and three distinct generated styles", () => {
    expect(PICKABLE_STYLES.map((style) => style.id)).toEqual(["original", "cosy", "minimal", "swiss"]);
    expect(getStyle("original").sky.topDay).toEqual([127 / 255, 167 / 255, 201 / 255, 1]);
  });

  it("persists each selection separately from the game save", () => {
    const storage = new FakeStorage();
    const game = new Game(new MapView(), { storage, channel: null, random: seeded(1) });
    expect(game.settings.style).toBe("original");
    for (const style of PICKABLE_STYLES) {
      game.setStyle(style.id);
      expect(loadSettings(storage).style).toBe(style.id);
      expect(new Game(new MapView(), { storage, channel: null, random: seeded(2) }).settings.style).toBe(style.id);
    }
    expect(storage.getItem(SAVE_KEY)).toBeNull();
    game.setStyle("unavailable");
    expect(game.settings.style).toBe("swiss");
    storage.setItem(SETTINGS_KEY, JSON.stringify({ style: "unavailable" }));
    expect(loadSettings(storage).style).toBe("original");
  });

  it("represents the live battery charge as a clamped fraction", () => {
    expect(batteryChargeFraction(0, 10)).toBe(0);
    expect(batteryChargeFraction(5, 10)).toBe(0.5);
    expect(batteryChargeFraction(10, 10)).toBe(1);
    expect(batteryChargeFraction(15, 10)).toBe(1);
    expect(batteryChargeFraction(-1, 10)).toBe(0);
    expect(batteryChargeFraction(1, 0)).toBe(0);
  });

  it("uses the map state artwork without losing rooftop solar on blackout", () => {
    expect(nodeSpriteKey(Kind.HOUSING, 0, 3, 3)).toBe(Kind.HOUSING);
    expect(nodeSpriteKey(Kind.HOUSING, 0, 3, 0)).toBe(MapSprite.HOUSING_DARK);
    expect(nodeSpriteKey(Kind.HOUSING, 1, 3, 0)).toBe(MapSprite.ROOFTOP_SOLAR);
    expect(nodeSpriteKey(Kind.HOUSING, 0, 0, 0)).toBe(Kind.HOUSING);
    expect(nodeSpriteKey(Kind.SOLAR, 0, 0, 0)).toBe(Kind.SOLAR);
    expect(nodeSpriteKey(Kind.WIND, 0, 0, 0)).toBe(Kind.WIND);
  });

  it("aligns measured turbine feet and rotor pivots at multiple map scales", () => {
    const artwork = {
      cosy: { tower: { width: 59, height: 167 }, rotor: { width: 172, height: 154 }, towerHub: [15.5, 20], rotorHub: [86, 97], footX: 29.5 },
      minimal: { tower: { width: 54, height: 136 }, rotor: { width: 144, height: 127 }, towerHub: [12.5, 23], rotorHub: [72, 80], footX: 27 },
      swiss: { tower: { width: 65, height: 146 }, rotor: { width: 150, height: 134 }, towerHub: [16, 20.5], rotorHub: [75, 84], footX: 32.5 },
    } as const;
    for (const [style, art] of Object.entries(artwork)) {
      for (const radius of [6, 12, 24]) {
        const layout = windSpriteLayout(style, art.tower, art.rotor, 100, 120, radius)!;
        expect(layout.towerY + layout.towerHeight).toBeCloseTo(120);
        expect((100 - layout.towerX) / layout.towerWidth * art.tower.width).toBeCloseTo(art.footX, 0);
        expect((layout.hubX - layout.towerX) / layout.towerWidth * art.tower.width).toBeCloseTo(art.towerHub[0], 0);
        expect((layout.hubY - layout.towerY) / layout.towerHeight * art.tower.height).toBeCloseTo(art.towerHub[1], 0);
        expect(-layout.rotorX / layout.rotorWidth * art.rotor.width).toBeCloseTo(art.rotorHub[0], 0);
        expect(-layout.rotorY / layout.rotorHeight * art.rotor.height).toBeCloseTo(art.rotorHub[1], 0);
      }
    }
    expect(windSpriteLayout("original", { width: 1, height: 1 }, { width: 1, height: 1 }, 0, 0, 10)).toBeNull();
  });

  it("uses warm small and medium cables and dark HVDC cables in each new style", () => {
    for (const style of ["cosy", "minimal", "swiss"]) {
      const colors: string[][] = [];
      for (const size of [LineSize.SMALL, LineSize.MEDIUM, LineSize.BIG]) {
        const strokes: string[] = [];
        const ctx: Parameters<typeof drawStyledLine>[0] = {
          strokeStyle: "", lineWidth: 0, lineCap: "butt", lineJoin: "miter",
          save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {},
          stroke() { strokes.push(String(this.strokeStyle)); },
        };
        expect(drawStyledLine(ctx, [{ x: 0, y: 0 }, { x: 1, y: 1 }], style, 10, size)).toBe(true);
        colors.push(strokes);
      }
      expect(colors[0][1]).toBe("#d9b07a");
      expect(colors[1][1]).toBe("#d9b07a");
      expect(colors[0][2]).not.toBe(colors[1][2]);
      expect(colors[2][1]).not.toBe(colors[0][1]);
    }
  });
});
