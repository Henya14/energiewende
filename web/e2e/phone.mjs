// Plays the first day on a phone (390x844, touch) in the installed Google
// Chrome (playwright-core, no browser download): start card, tool bar, tap
// to build, drag a line, long press to demolish, the info sheet, 2x to the
// evening, the evening cards by tap. Then a look at landscape (844x390).
// Checks no console errors and that nothing sticks out sideways.
// Needs the dev server:
//   npm run dev                (port 5173)
//   node e2e/phone.mjs         [SHOTS=/some/dir for screenshots] [HEADED=1]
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

/** Screen position (CSS px, page) of a design-space point. */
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

/** Elements that stick out of the window sideways (not inside a scroller). */
async function overflow(page) {
  return page.evaluate(() => {
    const iw = window.innerWidth;
    const out = [];
    if (document.scrollingElement.scrollWidth > iw) out.push(`page ${document.scrollingElement.scrollWidth} > ${iw}`);
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || (r.right <= iw + 1 && r.left >= -1)) continue;
      let clipped = false;
      for (let a = el.parentElement; a !== null && a !== document.body; a = a.parentElement) {
        const ox = getComputedStyle(a).overflowX;
        if (ox !== "visible") {
          const ar = a.getBoundingClientRect();
          if (ar.right <= iw + 1 && ar.left >= -1) clipped = true;
          break;
        }
      }
      if (!clipped && getComputedStyle(el).position !== "fixed") out.push(`${el.tagName.toLowerCase()}.${el.className} ${Math.round(r.left)}..${Math.round(r.right)}`);
    }
    return out;
  });
}

/** One finger through the Chrome DevTools protocol (Playwright's touchscreen only taps). */
function finger(cdp) {
  const send = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y]) => ({ x, y })) });
  return {
    down: (x, y) => send("touchStart", [[x, y]]),
    move: (x, y) => send("touchMove", [[x, y]]),
    up: () => send("touchEnd", []),
    async drag(x0, y0, x1, y1, steps = 10) {
      await send("touchStart", [[x0, y0]]);
      for (let i = 1; i <= steps; i++) await send("touchMove", [[x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps]]);
      await send("touchEnd", []);
    },
    async hold(x, y, ms) {
      await send("touchStart", [[x, y]]);
      await new Promise((r) => setTimeout(r, ms));
      await send("touchEnd", []);
    },
  };
}

const browser = await chromium.launch({ channel: "chrome", headless: process.env.HEADED !== "1" });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "de-DE" });
const page = await ctx.newPage();
// Past the first-visit style chooser, which has its own test.
await page.addInitScript(() => new MutationObserver(() => document.querySelector("[data-first-style]")?.click()).observe(document, { childList: true, subtree: true }));
// No tour and no country cards in front of the map (they have their own tests).
await page.addInitScript(() => { localStorage.setItem("energiewende.tour.v1", "done"); localStorage.setItem("energiewende.briefing.v1", JSON.stringify(["de", "pl", "fr", "it", "at", "gb", "dk", "es", "lull"])); });
const cdp = await ctx.newCDPSession(page);
const touch = finger(cdp);
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));
page.on("response", (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));

await page.goto(URL);
await page.evaluate(() => { localStorage.clear(); localStorage.setItem("energiewende.stats.v1", "no"); });
await page.reload();
await page.locator("button.country-card", { hasText: "Deutschland" }).tap();
await page.waitForFunction(() => window.__map.sim !== null);
check(await page.locator(".ew-root.portrait").count() === 1, "390x844 with touch gets the portrait layout");
check((await overflow(page)).length === 0, `nothing sticks out sideways after the start ${(await overflow(page)).join(", ")}`);
const strip = await page.locator(".ew-left").boundingBox();
check(strip !== null && strip.height <= 100, `the status strip is compact (${strip?.height} px)`);
const toolHeights = await page.locator(".tb-tool").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
check(toolHeights.length >= 11 && toolHeights.every((h) => h >= 44), `tool buttons are at least 44 px tall (${Math.min(...toolHeights)})`);
await shot(page, "phone_1_start");

// Wind tool from the bar: its help comes up once in the sheet.
const before = await page.evaluate(() => ({ ...window.__map.sim.inventory, lines: window.__map.sim.lines.size, nodes: window.__map.sim.nodes.size }));
await page.locator('.tb-tool[data-tool="wind"]').tap();
await page.waitForTimeout(300);
check(await page.evaluate(() => window.__map.game.tool) === "wind", "tapping Wind in the tool bar picks the tool");
check(await page.locator(".sheet").count() === 1, "the first choice of a tool shows its help in the sheet");
await page.locator(".sheet-handle").tap();
await page.waitForTimeout(300);
check(await page.locator(".sheet").count() === 0, "the handle closes the sheet");

