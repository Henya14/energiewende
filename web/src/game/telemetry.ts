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
// - Each waiting event keeps the session it belongs to, and a request carries
//   one session only: a new game started before the old one's events are sent
//   (offline, a quick restart) must not take them over.
// - An event over the server's size limit would make it refuse the whole
//   batch: the rarest actions are left out until it fits.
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

/** An event in the buffer, with the game it belongs to. */
interface Waiting extends StatEvent {
  session: string;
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
/** The server takes no event with more data (tools/feedback-worker/rules.js). */
export const MAX_DATA_CHARS = 1000;
export const MAX_BUFFER = 200;
/** Send at most once a minute (or when MAX_BATCH events wait). */
export const FLUSH_SECONDS = 60;
/** A "still playing" sign every 5 minutes of playing time. */
export const BEAT_SECONDS = 300;

// --- Texts (Henrik revises these before release) -----------------------------

export const ASK_TITLE = L("Hilf mit, das Spiel besser zu machen", "Help make the game better");
export const ASK_TEXT = L(
  "Darf das Spiel eine Statistik ohne Namen senden? Wie lange du spielst, welches Land und was du baust. So sehen wir, wo es zu schwer oder zu leicht ist. Du kannst es später im Menü ändern.",
  "May the game send statistics without your name? How long you play, which country and what you build. That shows us where it is too hard or too easy. You can change it later in the menu.",
);
export const ASK_YES = L("Statistik senden", "Send statistics");
export const ASK_NO = L("Nicht senden", "Don't send");
export const TOGGLE_ON = L("Statistik: an", "Statistics: on");
export const TOGGLE_OFF = L("Statistik: aus", "Statistics: off");
export const TOGGLE_TIP = L(
  "Spielstatistik ohne Namen: wie lange, welches Land, was gebaut wird. Keine IP-Adresse. Ausschalten löscht die Nummer dieses Browsers.",
  "Play statistics without names: how long, which country, what gets built. No IP address. Switching off deletes this browser's number.",
);

export const ASK_MORE = L("Datenschutz", "Privacy");

// --- Privacy page (Datenschutz) ---------------------------------------------------

/** Henrik, 2026-12-17: the contact for questions and deletion requests. */
export const CONTACT_EMAIL = "henrikeloe@gmail.com";
/** Statistics and feedback older than this are deleted on the server. */
export const KEEP_MONTHS = 12;

export const PRIVACY_TITLE = L("Datenschutz", "Privacy");
export const PRIVACY_INTRO = L("Energiewende ist ein kostenloses Hobbyspiel. Hier steht, was es speichert und schickt.", "Energiewende is a free hobby game. This is what it stores and sends.");
export const PRIVACY_SECTIONS: readonly { heading: string; text: string }[] = [
  {
    heading: L("Auf deinem Gerät", "On your device"),
    text: L(
      "Spielstand, Bestenliste, Sterne und Einstellungen liegen nur in deinem Browser. Sie verlassen ihn nie.",
      "Your saved game, leaderboard, stars and settings stay in your browser. They never leave it.",
    ),
  },
  {
    heading: L("Spielstatistik (nur mit deinem Ja)", "Play statistics (only with your yes)"),
    text: L(
      "Wie lange du spielst, welches Land, was du baust und zu welcher Spielzeit, den Strompreis im Spiel, welche Abendkarten und Forschung du wählst und wie das Spiel endet. Dazu: Telefon oder Computer, Sprache und die ungefähre Stadt. Erkannt wirst du nur an einer zufälligen Nummer in diesem Browser. Kein Name, keine IP-Adresse.",
      "How long you play, which country, what you build and at what game time, the power price in the game, which evening cards and research you pick and how the game ends. Also: phone or computer, language and the rough city. You are recognised only by a random number in this browser. No name, no IP address.",
    ),
  },
  {
    heading: "Feedback",
    text: L(
      "Was du ins Feedback schreibst, mit Spieltag und Version. Gegen Spam wird eine verschlüsselte Form deiner IP-Adresse gespeichert, nie die Adresse selbst.",
      "What you write in the feedback, with the game day and version. Against spam an encrypted form of your IP address is stored, never the address itself.",
    ),
  },
  {
    heading: L("Wo und wie lange", "Where and how long"),
    text: L(
      `Bei Cloudflare (Datenbank) und GitHub (Webseite). Statistik und Feedback werden nach ${KEEP_MONTHS} Monaten gelöscht.`,
      `At Cloudflare (database) and GitHub (website). Statistics and feedback are deleted after ${KEEP_MONTHS} months.`,
    ),
  },
  {
    heading: L("Deine Rechte", "Your rights"),
    text: L(
      `Die Statistik kannst du jederzeit im Menü ausschalten, das löscht die Nummer in deinem Browser. Für Auskunft oder Löschung schreib an ${CONTACT_EMAIL} und nenn deine Nummer von unten.`,
      `You can switch the statistics off in the menu at any time; that deletes the number in your browser. For access or deletion write to ${CONTACT_EMAIL} and give your number from below.`,
    ),
  },
];
export const PRIVACY_NUMBER = L("Deine Nummer", "Your number");
export const PRIVACY_NO_NUMBER = L("keine (Statistik aus oder noch nichts gesendet)", "none (statistics off or nothing sent yet)");

// --- Device -------------------------------------------------------------------------

/** Phone/tablet or computer, from what the browser says about itself.
 * Henrik, 2026-12-17: his Mac was counted as "phone": the old test
 * ("pointer: coarse") follows emulation, extensions and drawing tablets. The
 * browser's mobile flag (or the user agent where it has none) does not; an
 * iPad says "Macintosh" but has a touch screen. */
export function deviceOf(nav: { userAgent: string; maxTouchPoints?: number; userAgentData?: { mobile?: boolean } }): "phone" | "desktop" {
  if (nav.userAgentData?.mobile === true) return "phone";
  const ua = nav.userAgent;
  if (/Mobi|Android|iPhone|iPad|iPod/.test(ua)) return "phone";
  if (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1) return "phone"; // iPadOS
  return "desktop";
}

// --- The sender -----------------------------------------------------------------

export class Telemetry {
  private _consent: Consent;
  private _player = "";
  private _session = "";
  private _buffer: Waiting[] = [];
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

