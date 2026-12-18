// The HTML interface's pure parts (src/ui): camera fitting, the balance bar
// and mix bar geometry, left panel words, render scheduling, statistics row
// behaviour, overlay helpers and the demo start. The DOM itself is not
// rendered here (no DOM in Node); the words and data come from src/game and
// are tested there.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";
import { Camera, FIT_MARGIN } from "../src/map/camera";
import { MapView } from "../src/map/map_view";
import type { FontSpec } from "../src/map/layout";
import { find } from "../src/map/demo";
import { type BalanceValues, legend } from "../src/game/balance";
import type { GameApi } from "../src/game/api";
import { Game } from "../src/game/game";
import { layoutBalance } from "../src/ui/balance_layout";
import { layoutMix } from "../src/ui/mix_layout";
import { approxMeasure } from "../src/ui/measure";
import { clockText, dayText, dialLook, isWide, toolStock } from "../src/ui/format";
import { RenderScheduler, SLOW_RENDER_MS, uiSignature } from "../src/ui/schedule";
import { rowClickable, rowKey } from "../src/ui/right_column";
import { cardTextWidth, feedbackStatusLine, saveTitle } from "../src/ui/overlays";
import { FINGER_PAD_PX, TOUCH_PAD, drawsLines, touchPadFor } from "../src/ui/canvas_input";
import { pickLayout } from "../src/ui/layout";
import { demoFrame, memoryStorage, speedIndex, startDemo } from "../src/ui/demo_start";
import { FakeStorage } from "./fakes";

const measure = (t: string, size: number): number => approxMeasure(t, size);

function values(o: Partial<BalanceValues>): BalanceValues {
  return { green: 0, wind: 0, solar: 0, imported: 0, storage: 0, coal: 0, nuclear: 0, missing: 0, demand: 0, coalReserve: 0, gas: 0, gasReserve: 0, curtailed: 0, ...o };
}

function viewMeasure(s: string, f: FontSpec): { w: number; h: number } {
  return { w: [...s].length * f.size * 0.55, h: f.size * 1.3 };
}

describe("camera fits the board into the canvas", () => {
  it("the board fills the canvas minus the margin, centred", () => {
    const cam = new Camera(700, 500, 2);
    const [x0, y0] = cam.toScreen(Config.BOARD.x, Config.BOARD.y);
    const [x1, y1] = cam.toScreen(Config.BOARD.x + Config.BOARD.w, Config.BOARD.y + Config.BOARD.h);
    // Taller than wide: the height decides.
    expect(y0).toBeCloseTo(FIT_MARGIN, 6);
    expect(y1).toBeCloseTo(500 - FIT_MARGIN, 6);
    expect((x0 + x1) / 2).toBeCloseTo(350, 6);
    expect(x1 - x0).toBeLessThanOrEqual(700 - 2 * FIT_MARGIN);
    expect(cam.deviceScale).toBeCloseTo(cam.scale * 2, 9);
  });

  it("a wide canvas: the width has room, the board is centred horizontally", () => {
    const cam = new Camera(1200, 400, 1);
    const [x0, y0] = cam.toScreen(Config.BOARD.x, Config.BOARD.y);
    const [x1] = cam.toScreen(Config.BOARD.x + Config.BOARD.w, 0);
    expect(y0).toBeCloseTo(FIT_MARGIN, 6);
    expect(x0).toBeCloseTo(1200 - x1, 6);
  });

  it("screen and design coordinates round-trip; zooming out snaps back to the fit", () => {
    const cam = new Camera(900, 640, 1);
    const [dx, dy] = cam.toDesign(321, 222);
    const [sx, sy] = cam.toScreen(dx, dy);
    expect(sx).toBeCloseTo(321, 9);
    expect(sy).toBeCloseTo(222, 9);
    const before = [cam.ox, cam.oy];
    cam.zoomAt(400, 300, 2.0);
    cam.panBy(-5000, -5000);
    // Zoomed in, the board still covers the canvas (no empty screen).
    const [ex, ey] = cam.toScreen(Config.BOARD.x + Config.BOARD.w, Config.BOARD.y + Config.BOARD.h);
    expect(ex).toBeGreaterThanOrEqual(900 - 1e-6);
    expect(ey).toBeGreaterThanOrEqual(640 - 1e-6);
    cam.zoomAt(400, 300, 0.1);
    expect([cam.ox, cam.oy]).toEqual(before);
  });

  it("a resize keeps the fit at zoom 1", () => {
    const cam = new Camera(800, 600, 1);
    cam.resize(1000, 600, 1);
    const [x0] = cam.toScreen(Config.BOARD.x, 0);
    const [x1] = cam.toScreen(Config.BOARD.x + Config.BOARD.w, 0);
    expect((x0 + x1) / 2).toBeCloseTo(500, 6);
  });
});

