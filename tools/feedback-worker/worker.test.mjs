// Run: node --experimental-sqlite worker.test.mjs
// The worker against a real SQLite database (same SQL dialect as D1).
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { LIMIT } from "./rules.js";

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

await test("preflight answers with CORS for the game", async () => {
  const { env } = fakeEnv();
  const r = await worker.fetch(req(null, { method: "OPTIONS" }), env);
  assert.equal(r.status, 204);
  assert.equal(r.headers.get("Access-Control-Allow-Methods"), "POST");
});

console.log(`${n} tests passed`);
