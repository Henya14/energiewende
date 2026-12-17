// Takes feedback from the game and stores it in D1. Nothing else.
// POST JSON { id, category, text, day, mode, version, source } -> 200 { ok: true }
// `source` says which game sent it; Energiewende sends none and gets "energiewende".

const CATEGORIES = ["bug", "idea", "balance"];
export const SOURCES = ["energiewende", "felgen-trader"];
const MAX_CHARS = 2000;
// Spam limit per sender: at most this many messages in the window (raised
// from 5 after play-tests: one eager tester hit it within a session).
export const LIMIT = 20;
export const WINDOW_SECONDS = 600;

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim());
    const cors = allowed.includes(origin)
      ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" }
      : {};
    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors } });

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return reply(405, { error: "Nur POST" });
    if (!cors["Access-Control-Allow-Origin"]) return reply(403, { error: "Unbekannte Seite" });
    if (!env.SALT) return reply(500, { error: "Server nicht fertig eingerichtet" });

    let data;
    try {
      data = await request.json();
    } catch {
      return reply(400, { error: "Kein gültiges JSON" });
    }
    const problem = check(data);
    if (problem) return reply(400, { error: problem });

    const sender = await sha256(env.SALT + (request.headers.get("CF-Connecting-IP") || "unknown"));
    const now = new Date();
    const since = new Date(now.getTime() - WINDOW_SECONDS * 1000).toISOString();

    // Check and write in ONE statement: the limit is counted inside the INSERT,
    // so two requests at the same moment cannot both slip past a separate check.
    // A known id (retry after a timeout) inserts nothing and still counts as ok.
    const known = await env.DB.prepare("SELECT 1 FROM feedback WHERE id = ?").bind(data.id).first();
    if (known) return reply(200, { ok: true, duplicate: true });
    const res = await env.DB.prepare(
      `INSERT OR IGNORE INTO feedback (id, created_at, category, text, day, mode, version, sender, source)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?11
       WHERE (SELECT COUNT(*) FROM feedback WHERE sender = ?8 AND created_at > ?9) < ?10`
    ).bind(data.id, now.toISOString(), data.category, data.text.trim(), data.day ?? null, data.mode ?? null, data.version ?? null, sender, since, LIMIT, data.source ?? "energiewende").run();
    if (res.meta.changes === 1) return reply(200, { ok: true });
    // Nothing written: either the same id won a race (fine) or the limit is reached.
    const again = await env.DB.prepare("SELECT 1 FROM feedback WHERE id = ?").bind(data.id).first();
    if (again) return reply(200, { ok: true, duplicate: true });
    return reply(429, { error: "Zu viele Nachrichten, bitte kurz warten" });
  },
};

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

async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