describe("balance bar layout (balance_bar.gd geometry)", () => {
  const busy = values({ wind: 4, solar: 2, coal: 6, missing: 1.5, demand: 13.5, coalReserve: 3, curtailed: 1 });

  it("the wedge sits where the demand ends and the parts follow the bar order", () => {
    const lay = layoutBalance(busy, 600, measure);
    expect(lay.dx).toBeCloseTo((600 * 13.5) / 17.5, 6);
    // wind, solar, coal, missing (hatched), reserve, curtailed: no 0-wide parts.
    expect(lay.segments.length).toBe(6);
    expect(lay.segments.find((s) => s.hatch)?.color).toBe(Config.C_DANGER);
    const missing = lay.segments.find((s) => s.hatch)!;
    expect(missing.x + missing.w).toBeCloseTo(lay.dx, 6);
    for (let i = 1; i < lay.segments.length; i++) expect(lay.segments[i].x).toBeGreaterThanOrEqual(lay.segments[i - 1].x);
  });

  it("the demand label stays left of the wedge, the unused one after it", () => {
    const lay = layoutBalance(busy, 600, measure);
    expect(lay.demand.text).toBe("Bedarf 13.5 GW");
    expect(lay.demand.x + measure(lay.demand.text, 11)).toBeLessThanOrEqual(lay.dx);
    expect(lay.unused).not.toBeNull();
    expect(lay.unused!.x).toBeGreaterThanOrEqual(lay.demand.x + measure(lay.demand.text, 11) + 10);
  });

  it("no room after the wedge: the unused label is left out (the legend still names it)", () => {
    const lay = layoutBalance(values({ coal: 10, demand: 10, coalReserve: 0.2 }), 200, measure);
    expect(lay.unused).toBeNull();
    expect(lay.legend.some((l) => l.text.startsWith("Kohle-Reserve") || l.text.startsWith("Reserve"))).toBe(true);
  });

  it("a narrow bar shortens the legend: first the unit goes, then the long names", () => {
    expect(layoutBalance(busy, 2000, measure).level).toBe(0);
    const narrow = layoutBalance(busy, 330, measure);
    expect(narrow.level).toBeGreaterThanOrEqual(2);
    expect(narrow.legend.some((l) => l.text.startsWith("Reserve"))).toBe(true);
    expect(narrow.legend.every((l) => !l.text.endsWith("GW"))).toBe(true);
  });

  it("legend entries of the unused zone start right of the wedge when they fit", () => {
    const lay = layoutBalance(values({ wind: 2, coal: 2, demand: 4, coalReserve: 6 }), 700, measure);
    const items = legend(values({ wind: 2, coal: 2, demand: 4, coalReserve: 6 }));
    const first = items.findIndex((i) => i.unused);
    expect(lay.legend[first].x).toBeGreaterThanOrEqual(lay.dx + 6);
    expect(lay.legend[first].tone).toBe("soft");
  });

  // Play-test 4: "Reserve and curtailed green power jump with the distribution in the bar".
  it("reserve and curtailed stay put when the demand wedge moves", () => {
    const a = layoutBalance(values({ wind: 2, coal: 3, demand: 5, coalReserve: 3, curtailed: 1 }), 700, measure);
    const b = layoutBalance(values({ wind: 2, coal: 5, demand: 7, coalReserve: 3, curtailed: 1 }), 700, measure);
    expect(b.dx).not.toBeCloseTo(a.dx, 0);
    const soft = (l: typeof a) => l.legend.filter((e) => e.tone === "soft").map((e) => e.x);
    expect(soft(a).length).toBe(2);
    expect(soft(b)).toEqual(soft(a));
    // Right-aligned with the bar's end.
    const last = a.legend[a.legend.length - 1];
    expect(last.x + last.w).toBeCloseTo(700, 6);
  });

  it("an empty grid (before the first game) still lays out", () => {
    const lay = layoutBalance(values({}), 500, measure);
    expect(lay.dx).toBe(0);
    expect(lay.segments).toEqual([]);
    expect(lay.legend.map((l) => l.text)).toEqual(["Wind 0.0 GW", "Sonne 0.0 GW", "Kohle 0.0 GW"]);
  });
});

