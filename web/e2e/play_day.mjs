// Plays the first day by clicks in the installed Google Chrome (playwright-core,
// no browser download) and checks what the game stored. Needs the dev server:
//   npm run dev            (port 5173)
//   node e2e/play_day.mjs  [SHOTS=/some/dir for screenshots] [HEADED=1]
import { chromium } from "playwright-core";

const URL = process.env.URL ?? "http://localhost:5173/";
const SHOTS = process.env.SHOTS ?? "";
let failures = 0;

function check(cond, msg) {
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
  if (!cond) failures += 1;
}

async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

/** Screen position of a design-space point (the map's coordinates). */
async function screenOf(page, x, y) {
  return page.evaluate(([dx, dy]) => {
    const [sx, sy] = window.__map.camera.toScreen(dx, dy);
    const r = document.querySelector(".ew-stage canvas").getBoundingClientRect();
    return [r.left + sx, r.top + sy];
  }, [x, y]);
}

async function nodePos(page, name) {
  return page.evaluate((n) => {
    for (const node of window.__map.sim.nodes.values()) if (node.name === n) return [node.pos.x, node.pos.y];
    return null;
  }, name);
}

const browser = await chromium.launch({ channel: "chrome", headless: process.env.HEADED !== "1" });
// German browser: these checks read the German texts (English is checked in e2e/english.mjs).
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: "de-DE" });
// Past the first-visit style chooser, which has its own test.
await page.addInitScript(() => new MutationObserver(() => document.querySelector("[data-first-style]")?.click()).observe(document, { childList: true, subtree: true }));
// No tour and no country cards in front of the map (they have their own tests).
await page.addInitScript(() => { localStorage.setItem("energiewende.tour.v1", "done"); localStorage.setItem("energiewende.briefing.v1", JSON.stringify(["de", "pl", "fr", "it", "at", "gb", "dk", "es", "lull"])); });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));
page.on("response", (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));

await page.goto(URL);
await page.evaluate(() => { localStorage.clear(); localStorage.setItem("energiewende.stats.v1", "no"); });
await page.reload();
await page.locator("button.country-card", { hasText: "Deutschland" }).click();
await page.waitForFunction(() => window.__map.sim !== null);
await shot(page, "1_start");

// A wind park in the North Sea (as the demo player builds it).
const before = await page.evaluate(() => ({ ...window.__map.sim.inventory, lines: window.__map.sim.lines.size, nodes: window.__map.sim.nodes.size }));
const sea = await page.evaluate(async () => {
  const Geo = await import("/src/sim/geo.ts");
  const p = Geo.project(7.2, 54.3);
  return [p.x, p.y];
});
await page.keyboard.press("3");
let [sx, sy] = await screenOf(page, sea[0], sea[1]);
await page.mouse.move(sx, sy);
await page.mouse.click(sx, sy);
const afterPark = await page.evaluate(() => ({ wind: window.__map.sim.inventory.wind, nodes: window.__map.sim.nodes.size }));
check(afterPark.nodes === before.nodes + 1, "the wind park stands on the map");
check(afterPark.wind === before.wind - 1, "one wind park token was used");

// An HGÜ line from the park to Rhein-Ruhr, drawn by dragging.
const ruhr = await nodePos(page, "Rhein-Ruhr");
await page.keyboard.press("2");
await page.mouse.move(sx, sy);
await page.mouse.down();
const [rx, ry] = await screenOf(page, ruhr[0], ruhr[1]);
await page.mouse.move((sx + rx) / 2, (sy + ry) / 2, { steps: 5 });
await shot(page, "2_drag_line");
await page.mouse.move(rx, ry, { steps: 5 });
await page.mouse.up();
const afterLine = await page.evaluate(() => ({ big: window.__map.sim.inventory.line_big, lines: window.__map.sim.lines.size }));
check(afterLine.lines >= before.lines + 1, "the line is built");
check(afterLine.big === before.line_big - 1, "one HGÜ token was used");