  /** This browser's random number, "" before the first event after a yes. */
  get player(): string {
    return this._player;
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
    this._buffer.push({ id: this._hex(), kind, at: this.deps.now(), data: fitted({ ...data, play_s: this.playSeconds }), session: this._session });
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
    const batch = nextBatch(this._buffer);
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
    for (let i = 0; i < all.length; ) {
      const part = nextBatch(all.slice(i));
      i += part.length;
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

  private _body(batch: readonly Waiting[]): string {
    const events: StatEvent[] = batch.map(({ session: _session, ...e }) => e);
    return JSON.stringify({ player: this._player, session: batch[0].session, device: this.deps.device, lang: this.deps.lang, version: Config.GAME_VERSION, source: "energiewende", events });
  }

  private _hex(): string {
    let s = "";
    for (let i = 0; i < 8; i++) s += Math.floor(this.deps.random() * 0x10000).toString(16).padStart(4, "0");
    return s;
  }
}

/** The oldest events of one game, at most MAX_BATCH (`from` is not empty). */
function nextBatch(from: readonly Waiting[]): Waiting[] {
  const other = from.findIndex((e) => e.session !== from[0].session);
  return from.slice(0, Math.min(MAX_BATCH, other < 0 ? from.length : other));
}

/** Leaves out the rarest actions until the server takes the event. */
function fitted(data: StatEvent["data"]): StatEvent["data"] {
  if (typeof data.actions !== "object") return data;
  const most = Object.entries(data.actions).sort((a, b) => b[1] - a[1]);
  let out = data;
  while (most.length > 0 && JSON.stringify(out).length > MAX_DATA_CHARS) {
    most.pop();
    out = { ...data, actions: Object.fromEntries(most) };
  }
  return out;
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
