// The one-time style chooser: everyone picks once, then it stays away.
import { describe, expect, it } from "vitest";
import { Game } from "../src/game/game";
import { loadSettings, SETTINGS_KEY } from "../src/game/storage";
import { MapView } from "../src/map/map_view";

function store(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    failing: false,
    getItem: (key: string) => data.get(key) ?? null,
    setItem(key: string, value: string) { if (this.failing) throw new Error("full"); data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

function visit(storage: ReturnType<typeof store>): Game {
  const game = new Game(new MapView(), { storage, channel: null });
  game.askStyleOnFirstVisit();
  return game;
}

const chooser = { kind: "styles", back: "menu", first: true };

describe("first-visit style chooser", () => {
  it("asks once, saves the pick and never asks again", () => {
    const storage = store();
    const game = visit(storage);
    expect(game.overlay).toEqual(chooser);
    game.setStyle("swiss");
    game.finishStylePick();
    expect(game.overlay.kind).toBe("start");
    expect(loadSettings(storage)).toMatchObject({ style: "swiss", styleChosen: true });
    expect(visit(storage).overlay.kind).toBe("start");
  });

  it("trying styles saves no choice until the button is pressed", () => {
    const storage = store();
    const game = visit(storage);
    game.setStyle("cosy");
    game.setStyle("minimal");
    expect(game.overlay).toEqual(chooser);
    expect(loadSettings(storage).styleChosen).toBe(false);
    expect(visit(storage).overlay).toEqual(chooser);
  });

  it("asks players whose settings predate the chooser", () => {
    const storage = store({ [SETTINGS_KEY]: JSON.stringify({ sound: false, style: "original" }) });
    expect(visit(storage).overlay).toEqual(chooser);
  });

  it("cannot be skipped with Escape", () => {
    const game = visit(store());
    game.escape();
    expect(game.overlay).toEqual(chooser);
  });

  it("still plays on when the pick cannot be stored, and asks again next time", () => {
    const storage = store();
    storage.failing = true;
    const game = visit(storage);
    game.setStyle("cosy");
    game.finishStylePick();
    expect(game.overlay.kind).not.toBe("styles");
    expect(game.settings.style).toBe("cosy");
    storage.failing = false;
    expect(visit(storage).overlay).toEqual(chooser);
  });
});
