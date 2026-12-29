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

// --- Anonymous problem counters (POST /problems) -----------------------------
export const PROBLEM_KINDS = ["error", "picture", "sound", "song-slow", "song-failed", "finger", "stuck", "loading", "frozen"];
/** Reports a day, all players together. There is no limit per sender: that
 * would need something that tells senders apart. */
export const PROBLEM_LIMIT = 2000;

/** Only fixed words and code positions get through, so no free text (and
 * nothing personal in it) can end up in the table. */
export function checkProblem(d) {
  const fits = (v, re) => typeof v === "string" && re.test(v);
  if (!d || typeof d !== "object") return "Leere Meldung";
  if (d.source !== "cookita") return "Unbekanntes Spiel";
  if (!PROBLEM_KINDS.includes(d.kind)) return "Unbekanntes Problem";
  if (!fits(d.place, /^[A-Za-z0-9]{1,8}( [A-Za-z0-9]{1,8})?$/)) return "Ungültiger Ort";
  if (!fits(d.detail, /^([A-Za-z]{1,30}( [A-Za-z][\w-]{0,30}\.(js|html):\d{1,6}:\d{1,7})?)?$/)) return "Ungültige Angabe";
  if (!fits(d.version, /^\d{4}-\d\d-\d\dT\d\d:\d\d$/)) return "Ungültige Version";
  return "";
}

/** Rough device from the User-Agent header, which every request carries. */
export function deviceOf(agent) {
  const a = agent || "";
  // Newer iPhones always claim iOS 18 there; Safari's own number is the true one.
  const ios = /Version\/(\d+)/.exec(a) || /OS (\d+)_/.exec(a);
  if (/iPhone|iPad/.test(a)) return (/iPad/.test(a) ? "iPad" : "iPhone") + (ios ? " " + ios[1].slice(0, 3) : "");
  const android = /Android (\d{1,3})/.exec(a);
  if (/Android/.test(a)) return "Android" + (android ? " " + android[1] : "");
  return /Macintosh/.test(a) ? "Mac" : /Windows/.test(a) ? "Windows" : "other";
}

// --- Anonymous visit counters (POST /visits) ---------------------------------
/** Visits a day, all players together (no limit per sender, as above). */
export const VISIT_LIMIT = 20000;

export function checkVisit(d) {
  if (!d || typeof d !== "object") return "Leere Meldung";
  return d.source === "cookita" ? "" : "Unbekanntes Spiel";
}

/** Two letters, or '??': Cloudflare says XX for unknown and T1 for Tor. */
export function countryOf(cf) {
  const c = cf?.country;
  return typeof c === "string" && /^[A-Z]{2}$/.test(c) && c !== "XX" ? c : "??";
}
