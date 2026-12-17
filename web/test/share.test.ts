// Netz teilen (src/game/share.ts): the link code, the read-only view of a
// shared grid (Game.openShared) and sending picture + link.
import { deflateRawSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Kind as K } from "../src/sim/config";
import { Game, SHARE_BROKEN_MESSAGE, SHARE_UNSAVED_MESSAGE } from "../src/game/game";
import { HIGHSCORE_KEY } from "../src/game/highscores";
import {
  MAX_CODE_CHARS,
  SHARE_VERSION,
  captionLine,
  checkSnap,
  codeFromHash,
  decodeSnap,
  encodeSnap,
  fileName,
  hashOpener,
  resultOf,
  sendShare,
  shareText,
  shareUrl,
  simFromSnap,
  snapOf,
  type ShareDeps,
  type ShareSnap,
} from "../src/game/share";
import { SAVE_KEY, SETTINGS_KEY } from "../src/game/storage";
import { MapView } from "../src/map/map_view";
import { shareImageLayout, fitSize } from "../src/map/share_image";
import * as Geo from "../src/sim/geo";
import { toJson } from "../src/sim/save";
import type { Sim } from "../src/sim/sim";
import { Vec2 } from "../src/sim/vec2";
import { playSim } from "./bot_smart";
import { FakeStorage, channelBus, seeded } from "./fakes";
import { outcomeText, shortAddress } from "../src/ui/share";

declare const Buffer: { from(s: string): Uint8Array };

let played: Sim;
let snap: ShareSnap;

beforeAll(() => {
  played = playSim("de", 7); // a whole week by the smart bot: a real grid
  snap = snapOf(played, resultOf(played, { score: 82, label: "Netzprofi", won: true }));
}, 120000);

function newGame(storage = new FakeStorage(), channel: ReturnType<typeof channelBus> | null = null): Game {
  return new Game(new MapView(), { storage, channel, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });
}

