// The English version (i18n.ts): a browser that asks for English gets the
// game in English, on every screen. Finds German words left in the page text
// and takes screenshots for a look at the canvas labels and the layout.
//   URL=http://localhost:5199/ node e2e/english.mjs [shot-folder]
import { chromium } from "playwright-core";

const URL = process.env.URL ?? "http://localhost:5173/";
const SHOTS = process.argv[2] ?? null;
// German words that should never show in English (names of places are fine).
const GERMAN = /[äöüßÄÖÜ]|\b(und|der|die|das|nicht|mit|für|oder|ist|noch|Trasse|Trassen|Speicher|Kohle|Ökostrom|Tag|Spiel|zurück|Woche|Strom|Bedarf|bauen|abreißen|verschieben|Erfolg|Erfolge|Bestenliste|Weiter|Abbrechen|Wähle|heute|gibt|wenn|eine|einen|kein|keine)\b/;
// Place names the game keeps (they are names, not words).
const ALLOWED = /Energiewende|Rhein-Ruhr|Rheinisches|Lausitz|Uckermark|Brandenburg|Oberrhein|Weinviertel|Hohe Tauern|Kraków|Wrocław|Łódź|Gdańsk|Poznań|Śląsk|Bełchatów|Turów|Kozienice|Opole|Rybnik|Jänschwalde|Dürnrohr|Voitsberg|Sven Schäfer/;

const browser = await chromium.launch({ channel: "chrome", headless: process.env.HEADED !== "1" });
const found = [];
const errors = [];

async function scan(page, where) {
  const text = await page.evaluate(() => document.body.innerText + "\n" + [...document.querySelectorAll("[data-tip],[aria-label],[title],[placeholder]")].map((e) => [e.getAttribute("data-tip"), e.getAttribute("aria-label"), e.getAttribute("title"), e.getAttribute("placeholder")].filter(Boolean).join("\n")).join("\n"));
  for (const line of text.split("\n")) {
    const clean = line.replace(new RegExp(ALLOWED.source, "g"), "");
    if (GERMAN.test(clean)) found.push(`${where}: ${line.trim().slice(0, 140)}`);
  }
}
async function shot(page, name) {
  if (SHOTS !== null) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

for (const [tag, opts] of [
  ["desktop", { viewport: { width: 1280, height: 720 } }],
  ["phone", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
]) {
  const ctx = await browser.newContext({ ...opts, locale: "en-US" });
  const page = await ctx.newPage();
  // Past the first-visit style chooser, which has its own test.
  await page.addInitScript(() => new MutationObserver(() => document.querySelector("[data-first-style]")?.click()).observe(document, { childList: true, subtree: true }));
  // No tour and no country cards in front of the map (they have their own tests).
  await page.addInitScript(() => { localStorage.setItem("energiewende.tour.v1", "done"); localStorage.setItem("energiewende.briefing.v1", JSON.stringify(["de", "pl", "fr", "it", "at", "gb", "dk", "es", "lull"])); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(URL);
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("energiewende.stats.v1", "no"); });
  await page.reload();
  await page.waitForSelector(".country-card");
  if ((await page.evaluate(() => document.documentElement.lang)) !== "en") errors.push(`${tag}: page language is not en`);
  await scan(page, `${tag} start`);
  await shot(page, `en_${tag}_start`);
  await page.locator("button.country-card", { hasText: "Germany" }).click();
  await page.waitForFunction(() => window.__map.sim !== null);
  await page.waitForTimeout(800);
  await scan(page, `${tag} game`);
  await shot(page, `en_${tag}_game`);
  // Info card of a town, and a tool's help.
  await page.evaluate(() => {
    const s = window.__map.sim;
    const b = [...s.nodes.values()].find((n) => n.name === "Berlin");
    const g = window.__game ?? null;
    if (g) g.selection.click(b.id, -1);
  });
  // Evening: run the first day.
  await page.evaluate(() => { const s = window.__map.sim; while (s.state === "running") { s.advance(0.25); for (const n of s.nodes.values()) n.pressure = 0; } });
  await page.waitForTimeout(600);
  await scan(page, `${tag} evening`);
  await shot(page, `en_${tag}_evening`);
  const pick = page.locator(".ov-card .pick");
  if ((await pick.count()) >= 2) {
    await pick.first().click();
    await page.locator(".ov-card .pick").nth(4).click().catch(() => {});
  }
  // The end screen.
  await page.evaluate(() => { const s = window.__map.sim; s.totalDelivered = 990; s.totalUnserved = 10; s.totalGreen = 600; s.hourTotal = 7 * 24; s.state = "won"; });
  await page.waitForTimeout(800);
  await scan(page, `${tag} end`);
  await shot(page, `en_${tag}_end`);
  await ctx.close();
}

// Menu, achievements, news, leaderboard, credits from a running game.
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: "en-US" });
  const page = await ctx.newPage();
  // Past the first-visit style chooser, which has its own test.
  await page.addInitScript(() => new MutationObserver(() => document.querySelector("[data-first-style]")?.click()).observe(document, { childList: true, subtree: true }));
  // No tour and no country cards in front of the map (they have their own tests).
  await page.addInitScript(() => { localStorage.setItem("energiewende.tour.v1", "done"); localStorage.setItem("energiewende.briefing.v1", JSON.stringify(["de", "pl", "fr", "it", "at", "gb", "dk", "es", "lull"])); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(URL);
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("energiewende.stats.v1", "no"); });
  await page.reload();
  await page.locator("button.country-card", { hasText: "Austria" }).click();
  await page.waitForFunction(() => window.__map.sim !== null);
  await page.waitForTimeout(500);
  await scan(page, "austria game");
  await shot(page, "en_austria_game");
  await page.getByRole("button", { name: "Menu" }).click();
  await scan(page, "menu");
  await shot(page, "en_menu");
  for (const [label, name] of [["Achievements", "achievements"], ["What's new", "news"], ["Leaderboard", "leaderboard"], ["Credits", "credits"]]) {
    await page.locator(".ov-card .pick", { hasText: label }).first().click();
    await page.waitForTimeout(300);
    await scan(page, name);
    await shot(page, `en_${name}`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
  }
  await ctx.close();
}

await browser.close();
const unique = [...new Set(found)];
for (const f of unique) console.log("GERMAN", f);
for (const e of errors) console.log("ERROR", e);
console.log(unique.length === 0 && errors.length === 0 ? "all checks passed" : `${unique.length} German lines, ${errors.length} errors`);
process.exit(unique.length === 0 && errors.length === 0 ? 0 : 1);