describe("mix bar (mix_bar.gd)", () => {
  const parts = [
    { name: "Ökostrom (Wind, Sonne, Import)", value: "1.2 GW · 40 %", amount: 1.2, color: Config.C_GREEN },
    { name: "Kohle", value: "1.8 GW · 60 %", amount: 1.8, color: Config.C_COAL },
    { name: "fehlt", value: "0.5 GW", amount: 0.5, color: Config.C_DANGER },
    { name: "Speicher", value: "0.0 GW", amount: 0.0, color: Config.C_STORAGE },
  ];

  it("the bracket hint shows only when it does not touch the number", () => {
    expect(layoutMix(parts, 0, 400, measure).rows[0].hint).toBe("(Wind, Sonne, Import)");
    expect(layoutMix(parts, 0, 150, measure).rows[0].hint).toBe("");
    expect(layoutMix(parts, 0, 150, measure).rows[0].label).toBe("Ökostrom");
  });

  it("shares of the larger of total and sum; missing is hatched and red, nothing is soft", () => {
    const lay = layoutMix(parts, 7.0, 238, measure);
    expect(lay.segments[0].share).toBeCloseTo(1.2 / 7.0, 9);
    expect(lay.segments[2].hatch).toBe(true);
    expect(lay.rows[2].tone).toBe("danger");
    expect(lay.rows[3].tone).toBe("weak");
    expect(layoutMix(parts, 1.0, 238, measure).segments[1].share).toBeCloseTo(1.8 / 3.5, 9);
  });
});

describe("left panel words (hud.gd refresh)", () => {
  it("the clock shows quarter hours and the phase of the light", () => {
    expect(clockText(6.0, 0.3)).toBe("06:00 · Sonnenaufgang");
    expect(clockText(7.0, 0.5)).toBe("07:00 · Tag");
    expect(clockText(12.4, 0.9)).toBe("12:15 · Tag");
    expect(clockText(18.0, 0.1)).toBe("18:00 · Sonnenuntergang");
    expect(clockText(23.99, 0.0)).toBe("23:45 · Nacht");
  });

  it("the day counter stops at the last day", () => {
    expect(dayText(3)).toBe("Tag 3 / 7");
    expect(dayText(9)).toBe("Tag 7 / 7");
  });

  it("stock: coins in mode A, the price when none is left in mode B, nothing for select", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 1);
    expect(toolStock(s, "wind")).toEqual({ count: Config.START_INVENTORY_TOKENS.wind - Config.START_LESS.wind, empty: false });
    expect(toolStock(s, "buerger_pv")).toEqual({ count: 0, empty: true });
    expect(toolStock(s, "")).toEqual({ count: -1, empty: false });
    expect(toolStock(null, "wind").count).toBe(-1);
  });

  it("dial: sun by day, moon by night, both at dusk", () => {
    expect(dialLook(1).moon).toBeNull();
    expect(dialLook(1).sun!.rays).toBeGreaterThan(0);
    expect(dialLook(0).sun).toBeNull();
    expect(dialLook(0).moon!.alpha).toBe(1);
    const dusk = dialLook(0.5);
    expect(dusk.sun).not.toBeNull();
    expect(dusk.moon).not.toBeNull();
  });

  it("wide layout from 1000 px and landscape", () => {
    expect(isWide(1280, 720)).toBe(true);
    expect(isWide(999, 600)).toBe(false);
    expect(isWide(1200, 1600)).toBe(false);
  });
});

describe("render scheduling", () => {
  function fakeGame(): GameApi & { version: number } {
    const view = new MapView(viewMeasure);
    const g = new Game(view, { storage: new FakeStorage(), channel: null, random: () => 0.5 });
    return g;
  }

  it("a discrete change renders in the next frame, moving numbers at most every SLOW_RENDER_MS", () => {
    const g = fakeGame();
    const r = new RenderScheduler();
    expect(r.due(g, 0)).toBe(true);
    // Nothing changed at all: no render.
    expect(r.due(g, 1000)).toBe(false);
    g.startGame(Config.Mode.TOKENS, 1);
    expect(r.due(g, 1001)).toBe(true);
    g.selectSpeed(3);
    // The first tick turns the start messages (weather report) into toasts.
    g.tick(0.016);
    expect(r.due(g, 1002)).toBe(true);
    // The clock moves every tick: throttled.
    g.tick(0.016);
    expect(r.due(g, 1010)).toBe(false);
    g.tick(0.016);
    expect(r.due(g, 1002 + SLOW_RENDER_MS)).toBe(true);
    // A tool click shows at once.
    g.tick(0.016);
    g.selectTool("wind");
    expect(r.due(g, 1003 + SLOW_RENDER_MS)).toBe(true);
  });

  it("the signature ignores the moving numbers but not toasts, overlays and builds", () => {
    const g = fakeGame();
    g.startGame(Config.Mode.TOKENS, 1);
    const a = uiSignature(g);
    g.sim!.nowDemand += 3; // a number moved
    expect(uiSignature(g)).toBe(a);
    g.toast("hallo");
    const b = uiSignature(g);
    expect(b).not.toBe(a);
    g.openMenu();
    expect(uiSignature(g)).not.toBe(b);
  });
});

