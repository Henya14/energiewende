// The rules of scripts/ui/feedback.gd (the feedback window): categories, what
// may be sent, what goes to the server, and the sender that keeps one id per
// message. The window itself (text field, buttons) is in the HTML interface;
// the text stays there, so nothing is lost when sending fails.
import * as Config from "../sim/config";
import type { Sim } from "../sim/sim";
import type { FeedbackStatus } from "./api";
import { L } from "../i18n";

export interface Category {
  /** Key sent to the server. */
  key: string;
  /** Button text. */
  label: string;
  hint: string;
}

export const CATEGORIES: readonly Category[] = [
  { key: "bug", label: L("Fehler", "Bug"), hint: L("Etwas funktioniert nicht oder sieht falsch aus", "Something doesn't work or looks wrong") },
  { key: "idea", label: L("Idee", "Idea"), hint: L("Ein Vorschlag, was das Spiel besser macht", "A suggestion to make the game better") },
  { key: "balance", label: L("Balancing", "Balancing"), hint: L("Zu leicht, zu schwer, zu schnell, zu langsam", "Too easy, too hard, too fast, too slow") },
];
export const MAX_CHARS = 2000;
export const TIMEOUT_SECONDS = 15.0;

export const TITLE = "Feedback";
export const INTRO = L(
  "Was ist dir aufgefallen? Das Team liest jede Nachricht. Mitgeschickt werden nur Spieltag, Modus und Version, nichts Persönliches.",
  "What did you notice? The team reads every message. Only the game day, mode and version are sent along, nothing personal.",
);
export const HEADING = L("WORUM GEHT ES?", "WHAT IS IT ABOUT?");
export const PLACEHOLDER = L(
  "Zum Beispiel: An Tag 4 nachts ging Hamburg aus, obwohl der Speicher voll war.",
  "For example: on day 4 at night Hamburg went dark, although the storage was full.",
);
export const SENDING_TEXT = L("Wird gesendet …", "Sending …");
export const SENT_TEXT = L("Danke! Dein Feedback ist angekommen.", "Thanks! Your feedback arrived.");
export const NO_CONNECTION = L(
  "Keine Verbindung zum Server. Dein Text bleibt hier, versuch es gleich nochmal.",
  "No connection to the server. Your text stays here, try again in a moment.",
);
export const TOO_MANY = L("Gerade zu viele Nachrichten. Warte eine Minute, dein Text bleibt hier.", "Too many messages right now. Wait a minute, your text stays here.");

/** Godot's String.length(): characters, not UTF-16 units. */
function chars(s: string): number {
  return [...s].length;
}

/** "12 / 2000 Zeichen" under the text field when nothing blocks sending. */
export function countText(text: string): string {
  return L(`${chars(text)} / ${MAX_CHARS} Zeichen`, `${chars(text)} / ${MAX_CHARS} characters`);
}

/** Why sending is not possible right now, or "". */
export function blocker(category: string, text: string, url: string): string {
  if (url === "") return L("Feedback ist noch nicht verbunden (der Server fehlt noch).", "Feedback is not connected yet (the server is still missing).");
  if (category === "") return L("Wähle oben, worum es geht.", "Pick above what it is about.");
  if (chars(text.trim()) < 3) return L("Schreib ein paar Worte.", "Write a few words.");
  if (chars(text) > MAX_CHARS) return L(`Zu lang: höchstens ${MAX_CHARS} Zeichen (jetzt ${chars(text)}).`, `Too long: at most ${MAX_CHARS} characters (now ${chars(text)}).`);
  return "";
}

export interface Payload {
  id: string;
  category: string;
  text: string;
  version: string;
  day: number;
  mode: string;
  /** Which game sent it: the feedback server is shared with Felgen-Trader. */
  source: "energiewende";
}

