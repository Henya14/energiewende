// The rules of a feedback message, shared by the worker and its tests.
// Kept out of worker.js: `wrangler dev` refuses a worker module whose
// exports are anything but handlers.

export const CATEGORIES = ["bug", "idea", "balance"];
export const SOURCES = ["energiewende", "felgen-trader"];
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
