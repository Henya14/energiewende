// Run: node --experimental-sqlite worker.test.mjs
// The worker against a real SQLite database (same SQL dialect as D1).
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { EVENT_LIMIT, LIMIT, MAX_BATCH } from "./rules.js";

function fakeEnv() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  const DB = {
    prepare(sql) {
      let args = [];
      const st = {
        bind(...a) { args = a; return st; },
        async first() { return db.prepare(sql).get(...args) ?? null; },
        async run() { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
      };
      return st;
    },
    // D1's batch: one transaction, all statements or none.
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const st of statements) out.push(await st.run());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { db, env: { DB, SALT: "test-salt", ALLOWED_ORIGINS: "https://henya14.github.io" } };
}
const id = (n) => n.toString(16).padStart(32, "0");
const msg = (n, extra = {}) => ({ id: id(n), category: "bug", text: "Hamburg ging nachts aus", day: 4, mode: "A", version: "0.6", ...extra });
function req(body, { origin = "https://henya14.github.io", ip = "1.2.3.4", method = "POST" } = {}) {
  return new Request("https://w.example/", { method, headers: { Origin: origin, "CF-Connecting-IP": ip, "Content-Type": "application/json" }, body: method === "POST" ? JSON.stringify(body) : undefined });
}
const rows = (db) => db.prepare("SELECT * FROM feedback").all();
let n = 0;
async function test(name, fn) { await fn(); n++; console.log("ok -", name); }

await test("stores one message with its game facts, never the IP", async () => {
  const { db, env } = fakeEnv();
  const r = await worker.fetch(req(msg(1)), env);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), "https://henya14.github.io");
  const all = rows(db);
  assert.equal(all.length, 1);
  assert.equal(all[0].category, "bug");
  assert.equal(all[0].day, 4);
  assert.ok(!JSON.stringify(all[0]).includes("1.2.3.4"));
});

await test("a retry with the same id stores nothing new", async () => {
  const { db, env } = fakeEnv();
  await worker.fetch(req(msg(1)), env);
  const r = await worker.fetch(req(msg(1)), env);
  assert.equal(r.status, 200);
  assert.equal(rows(db).length, 1);
});

await test("the same message sent twice at once: exactly one row", async () => {
  const { db, env } = fakeEnv();
  const rs = await Promise.all([worker.fetch(req(msg(7)), env), worker.fetch(req(msg(7)), env)]);
  assert.deepEqual(rs.map((r) => r.status), [200, 200]);
  assert.equal(rows(db).length, 1);
});

await test("spam limit: a refused message stores nothing and others still can send", async () => {
  const { db, env } = fakeEnv();
  for (let i = 0; i < LIMIT; i++) assert.equal((await worker.fetch(req(msg(i + 1)), env)).status, 200);
  const r = await worker.fetch(req(msg(99)), env);
  assert.equal(r.status, 429);
  assert.equal(rows(db).length, LIMIT);
  assert.equal((await worker.fetch(req(msg(100), {}), env)).status, 429, "still limited, the refusal did not reset anything");
  assert.equal((await worker.fetch(req(msg(102), { ip: "5.6.7.8" }), env)).status, 200, "another sender is not blocked");
});

await test("parallel burst from one sender never stores more than the limit", async () => {
  const { db, env } = fakeEnv();
  const rs = await Promise.all(Array.from({ length: LIMIT + 4 }, (_, i) => worker.fetch(req(msg(i + 1)), env)));
  assert.equal(rows(db).length, LIMIT);
  assert.equal(rs.filter((r) => r.status === 429).length, 4);
});

await test("bad input and foreign pages are refused and store nothing", async () => {
  const { db, env } = fakeEnv();
  const bad = [msg(1, { category: "spam" }), msg(2, { text: "  " }), msg(3, { text: "x".repeat(2001) }), msg(4, { id: "abc" }), msg(5, { day: 3.5 })];
  for (const b of bad) assert.equal((await worker.fetch(req(b), env)).status, 400, JSON.stringify(b).slice(0, 60));
  assert.equal((await worker.fetch(req(msg(6), { origin: "https://evil.example" }), env)).status, 403);
  assert.equal((await worker.fetch(req(null, { method: "GET" }), env)).status, 405);
  assert.equal(rows(db).length, 0);
});

await test("old senders without source are stored as energiewende", async () => {
  const { db, env } = fakeEnv();
  await worker.fetch(req(msg(1)), env);
  assert.equal(rows(db)[0].source, "energiewende");
});

await test("felgen-trader feedback keeps its source; an unknown game is refused", async () => {
  const { db, env } = fakeEnv();
  assert.equal((await worker.fetch(req(msg(1, { source: "felgen-trader", mode: "", day: 9, version: "W2 Mi" })), env)).status, 200);
  assert.equal((await worker.fetch(req(msg(2, { source: "tetris" })), env)).status, 400);
  const all = rows(db);
  assert.equal(all.length, 1);
  assert.equal(all[0].source, "felgen-trader");
  assert.equal(all[0].day, 9);
});

await test("cookita feedback is stored as the game sends it", async () => {
  const { db, env } = fakeEnv();
  // The same fields as map/feedback.js in the cookita repo: no day, no mode; version = dish and language.
  const { day, mode, ...sent } = msg(1, { source: "cookita", version: "P3 hu" });
  assert.equal((await worker.fetch(req(sent), env)).status, 200);
  assert.equal(rows(db).length, 1);
  assert.equal(rows(db)[0].source, "cookita");
  assert.equal(rows(db)[0].version, "P3 hu");
});