/** What goes to the server. Only game facts, nothing about the player. */
export function payload(id: string, category: string, text: string, sim: Sim | null): Payload {
  const p: Payload = { id, category, text: text.trim(), version: Config.GAME_VERSION, day: 0, mode: "", source: "energiewende" };
  if (sim !== null) {
    p.day = Math.min(sim.day(), Config.DAYS_TO_WIN);
    p.mode = sim.mode === Config.Mode.TOKENS ? "A" : "B";
    // The server checks `mode`, so the country rides on the version text
    // (no server change): "0.9.3 at".
    if (sim.country !== "de") p.version = `${Config.GAME_VERSION} ${sim.country}`;
  }
  return p;
}

/** The error text for a server answer that is not a success. */
export async function errorText(res: { status: number; text(): Promise<string> }): Promise<string> {
  if (res.status === 429) return TOO_MANY;
  if (res.status >= 400) {
    let reason = L(`Fehler ${res.status}`, `Error ${res.status}`);
    try {
      const reply: unknown = JSON.parse(await res.text());
      if (reply !== null && typeof reply === "object" && !Array.isArray(reply)) {
        const err = (reply as Record<string, unknown>).error;
        if (err !== undefined) reason = String(err);
      }
    } catch {
      // not JSON: the code is enough
    }
    return L(`Der Server hat abgelehnt: ${reason}`, `The server refused: ${reason}`);
  }
  return NO_CONNECTION;
}

/** 32 hex characters (16 random bytes), like Crypto.generate_random_bytes(16).hex_encode(). */
export function newMessageId(random: () => number): string {
  let out = "";
  for (let i = 0; i < 16; i++) out += Math.floor(random() * 256).toString(16).padStart(2, "0");
  return out;
}

/**
 * Sends feedback. One id per message: a retry after a failure (timeout, no
 * connection, server error) sends the same id, and the server ignores an id
 * it already has, so a message is never stored twice. A changed message
 * (other text or category) and every message after a success get a new id.
 */
export class FeedbackSender {
  status: FeedbackStatus = { kind: "idle" };
  /** The id of the message that was not delivered yet, or "". */
  messageId = "";
  /** The message the id belongs to. */
  private _idFor = "";
  private _inFlight: Promise<void> | null = null;

  constructor(
    private readonly deps: { fetch: typeof fetch; feedbackUrl: string; random: () => number },
    private readonly onChange: () => void,
  ) {}

  get sending(): boolean {
    return this._inFlight !== null;
  }

  /** The window opens: an old "sent" or error line is not shown again. */
  reset(): void {
    if (!this.sending) this.status = { kind: "idle" };
  }

  send(category: string, text: string, sim: Sim | null): Promise<void> {
    // A second call while one is under way (double click, Enter) joins it
    // instead of starting a parallel request: one message, one request.
    if (this._inFlight !== null) return this._inFlight;
    if (blocker(category, text, this.deps.feedbackUrl) !== "") return Promise.resolve();
    const message = JSON.stringify([category, text]);
    if (this.messageId === "" || this._idFor !== message) {
      this.messageId = newMessageId(this.deps.random);
      this._idFor = message;
    }
    const body = JSON.stringify(payload(this.messageId, category, text, sim));
    this.status = { kind: "sending" };
    this.onChange();
    this._inFlight = this._post(body).finally(() => {
      this._inFlight = null;
      this.onChange();
    });
    return this._inFlight;
  }

  private async _post(body: string): Promise<void> {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = setTimeout(() => ctrl?.abort(), TIMEOUT_SECONDS * 1000);
    try {
      const res = await this.deps.fetch(this.deps.feedbackUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: ctrl?.signal,
      });
      if (res.status === 200) {
        // Stored: only now forget the id (the next message gets a new one).
        this.messageId = "";
        this._idFor = "";
        this.status = { kind: "sent" };
        return;
      }
      this.status = { kind: "error", message: await errorText(res) };
    } catch {
      this.status = { kind: "error", message: NO_CONNECTION };
    } finally {
      clearTimeout(timer);
    }
  }
}
