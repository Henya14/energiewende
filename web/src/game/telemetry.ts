// Play statistics (Henrik, 2026-12-17): how long, what and how people play,
// so the game can be tuned to real players. Only after a "yes" on the start
// screen; "no" sends nothing, ever. Pseudonymous: a random player id made in
// this browser after the yes, no name, no IP (the server keeps only the city
// Cloudflare reads from the connection). The server is the feedback worker
// (tools/feedback-worker, POST /events).
//
// Failure paths & concurrency:
// - Sending runs in the background and never blocks or breaks the game:
//   every error is swallowed, the events stay in the buffer for the next try.
// - One request at a time (`_inFlight`): a second flush while one runs does
//   nothing, so the same events are never sent twice in parallel. The beacon
//   on leaving may resend events of a request still running: the server
//   stores each event id once.
// - The buffer is capped (MAX_BUFFER, oldest go first): an offline evening
//   cannot grow it without end.
// - "No" clears the buffer and the player id at once; a request already on
//   its way still lands (it was collected under the yes).
// - The player id is written before the first event: if the browser refuses
//   the write, the id lives for this visit only (a new one next time).
import { L } from "../i18n";
import * as Config from "../sim/config";

export const CONSENT_KEY = "energiewende.stats.v1";
export const PLAYER_KEY = "energiewende.player.v1";

export type Consent = "yes" | "no" | "ask";
export type EventKind = "start" | "day" | "pick" | "end" | "beat";

export interface StatEvent {
  id: string;
  kind: EventKind;
  /** Browser clock, ms. */
  at: number;
  data: Record<string, string | number | boolean | Record<string, number>>;
}

export interface TelemetryDeps {
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  fetch: typeof fetch;
  /** The feedback server; "" turns statistics off. */
  serverUrl: string;
  random: () => number;
  now: () => number;
  /** navigator.sendBeacon, or null where it does not exist. */
  beacon: ((url: string, body: Blob) => boolean) | null;
  device: "phone" | "desktop";
  lang: "de" | "en";
}

export const MAX_BATCH = 50;
export const MAX_BUFFER = 200;
/** Send at most once a minute (or when MAX_BATCH events wait). */
export const FLUSH_SECONDS = 60;
/** A "still playing" sign every 5 minutes of playing time. */
export const BEAT_SECONDS = 300;

// --- Texts (Henrik revises these before release) -----------------------------

export const ASK_TITLE = L("Darf das Spiel mitzählen?", "May the game keep count?");
export const ASK_TEXT = L(
  "Damit das Spiel besser wird, möchten wir sehen, wie gespielt wird: wie lange, welches Land, was gebaut wird und wo es schwer wird. Ohne Namen und ohne IP-Adresse, nur mit einer zufälligen Nummer für diesen Browser und der ungefähren Stadt. Du kannst es im Menü jederzeit ausschalten.",
  "To make the game better we would like to see how it is played: how long, which country, what gets built and where it gets hard. No name and no IP address, only a random number for this browser and the rough city. You can switch it off in the menu at any time.",
);
export const ASK_YES = L("Ja, gern", "Yes, sure");
export const ASK_NO = L("Nein", "No");
export const TOGGLE_ON = L("Statistik: an", "Statistics: on");
export const TOGGLE_OFF = L("Statistik: aus", "Statistics: off");
export const TOGGLE_TIP = L(
  "Anonyme Spielstatistik: wie lange, welches Land, was gebaut wird. Ohne Namen, ohne IP-Adresse. Ausschalten löscht die Nummer dieses Browsers.",
  "Anonymous play statistics: how long, which country, what gets built. No name, no IP address. Switching off deletes this browser's number.",
);

// --- The sender -----------------------------------------------------------------

export class Telemetry {
  private _consent: Consent;
  private _player = "";
  private _session = "";
  private _buffer: StatEvent[] = [];
  private _inFlight = false;
  private _lastFlush: number;
  private _playSeconds = 0;
  private _beatSeconds = 0;

  constructor(private readonly deps: TelemetryDeps) {
    const stored = read(deps.storage, CONSENT_KEY);
    this._consent = stored === "yes" || stored === "no" ? stored : "ask";
    if (this._consent === "yes") this._player = read(deps.storage, PLAYER_KEY) ?? "";
    this._lastFlush = deps.now();
  }

  /** "ask" until the player answered (also when the server is not set up). */
  get consent(): Consent {
    return this._consent;
  }

  /** Whether events are collected right now. */
  get on(): boolean {
    return this._consent === "yes" && this.deps.serverUrl !== "";
  }

