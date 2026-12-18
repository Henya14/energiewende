// Tests of src/game: the Selection tests of tests/run_tests.gd (493-524),
// tests/feedback_tests.gd, and the game flow through the Game API only
// (start, tools, map input, time, overlays, saving, two tabs, feedback),
// with fakes for localStorage, BroadcastChannel and fetch.
import { NEWS, NEWS_KEY } from "../src/game/news";
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Kind as K } from "../src/sim/config";
import type { GameDeps, Toast } from "../src/game/api";
import * as Feedback from "../src/game/feedback";
import { Game, MEDAL_SECONDS, OTHER_TAB_MESSAGE, SAVE_FAILED_MESSAGE, START_MESSAGE, statsText } from "../src/game/game";
import { Selection } from "../src/game/selection";
import { SAVE_KEY, loadGame } from "../src/game/storage";
import { MapView } from "../src/map/map_view";
import * as Geo from "../src/sim/geo";
import { toJson } from "../src/sim/save";
import { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";
import { FakeStorage, channelBus, seeded } from "./fakes";
import { check, gridHere } from "./gd_helpers";

// --- Fakes ---------------------------------------------------------------------------

interface FetchCall {
  url: string;
  body: Record<string, unknown>;
  resolve(r: { status: number; body?: string }): void;
  reject(e: unknown): void;
}

/** fetch whose answers the test gives by hand. */
function fakeFetch(): { fetch: typeof fetch; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const f = ((url: string, init: RequestInit) =>
    new Promise((resolve, reject) => {
      calls.push({
        url,
        body: JSON.parse(String(init.body)),
        resolve: (r) => resolve({ status: r.status, text: async () => r.body ?? "" }),
        reject,
      });
    })) as unknown as typeof fetch;
  return { fetch: f, calls };
}

function newGame(deps: Partial<GameDeps> = {}): Game {
  return new Game(new MapView(), {
    storage: new FakeStorage(),
    channel: null,
    fetch: fakeFetch().fetch,
    feedbackUrl: "https://example.workers.dev",
    random: seeded(7),
    ...deps,
  });
}

/** Every toast a game shows, also those already pushed out or faded (each
 * toast() tells the subscribers at once). */
function recordToasts(g: Game): Toast[] {
  const seen: Toast[] = [];
  const ids = new Set<number>();
  g.subscribe(() => {
    for (const t of g.toasts) {
      if (!ids.has(t.id)) {
        ids.add(t.id);
        seen.push(t);
      }
    }
  });
  return seen;
}

function nodeNamed(s: Sim, name: string): number {
  for (const n of s.nodes.values()) if (n.name === name) return n.id;
  return -1;
}

function click(g: Game, p: Vec2, button = 0): void {
  g.pointerMove(p);
  g.pointerDown(p, button);
  g.pointerUp(p, button);
}

function drag(g: Game, from: Vec2, to: Vec2): void {
  g.pointerMove(from);
  g.pointerDown(from, 0);
  g.pointerMove(from.lerp(to, 0.5));
  g.pointerMove(to);
  g.pointerUp(to, 0);
}

/** A snapshot of what a refused action must not change. */
function snapshot(s: Sim): string {
  return toJson(s) + "|" + s.journal.length;
}

/** The game as the player sees it (undo gives back the state, not the id counter). */
function board(s: Sim): string {
  return JSON.stringify({
    nodes: [...s.nodes.values()].map((n) => [n.id, n.kind, n.pos.x, n.pos.y, n.rooftopPv]),
    lines: [...s.lines.values()].map((l) => [l.id, l.a, l.b, l.size, l.capacity]),
    inventory: s.inventory,
    hour: s.hourTotal,
    achieved: s.achieved,
    journal: s.journal.length,
  });
}

// --- Selection (run_tests.gd 493-524) -------------------------------------------------

describe("selection (ui/selection.gd)", () => {
  it("test select mode picks and clears", () => {
    // select mode: click picks a node or line, empty map clears
    const sel = new Selection();
    check(sel.tool === "select", "starts in select mode");
    expect(sel.infoSource(), "card explains select mode").toEqual(["tool", "select"]);
    sel.click(4, -1);
    expect(sel.infoSource(), "clicked node on the card").toEqual(["node", 4]);
    sel.click(-1, 7);
    expect(sel.infoSource(), "clicked line replaces the node").toEqual(["line", 7]);
    sel.click(-1, -1);
    expect(sel.infoSource(), "empty map clears the pick").toEqual(["tool", "select"]);
    sel.click(4, -1);
    sel.forgetMissing(false, false);
    check(sel.node === -1, "demolished node is dropped");
  });

  it("test choosing a tool shows the tool not the old pick", () => {
    // choosing a tool replaces the picked node on the card
    const sel = new Selection();
    sel.click(4, -1);
    check(sel.chooseTool("wind") === "wind", "wind active");
    expect(sel.infoSource(), "card shows the wind tool, not the old node").toEqual(["tool", "wind"]);
    sel.click(9, -1);
    expect(sel.infoSource(), "clicks while building do not pick").toEqual(["tool", "wind"]);
  });

  it("test same tool again or escape goes back to select", () => {
    // the active tool again, or Esc, deselects it
    const sel = new Selection();
    sel.chooseTool("line_small");
    check(sel.chooseTool("line_small") === "select", "same tool again: select mode");
    sel.chooseTool("solar");
    sel.escape();
    check(sel.tool === "select" && sel.infoSource()[0] === "tool" && sel.infoSource()[1] === "select", "Esc: select mode, nothing picked");
  });
});

// --- Feedback (tests/feedback_tests.gd) ---------------------------------------------------

describe("feedback (feedback_tests.gd)", () => {
  it("feedback: what may be sent", () => {
    const url = "https://example.workers.dev";
    check(Feedback.blocker("bug", "Hamburg ging aus", "").includes("nicht verbunden"), "no server yet: says so");
    check(Feedback.blocker("", "Hamburg ging aus", url).includes("Wähle"), "a category is needed");
    check(Feedback.blocker("idea", "  ", url) !== "", "empty text is refused");
    check(Feedback.blocker("idea", "x".repeat(Feedback.MAX_CHARS + 1), url).includes("Zu lang"), "too long is refused");
    check(Feedback.blocker("balance", "x".repeat(Feedback.MAX_CHARS), url) === "", "exactly the limit is fine");
    check(Feedback.blocker("bug", "Hamburg ging aus", url) === "", "normal message can be sent");
    for (const c of Feedback.CATEGORIES) check(["bug", "idea", "balance"].includes(c.key), `category ${c.key} is one the server knows`);
  });

  it("feedback: what goes to the server", () => {
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 3);
    s.hourTotal = 24.0 * 3 + 9.0;
    const p = Feedback.payload("ab".repeat(16), "bug", "  Hamburg ging aus  ", s);
    check(Object.keys(p).length === 7, `only seven fields: ${Object.keys(p)}`);
    check(p.source === "energiewende", "marked as Energiewende (the server is shared with Felgen-Trader)");
    check(p.text === "Hamburg ging aus", "text trimmed");
    check(p.day === 4 && p.mode === "A" && p.version === Config.GAME_VERSION, "day, mode, version");
    const none = Feedback.payload("ab".repeat(16), "idea", "Menü-Idee", null);
    check(none.day === 0 && none.mode === "", "from the start menu: no game facts");
  });

  it("two sends at once: one request, one id", async () => {
    const ff = fakeFetch();
    const g = newGame({ fetch: ff.fetch });
    const a = g.sendFeedback("bug", "Hamburg ging aus");
    const b = g.sendFeedback("bug", "Hamburg ging aus");
    expect(ff.calls.length).toBe(1);
    expect(g.feedback).toEqual({ kind: "sending" });
    const id = ff.calls[0].body.id as string;
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(ff.calls[0].body).toEqual({ id, category: "bug", text: "Hamburg ging aus", version: Config.GAME_VERSION, day: 0, mode: "", source: "energiewende" });
    ff.calls[0].resolve({ status: 200 });
    await Promise.all([a, b]);
    expect(ff.calls.length).toBe(1);
    expect(g.feedback).toEqual({ kind: "sent" });
    expect(g.feedbackMessageId).toBe("");
  });

  it("a failed send keeps the id for the retry; after a success the next message gets a new one", async () => {
    const ff = fakeFetch();
    const g = newGame({ fetch: ff.fetch });
    const first = g.sendFeedback("idea", "Mehr Speicher bitte");
    ff.calls[0].reject(new TypeError("Failed to fetch"));
    await first;
    expect(g.feedback).toEqual({ kind: "error", message: Feedback.NO_CONNECTION });
    const id = ff.calls[0].body.id;
    expect(g.feedbackMessageId).toBe(id);

    const retry = g.sendFeedback("idea", "Mehr Speicher bitte");
    expect(ff.calls.length).toBe(2);
    expect(ff.calls[1].body.id).toBe(id);
    ff.calls[1].resolve({ status: 429 });
    await retry;
    expect(g.feedback).toEqual({ kind: "error", message: Feedback.TOO_MANY });

    const third = g.sendFeedback("idea", "Mehr Speicher bitte");
    expect(ff.calls[2].body.id).toBe(id);
    ff.calls[2].resolve({ status: 400, body: JSON.stringify({ error: "Text fehlt" }) });
    await third;
    expect(g.feedback).toEqual({ kind: "error", message: "Der Server hat abgelehnt: Text fehlt" });

    const fourth = g.sendFeedback("idea", "Mehr Speicher bitte");
    expect(ff.calls[3].body.id).toBe(id);
    ff.calls[3].resolve({ status: 200 });
    await fourth;
    expect(g.feedback).toEqual({ kind: "sent" });
    expect(g.feedbackMessageId).toBe("");

    const next = g.sendFeedback("idea", "Mehr Speicher bitte");
    expect(ff.calls[4].body.id).not.toBe(id);
    ff.calls[4].resolve({ status: 200 });
    await next;
  });

  it("a changed message after a failure gets a new id; a blocked one sends nothing", async () => {
    const ff = fakeFetch();
    const g = newGame({ fetch: ff.fetch });
    const first = g.sendFeedback("bug", "Hamburg ging aus");
    ff.calls[0].resolve({ status: 500 });
    await first;
    expect(g.feedback).toEqual({ kind: "error", message: "Der Server hat abgelehnt: Fehler 500" });
    const second = g.sendFeedback("bug", "Hamburg ging nachts aus");
    expect(ff.calls[1].body.id).not.toBe(ff.calls[0].body.id);
    ff.calls[1].resolve({ status: 200 });
    await second;
    await g.sendFeedback("", "ohne Kategorie");
    await g.sendFeedback("bug", " a ");
    expect(ff.calls.length).toBe(2);
    expect(g.feedbackBlocker("", "x")).toBe("Wähle oben, worum es geht.");
  });

  it("the payload carries the game's day and mode", async () => {
    const ff = fakeFetch();
    const g = newGame({ fetch: ff.fetch });
    g.startGame(Config.Mode.TOKENS, 3);
    const p = g.sendFeedback("balance", "Zu leicht");
    expect(ff.calls[0].body.day).toBe(1);
    expect(ff.calls[0].body.mode).toBe("A");
    ff.calls[0].resolve({ status: 200 });
    await p;
  });
});

