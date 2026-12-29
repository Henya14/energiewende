// Takes feedback from the game and stores it in D1. Nothing else.
// POST JSON { id, category, text, day, mode, version, source } -> 200 { ok: true }
// `source` says which game sent it; Energiewende sends none and gets "energiewende".
// POST /problems: anonymous counters of what broke in Cocinita (see countProblem).
// POST /visits: anonymous counters of how often Cocinita was opened, per country (see countVisit).
// POST /events: play statistics of players who said yes (see storeEvents).

import { EVENT_LIMIT, KEEP_DAYS, LIMIT, PROBLEM_LIMIT, VISIT_LIMIT, WINDOW_SECONDS, check, checkEvents, checkProblem, checkVisit, countryOf, deviceOf } from "./rules.js";

// The default export is the only export: `wrangler dev` refuses a worker
// module that also exports plain values (LIMIT, check, ...), so the rules
// the tests need live in rules.js.
export default {
  /** Every night (wrangler.toml crons): what is older than KEEP_DAYS goes.
   * One DELETE per table, run alone: a failure leaves everything as it was
   * and the next night tries again. */
  async scheduled(_event, env) {
    const cutoff = new Date(Date.now() - KEEP_DAYS * 86400 * 1000).toISOString();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM plays WHERE created_at < ?").bind(cutoff),
      env.DB.prepare("DELETE FROM feedback WHERE created_at < ?").bind(cutoff),
      env.DB.prepare("DELETE FROM problems WHERE day < ?").bind(cutoff.slice(0, 10)),
      env.DB.prepare("DELETE FROM visits WHERE day < ?").bind(cutoff.slice(0, 10)),
    ]);
  },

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
      // Text, not request.json(): the game sends events as text/plain, so the
      // browser needs no preflight and navigator.sendBeacon works on leaving.
      data = JSON.parse(await request.text());
    } catch {
      return reply(400, { error: "Kein gültiges JSON" });
    }
    if (new URL(request.url).pathname === "/events") return storeEvents(request, env, data, reply);
    if (new URL(request.url).pathname === "/problems") return countProblem(request, env, data, reply);
    if (new URL(request.url).pathname === "/visits") return countVisit(request, env, data, reply);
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

async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Play statistics: one batch of events, stored all or nothing (D1 batch is
 * one transaction). Each row carries what Cloudflare knows about the
 * connection (country, city), never the IP.
 *
 * Failure paths & concurrency:
 * - A retry (timeout, the beacon on leaving after a normal send) sends the
 *   same event ids: INSERT OR IGNORE stores each event once.
 * - The spam limit is counted inside each INSERT, so parallel batches from
 *   one sender cannot slip past a separate check; a refused event uses up
 *   nothing. If the limit stops part of a batch, the rest is simply lost:
 *   statistics, not data anyone needs back.
 * - A failed batch writes nothing; the game keeps the events and tries again. */
async function storeEvents(request, env, data, reply) {
  const problem = checkEvents(data);
  if (problem) return reply(400, { error: problem });
  const sender = await sha256(env.SALT + (request.headers.get("CF-Connecting-IP") || "unknown"));
  const now = new Date();
  const since = new Date(now.getTime() - WINDOW_SECONDS * 1000).toISOString();
  const cf = request.cf || {};
  const geo = typeof cf.country === "string" ? cf.country.slice(0, 2) : null;
  const city = typeof cf.city === "string" ? cf.city.slice(0, 80) : null;
  const sql = `INSERT OR IGNORE INTO plays (id, created_at, client_at, player, session, kind, data, geo_country, city, device, lang, version, sender)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13
    WHERE (SELECT COUNT(*) FROM plays WHERE sender = ?13 AND created_at > ?14) < ?15`;
  const statements = data.events.map((e) =>
    env.DB.prepare(sql).bind(e.id, now.toISOString(), new Date(e.at).toISOString(), data.player, data.session, e.kind, JSON.stringify(e.data), geo, city, data.device ?? null, data.lang ?? null, data.version ?? null, sender, since, EVENT_LIMIT),
  );
  const results = await env.DB.batch(statements);
  const stored = results.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
  if (stored > 0) return reply(200, { ok: true, stored });
  // Nothing new: all known already (a retry, fine) or the limit is reached.
  const known = await env.DB.prepare("SELECT COUNT(*) AS n FROM plays WHERE id IN (" + data.events.map(() => "?").join(",") + ")").bind(...data.events.map((e) => e.id)).first();
  if (known && known.n === data.events.length) return reply(200, { ok: true, stored: 0, duplicate: true });
  return reply(429, { error: "Zu viele Ereignisse, bitte kurz warten" });
}

/** One more of a problem that happened today. The IP is not read at all, so
 * nothing here can lead back to a player.
 *
 * Failure paths & concurrency: one statement counts the daily cap and adds 1,
 * so parallel reports neither lose a count nor slip past the cap. If it fails,
 * nothing is written; the game does not try again, so nothing counts twice. */
async function countProblem(request, env, data, reply) {
  const problem = checkProblem(data);
  if (problem) return reply(400, { error: problem });
  const res = await env.DB.prepare(
    `INSERT INTO problems (day, source, kind, place, detail, device, version, n)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, 1
     WHERE (SELECT COALESCE(SUM(n), 0) FROM problems WHERE day = ?1) < ?8
     ON CONFLICT DO UPDATE SET n = n + 1`
  ).bind(new Date().toISOString().slice(0, 10), data.source, data.kind, data.place, data.detail, deviceOf(request.headers.get("User-Agent")), data.version, PROBLEM_LIMIT).run();
  return res.meta.changes > 0 ? reply(200, { ok: true }) : reply(429, { error: "Heute sind es genug Meldungen" });
}

/** The game was opened once more today, from this country. Only the country is
 * taken from the connection, never the IP or the city.
 *
 * Failure paths & concurrency: as in countProblem, one statement counts the
 * cap and adds 1; a failed or refused visit is only a missing count. */
async function countVisit(request, env, data, reply) {
  const problem = checkVisit(data);
  if (problem) return reply(400, { error: problem });
  const res = await env.DB.prepare(
    `INSERT INTO visits (day, source, country, n)
     SELECT ?1, ?2, ?3, 1
     WHERE (SELECT COALESCE(SUM(n), 0) FROM visits WHERE day = ?1) < ?4
     ON CONFLICT DO UPDATE SET n = n + 1`
  ).bind(new Date().toISOString().slice(0, 10), data.source, countryOf(request.cf), VISIT_LIMIT).run();
  return res.meta.changes > 0 ? reply(200, { ok: true }) : reply(429, { error: "Heute sind es genug Besuche" });
}