// A long press on a tool shows its tip and does not pick it.
// It may be scrolled out behind the undo button: bring it into view first.
await page.locator('.tb-tool[data-tool="solar"]').evaluate((el) => el.scrollIntoView({ inline: "center", block: "nearest" }));
await page.waitForTimeout(200);
const solarBox = await page.locator('.tb-tool[data-tool="solar"]').boundingBox();
await touch.hold(solarBox.x + solarBox.width / 2, solarBox.y + solarBox.height / 2, 700);
await page.waitForTimeout(100);
const tipShown = await page.evaluate(() => {
  const t = document.querySelector(".tip");
  return t !== null && t.style.display === "block" ? t.textContent : "";
});
check(/Solarpark/.test(tipShown), "a long press on a tool shows its tooltip");
check(await page.evaluate(() => window.__map.game.tool) === "wind", "... and does not pick it");
await shot(page, "phone_1b_tool_tip");

// Tap into the North Sea: a wind park.
const sea = await page.evaluate(async () => {
  const Geo = await import("/src/sim/geo.ts");
  const p = Geo.project(7.2, 54.3);
  return [p.x, p.y];
});
const [sx, sy] = await screenOf(page, sea[0], sea[1]);
await page.touchscreen.tap(sx, sy);
await page.waitForTimeout(100);
const afterPark = await page.evaluate(() => ({ wind: window.__map.sim.inventory.wind, nodes: window.__map.sim.nodes.size }));
check(afterPark.nodes === before.nodes + 1, "a tap builds the wind park");
check(afterPark.wind === before.wind - 1, "one wind park token was used");

// HGÜ: drag from the park to Rhein-Ruhr.
const ruhr = await nodePos(page, "Rhein-Ruhr");
const [rx, ry] = await screenOf(page, ruhr[0], ruhr[1]);
await page.locator('.tb-tool[data-tool="line_big"]').tap();
await page.waitForTimeout(300);
if (await page.locator(".sheet").count() > 0) await page.locator(".sheet-handle").tap();
await touch.drag(sx, sy, rx, ry, 12);
await page.waitForTimeout(100);
const afterLine = await page.evaluate(() => ({ big: window.__map.sim.inventory.line_big, lines: window.__map.sim.lines.size }));
check(afterLine.lines === before.lines + 1, "dragging with the line tool builds the line");
check(afterLine.big === before.line_big - 1, "one HGÜ token was used");
await shot(page, "phone_2_built");

// Two fingers apart: the map zooms in.
const c = await page.locator(".ew-stage canvas").boundingBox();
const cx = c.x + c.width / 2;
const cy = c.y + c.height / 2;
await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: cx - 30, y: cy, id: 1 }, { x: cx + 30, y: cy, id: 2 }] });
for (let i = 1; i <= 8; i++) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: cx - 30 - i * 12, y: cy, id: 1 }, { x: cx + 30 + i * 12, y: cy, id: 2 }] });
}
await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
const zoomed = await page.evaluate(() => window.__map.camera.zoom);
check(zoomed > 1.5, `a pinch zooms the map (zoom ${zoomed.toFixed(2)})`);
check(await page.evaluate(() => window.__map.sim.lines.size) === afterLine.lines, "... and builds nothing");

// A drag with the line tool from empty land pans (zoomed in) and builds nothing.
await page.evaluate(() => window.__map.camera.zoomAt(195, 300, 0.1));
await page.evaluate(() => window.__map.camera.zoomAt(195, 300, 2));
const camBefore = await page.evaluate(() => [window.__map.camera.ox, window.__map.camera.oy]);
const land = await screenOf(page, 700, 470);
await touch.drag(land[0], land[1], land[0] - 60, land[1] - 40, 8);
const camAfter = await page.evaluate(() => [window.__map.camera.ox, window.__map.camera.oy]);
check(camAfter[0] !== camBefore[0] && (await page.evaluate(() => window.__map.sim.lines.size)) === afterLine.lines, "a line-tool drag from empty land pans the map");
await page.evaluate(() => window.__map.camera.zoomAt(195, 300, 0.1));