  /** Seconds of play in the running session (only while the game runs). */
  get playSeconds(): number {
    return Math.round(this._playSeconds);
  }

  /** The answer on the start screen or the menu toggle. */
  setConsent(yes: boolean): void {
    this._consent = yes ? "yes" : "no";
    write(this.deps.storage, CONSENT_KEY, this._consent);
    if (!yes) {
      // "No" forgets everything this browser knew: the next yes is a new player.
      this._buffer = [];
      this._player = "";
      this._session = "";
      remove(this.deps.storage, PLAYER_KEY);
    }
  }

  /** A new game or a loaded save: a new session, and its start event. */
  startSession(data: StatEvent["data"]): void {
    this._session = this._hex();
    this._playSeconds = 0;
    this._beatSeconds = 0;
    this.track("start", data);
  }

  track(kind: EventKind, data: StatEvent["data"]): void {
    if (!this.on || this._session === "") return;
    if (this._player === "") {
      this._player = this._hex();
      write(this.deps.storage, PLAYER_KEY, this._player);
    }
    this._buffer.push({ id: this._hex(), kind, at: this.deps.now(), data: { ...data, play_s: this.playSeconds } });
    if (this._buffer.length > MAX_BUFFER) this._buffer.splice(0, this._buffer.length - MAX_BUFFER);
  }

  /** Every frame: counts playing time, sends the beat and the batch. */
  tick(dtSeconds: number, playing: boolean, day: number): void {
    if (!this.on) return;
    if (playing) {
      this._playSeconds += dtSeconds;
      this._beatSeconds += dtSeconds;
      if (this._beatSeconds >= BEAT_SECONDS) {
        this._beatSeconds = 0;
        this.track("beat", { day });
      }
    }
    const due = this.deps.now() - this._lastFlush >= FLUSH_SECONDS * 1000 || this._buffer.length >= MAX_BATCH;
    if (due && this._buffer.length > 0) void this.flush();
  }

  /** Sends the oldest waiting events. Never throws. */
  async flush(): Promise<void> {
    if (!this.on || this._inFlight || this._buffer.length === 0) return;
    this._inFlight = true;
    this._lastFlush = this.deps.now();
    const batch = this._buffer.slice(0, MAX_BATCH);
    try {
      const r = await this.deps.fetch(this._url(), { method: "POST", headers: { "Content-Type": "text/plain" }, body: this._body(batch) });
      // 2xx: stored. 400: the server will never take these: drop them too.
      // 429, 5xx: keep them for the next try.
      if (r.ok || r.status === 400) this._drop(batch);
    } catch {
      // offline: keep them
    } finally {
      this._inFlight = false;
    }
  }

  /** The tab closes or hides: what still waits goes by beacon (no answer). */
  leave(): void {
    if (!this.on || this._buffer.length === 0 || this.deps.beacon === null) return;
    const all = this._buffer;
    for (let i = 0; i < all.length; i += MAX_BATCH) {
      const part = all.slice(i, i + MAX_BATCH);
      try {
        if (this.deps.beacon(this._url(), new Blob([this._body(part)], { type: "text/plain" }))) this._drop(part);
      } catch {
        // the browser refused: the next visit does not see these (no storage), fine
      }
    }
  }

  /** For tests: what waits. */
  get waiting(): readonly StatEvent[] {
    return this._buffer;
  }

  private _drop(sent: readonly StatEvent[]): void {
    const ids = new Set(sent.map((e) => e.id));
    this._buffer = this._buffer.filter((e) => !ids.has(e.id));
  }

  private _url(): string {
    return this.deps.serverUrl.replace(/\/$/, "") + "/events";
  }

  private _body(events: readonly StatEvent[]): string {
    return JSON.stringify({ player: this._player, session: this._session, device: this.deps.device, lang: this.deps.lang, version: Config.GAME_VERSION, source: "energiewende", events });
  }

  private _hex(): string {
    let s = "";
    for (let i = 0; i < 8; i++) s += Math.floor(this.deps.random() * 0x10000).toString(16).padStart(4, "0");
    return s;
  }
}

function read(st: TelemetryDeps["storage"], key: string): string | null {
  try {
    return st?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(st: TelemetryDeps["storage"], key: string, value: string): void {
  try {
    st?.setItem(key, value);
  } catch {
    // blocked or full: the answer holds for this visit
  }
}

function remove(st: TelemetryDeps["storage"], key: string): void {
  try {
    st?.removeItem(key);
  } catch {
    // nothing to do
  }
}