/** A code made by hand from any JSON (deflate-raw + base64url, as encodeSnap does). */
function codeOf(data: unknown): string {
  return rawCode(JSON.stringify(data));
}
function rawCode(text: string): string {
  const z = deflateRawSync(Buffer.from(text));
  let bin = "";
  for (const b of z) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

describe("the link code", () => {
  it("survives the trip through the link and stays short", async () => {
    const code = await encodeSnap(snap);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(code.length).toBeLessThan(3000); // a whole save would be ~12,000
    expect(await decodeSnap(code)).toEqual(snap);
  });

  it("holds every place and line of the grid", () => {
    expect(snap.v).toBe(SHARE_VERSION);
    expect(snap.c).toBe("de");
    expect(snap.n.length).toBe(played.nodes.size);
    expect(snap.l.length).toBe(played.lines.size);
    expect(snap.r).toEqual({ day: 7, green: expect.any(Number), score: 82, label: "Netzprofi", won: true });
  });

  it("a game still running has no rating in it", () => {
    const r = resultOf(played);
    expect(r.score).toBeUndefined();
    expect(r.label).toBeUndefined();
    expect(r.green).toBe(Math.round((100 * played.totalGreen) / played.totalDelivered));
  });

  it("rebuilds the same grid on the map", () => {
    const s = simFromSnap(snap)!;
    expect(s.country).toBe("de");
    expect(s.state).toBe("running");
    const a = [...played.nodes.values()];
    const b = [...s.nodes.values()];
    expect(b.map((n) => n.kind)).toEqual(a.map((n) => n.kind));
    expect(b.map((n) => n.name)).toEqual(a.map((n) => n.name));
    for (let i = 0; i < a.length; i++) expect(b[i].pos.distanceTo(a[i].pos)).toBeLessThan(0.75);
    const idx = new Map(b.map((n, i) => [n.id, i]));
    const idxA = new Map(a.map((n, i) => [n.id, i]));
    const la = [...played.lines.values()];
    const lb = [...s.lines.values()];
    for (let i = 0; i < la.length; i++) {
      expect(idx.get(lb[i].a)).toBe(idxA.get(la[i].a));
      expect(idx.get(lb[i].b)).toBe(idxA.get(la[i].b));
      expect(lb[i].size).toBe(la[i].size);
      expect(lb[i].path.length).toBe(la[i].path.length);
      expect(lb[i].path[0]).toBe(s.nodes.get(lb[i].a)!.pos);
      expect(lb[i].capacity).toBeGreaterThan(0);
    }
    // Nothing of the fresh game shows: no city to come, no stock.
    expect(s.upcoming()).toBeNull();
    expect(Object.values(s.inventory).every((v) => !v)).toBe(true);
    // One solve ran: power flows on the lines, as in a game.
    expect(lb.some((l) => Math.abs(l.flow) > 0)).toBe(true);
    // And sharing the rebuilt grid gives the same code again.
    expect(snapOf(s, snap.r)).toEqual(snap);
  });

  it("leaves the page's country as it was", () => {
    Geo.setCountry("fr");
    simFromSnap(snap);
    expect(Geo.withCountry("fr", () => true)).toBe(true);
    Geo.setCountry("de");
  });

  it("refuses broken, foreign and oversized codes", async () => {
    const bad = (patch: (d: Record<string, unknown>) => void): string => {
      const d = structuredClone(snap) as unknown as Record<string, unknown>;
      patch(d);
      return codeOf(d);
    };
    const cases: [string, string][] = [
      ["empty", ""],
      ["not base64", "ab$cd"],
      ["not deflate", "AAAAAAAA"],
      ["not json", rawCode("hello")],
      ["json, not a share", codeOf([1, 2, 3])],
      ["other version", bad((d) => (d.v = 99))],
      ["unknown country", bad((d) => (d.c = "xx"))],
      ["no places", bad((d) => (d.n = []))],
      ["unknown kind", bad((d) => ((d.n as unknown[][])[0][0] = 77))],
      ["coordinate as text", bad((d) => ((d.n as unknown[][])[0][1] = "5"))],
      ["coordinate not finite", rawCode(JSON.stringify(snap).replace(/^\{"v":1,"c":"de","r":\{"day":7/, '{"v":1,"c":"de","r":{"day":1e999'))],
      ["name too long", bad((d) => ((d.n as unknown[][])[0][3] = "x".repeat(41)))],
      ["line to a missing place", bad((d) => ((d.l as unknown[][])[0][1] = 9999))],
      ["line to itself", bad((d) => ((d.l as unknown[][])[0][1] = (d.l as unknown[][])[0][0]))],
      ["odd path", bad((d) => ((d.l as unknown[][])[0][4] = [1, 2, 3]))],
      ["score out of range", bad((d) => ((d.r as Record<string, unknown>).score = 101))],
      ["too many places", bad((d) => (d.n = Array.from({ length: 401 }, () => (d.n as unknown[])[0])))],
      ["too long", "A".repeat(MAX_CODE_CHARS + 1)],
      // A tiny code that inflates to megabytes is cut off while reading.
      ["deflate bomb", rawCode(`{"v":1,"c":"de","n":"${" ".repeat(2_000_000)}"}`)],
    ];
    for (const [what, code] of cases) expect(await decodeSnap(code), what).toBeNull();
  });

  it("checkSnap copies only known fields", () => {
    const d = { ...structuredClone(snap), extra: "<script>" } as unknown;
    const c = checkSnap(d)!;
    expect("extra" in c).toBe(false);
  });

  it("goes into the hash of the page's address", () => {
    expect(shareUrl("https://x.io/energiewende/?a=1#old", "abc")).toBe("https://x.io/energiewende/?a=1#netz=abc");
    expect(codeFromHash("#netz=abc_-1")).toBe("abc_-1");
    expect(codeFromHash("netz=abc")).toBe("abc");
    expect(codeFromHash("#netz=")).toBeNull();
    expect(codeFromHash("#other=abc")).toBeNull();
    expect(codeFromHash("#netz=a b")).toBeNull();
    expect(shortAddress("https://henya14.github.io/energiewende/")).toBe("henya14.github.io/energiewende");
    expect(shortAddress("https://henya14.github.io/energiewende/index.html")).toBe("henya14.github.io/energiewende");
  });

  it("only the newest of two links opens (the first still decoding)", async () => {
    const opened: (string | null)[] = [];
    let releaseA: () => void = () => {};
    const decode = (code: string): Promise<ShareSnap | null> =>
      code === "slow" ? new Promise((res) => (releaseA = () => res({ ...snap, c: "slow" } as ShareSnap))) : Promise.resolve({ ...snap, c: "fast" } as ShareSnap);
    const open = hashOpener(decode, (s) => opened.push(s?.c ?? null));
    const a = open("#netz=slow");
    await open("#netz=fast");
    releaseA();
    await a;
    expect(opened).toEqual(["fast"]);
    await open("#nothing");
    expect(opened).toEqual(["fast"]);
  });
});

describe("words and picture", () => {
  it("caption, message and file name", () => {
    expect(captionLine("de", { day: 7, green: 74, score: 82, label: "x", won: true })).toBe("Deutschland · Tag 7 · 82/100 · 74 % grün");
    expect(captionLine("de", { day: 3, green: 40 })).toBe("Deutschland · Tag 3 · 40 % grün");
    expect(shareText("de", { day: 3, green: 40 })).toContain("noch im Bau");
    expect(fileName("at", { day: 7, green: 1 })).toBe("energiewende-osterreich-tag7.png");
  });

  it("picture layout: square map on top (the board is square), caption bar below, text shrinks to fit", () => {
    const lay = shareImageLayout();
    expect(lay.map.w).toBe(lay.map.h);
    expect(Config.BOARD.w / Config.BOARD.h).toBeCloseTo(1, 1);
    expect(lay.bar.y).toBe(lay.map.h);
    expect(lay.h).toBe(lay.map.h + lay.bar.h);
    expect(lay.line2.y).toBeLessThan(lay.h);
    expect(fitSize((s) => s * 30, 38, 600)).toBe(20);
    expect(fitSize((s) => s * 10, 38, 600)).toBe(38);
    expect(fitSize(() => 1e9, 38, 600)).toBe(16);
  });

  it("status lines", () => {
    expect(outcomeText("idle", false)).toBe("");
    expect(outcomeText("downloaded", true)).toContain("Link kopiert");
    expect(outcomeText("downloaded", false)).toContain("nicht zum Kopieren");
  });
});

describe("sending picture and link", () => {
  const file = new File([new Uint8Array([1, 2, 3])], "a.png", { type: "image/png" });
  const payload = { file, text: "Mein Netz", url: "https://x.io/#netz=abc" };
  function deps(over: Partial<ShareDeps> = {}): ShareDeps & { log: string[] } {
    const log: string[] = [];
    return {
      log,
      share: async (d) => void log.push(`share:${d.files?.length}:${d.text}`),
      canShare: () => true,
      download: (f) => void log.push(`download:${f.name}`),
      copy: async (t) => void log.push(`copy:${t}`),
      ...over,
    };
  }

  it("phone: the share menu gets picture, text and link", async () => {
    const d = deps();
    expect(await sendShare(payload, d)).toEqual({ outcome: "shared", copied: false });
    expect(d.log).toEqual(["share:1:Mein Netz\nhttps://x.io/#netz=abc"]);
  });

  it("closing the share menu downloads nothing", async () => {
    const d = deps({ share: () => Promise.reject(Object.assign(new Error("x"), { name: "AbortError" })) });
    expect(await sendShare(payload, d)).toEqual({ outcome: "cancelled", copied: false });
    expect(d.log).toEqual([]);
  });

  it("a refused share menu falls back to download + copied link", async () => {
    const d = deps({ share: () => Promise.reject(Object.assign(new Error("x"), { name: "NotAllowedError" })) });
    expect(await sendShare(payload, d)).toEqual({ outcome: "downloaded", copied: true });
    expect(d.log).toEqual(["download:a.png", "copy:https://x.io/#netz=abc"]);
  });

  it("laptop without file sharing: download + copied link", async () => {
    const d = deps({ canShare: () => false });
    expect(await sendShare(payload, d)).toEqual({ outcome: "downloaded", copied: true });
    const e = deps({ share: undefined, canShare: undefined });
    expect((await sendShare(payload, e)).outcome).toBe("downloaded");
  });

  it("copy refused: downloaded, the link not copied", async () => {
    const d = deps({ canShare: () => false, copy: () => Promise.reject(new Error("denied")) });
    expect(await sendShare(payload, d)).toEqual({ outcome: "downloaded", copied: false });
  });

  it("download throws: failed, and nothing is copied", async () => {
    const d = deps({ canShare: () => false, download: () => { throw new Error("blocked"); } });
    expect(await sendShare(payload, d)).toEqual({ outcome: "failed", copied: false });
    expect(d.log).toEqual([]);
  });
});

describe("looking at a shared grid", () => {
  it("writes nothing: no save, no highscore, no settings, no claim", () => {
    const storage = new FakeStorage();
    storage.map.set(SAVE_KEY, "my-own-save");
    const g = newGame(storage);
    const before = storage.writes;
    expect(g.openShared(snap)).toBe(true);
    expect(g.overlay.kind).toBe("shared");
    expect(g.ownsSave).toBe(false);
    // Time does not run even when asked to, so the shared game never ends or records.
    g.selectSpeed(3);
    g.togglePause();
    for (let i = 0; i < 200; i++) g.tick(0.5);
    expect(g.saveNow()).toBe("not_owner");
    g.openMenu();
    g.escape();
    g.resume();
    expect(g.overlay.kind).toBe("shared");
    expect(storage.writes).toBe(before);
    expect(storage.map.get(SAVE_KEY)).toBe("my-own-save");
    expect(storage.map.has(HIGHSCORE_KEY)).toBe(false);
    expect(g.sim!.hourTotal).toBe(6 * 24 + 12);
  });

  it("takes no builds", () => {
    const g = newGame();
    g.openShared(snap);
    const nodes = g.sim!.nodes.size;
    const lines = g.sim!.lines.size;
    g.resume();
    g.selectTool(K.WIND as never);
    g.pointerDown(new Vec2(600, 300), 0);
    g.pointerUp(new Vec2(600, 300), 0);
    g.selectTool("line" as never);
    const [a, b] = [...g.sim!.nodes.values()];
    g.pointerDown(a.pos, 0);
    g.pointerUp(b.pos, 0);
    expect(g.sim!.nodes.size).toBe(nodes);
    expect(g.sim!.lines.size).toBe(lines);
  });

  it("stays read-only even if the bar were gone (second layer: time, builds, saves)", () => {
    const storage = new FakeStorage();
    const g = newGame(storage);
    g.openShared(snap);
    // No path of the UI clears the shared overlay; this one simulates a future one.
    (g as unknown as { overlay: unknown }).overlay = { kind: "none" };
    const before = storage.writes;
    const hour = g.sim!.hourTotal;
    const nodes = g.sim!.nodes.size;
    g.selectSpeed(3);
    for (let i = 0; i < 20; i++) g.tick(0.5);
    expect(g.sim!.hourTotal).toBe(hour);
    g.selectTool(K.WIND as never);
    g.pointerDown(new Vec2(600, 300), 0);
    g.pointerUp(new Vec2(600, 300), 0);
    expect(g.sim!.nodes.size).toBe(nodes);
    g.ownsSave = true;
    expect(g.saveNow()).toBe("not_owner");
    expect(storage.writes).toBe(before);
  });

  it("Esc and the menu bring the shared bar back, never the game", () => {
    const g = newGame();
    g.openShared(snap);
    g.showOverlay({ kind: "credits", back: "game" });
    g.escape();
    expect(g.overlay.kind).toBe("shared");
    g.showOverlay({ kind: "none" });
    expect(g.overlay.kind).toBe("shared");
  });

  it("a tab with the viewer's game keeps saving (the view posts no claim)", () => {
    const bus = channelBus();
    const storage = new FakeStorage();
    const own = newGame(storage, bus);
    own.startGame(Config.Mode.TOKENS, 3, "de");
    const viewer = newGame(storage, bus);
    viewer.openShared(snap);
    expect(own.ownsSave).toBe(true);
    own.selectSpeed(1);
    own.tick(0.5);
    expect(own.saveNow()).not.toBe("not_owner");
  });

  it("a game in this tab is saved before the shared grid replaces it", () => {
    const storage = new FakeStorage();
    const g = newGame(storage);
    g.startGame(Config.Mode.TOKENS, 3, "de");
    const mine = g.sim!;
    mine.inventory[K.WIND] = 42; // a change the autosave has not written yet
    expect(g.openShared(snap)).toBe(true);
    expect(storage.map.get(SAVE_KEY)).toBe(toJson(mine));
  });

  it("if that save fails, the game stays and nothing opens", () => {
    const storage = new FakeStorage();
    const g = newGame(storage);
    g.startGame(Config.Mode.TOKENS, 3, "de");
    const mine = g.sim!;
    mine.inventory[K.WIND] = 42;
    storage.failing = true;
    expect(g.openShared(snap)).toBe(false);
    expect(g.sim).toBe(mine);
    expect(g.shared).toBeNull();
    expect(g.ownsSave).toBe(true);
    expect(g.toasts.some((t) => t.text === SHARE_UNSAVED_MESSAGE)).toBe(true);
  });

  it("a broken link only shows a hint", () => {
    const storage = new FakeStorage();
    const g = newGame(storage);
    const before = storage.writes;
    expect(g.openShared(null)).toBe(false);
    expect(g.shared).toBeNull();
    expect(g.overlay.kind).toBe("start");
    expect(g.toasts.some((t) => t.text === SHARE_BROKEN_MESSAGE)).toBe(true);
    expect(storage.writes).toBe(before);
  });

  it("Selbst spielen without a save: a new game in that country, saved as usual", () => {
    const storage = new FakeStorage();
    const g = newGame(storage);
    g.openShared({ ...snap, c: "at", n: snap.n, l: snap.l });
    g.leaveShared(true);
    expect(g.shared).toBeNull();
    expect(g.sim!.country).toBe("at");
    expect(g.ownsSave).toBe(true);
    g.tick(0.1);
    expect(storage.map.has(SAVE_KEY)).toBe(true);
  });

  it("Selbst spielen with a save: start screen, the save untouched", () => {
    const storage = new FakeStorage();
    const first = newGame(storage);
    first.startGame(Config.Mode.TOKENS, 3, "de");
    first.saveNow();
    const saved = storage.map.get(SAVE_KEY);
    const g = newGame(storage);
    g.openShared({ ...snap, c: "fr" });
    g.leaveShared(true);
    expect(g.sim).toBeNull();
    expect(g.overlay).toMatchObject({ kind: "start", canContinue: true });
    expect(storage.map.get(SAVE_KEY)).toBe(saved);
    expect(JSON.parse(storage.map.get(SETTINGS_KEY)!).country).toBe("fr");
    // Weiterspielen brings the viewer's own game back.
    expect(g.continueGame()).toBe(true);
    expect(g.sim!.country).toBe("de");
  });

  it("Zum Startbildschirm: no game, nothing written", () => {
    const storage = new FakeStorage();
    const g = newGame(storage);
    g.openShared(snap);
    const before = storage.writes;
    g.leaveShared(false);
    expect(g.sim).toBeNull();
    expect(g.overlay.kind).toBe("start");
    expect(storage.writes).toBe(before);
  });
});