// Long press on the new line: demolished, the token comes back.
const mid = await page.evaluate((count) => {
  const v = window.__map.view;
  const sim = window.__map.sim;
  const id = Math.max(...sim.lines.keys());
  v.paths.ensure(sim);
  const path = v.paths.drawnPaths.get(id);
  const k = Math.floor((path.length - 1) / 2);
  return [(path[k].x + path[k + 1].x) / 2, (path[k].y + path[k + 1].y) / 2, count];
}, 0);
const [mx, my] = await screenOf(page, mid[0], mid[1]);
await touch.hold(mx, my, 300);
check(await page.evaluate(() => window.__map.sim.lines.size) === afterLine.lines, "a short press demolishes nothing");
await touch.down(mx, my);
await page.waitForTimeout(350);
await shot(page, "phone_3_long_press_ring");
await page.waitForTimeout(350);
await touch.up();
const afterDemolish = await page.evaluate(() => ({ big: window.__map.sim.inventory.line_big, lines: window.__map.sim.lines.size }));
check(afterDemolish.lines === afterLine.lines - 1 && afterDemolish.big === afterLine.big + 1, "a long press demolishes the line and gives the token back");

// Build it again for the day.
await touch.drag(sx, sy, rx, ry, 12);
check(await page.evaluate(() => window.__map.sim.lines.size) === afterLine.lines, "the line is built again");

// Select Berlin: the sheet opens and does not cover it.
// A finger needs a moment from the map to the tool bar: without it the browser
// swallowed the tap on slow machines (GitHub, 2026-12-21), as part of the drag.
await page.waitForTimeout(300);
await page.locator('.tb-tool[data-tool="select"]').tap();
await page.waitForTimeout(100);
check(await page.evaluate(() => window.__map.game.tool) === "select", "tapping Auswahl in the tool bar picks it");
const bb = await nodePos(page, "Berlin");
let [hx, hy] = await screenOf(page, bb[0], bb[1]);
await page.touchscreen.tap(hx, hy);
await page.waitForTimeout(400);
const berlinOpen = /Berlin/.test(await page.evaluate(() => document.querySelector(".sheet")?.innerText ?? ""));
check(berlinOpen, "tapping Berlin opens the info sheet with it");
if (!berlinOpen) {
  // Without the sheet nothing below can work: say what is there instead, and stop.
  console.log(JSON.stringify(await page.evaluate(([x, y]) => ({ tool: window.__map.game.tool, selection: window.__map.game.selection, state: window.__map.sim.state, under: document.elementFromPoint(x, y)?.outerHTML.slice(0, 120), tapped: [x, y] }), [hx, hy])));
  console.log(`berlin now at ${await screenOf(page, bb[0], bb[1])}, errors: ${errors.join(" | ")}`);
  await shot(page, "phone_FAIL_berlin");
  await browser.close();
  process.exit(1);
}
[hx, hy] = await screenOf(page, bb[0], bb[1]);
const sheetBox = await page.locator(".sheet").boundingBox();
check(sheetBox !== null && hy < sheetBox.y, "the sheet does not cover Berlin");
check(sheetBox !== null && sheetBox.height <= 844 * 0.36, `the sheet stays compact (${sheetBox?.height} px)`);
await shot(page, "phone_4_info_sheet");
await page.locator(".sheet-handle").tap();
await page.waitForTimeout(300);
check(await page.locator(".sheet").count() === 0 && (await page.locator(".sheet-peek").count()) === 1, "closing leaves a small button to open it again");
await page.locator(".sheet-peek").tap();
await page.waitForTimeout(300);
check(await page.locator(".sheet").count() === 1, "the button opens the sheet again");
await page.locator(".sheet-handle").tap();

// The south: a place near the bottom stays in sight above the sheet.
const south = await nodePos(page, "Import Alpen");
let [ax, ay] = await screenOf(page, south[0], south[1]);
await page.touchscreen.tap(ax, ay);
await page.waitForTimeout(400);
[ax, ay] = await screenOf(page, south[0], south[1]);
const sheetBox2 = await page.locator(".sheet").boundingBox();
check(sheetBox2 !== null && ay < sheetBox2.y, `the map lifts so Import Alpen stays above the sheet (y ${Math.round(ay)} < ${Math.round(sheetBox2?.y ?? 0)})`);
await shot(page, "phone_5_south_lifted");
await page.locator(".sheet-handle").tap();
await page.waitForTimeout(300);
check(await page.evaluate(() => window.__map.camera.lift) === 0, "closing the sheet lowers the map again");

