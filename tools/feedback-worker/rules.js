// The rules of a feedback message, shared by the worker and its tests.
// Kept out of worker.js: `wrangler dev` refuses a worker module whose
// exports are anything but handlers.

export const CATEGORIES = ["bug", "idea", "balance"];
export const SOURCES = ["energiewende", "felgen-trader", "cookita"];
export const MAX_CHARS = 2000;
// Spam limit per sender: at most this many messages in the window (raised
// from 5 after play-tests: one eager tester hit it within a session).
export const LIMIT = 20;
export const WINDOW_SECONDS = 600;

export function check(d) {
  if (!d || typeof d !== "object") return "Leere Nachricht";
  if (typeof d.id !== "string" || !/^[0-9a-f]{32}$/.test(d.id)) return "Ungültige Nachrichten-Id";
  if (!CATEGORIES.includes(d.category)) return "Unbekannte Kategorie";
  if (typeof d.text !== "string" || d.text.trim().length < 3) return "Text fehlt";
  if (d.text.length > MAX_CHARS) return `Text zu lang (höchstens ${MAX_CHARS} Zeichen)`;
  if (d.day != null && !(Number.isInteger(d.day) && d.day >= 0 && d.day <= 99)) return "Ungültiger Tag";
  if (d.mode != null && !["", "A", "B"].includes(d.mode)) return "Ungültiger Modus";
  if (d.version != null && (typeof d.version !== "string" || d.version.length > 20)) return "Ungültige Version";
  if (d.source != null && !SOURCES.includes(d.source)) return "Unbekanntes Spiel";
  return "";
}

/** Feedback and statistics older than this are deleted every night (the
 * game's privacy page promises 12 months). */
export const KEEP_DAYS = 365;

// --- Play statistics (POST /events) ------------------------------------------
export const EVENT_KINDS = ["start", "day", "pick", "end", "beat"];
/** Events per request: the game sends a small batch at most once a minute. */
export const MAX_BATCH = 50;
export const MAX_DATA_CHARS = 1000;
/** Per sender (IP hash) in WINDOW_SECONDS: far above one honest player
 * (about 30 events an hour), far below a flood. */
export const EVENT_LIMIT = 600;
const HEX32 = /^[0-9a-f]{32}$/;

export function checkEvents(d) {
  if (!d || typeof d !== "object") return "Leere Nachricht";
  if (typeof d.player !== "string" || !HEX32.test(d.player)) return "Ungültige Spieler-Id";
  if (typeof d.session !== "string" || !HEX32.test(d.session)) return "Ungültige Spiel-Id";
  if (d.source != null && d.source !== "energiewende") return "Unbekanntes Spiel";
  if (d.device != null && !["phone", "desktop"].includes(d.device)) return "Ungültiges Gerät";
  if (d.lang != null && !["de", "en"].includes(d.lang)) return "Ungültige Sprache";
  if (d.version != null && (typeof d.version !== "string" || d.version.length > 20)) return "Ungültige Version";
  if (!Array.isArray(d.events) || d.events.length === 0) return "Keine Ereignisse";
  if (d.events.length > MAX_BATCH) return `Zu viele Ereignisse (höchstens ${MAX_BATCH})`;
  for (const e of d.events) {
    if (!e || typeof e !== "object") return "Ungültiges Ereignis";
    if (typeof e.id !== "string" || !HEX32.test(e.id)) return "Ungültige Ereignis-Id";
    if (!EVENT_KINDS.includes(e.kind)) return "Unbekanntes Ereignis";
    if (!Number.isFinite(e.at) || e.at < 1.7e12 || e.at > 4.1e12) return "Ungültige Zeit";
    if (!e.data || typeof e.data !== "object" || Array.isArray(e.data)) return "Ungültige Daten";
    if (JSON.stringify(e.data).length > MAX_DATA_CHARS) return "Daten zu groß";
  }
  return "";
}
