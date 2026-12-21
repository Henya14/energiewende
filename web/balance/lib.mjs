// Shared by the balance scripts: load the game's TypeScript without a browser,
// and run child processes side by side.
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";

/** Opens the game in `root` (a web/ folder) for ssrLoadModule. Works on a
 * second checkout without node_modules too: nothing there is installed or run
 * except the game's own source. */
export function openGame(root) {
  return createServer({
    root,
    configFile: false,
    cacheDir: join(tmpdir(), `ew-balance-${process.pid}`),
    define: { __BLESSING__: "false" },
    appType: "custom",
    logLevel: "error",
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  });
}

/** All country ids, from the game itself: a new country is never forgotten. */
export async function countryIds(root) {
  const game = await openGame(root);
  try {
    const { COUNTRIES } = await game.ssrLoadModule("/src/sim/countries/index.ts");
    return COUNTRIES.map((c) => c.id);
  } finally {
    await game.close();
  }
}

/** Runs a node child; resolves with its exit code and output, never rejects. */
export function runNode(args, options = {}) {
  return new Promise((resolve) => {
    let out = "";
    const child = spawn(process.execPath, args, options);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("error", (e) => resolve({ code: 1, out: String(e) }));
    child.on("close", (code) => resolve({ code: code ?? 1, out }));
  });
}

/** Runs `work` for every item, at most `width` at the same time; keeps the order. */
export async function pool(items, width, work) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(width, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await work(items[i]);
      }
    }),
  );
  return results;
}