// Statistics: a full-screen sheet.
await page.getByRole("button", { name: "Statistik" }).tap();
await page.waitForTimeout(300);
check(await page.locator(".phone-stats").count() === 1, "Statistik opens as a full-screen sheet");
await shot(page, "phone_6_stats");
await page.getByRole("button", { name: "Schließen" }).tap();
await page.waitForTimeout(300);
check(await page.locator(".phone-stats").count() === 0, "Schließen closes it");
await page.getByRole("button", { name: "Statistik" }).tap();
await page.waitForTimeout(300);
await page.locator(".phone-stats .srow.link").first().tap();
await page.waitForTimeout(400);
check(
  (await page.locator(".phone-stats").count()) === 0 && (await page.evaluate(() => window.__map.view.selectedNode !== -1 || window.__map.view.infoLine !== -1)),
  "a row in the statistics picks the place and shows the map",
);
if (await page.locator(".sheet").count() > 0) await page.locator(".sheet-handle").tap();

// The balance bar's help opens and closes.
await page.locator(".bb-help").tap();
await page.waitForTimeout(300);
check(await page.locator(".bb-helpbox").isVisible(), "the balance bar's help opens");
await shot(page, "phone_6b_bar_help");
await page.locator(".bb-help").tap();
await page.waitForTimeout(300);
check(await page.locator(".bb-helpbox").count() === 0, "and closes again");

// Play at 2x until the evening.
await page.getByRole("button", { name: "2×" }).tap();
await page.waitForFunction(() => window.__map.sim.state !== "running", null, { timeout: 150000, polling: 500 });
const state = await page.evaluate(() => window.__map.sim.state);
check(state === "upgrade", `the day ends with the evening choice (state ${state})`);
await page.waitForTimeout(300);
await shot(page, "phone_7_evening");
// Four steps (review, supplies, upgrade, research), each fits the screen.
const fits = () => page.evaluate(() => { return [...document.querySelectorAll(".ov-center, .ov-scroll")].every((c) => c.scrollHeight <= c.clientHeight); });
const weiter = page.getByRole("button", { name: "Weiter" });
check(await fits(), "the evening's review needs no scrolling");
await weiter.tap();
const boxes = await page.locator(".pick").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.top, r.width]));
check(boxes.length >= 4 && boxes.every((b) => Math.abs(b[0] - boxes[0][0]) < 1 && b[2] > 300), "the evening cards stack vertically, full width");
for (const step of ["supplies", "upgrade"]) {
  check(await fits(), `the evening's ${step} need no scrolling`);
  check((await overflow(page)).length === 0, `nothing sticks out sideways in the evening ${(await overflow(page)).join(", ")}`);
  await page.locator(".pick").first().tap();
  await weiter.tap();
}
// Then a research goal: without one the evening does not end.
const done = page.getByRole("button", { name: "Nächster Tag" });
check((await fits()) && (await done.isDisabled()), "the evening waits for a research goal, without scrolling");
await page.locator(".pick", { hasText: "Gasturbinen" }).tap();
await done.tap();
await page.waitForTimeout(300);
const next = await page.evaluate(() => ({ state: window.__map.sim.state, day: window.__map.sim.day() }));
check(next.state === "running" && next.day === 2, `day 2 runs (state ${next.state}, day ${next.day})`);
check((await overflow(page)).length === 0, `nothing sticks out sideways on day 2 ${(await overflow(page)).join(", ")}`);
await shot(page, "phone_8_day2");

// Landscape: rotate the same game (main.ts keeps the canvas and the stage it measures).
await page.evaluate(() => {
  document.querySelector(".ew-stage canvas").dataset.mark = "1";
  document.querySelector(".ew-stage").dataset.mark = "1";
});
await page.setViewportSize({ width: 844, height: 390 });
await page.waitForTimeout(500);
check(await page.locator(".ew-root.landscape").count() === 1, "844x390 gets the landscape layout");
check(await page.evaluate(() => window.__map.camera.cssH) > 300, "the map keeps (almost) the full height in landscape");
check((await overflow(page)).length === 0, `nothing sticks out sideways in landscape ${(await overflow(page)).join(", ")}`);
await page.locator('.tb-tool[data-tool="solar"]').tap();
check(await page.evaluate(() => window.__map.game.tool) === "solar", "the tool rail works");
const canvasSame = await page.evaluate(() => document.querySelector(".ew-stage canvas").dataset.mark === "1" && document.querySelector(".ew-stage").dataset.mark === "1");
check(canvasSame, "the map canvas survives the rotation");
await shot(page, "phone_9_landscape");

check(errors.length === 0, `no console errors${errors.length ? ": " + errors.join(" | ") : ""}`);
await browser.close();
console.log(failures === 0 ? "\nall checks passed" : `\n${failures} failures`);
process.exit(failures === 0 ? 0 : 1);