describe("statistics rows", () => {
  it("a row keeps its key while its numbers change; places, lines and achievements are clickable", () => {
    expect(rowKey({ title: "A – B", value: "40 %", line: 3 })).toBe(rowKey({ title: "A – B", value: "97 %", line: 3, alert: true }));
    expect(rowClickable({ title: "A – B", value: "1", line: 3 })).toBe(true);
    expect(rowClickable({ title: "Park", value: "1", node: 7 })).toBe(true);
    expect(rowClickable({ title: "Erfolge", value: "1 von 3", action: "achievements" })).toBe(true);
    expect(rowClickable({ title: "Ökostrom bisher", value: "40 %" })).toBe(false);
  });
});

describe("overlays", () => {
  it("the save card says what happened", () => {
    expect(saveTitle(null)).toBe("Speichern");
    expect(saveTitle("saved")).toBe("Gespeichert");
    expect(saveTitle("unchanged")).toBe("Gespeichert");
    expect(saveTitle("failed")).toBe("Speichern fehlgeschlagen");
  });

  it("feedback: the outcome shows only for the message that was sent", () => {
    expect(feedbackStatusLine({ kind: "sending" }, false, "", "x")[0]).toBe("Wird gesendet …");
    expect(feedbackStatusLine({ kind: "sent" }, true, "Schreib ein paar Worte.", "")[0]).toBe("Danke! Dein Feedback ist angekommen.");
    // Typed again after sending: back to the counter or the reason.
    expect(feedbackStatusLine({ kind: "sent" }, false, "", "neu")[0]).toBe("3 / 2000 Zeichen");
    expect(feedbackStatusLine({ kind: "error", message: "kaputt" }, true, "", "abc")).toEqual(["kaputt", "var(--danger)"]);
    expect(feedbackStatusLine({ kind: "idle" }, false, "Wähle oben, worum es geht.", "abc")[0]).toBe("Wähle oben, worum es geht.");
  });

  it("four narrow supply cards get less text width than two", () => {
    expect(cardTextWidth(720, 4)).toBeLessThan(cardTextWidth(720, 2));
    expect(cardTextWidth(720, 4)).toBeGreaterThan(100);
  });
});

describe("phone layouts", () => {
  it("desktop only on a wide window without a phone's finger", () => {
    expect(pickLayout(1280, 720, false)).toBe("desktop");
    expect(pickLayout(1000, 700, false)).toBe("desktop");
    expect(pickLayout(999, 700, false)).toBe("landscape");
    // A big touch screen (tablet, touch laptop) keeps the desktop page.
    expect(pickLayout(1180, 820, true)).toBe("desktop");
    // Phones, both ways round, also the wide ones.
    expect(pickLayout(390, 844, true)).toBe("portrait");
    expect(pickLayout(360, 780, true)).toBe("portrait");
    expect(pickLayout(844, 390, true)).toBe("landscape");
    expect(pickLayout(1100, 500, true)).toBe("landscape");
    // Upright windows never get the three columns.
    expect(pickLayout(1080, 1920, false)).toBe("portrait");
  });

  it("a sheet over the canvas lifts the board so a place stays above it, and lowers it again", () => {
    const cam = new Camera(380, 600, 2);
    const bottom: [number, number] = [Config.BOARD.x + 350, Config.BOARD.y + Config.BOARD.h - 20];
    const [, y0] = cam.toScreen(...bottom);
    cam.setInsetBottom(250);
    const lift = cam.liftFor(...bottom, 24);
    expect(lift).toBeCloseTo(y0 - (600 - 250 - 24), 6);
    cam.setLift(lift);
    const [, y1] = cam.toScreen(...bottom);
    expect(y1).toBeCloseTo(600 - 250 - 24, 6);
    // Screen <-> design still round-trips, the device transform follows.
    const [dx, dy] = cam.toDesign(100, 200);
    expect(cam.toScreen(dx, dy)[1]).toBeCloseTo(200, 9);
    expect(cam.deviceTransform()[5]).toBeCloseTo((cam.oy - lift) * 2, 9);
    // A place higher up needs no more lift, and the lift never drops while the sheet stays.
    expect(cam.liftFor(Config.BOARD.x + 350, Config.BOARD.y + 20)).toBe(lift);
    // Never more than the sheet covers.
    cam.setLift(10000);
    expect(cam.lift).toBe(250);
    cam.setInsetBottom(0);
    expect(cam.lift).toBe(0);
    expect(cam.toScreen(...bottom)[1]).toBeCloseTo(y0, 6);
  });

  it("zooming under a lifted board keeps the point under the fingers", () => {
    const cam = new Camera(380, 400, 1);
    cam.setInsetBottom(150);
    cam.setLift(60);
    const [dx, dy] = cam.toDesign(190, 180);
    cam.zoomAt(190, 180, 2);
    const [sx, sy] = cam.toScreen(dx, dy);
    expect(sx).toBeCloseTo(190, 6);
    expect(sy).toBeCloseTo(180, 6);
    expect(cam.lift).toBe(60);
  });

  it("a finger reaches at least a fingertip on screen, never less than Godot's pad", () => {
    expect(touchPadFor(2.0)).toBe(TOUCH_PAD);
    expect(touchPadFor(0.5)).toBeCloseTo(FINGER_PAD_PX / 0.5, 9);
    expect(touchPadFor(3.0)).toBe(TOUCH_PAD);
  });
});

