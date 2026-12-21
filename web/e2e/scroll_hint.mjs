// "mehr" shows while a card hides something below, in every style. Needs the dev server:
//   node e2e/scroll_hint.mjs   [BROWSER_PATH=/path/to/chromium] [SHOTS=/some/dir]
import { chromium } from "playwright-core";

const URL = process.env.URL ?? "http://localhost:5173/";
const SHOTS = process.env.SHOTS ?? "";
let failures = 0;
function check(cond, msg) {
  console.log(`${cond ? "ok  " : "FAIL"} ${msg}`);
  if (!cond) failures += 1;
}
const options = process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : { channel: "chrome" };
const browser = await chromium.launch({ ...options, ignoreDefaultArgs: ["--hide-scrollbars"] });
const jobs = [...["original", "cosy", "minimal", "swiss"].map((s) => [s, "desktop", { viewport: { width: 1280, height: 760 } }]),
  ["minimal", "phone", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]];
await Promise.all(jobs.map(async ([style, kind, view]) => {
  const page = await (await browser.newContext({ ...view, locale: "de-DE" })).newPage();
  await page.addInitScript((style) => {
    localStorage.setItem("energiewende.stats.v1", "no");
    localStorage.setItem("energiewende.news.v1", "9999");
    localStorage.setItem("energiewende.settings.v2", JSON.stringify({ sound: false, details: false, country: "de", style, styleChosen: true }));
  }, style);
  const name = `${style} ${kind}`;
  await page.goto(URL);
  await page.locator(".country-card").first().waitFor();
  await page.waitForTimeout(3000); // the style's pictures make the card longer
  await page.evaluate(() => { window.__scroller = () => { const c = document.querySelector(".ov-scroll"); return getComputedStyle(c).display === "contents" ? document.querySelector(".ov-center") : c; }; });
  const more = page.locator(".ov-more .news-more");
  const hidden = () => page.evaluate(() => { const c = window.__scroller(); return c.scrollHeight - c.scrollTop - c.clientHeight > 4; });
  check((await hidden()) && (await more.count()) === 1, `${name}: the hint is there`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/scroll-${style}-${kind}.png` });
  await more.click();
  await page.waitForTimeout(900);
  check((await page.evaluate(() => window.__scroller().scrollTop)) > 100, `${name}: a click scrolls down`);
  await page.evaluate(() => window.__scroller().scrollTo(0, 99999));
  await page.waitForTimeout(300);
  check(!(await hidden()) && (await more.count()) === 0, `${name}: gone at the end`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/scroll-${style}-${kind}-end.png` });
  await page.getByText("Was ist neu").first().click();
  await page.waitForTimeout(500);
  check((await more.count()) === 1, `${name}: the release note has the hint too`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/news-${style}-${kind}.png` });
}));
await browser.close();
process.exit(failures ? 1 : 0);