// --- Game flow ----------------------------------------------------------------------------

describe("game flow (main.gd, menu.gd)", () => {
  it("starts on the start screen, a new game is paused with a hint", () => {
    const g = newGame();
    expect(g.overlay).toEqual({ kind: "start", canContinue: false, saveText: "" });
    expect(g.sim).toBe(null);
    g.startGame(Config.Mode.TOKENS, 5);
    expect(g.overlay.kind).toBe("none");
    expect(g.speed).toBe(0);
    expect(g.toasts.map((t) => t.text)).toEqual([START_MESSAGE]);
    const h = g.sim!.hourTotal;
    g.tick(0.1);
    expect(g.sim!.hourTotal).toBe(h);
    expect(g.info.title).toBe("Auswählen");
    expect(g.view.sim).toBe(g.sim);
  });

  it("plays a day through the API: build a park, draw a line, run to the evening, pick", () => {
    const storage = new FakeStorage();
    const g = newGame({ storage });
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    const windBefore = s.inventory.wind;
    const nodesBefore = s.nodes.size;

    g.selectTool("wind");
    expect(g.tool).toBe("wind");
    expect(g.view.showZoneKind).toBe(K.WIND);
    const spot = Geo.project(8.3, 53.55);
    g.pointerMove(spot);
    expect(g.view.placePreview.ok).toBe(true);
    click(g, spot);
    expect(s.nodes.size).toBe(nodesBefore + 1);
    expect(s.inventory.wind).toBe(windBefore - 1);
    const park = [...s.nodes.values()].find((n) => n.kind === K.WIND && n.pos.distanceTo(spot) < 1)!;
    expect(park).toBeDefined();
    // Saved in the same frame as the build.
    g.tick(0.016);
    expect(loadGame(storage)!.nodes.has(park.id)).toBe(true);

    g.selectTool("line_small");
    expect(g.view.showZoneKind).toBe(-1);
    const ruhr = nodeNamed(s, "Rhein-Ruhr");
    const linesBefore = s.lines.size;
    drag(g, park.pos, s.nodes.get(ruhr)!.pos);
    expect(s.lines.size).toBe(linesBefore + 1);
    const line = [...s.lines.values()].find((l) => (l.a === park.id && l.b === ruhr) || (l.b === park.id && l.a === ruhr));
    expect(line).toBeDefined();
    expect(g.dragFrom).toBe(-1);

    // Select the park: the info card shows it.
    g.selectTool("select");
    click(g, park.pos);
    g.tick(0.016);
    expect(g.info.title).toBe(park.name);
    expect(g.info.body).toContain("Standort-Ertrag: ");

    g.selectSpeed(2);
    let guard = 0;
    while (g.overlay.kind === "none" && guard < 5000) {
      g.tick(0.1);
      guard += 1;
    }
    expect(s.state).toBe("upgrade");
    expect(g.overlay).toEqual({ kind: "upgrade", finishedDay: 1 });
    expect(s.hourTotal).toBeGreaterThanOrEqual(24.0);
    // The day end is saved at once.
    expect(loadGame(storage)!.state).toBe("upgrade");
    // Map input is ignored under the evening card.
    const n = s.nodes.size;
    g.selectTool("wind");
    click(g, Geo.project(8.6, 53.9));
    expect(s.nodes.size).toBe(n);

    const up = s.upgradeChoices[0];
    const sup = s.supplyChoices[0];
    const inv = { ...s.inventory };
    // The day's delivery comes on top of the cards (Strompreis release).
    for (const [key, n] of Object.entries(s.dailyDelivery())) inv[key] = (inv[key] ?? 0) + n;
    g.chooseUpgrade(0, 0);
    expect(s.state).toBe("running");
    expect(g.overlay.kind).toBe("none");
    // A deal (roadmap 2) also takes its price from the stock.
    for (const key of new Set([...Object.keys(up.give ?? {}), ...Object.keys(sup.give), ...Object.keys(up.take ?? {})])) {
      expect(s.inventory[key], key).toBe((inv[key] ?? 0) + (up.give?.[key] ?? 0) + (sup.give[key] ?? 0) - (up.take?.[key] ?? 0));
    }
    // A second click on the gone card picks nothing more.
    const after = { ...s.inventory };
    g.chooseUpgrade(0, 0);
    expect(s.inventory).toEqual(after);
    g.tick(0.1);
    expect(g.toasts.some((t) => t.text.startsWith(`${sup.title} und ${up.title}`))).toBe(true);
    expect(g.speed).toBe(2);
  });

  it("refused actions change nothing and say why", () => {
    const g = newGame();
    const toasts = recordToasts(g);
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    const before = snapshot(s);
    g.undo();
    expect(snapshot(s)).toBe(before);
    expect(toasts.at(-1)).toMatchObject({ text: "Nichts zum Zurücknehmen", danger: true });

    g.selectTool("hub");
    click(g, Geo.project(10.65, 51.75)); // inside the Harz
    expect(snapshot(s)).toBe(before);
    expect(toasts.at(-1)!.danger).toBe(true);
    expect(toasts.at(-1)!.text).toContain("Harz");

    g.selectTool("demolish");
    click(g, s.nodes.get(nodeNamed(s, "Berlin"))!.pos);
    expect(snapshot(s)).toBe(before);
    expect(toasts.at(-1)).toMatchObject({ text: "Städte und Industrie kann man nicht abreißen", danger: true });
  });

  it("undo through the API takes the last build back", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    const before = board(s);
    g.selectTool("wind");
    click(g, Geo.project(8.3, 53.55));
    expect(board(s)).not.toBe(before);
    expect(g.undoLabel()).not.toBe("");
    expect(g.key("z")).toBe(true);
    expect(board(s)).toBe(before);
    expect(g.toasts.at(-1)!.text.startsWith("Zurückgenommen: ")).toBe(true);
  });

  it("shutting down an old coal plant asks first: no changes nothing, yes shuts it down", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    const id = nodeNamed(s, "Lausitz");
    const pos = s.nodes.get(id)!.pos;
    const before = snapshot(s);
    g.selectSpeed(3);
    g.pointerDown(pos, 2);
    expect(g.overlay).toEqual({
      kind: "confirm",
      title: "Lausitz abschalten?",
      body: "Das Kraftwerk geht für immer vom Netz, die Trassen von der Karte gehen mit ihm, deine eigenen kommen zurück in den Vorrat. Als Strukturhilfe bekommst du +1 kleine Trasse und +1 Windpark. Pro Tag geht nur ein Kraftwerk vom Netz. Der Strompreis steigt um 5 ct/kWh.\n\nReicht die Versorgung ohne die Kohle?",
    });
    // Time stands still while the question is open, and the map takes no input.
    g.tick(0.1);
    expect(snapshot(s)).toBe(before);
    g.selectTool("wind");
    expect(g.tool).toBe("select");
    expect(g.key("1")).toBe(false);
    g.confirm(false);
    expect(g.overlay.kind).toBe("none");
    expect(snapshot(s)).toBe(before);
    expect(s.nodes.has(id)).toBe(true);

    // Esc is "no" as well.
    g.pointerDown(pos, 2);
    expect(g.key("Escape")).toBe(true);
    expect(g.overlay.kind).toBe("none");
    expect(snapshot(s)).toBe(before);

    const smallBefore = s.inventory.line_small;
    g.pointerDown(pos, 2);
    g.confirm(true);
    expect(s.nodes.has(id)).toBe(false);
    expect(s.inventory.line_small).toBe(smallBefore + 1);
    expect(s.achieved).toContain("coal_off");
    g.confirm(true); // a second click finds no question
    expect(s.inventory.line_small).toBe(smallBefore + 1);
  });

  it("input while an overlay is open is ignored", () => {
    const g = newGame();
    // Start screen: no game, keys and clicks do nothing.
    expect(g.key("1")).toBe(false);
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    g.selectSpeed(2);
    g.openMenu();
    expect(g.overlay.kind).toBe("menu");
    expect(g.speed).toBe(0);
    const before = snapshot(s);
    g.selectTool("wind");
    expect(g.tool).toBe("select");
    click(g, Geo.project(8.3, 53.55));
    expect(g.key("3")).toBe(false);
    expect(g.key(" ")).toBe(false);
    g.selectSpeed(3);
    g.undo();
    g.toggleNumbers();
    g.tick(0.1);
    expect(snapshot(s)).toBe(before);
    expect(g.speed).toBe(0);
    expect(g.view.showAllNumbers).toBe(false);
    // Esc goes back to the game at the old speed.
    expect(g.key("Escape")).toBe(true);
    expect(g.overlay.kind).toBe("none");
    expect(g.speed).toBe(2);
  });

  it("keys: space pauses and resumes, numbers pick tools, same tool again or Esc selects, Tab numbers, s stats", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5);
    expect(g.key(" ")).toBe(true);
    expect(g.speed).toBe(2); // back to the default speed before the pause
    g.selectSpeed(3);
    g.key(" ");
    expect(g.speed).toBe(0);
    g.key(" ");
    expect(g.speed).toBe(3);
    g.key("3");
    expect(g.tool).toBe("wind");
    expect(g.view.placeKind).toBe(K.WIND);
    g.key("3");
    expect(g.tool).toBe("select");
    expect(g.view.placeKind).toBe(-1);
    expect(g.view.showZoneKind).toBe(-1);
    g.key("9");
    expect(g.tool).toBe("demolish");
    g.key("Escape");
    expect(g.tool).toBe("select");
    g.key("2");
    g.key("0");
    expect(g.tool).toBe("select");
    g.key("Tab");
    expect(g.view.showAllNumbers).toBe(true);
    expect(g.toasts.at(-1)!.text).toBe("Zahlen-Ansicht an");
    g.key("s");
    expect(g.statsOpen).toBe(true);
    g.key("S");
    expect(g.statsOpen).toBe(false);
    expect(g.key("q")).toBe(false);
  });

  it("the shutdown question names this country's reward (Polen: double)", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5, "pl");
    const s = g.sim!;
    const coal = [...s.nodes.values()].find((n) => n.kind === Config.Kind.COAL && !n.built)!;
    g.pointerDown(coal.pos, 2);
    expect(g.overlay.kind).toBe("confirm");
    expect((g.overlay as { body: string }).body).toContain("+2 kleine Trassen und +2 Windparks.");
    const smallBefore = s.inventory.line_small;
    const windBefore = s.inventory.wind;
    g.confirm(true);
    expect(s.inventory.wind).toBe(windBefore + 2);
    expect(s.inventory.line_small).toBeGreaterThanOrEqual(smallBefore + 2);
  });

  it("a reached achievement is a medal, not a toast; the menu counts it until the list is opened", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    g.toasts.length = 0;
    expect(s._unlock("solar_2")).toBe(true);
    g.tick(0.016);
    expect(g.medal).toMatchObject({ id: "solar_2", tier: 1, title: Sim.achievement("solar_2")!.title, icon: "solar" });
    expect(g.toasts.some((t) => t.text.startsWith("Erfolg"))).toBe(false);
    expect(g.unseenAchievements()).toBe(1);
    // Two at once: the second waits for the first.
    s._unlock("eco_day");
    g.tick(0.016);
    expect(g.medal!.id).toBe("solar_2");
    expect(g.unseenAchievements()).toBe(2);
    g.tick(MEDAL_SECONDS);
    expect(g.medal!.id).toBe("eco_day");
    // Behind an open sheet it waits.
    g.openMenu();
    g.tick(MEDAL_SECONDS * 2);
    expect(g.medal!.id).toBe("eco_day");
    expect(g.unseenAchievements()).toBe(2);
    // Opening the list: seen, the badge goes.
    g.showOverlay({ kind: "achievements", back: "menu" });
    expect(g.unseenAchievements()).toBe(0);
    g.escape();
    g.escape();
    expect(g.overlay.kind).toBe("none");
    g.tick(MEDAL_SECONDS);
    expect(g.medal).toBe(null);
  });

  it("undo takes back the medal and the count with the achievement", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    s.inventory.solar = 5;
    // Two solar parks on the grid reach "solar_2" inside the place action.
    gridHere(s, Geo.project(11.5, 48.6));
    const a = s.place(Config.Kind.SOLAR, Geo.project(11.5, 48.6));
    gridHere(s, Geo.project(12.2, 48.4));
    const b = s.place(Config.Kind.SOLAR, Geo.project(12.2, 48.4));
    expect(a.ok && b.ok, `${a.reason} ${b.reason}`).toBe(true);
    expect(s.achieved).toContain("solar_2");
    g.tick(0.016);
    expect(g.medal!.id).toBe("solar_2");
    expect(g.unseenAchievements()).toBe(1);
    expect(s.undo().ok).toBe(true);
    expect(s.achieved).not.toContain("solar_2");
    g.tick(0.016);
    expect(g.medal).toBe(null);
    expect(g.unseenAchievements()).toBe(0);
  });

  it("a new or loaded game starts without medals", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5);
    g.sim!._unlock("solar_2");
    g.tick(0.016);
    expect(g.medal).not.toBe(null);
    g.startGame(Config.Mode.TOKENS, 6);
    expect(g.medal).toBe(null);
    expect(g.unseenAchievements()).toBe(0);
  });

  it("the trade buttons: 2 small for 1 middle, 2 middle for 1 HGÜ, with a toast either way", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    expect(g.lineTrades()).toEqual(["small_medium", "medium_big", "big_medium", "medium_small"]);
    s.inventory.line_small = 2;
    s.inventory.line_medium = 1;
    const big = s.inventory.line_big;
    g.tradeLines("small_medium");
    expect([s.inventory.line_small, s.inventory.line_medium]).toEqual([0, 2]);
    expect(g.toasts[g.toasts.length - 1]).toMatchObject({ text: "2 kleine Trassen gegen 1 mittlere getauscht", danger: false });
    g.tradeLines("medium_big");
    expect([s.inventory.line_medium, s.inventory.line_big]).toEqual([0, big + 1]);
    expect(g.toasts[g.toasts.length - 1]).toMatchObject({ text: "2 mittlere Trassen gegen 1 HGÜ getauscht", danger: false });
    g.tradeLines("small_medium");
    expect(g.toasts[g.toasts.length - 1]).toMatchObject({ text: "Zum Tauschen braucht es 2 kleine Trassen im Vorrat", danger: true });
    expect([s.inventory.line_small, s.inventory.line_medium, s.inventory.line_big]).toEqual([0, 0, big + 1]);
    // Sven, 2026-12-17: and back again, 1 for 2.
    g.tradeLines("big_medium");
    expect([s.inventory.line_medium, s.inventory.line_big]).toEqual([2, big]);
    expect(g.toasts[g.toasts.length - 1]).toMatchObject({ text: "1 HGÜ gegen 2 mittlere Trassen getauscht", danger: false });
    g.tradeLines("medium_small");
    expect([s.inventory.line_small, s.inventory.line_medium]).toEqual([2, 1]);
    expect(g.toasts[g.toasts.length - 1]).toMatchObject({ text: "1 mittlere gegen 2 kleine Trassen getauscht", danger: false });
    expect(s.undo().ok).toBe(true);
    expect([s.inventory.line_small, s.inventory.line_medium]).toEqual([0, 2]);
  });

  it("the end screen shows the stats text", () => {
    const g = newGame();
    g.startGame(Config.Mode.TOKENS, 5);
    const s = g.sim!;
    s.state = "lost";
    s.endReason = "Blackout in Hamburg";
    g.tick(0.016);
    expect(g.overlay).toMatchObject({ kind: "end", won: false, reason: "Blackout in Hamburg", stats: statsText(s) });
    expect(statsText(s)).toBe(
      `Erreicht: Tag 1\nÖkostrom-Anteil: 0 %\nCO₂-Budget verbraucht: 0 %\nAbgeregelter Ökostrom: 0 GWh\nNicht gelieferter Strom: 0 GWh\nErfolge: 0 von ${Config.ACHIEVEMENTS.length}`,
    );
    // Feedback from the end screen comes back to it.
    g.showOverlay({ kind: "feedback", back: "end" });
    g.escape();
    expect(g.overlay.kind).toBe("end");
  });

  it("toasts: at most three, gone after hold and fade", () => {
    const g = newGame();
    for (const t of ["a", "b", "c", "d"]) g.toast(t);
    expect(g.toasts.map((t) => t.text)).toEqual(["b", "c", "d"]);
    g.tick(3.0);
    expect(g.toasts.length).toBe(3);
    g.tick(0.9);
    expect(g.toasts.length).toBe(0);
  });
});

