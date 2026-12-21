// Starts the game's dev server, runs browser scripts against it side by side
// and stops it again. GitHub runs this on every pull request; locally:
//   npm run e2e:all                 (day 1 on desktop, and the phone version)
//   npm run e2e:all -- english share
// The scripts import source files (src/, test/) in the page, so they need the
// dev server, not the built game.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const DEFAULT = ["play_day", "phone"];
const TIMEOUT_MS = 5 * 60 * 1000;
const root = fileURLToPath(new URL("..", import.meta.url));
const names = process.argv.slice(2).length > 0 ? process.argv.slice(2) : DEFAULT;

// SHOTS=/some/folder: the scripts put their screenshots there.
if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true });

// A free port of its own: never the game someone already has open on 5173.
const server = await createServer({ root, server: { host: "127.0.0.1", port: 5310, strictPort: false }, logLevel: "warn" });
await server.listen();
const url = server.resolvedUrls.local[0];

function run(name) {
  return new Promise((resolve) => {
    let out = "";
    const child = spawn(process.execPath, [`e2e/${name}.mjs`], { cwd: root, env: { ...process.env, URL: url } });
    const timer = setTimeout(() => {
      out += `\nstopped after ${TIMEOUT_MS / 1000} s`;
      child.kill("SIGKILL");
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ name, ok: code === 0, out });
    });
  });
}

const results = await Promise.all(names.map(run));
await server.close();
for (const r of results) console.log(`\n=== ${r.name}: ${r.ok ? "passed" : "FAILED"}\n${r.out.trim()}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
