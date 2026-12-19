// Play statistics (Henrik, 2026-12-17): only after a yes, pseudonymous, and
// sending never breaks the game.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Game } from "../src/game/game";
import { MapView } from "../src/map/map_view";
import * as Save from "../src/sim/save";
import { CONSENT_KEY, MAX_BATCH, MAX_DATA_CHARS, PLAYER_KEY, Telemetry, type TelemetryDeps } from "../src/game/telemetry";
import { FakeStorage, seeded } from "./fakes";

interface Sent {
  url: string;
  body: { player: string; session: string; events: { id: string; kind: string; data: Record<string, unknown> }[] };
}

function server(status = 200): { fetch: typeof fetch; sent: Sent[]; status: number; fail: boolean } {
  const s = {
    sent: [] as Sent[],
    status,
    fail: false,
    fetch: (async (url: string, init: RequestInit) => {
      if (s.fail) throw new Error("offline");
      expect((init.headers as Record<string, string>)["Content-Type"]).toBe("text/plain");
      s.sent.push({ url, body: JSON.parse(String(init.body)) });
      return { ok: s.status >= 200 && s.status < 300, status: s.status } as Response;
    }) as unknown as typeof fetch,
  };
  return s;
}

function game(st = new FakeStorage(), srv = server(), beacon: TelemetryDeps["beacon"] = null, seed = 3): { g: Game; st: FakeStorage; srv: ReturnType<typeof server> } {
  let t = 1.8e12;
  const g = new Game(new MapView(), { storage: st, channel: null, fetch: srv.fetch, feedbackUrl: "https://fb.example", random: seeded(seed), now: () => (t += 1000), beacon });
  return { g, st, srv };
}

function playOneDay(g: Game): void {
  g.startGame(Config.Mode.TOKENS, 5, "de");
  const sim = g.sim!;
  const t = [...sim.nodes.values()].filter((n) => n.isConsumer());
  sim.inventory.line_big = 1;
  sim.buildLine(t[0].id, t[1].id, Config.LineSize.BIG);
  while (sim.state === "running") sim.advance(Config.TICK_HOURS);
  g.tick(0.016);
}

describe("consent", () => {
  it("asks first; without a yes nothing is collected or sent", async () => {
    const { g, st, srv } = game();
    expect(g.statsConsent()).toBe("ask");
    playOneDay(g);
    await g.stats.flush();
    expect(g.stats.waiting).toHaveLength(0);
    expect(srv.sent).toHaveLength(0);
    expect(st.getItem(PLAYER_KEY)).toBeNull();
  });

  it("no: never anything, and the answer is kept", async () => {
    const { g, st, srv } = game();
    g.setStatsConsent(false);
    playOneDay(g);
    await g.stats.flush();
    expect(srv.sent).toHaveLength(0);
    expect(st.getItem(CONSENT_KEY)).toBe("no");
    expect(game(st).g.statsConsent()).toBe("no");
  });

  it("switching off later forgets the player id and what waits", () => {
    const { g, st } = game();
    g.setStatsConsent(true);
    playOneDay(g);
    expect(st.getItem(PLAYER_KEY)).toMatch(/^[0-9a-f]{32}$/);
    expect(g.stats.waiting.length).toBeGreaterThan(0);
    g.setStatsConsent(false);
    expect(st.getItem(PLAYER_KEY)).toBeNull();
    expect(g.stats.waiting).toHaveLength(0);
  });
});

describe("what is sent", () => {
  it("start, the day with what was built and done, the evening pick: one player, one session", async () => {
    const { g, st, srv } = game();
    g.setStatsConsent(true);
    playOneDay(g);
    g.chooseUpgrade(0, 0, "gas_turbines");
    await g.stats.flush();
    expect(srv.sent).toHaveLength(1);
    const b = srv.sent[0].body;
    expect(srv.sent[0].url).toBe("https://fb.example/events");
    expect(b.player).toBe(st.getItem(PLAYER_KEY));
    expect(b.events.map((e) => e.kind)).toEqual(["start", "day", "pick"]);
    expect(b.events[0].data).toMatchObject({ country: "de", mode: "A", resumed: false });
    expect(b.events[1].data).toMatchObject({ day: 1, actions: { "build_line:line_big": 1 } });
    expect(b.events[1].data).toMatchObject({ price: expect.any(Number), build_times: expect.any(Object) });
    expect(Object.values(b.events[1].data.build_times as Record<string, number>).reduce((x, y) => x + y, 0)).toBe(1);
    expect(b.events[2].data).toMatchObject({ day: 1, goal: "gas_turbines", uses: {} });
    expect(JSON.stringify(b)).not.toMatch(/henrik|@/i);
  });

  it("the player id stays across visits; every game is a new session", async () => {
    const st = new FakeStorage();
    const a = game(st);
    a.g.setStatsConsent(true);
    a.g.startGame(Config.Mode.TOKENS, 5, "de");
    await a.g.stats.flush();
    const b = game(st, server(), null, 4);
    b.g.startGame(Config.Mode.TOKENS, 6, "dk");
    await b.g.stats.flush();
    expect(b.srv.sent[0].body.player).toBe(a.srv.sent[0].body.player);
    expect(b.srv.sent[0].body.session).not.toBe(a.srv.sent[0].body.session);
  });

  it("the action hook is never saved", () => {
    const { g } = game();
    g.setStatsConsent(true);
    g.startGame(Config.Mode.TOKENS, 5, "de");
    expect(g.sim!.onAction).not.toBeNull();
    expect(Save.toJson(g.sim!)).not.toContain("onAction");
    expect(Save.fromJson(Save.toJson(g.sim!))!.onAction).toBeNull();
  });
});