// Select mode, pick the park: the info card shows it.
await page.keyboard.press("0");
await page.mouse.click(sx, sy);
await page.waitForTimeout(400);
const info = await page.locator(".info-card, .info").first().innerText().catch(() => "");
check(/Windpark/.test(info), `the info card shows the park (${info.split("\n")[0]})`);
await shot(page, "3_built");

// Undo with Z takes the line back, Z again the park? Only the newest: the line.
await page.keyboard.press("z");
const afterUndo = await page.evaluate(() => window.__map.sim.lines.size);
check(afterUndo === afterLine.lines - 1, "Z takes the last line back");
await page.keyboard.press("2");
await page.mouse.move(sx, sy);
await page.mouse.down();
await page.mouse.move(rx, ry, { steps: 8 });
await page.mouse.up();
await page.keyboard.press("0");

// Play at 2x until the evening, measuring the frames.
await page.getByRole("button", { name: "2×" }).click();
await page.evaluate(() => window.__frames.reset());
await page.waitForFunction(() => window.__map.sim.state !== "running", null, { timeout: 150000, polling: 500 });
const frames = await page.evaluate(() => ({ ...window.__frames }));
const state = await page.evaluate(() => ({ state: window.__map.sim.state, hour: window.__map.sim.hourTotal, day: window.__map.sim.day() }));
check(state.state === "upgrade", `the day ends with the evening choice (state ${state.state}, hour ${state.hour.toFixed(2)})`);
console.log(`frames at 2x: ${frames.count}, work avg ${frames.avgMs.toFixed(2)} ms, worst ${frames.worst} ms, interval avg ${frames.intervalAvgMs.toFixed(1)} ms, worst ${frames.intervalWorst} ms`);
await shot(page, "4_evening");

// Pick the first supply and the first upgrade, then "Weiter".
// Two steps, each fits the window.
const fits = () => page.evaluate(() => { return [...document.querySelectorAll(".ov-center, .ov-scroll")].every((c) => c.scrollHeight <= c.clientHeight); });
check(await fits(), "the evening's first step needs no scrolling");
await page.getByRole("button", { name: "Weiter" }).click();
check(await fits(), "the evening's second step needs no scrolling");
for (const row of [0, 1]) await page.locator(".ov-row.picks").nth(row).locator(".pick").first().click();
// A look at the map keeps the step and the picks.
await page.getByRole("button", { name: "Karte ansehen" }).click();
await page.waitForTimeout(300);
check((await page.locator(".ov-card").count()) === 0, "the map can be seen from the second step too");
await page.getByRole("button", { name: "Upgrades zeigen" }).click();
await page.waitForTimeout(300);
check((await page.locator(".pick.on").count()) === 2, "back from the map the picks are still there");
// Then a research goal: without one the evening does not end.
check(await page.getByRole("button", { name: "Nächster Tag" }).isDisabled(), "the evening waits for a research goal");
await page.locator(".pick", { hasText: "Gasturbinen" }).click();
await page.getByRole("button", { name: "Nächster Tag" }).click();
await page.waitForTimeout(300);
const next = await page.evaluate(() => ({ state: window.__map.sim.state, day: window.__map.sim.day() }));
check(next.state === "running" && next.day === 2, `day 2 runs (state ${next.state}, day ${next.day})`);

// The save is in localStorage and a reload offers "Weiterspielen".
const saved = await page.evaluate(() => localStorage.getItem("energiewende.save.v3"));
check(saved !== null && saved.length > 1000, "the game is saved in the browser");
await page.reload();
await page.waitForTimeout(500);
check(await page.getByText("Weiterspielen").count() > 0, "after a reload the start card offers Weiterspielen");
await page.getByText("Weiterspielen").first().click();
const resumed = await page.evaluate(() => ({ day: window.__map.sim.day(), lines: window.__map.sim.lines.size }));
check(resumed.day === 2 && resumed.lines === afterLine.lines, `the reloaded game is the same (day ${resumed.day}, ${resumed.lines} lines)`);
await shot(page, "5_resumed");

check(errors.length === 0, `no console errors${errors.length ? ": " + errors.join(" | ") : ""}`);
await browser.close();
console.log(failures === 0 ? "\nall checks passed" : `\n${failures} failures`);
process.exit(failures === 0 ? 0 : 1);
