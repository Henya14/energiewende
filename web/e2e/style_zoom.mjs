// The style picker's pictures open large (Henrik, 2026-12-21). Needs the dev server:
//   node e2e/style_zoom.mjs   [BROWSER_PATH=/path/to/chromium] [SHOTS=/some/dir]
import { chromium } from "playwright-core";

const URL = process.env.URL ?? "http://localhost:5173/";
const SHOTS = process.env.SHOTS ?? "";
let failures = 0;
function check(cond, msg) {
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
  if (!cond) failures += 1;
}
const browser = await chromium.launch(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : { channel: "chrome" });
const views = {
  desktop: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  landscape: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
await Promise.all(Object.entries(views).map(async ([name, view]) => {
  const page = await (await browser.newContext({ ...view, locale: "de-DE" })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem("energiewende.stats.v1", "no"));
  await page.goto(URL);
  const style = () => page.evaluate(() => JSON.parse(localStorage.getItem("energiewende.settings.v2") ?? "{}").style ?? "original");
  const large = page.locator(".style-large");
  await page.locator("[data-style-zoom=cosy]").waitFor();
  await page.waitForTimeout(800);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/zoom-${name}-picker.png` });
  await page.locator("[data-style-zoom=cosy]").click();
  const img = large.locator("img");
  await page.waitForFunction(() => { const i = document.querySelector(".style-large img"); return i?.complete && i.naturalWidth > 0; });
  check((await img.evaluate((i) => i.currentSrc)).endsWith(name === "phone" ? "large-cosy-phone.jpg" : "large-cosy.jpg"), `${name}: the right picture opens`);
  const [box, bar] = [await img.boundingBox(), await large.locator(".style-large-bar").boundingBox()];
  const { width, height } = view.viewport;
  check(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= bar.y + 1 && bar.y + bar.height <= height, `${name}: picture and buttons fit (${Math.round(box.width)}x${Math.round(box.height)})`);
  check((await style()) === "original", `${name}: looking does not change the style`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/zoom-${name}-large.png` });
  await page.keyboard.press("ArrowRight");
  check((await img.getAttribute("src")).includes("large-minimal"), `${name}: arrow key shows the next style`);
  await page.keyboard.press("Escape");
  check((await large.count()) === 0 && (await page.locator("[data-first-style]").count()) === 1, `${name}: Esc closes the picture, the picker stays`);
  await page.locator("[data-style-zoom=swiss]").click();
  await large.getByText("Auswählen").click();
  check((await large.count()) === 0 && (await style()) === "swiss", `${name}: "Auswählen" picks the style`);
  await page.locator("[data-style-id=cosy]").click();
  check((await style()) === "cosy" && (await large.count()) === 0, `${name}: the text below picks directly`);
  check(errors.length === 0, `${name}: no errors ${errors.join("; ")}`);
}));
await browser.close();
process.exit(failures ? 1 : 0);