describe("failure paths", () => {
  function sender(srv: ReturnType<typeof server>, beacon: TelemetryDeps["beacon"] = null): Telemetry {
    const st = new FakeStorage();
    st.setItem(CONSENT_KEY, "yes");
    let t = 1.8e12;
    const s = new Telemetry({ storage: st, fetch: srv.fetch, serverUrl: "https://fb.example", random: seeded(9), now: () => (t += 1000), beacon, device: "phone", lang: "de" });
    s.startSession({ country: "de" });
    return s;
  }

  it("offline or a busy server: the events stay and go with the next try", async () => {
    const srv = server(503);
    const s = sender(srv);
    await s.flush();
    expect(s.waiting).toHaveLength(1);
    srv.fail = true;
    await s.flush();
    expect(s.waiting).toHaveLength(1);
    srv.fail = false;
    srv.status = 200;
    await s.flush();
    expect(s.waiting).toHaveLength(0);
    expect(srv.sent.map((x) => x.body.events[0].id)).toEqual([srv.sent[0].body.events[0].id, srv.sent[0].body.events[0].id]);
  });

  it("a new game before the old one's events are sent: each keeps its own session", async () => {
    for (const way of ["flush", "leave"] as const) {
      const srv = server();
      const left: Blob[] = [];
      const s = sender(srv, (_url, b) => left.push(b) > 0);
      s.track("day", { day: 1 });
      s.startSession({ country: "dk" });
      if (way === "flush") {
        await s.flush();
        await s.flush();
      } else s.leave();
      const sent: Sent["body"][] = way === "flush" ? srv.sent.map((x) => x.body) : await Promise.all(left.map(async (b) => JSON.parse(await b.text())));
      expect(sent.map((b) => b.events.map((e) => e.kind)), way).toEqual([["start", "day"], ["start"]]);
      expect(sent[0].session, way).not.toBe(sent[1].session);
      expect(sent[0].events[0], way).not.toHaveProperty("session");
      expect(s.waiting, way).toHaveLength(0);
    }
  });

  it("a day with very many kinds of actions still fits the server's limit; the most frequent stay", () => {
    const s = sender(server());
    const actions = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`some_action:number_${i}`, i + 1]));
    s.track("day", { day: 3, actions });
    const data = s.waiting[1].data;
    expect(JSON.stringify(data).length).toBeLessThanOrEqual(MAX_DATA_CHARS);
    expect(data.day).toBe(3);
    expect(data.actions).toHaveProperty(["some_action:number_79"], 80);
    expect(data.actions).not.toHaveProperty(["some_action:number_0"]);
  });

  it("a refused batch (400) is dropped, never retried", async () => {
    const srv = server(400);
    const s = sender(srv);
    await s.flush();
    expect(s.waiting).toHaveLength(0);
  });

  it("two flushes at once: one request, nothing sent twice", async () => {
    const srv = server();
    const s = sender(srv);
    await Promise.all([s.flush(), s.flush()]);
    expect(srv.sent).toHaveLength(1);
  });

  it("at most MAX_BATCH per request; leaving sends the rest by beacon in parts", () => {
    const beacons: string[] = [];
    const s = sender(server(), (_url, body) => {
      beacons.push(String(body.size));
      return true;
    });
    for (let i = 0; i < MAX_BATCH + 5; i++) s.track("beat", { day: 1 });
    s.leave();
    expect(beacons).toHaveLength(2);
    expect(s.waiting).toHaveLength(0);
  });

  it("a blocked storage still plays: the id lives for this visit", async () => {
    const st = new FakeStorage();
    st.failing = true;
    const srv = server();
    const { g } = game(st, srv);
    g.setStatsConsent(true);
    g.startGame(Config.Mode.TOKENS, 5, "de");
    await g.stats.flush();
    expect(srv.sent[0].body.player).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe("privacy page", () => {
  it("opens from start and menu, goes back, and shows the player's number once there is one", async () => {
    const { PRIVACY_SECTIONS, CONTACT_EMAIL } = await import("../src/game/telemetry");
    const { g } = game();
    g.showOverlay({ kind: "privacy", back: "start" });
    expect(g.overlay.kind).toBe("privacy");
    g.escape();
    expect(g.overlay.kind).toBe("start");
    expect(g.statsPlayer()).toBe("");
    g.setStatsConsent(true);
    g.startGame(Config.Mode.TOKENS, 5, "de");
    expect(g.statsPlayer()).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.stringify(PRIVACY_SECTIONS)).toContain(CONTACT_EMAIL);
    expect(JSON.stringify(PRIVACY_SECTIONS)).toContain("12 Monaten");
  });
});

describe("device", () => {
  it("a Mac is a computer even when it reports touch-like input; phones and iPads are phones", async () => {
    const { deviceOf } = await import("../src/game/telemetry");
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
    expect(deviceOf({ userAgent: mac, maxTouchPoints: 0 })).toBe("desktop");
    expect(deviceOf({ userAgent: mac, maxTouchPoints: 0, userAgentData: { mobile: false } })).toBe("desktop");
    expect(deviceOf({ userAgent: mac, maxTouchPoints: 5 })).toBe("phone"); // iPad in desktop mode
    expect(deviceOf({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148" })).toBe("phone");
    expect(deviceOf({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36" })).toBe("phone");
    expect(deviceOf({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0", userAgentData: { mobile: false } })).toBe("desktop");
  });
});
