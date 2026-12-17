// Evening card folded away to look at the map (Henrik: "Wie sieht meine
// Karte aus? Was will ich jetzt haben?"): looking works, building waits.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Game } from "../src/game/game";
import { MapView } from "../src/map/map_view";
import { Vec2 } from "../src/sim/vec2";
import { FakeStorage, seeded } from "./fakes";

function evening(): Game {
  const g = new Game(new MapView(), { storage: new FakeStorage(), channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });
  g.startGame(Config.Mode.TOKENS, 5);
  const sim = g.sim!;
  while (sim.state === "running") sim.advance(Config.TICK_HOURS);
  (g as unknown as { _onStateChanged(): void })._onStateChanged();
  expect(g.overlay.kind).toBe("upgrade");
  return g;
}

describe("peek at the map from the evening card", () => {
  it("folds the card away, frees the tools, and Esc brings it back", () => {
    const g = evening();
    g.selectTool("wind");
    expect(g.tool).not.toBe("wind"); // under the card: blocked
    g.peek(true);
    expect(g.peeking).toBe(true);
    expect(g.overlay.kind).toBe("upgrade");
    g.selectTool("wind");
    expect(g.tool).toBe("wind");
    g.escape();
    expect(g.peeking).toBe(false);
    expect(g.overlay.kind).toBe("upgrade");
  });

  it("nothing is built while peeking: the day has not started", () => {
    const g = evening();
    g.peek(true);
    const before = g.sim!.nodes.size;
    const wind = g.sim!.inventory.wind;
    g.selectTool("wind");
    const any = [...g.sim!.nodes.values()][0].pos.add(new Vec2(0, 70));
    g.pointerDown(any, 0);
    g.pointerUp(any, 0);
    expect(g.sim!.nodes.size).toBe(before);
    expect(g.sim!.inventory.wind).toBe(wind);
  });

  it("Sven, 2026-12-17: while peeking, hover and click still show the info card", () => {
    const g = evening();
    g.peek(true);
    const town = [...g.sim!.nodes.values()].find((n) => n.isConsumer())!;
    g.pointerMove(town.pos);
    expect(g.info).not.toBeNull();
    g.pointerDown(town.pos, 0);
    g.pointerUp(town.pos, 0);
    expect(g.selection.node).toBe(town.id);
    expect(g.info!.title).toBe(town.name);
  });

  it("choosing ends the peek, and the next evening card opens unfolded", () => {
    const g = evening();
    g.peek(true);
    g.chooseUpgrade(0, 0);
    expect(g.overlay.kind).not.toBe("upgrade");
    expect(g.peeking).toBe(false);
    g.peek(true); // no card: ignored
    expect(g.peeking).toBe(false);
  });
});