describe("map input", () => {
  it("only the line tools draw on a drag; the others pan", () => {
    expect(drawsLines("line_small")).toBe(true);
    expect(drawsLines("line_big")).toBe(true);
    for (const t of ["select", "wind", "solar", "battery", "hub", "buerger_pv", "coal", "demolish"] as const) expect(drawsLines(t)).toBe(false);
  });
});

describe("demo start (?scenario=...)", () => {
  it("the prepared game is played on, paused at the asked speed, without the real save", () => {
    const view = new MapView(viewMeasure);
    const g = startDemo({ scenario: "play", mode: "0", hours: "10", speed: "2" }, view);
    expect(g.sim).not.toBeNull();
    expect(g.sim!.hourTotal).toBeGreaterThanOrEqual(Config.START_HOUR + 10);
    expect(g.sim!.lines.size).toBeGreaterThan(2); // demoBuild ran
    expect(g.speed).toBe(3);
    expect(g.overlay.kind).toBe("none");
  });

  it("a picked place is selected like a click; speed factors map to the buttons", () => {
    const view = new MapView(viewMeasure);
    const g = startDemo({ scenario: "play", mode: "0", pick: "Berlin" }, view);
    expect(view.selectedNode).toBe(find(g.sim!, "Berlin"));
    expect(g.info.title).toBe("Berlin");
    expect([speedIndex(0), speedIndex(0.5), speedIndex(1), speedIndex(2), speedIndex(5)]).toEqual([0, 1, 2, 3, 3]);
  });

  it("start scenarios without a game show the start card; the evening pick is taken in measuring runs", () => {
    const view = new MapView(viewMeasure);
    expect(startDemo({ scenario: "start" }, view).overlay.kind).toBe("start");
    const g = startDemo({ scenario: "upgrade", mode: "0", hours: "30", endday: "1" }, view);
    g.tick(0.016);
    expect(g.overlay.kind).toBe("upgrade");
    g.selectSpeed(2);
    demoFrame(g, g.sim!, g.sim!.nodes.size, true);
    expect(g.overlay.kind).toBe("none");
    expect(g.sim!.state).toBe("running");
  });

  it("the memory storage keeps what is written", () => {
    const st = memoryStorage({ a: "1" });
    expect(st.getItem("a")).toBe("1");
    st.setItem("b", "2");
    st.removeItem("a");
    expect([st.getItem("a"), st.getItem("b")]).toEqual([null, "2"]);
  });

  it("a demo point outside the board clears the hover", () => {
    const view = new MapView(viewMeasure);
    const g = startDemo({ scenario: "play", mode: "0" }, view);
    const berlin = g.sim!.nodes.get(find(g.sim!, "Berlin"))!.pos;
    g.pointerMove(berlin);
    expect(view.hoverNode).toBe(find(g.sim!, "Berlin"));
    g.pointerMove(new Vec2(-1e5, -1e5));
    expect(view.hoverNode).toBe(-1);
  });
});