// --- Saving --------------------------------------------------------------------------------

describe("saving (menu.gd save_now, storage)", () => {
  it("a write that throws keeps the old save and says so once", () => {
    const storage = new FakeStorage();
    const g = newGame({ storage });
    const toasts = recordToasts(g);
    g.startGame(Config.Mode.TOKENS, 5);
    g.tick(0.016);
    const old = storage.getItem(SAVE_KEY)!;
    expect(old).toBe(toJson(g.sim!));

    storage.failing = true;
    g.selectTool("wind");
    click(g, Geo.project(8.3, 53.55));
    g.selectSpeed(3);
    for (let i = 0; i < 60; i++) g.tick(0.1); // 6 s: several autosaves
    expect(storage.writes).toBeGreaterThan(3);
    expect(storage.getItem(SAVE_KEY)).toBe(old);
    expect(loadGame(storage)!.hourTotal).toBe(Config.START_HOUR);
    expect(toasts.filter((t) => t.text === SAVE_FAILED_MESSAGE).length).toBe(1);
    expect(toasts.find((t) => t.text === SAVE_FAILED_MESSAGE)!.danger).toBe(true);
    expect(g.saveNow()).toBe("failed");
    expect(storage.getItem(SAVE_KEY)).toBe(old);

    // Storage works again: the next autosave writes, a later failure is told again.
    storage.failing = false;
    g.selectSpeed(0);
    for (let i = 0; i < 21; i++) g.tick(0.1);
    expect(storage.getItem(SAVE_KEY)).toBe(toJson(g.sim!));
    storage.failing = true;
    g.selectSpeed(3);
    for (let i = 0; i < 21; i++) g.tick(0.1);
    expect(toasts.filter((t) => t.text === SAVE_FAILED_MESSAGE).length).toBe(2);
  });

  it("blocked storage: the game runs without saving", () => {
    const g = newGame({ storage: null });
    expect(g.storageBlocked).toBe(true);
    expect(g.overlay).toEqual({ kind: "start", canContinue: false, saveText: "" });
    g.startGame(Config.Mode.TOKENS, 5);
    g.tick(0.016);
    expect(g.saveNow()).toBe("failed");
    g.setSound(false);
    expect(g.settings.sound).toBe(false);
  });

  it("two tabs: only the newest writes the save", () => {
    const storage = new FakeStorage();
    const bus = channelBus();
    let clock = 1000;
    const now = (): number => clock++;
    const a = newGame({ storage, channel: bus, now, random: seeded(1) });
    const b = newGame({ storage, channel: bus, now, random: seeded(2) });
    const aToasts = recordToasts(a);
    a.startGame(Config.Mode.TOKENS, 3);
    a.tick(0.016);
    expect(storage.getItem(SAVE_KEY)).toBe(toJson(a.sim!));
    expect(a.ownsSave).toBe(true);

    b.startGame(Config.Mode.TOKENS, 4, "de");
    expect(a.ownsSave).toBe(false);
    expect(b.ownsSave).toBe(true);
    expect(aToasts.filter((t) => t.text === OTHER_TAB_MESSAGE).length).toBe(1);
    b.tick(0.016);
    const bText = toJson(b.sim!);
    expect(storage.getItem(SAVE_KEY)).toBe(bText);

    // The older tab keeps playing but writes nothing.
    a.selectTool("wind");
    click(a, Geo.project(8.3, 53.55));
    a.selectSpeed(3);
    for (let i = 0; i < 30; i++) a.tick(0.1);
    expect(a.saveNow()).toBe("not_owner");
    expect(storage.getItem(SAVE_KEY)).toBe(bText);
    expect(loadGame(storage)!.noise.seed).toBe(4);
    expect(aToasts.filter((t) => t.text === OTHER_TAB_MESSAGE).length).toBe(1);

    // Continuing in the older tab makes it the newest: now b stops.
    expect(a.continueGame()).toBe(true);
    expect(a.sim!.noise.seed).toBe(4);
    expect(a.ownsSave).toBe(true);
    expect(b.ownsSave).toBe(false);
    expect(b.saveNow()).toBe("not_owner");
    a.dispose();
    b.dispose();
  });

  it("two tabs claiming at the same moment agree on one owner", () => {
    for (const seeds of [[1, 2], [2, 1], [5, 9]]) {
      const bus = channelBus();
      const storage = new FakeStorage();
      const a = newGame({ storage, channel: bus, now: () => 500, random: seeded(seeds[0]) });
      const b = newGame({ storage, channel: bus, now: () => 500, random: seeded(seeds[1]) });
      a.startGame(Config.Mode.TOKENS, 3);
      b.startGame(Config.Mode.TOKENS, 4);
      expect([a.ownsSave, b.ownsSave].filter((x) => x).length).toBe(1);
    }
  });

  it("a tab that missed the newer tab's claim learns it when it claims itself", () => {
    // b claims while a's channel is closed; a claims later with an older clock.
    const bus = channelBus();
    const storage = new FakeStorage();
    const b = newGame({ storage, channel: bus, now: () => 2000, random: seeded(2) });
    b.startGame(Config.Mode.TOKENS, 4);
    const a = newGame({ storage, channel: bus, now: () => 1000, random: seeded(1) });
    a.startGame(Config.Mode.TOKENS, 3);
    expect(b.ownsSave).toBe(true);
    expect(a.ownsSave).toBe(false);
  });

  it("without BroadcastChannel every tab owns its save", () => {
    const storage = new FakeStorage();
    const a = newGame({ storage, channel: null });
    const b = newGame({ storage, channel: null });
    a.startGame(Config.Mode.TOKENS, 3);
    b.startGame(Config.Mode.TOKENS, 4);
    expect(a.ownsSave && b.ownsSave).toBe(true);
  });

  it("the start screen offers a running save, not a finished or foreign one", () => {
    const storage = new FakeStorage();
    storage.setItem("savegame.json", "{}"); // a Godot-era key: not read
    storage.setItem(NEWS_KEY, NEWS[0].id); // "Was ist neu" already seen (news.test.ts)
    expect(newGame({ storage }).overlay).toMatchObject({ kind: "start", canContinue: false });
    const s = new Sim();
    s.start(Config.Mode.TOKENS, 2);
    s.hourTotal = 24.0 * 2 + 10;
    storage.setItem(SAVE_KEY, toJson(s));
    expect(newGame({ storage }).overlay).toEqual({ kind: "start", canContinue: true, saveText: "Gespeichert: Tag 3 von 7 · Deutschland" });
    // Mode B (budget) is gone: its running saves are not offered.
    const money = new Sim();
    money.start(Config.Mode.MONEY, 2);
    storage.setItem(SAVE_KEY, toJson(money));
    expect(newGame({ storage }).overlay).toMatchObject({ kind: "start", canContinue: false });
    storage.setItem(SAVE_KEY, toJson(s));
    s.state = "won";
    storage.setItem(SAVE_KEY, toJson(s));
    const g = newGame({ storage });
    expect(g.overlay).toMatchObject({ kind: "start", canContinue: false });
    expect(g.continueGame()).toBe(false);
    expect(g.sim).toBe(null);
    storage.setItem(SAVE_KEY, "{kaputt");
    expect(newGame({ storage }).overlay).toMatchObject({ kind: "start", canContinue: false });
  });
});