await test("preflight answers with CORS for the game", async () => {
  const { env } = fakeEnv();
  const r = await worker.fetch(req(null, { method: "OPTIONS" }), env);
  assert.equal(r.status, 204);
  assert.equal(r.headers.get("Access-Control-Allow-Methods"), "POST");
});

// --- Play statistics (POST /events) ---------------------------------------
const P = "a".repeat(32);
const S = "b".repeat(32);
const ev = (k, kind = "day", data = { day: 2 }) => ({ id: id(k), kind, at: 1.8e12 + k, data });
const batch = (events, extra = {}) => ({ player: P, session: S, device: "phone", lang: "de", version: "0.6", source: "energiewende", events, ...extra });
function evReq(body, { ip = "1.2.3.4", origin = "https://henya14.github.io", cf = { country: "DE", city: "Hamburg" } } = {}) {
  const r = new Request("https://w.example/events", { method: "POST", headers: { Origin: origin, "CF-Connecting-IP": ip, "Content-Type": "text/plain" }, body: JSON.stringify(body) });
  Object.defineProperty(r, "cf", { value: cf });
  return r;
}
const plays = (db) => db.prepare("SELECT * FROM plays ORDER BY id").all();

await test("events: a batch is stored with player, city and country, never the IP", async () => {
  const { db, env } = fakeEnv();
  const r = await worker.fetch(evReq(batch([ev(1, "start", { country: "dk" }), ev(2)])), env);
  assert.equal(r.status, 200);
  const all = plays(db);
  assert.equal(all.length, 2);
  assert.equal(all[0].player, P);
  assert.equal(all[0].city, "Hamburg");
  assert.equal(all[0].geo_country, "DE");
  assert.equal(all[0].kind, "start");
  assert.deepEqual(JSON.parse(all[0].data), { country: "dk" });
  assert.ok(!JSON.stringify(all).includes("1.2.3.4"));
  assert.equal(rows(db).length, 0, "nothing lands in the feedback table");
});

await test("events: a retry and a parallel double send store every event once", async () => {
  const { db, env } = fakeEnv();
  const b = batch([ev(1), ev(2), ev(3)]);
  await worker.fetch(evReq(b), env);
  const again = await worker.fetch(evReq(b), env);
  assert.equal(again.status, 200);
  await Promise.all([worker.fetch(evReq(batch([ev(4)])), env), worker.fetch(evReq(batch([ev(4)])), env)]);
  assert.equal(plays(db).length, 4);
});

await test("events: bad input is refused and stores nothing", async () => {
  const { db, env } = fakeEnv();
  const bad = [
    batch([ev(1, "hack")]),
    batch([ev(1)], { player: "me" }),
    batch([]),
    batch(Array.from({ length: MAX_BATCH + 1 }, (_, i) => ev(i + 1))),
    batch([{ ...ev(1), data: { x: "y".repeat(1001) } }]),
    batch([{ ...ev(1), at: "today" }]),
    batch([ev(1)], { source: "tetris" }),
  ];
  for (const b of bad) assert.equal((await worker.fetch(evReq(b), env)).status, 400, JSON.stringify(b).slice(0, 80));
  assert.equal((await worker.fetch(evReq(batch([ev(1)]), { origin: "https://evil.example" }), env)).status, 403);
  assert.equal(plays(db).length, 0);
});

await test("events: the limit stops a flood; a refused batch uses up nothing; others still send", async () => {
  const { db, env } = fakeEnv();
  let k = 0;
  while (k < EVENT_LIMIT) {
    const n = Math.min(MAX_BATCH, EVENT_LIMIT - k);
    assert.equal((await worker.fetch(evReq(batch(Array.from({ length: n }, () => ev(++k)))), env)).status, 200);
  }
  assert.equal((await worker.fetch(evReq(batch([ev(++k)])), env)).status, 429);
  assert.equal(plays(db).length, EVENT_LIMIT);
  assert.equal((await worker.fetch(evReq(batch([ev(++k)]), { ip: "5.6.7.8" }), env)).status, 200);
});

await test("events: parallel batches from one sender never pass the limit", async () => {
  const { db, env } = fakeEnv();
  let k = 0;
  const batches = Array.from({ length: EVENT_LIMIT / MAX_BATCH + 3 }, () => batch(Array.from({ length: MAX_BATCH }, () => ev(++k))));
  await Promise.all(batches.map((b) => worker.fetch(evReq(b), env)));
  assert.equal(plays(db).length, EVENT_LIMIT);
});

await test("nightly clean-up: only rows older than 12 months go, in both tables", async () => {
  const { db, env } = fakeEnv();
  const old = new Date(Date.now() - 400 * 86400 * 1000).toISOString();
  const fresh = new Date(Date.now() - 300 * 86400 * 1000).toISOString();
  for (const [i, at] of [[1, old], [2, fresh]]) {
    db.prepare("INSERT INTO plays (id, created_at, client_at, player, session, kind, data, sender) VALUES (?, ?, ?, ?, ?, 'day', '{}', 's')").run(id(i), at, at, P, S);
    db.prepare("INSERT INTO feedback (id, created_at, category, text, sender) VALUES (?, ?, 'bug', 'Text', 's')").run(id(i), at);
  }
  await worker.scheduled({}, env);
  assert.deepEqual(plays(db).map((r) => r.id), [id(2)]);
  assert.deepEqual(rows(db).map((r) => r.id), [id(2)]);
});

console.log(`${n} tests passed`);
