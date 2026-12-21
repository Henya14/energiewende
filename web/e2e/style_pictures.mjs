// Makes the large pictures of the style picker (public/styles/large-*.jpg) from
// a saved game. Needs the dev server:
//   SAVE=/path/to/save.json node e2e/style_pictures.mjs   [BROWSER_PATH=/path/to/chromium]
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const URL = process.env.URL ?? "http://localhost:5173/";
const save = readFileSync(process.env.SAVE, "utf8");
const browser = await chromium.launch(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : { channel: "chrome" });
const views = [["", { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 }], ["-phone", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]];
await Promise.all(["original", "cosy", "minimal", "swiss"].flatMap((style) => views.map(async ([suffix, view]) => {
  const page = await (await browser.newContext({ ...view, locale: "de-DE" })).newPage();
  await page.addInitScript(([style, save]) => {
    localStorage.setItem("energiewende.lang.v1", "de");
    localStorage.setItem("energiewende.stats.v1", "no");
    localStorage.setItem("energiewende.news.v1", "9999");
    localStorage.setItem("energiewende.briefing.v1", JSON.stringify(["de", "lull"]));
    localStorage.setItem("energiewende.settings.v2", JSON.stringify({ sound: false, details: false, country: "de", style, styleChosen: true }));
    localStorage.setItem("energiewende.save.v3", save);
  }, [style, save]);
  await page.goto(URL);
  await page.getByText("Weiterspielen").first().click();
  await page.waitForTimeout(9000); // style pictures load, the toasts go
  await page.keyboard.press("Shift"); // closes a tooltip left by the tap
  await page.waitForTimeout(400);
  await page.screenshot({ path: `public/styles/large-${style}${suffix}.jpg`, type: "jpeg", quality: 78 });
  console.log(style, suffix || "desktop");
})));
await browser.close();
