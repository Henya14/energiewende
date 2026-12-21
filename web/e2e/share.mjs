// "Netz teilen" end to end in the installed Google Chrome (playwright-core):
// the smart bot plays a week of Germany (test/bot_smart.ts, served by Vite),
// the end card shows "Netz teilen";
//   - laptop (1280x800): the picture is downloaded, the link copied,
//   - phone (390x844, touch): the share menu gets the picture, text and link
//     (navigator.share is stubbed: the real menu is the phone's),
// then the link opens the grid read-only, and "Selbst spielen" starts a game.
// Checks no console errors. Needs the dev server:
//   npm run dev                (port 5173)
//   node e2e/share.mjs         [URL=...] [SHOTS=/some/dir] [HEADED=1]
import { chromium } from "playwright-core";
import { writeFileSync } from "node:fs";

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

/** A won week of Germany on the board, its end card up. */
async function endOfWeek(page) {
  await page.goto(URL);
  await page.waitForFunction(() => window.__map !== undefined);
  return page.evaluate(async () => {
    const bot = await import("/test/bot_smart.ts");
    const s = bot.playSim("de", 7);
    const g = window.__map.game;
    g._useSim(s, "");
    g.tick(0);
    return g.overlay.kind;
  });
}

function watchErrors(page, errors) {
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
}

const browser = await chromium.launch({ channel: "chrome", headless: process.env.HEADED !== "1" });

// --- Laptop ------------------------------------------------------------------------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "de-DE", acceptDownloads: true });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new globalThis.URL(URL).origin });
  // A laptop browser without file sharing (as Chrome on macOS and Firefox).
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", { value: () => false, configurable: true });
  });
  const page = await ctx.newPage();
  // Past the first-visit style chooser, which has its own test.
  await page.addInitScript(() => new MutationObserver(() => document.querySelector("[data-first-style]")?.click()).observe(document, { childList: true, subtree: true }));
  // No tour and no country cards in front of the map (they have their own tests).
  await page.addInitScript(() => { localStorage.setItem("energiewende.tour.v1", "done"); localStorage.setItem("energiewende.briefing.v1", JSON.stringify(["de", "pl", "fr", "it", "at", "gb", "dk", "es", "lull"])); });
  const errors = [];
  watchErrors(page, errors);
  check((await endOfWeek(page)) === "end", "laptop: end card after the bot's week");
  const btn = page.getByRole("button", { name: "Netz teilen" });
  await btn.waitFor();
  await shot(page, "share-1-end-laptop");
  const [download] = await Promise.all([page.waitForEvent("download"), btn.click()]);
  check(/^energiewende-deutschland-tag7\.png$/.test(download.suggestedFilename()), `laptop: picture downloaded (${download.suggestedFilename()})`);
  if (SHOTS) await download.saveAs(`${SHOTS}/share-picture.png`);
  await page.getByText("Bild geladen, Link kopiert").waitFor();
  await shot(page, "share-2-downloaded-laptop");
  const link = await page.evaluate(() => navigator.clipboard.readText());
  check(link.includes("#netz=") && link.length < 3200, `laptop: link copied (${link.length} chars)`);
  if (SHOTS) writeFileSync(`${SHOTS}/share-link.txt`, link + "\n");

  // The link in a fresh tab: read-only, own save untouched.
  const view = await ctx.newPage();
  // Past the first-visit style chooser, which has its own test.
  await view.addInitScript(() => new MutationObserver(() => document.querySelector("[data-first-style]")?.click()).observe(document, { childList: true, subtree: true }));
  // No tour and no country cards in front of the map (they have their own tests).
  await view.addInitScript(() => { localStorage.setItem("energiewende.tour.v1", "done"); localStorage.setItem("energiewende.briefing.v1", JSON.stringify(["de", "pl", "fr", "it", "at", "gb", "dk", "es", "lull"])); });
  watchErrors(view, errors);
  await view.goto(URL);
  await view.waitForFunction(() => window.__map !== undefined);
  const saveBefore = await view.evaluate(() => localStorage.getItem("energiewende.save.v3"));
  await view.goto(link.replace(/^https?:\/\/[^/]+\//, URL));
  await view.locator(".shared-bar").waitFor();
  await view.waitForTimeout(600);
  await shot(view, "share-3-view-laptop");
  const nodes = await view.evaluate(() => window.__map.game.sim.nodes.size);
  check(nodes > 20, `laptop: the shared grid is on the map (${nodes} places)`);
  await view.keyboard.press("Space");
  await view.waitForTimeout(1500);
  check((await view.evaluate(() => window.__map.game.sim.hourTotal)) === 6 * 24 + 12, "laptop: time stands still in a shared grid");
  check((await view.evaluate(() => localStorage.getItem("energiewende.save.v3"))) === saveBefore, "laptop: viewing wrote no save");
  await view.getByRole("button", { name: "Selbst spielen" }).click();
  check(!(await view.evaluate(() => location.hash.includes("netz"))), "laptop: the code left the address bar");
  const after = await view.evaluate(() => ({ shared: window.__map.game.shared, country: window.__map.game.sim?.country ?? null, overlay: window.__map.game.overlay.kind }));
  check(after.shared === null && (after.country === "de" || after.overlay === "start"), `laptop: Selbst spielen leaves the view (${after.overlay})`);

  // The menu of a running game has the button too.
  await page.evaluate(() => {
    window.__map.game.startGame(0, 5, "de");
    window.__map.game.openMenu();
  });
  await page.getByRole("button", { name: "Netz teilen" }).waitFor();
  await shot(page, "share-4-menu-laptop");
  check(errors.length === 0, `laptop: no console errors${errors.length ? ": " + errors.join(" | ") : ""}`);
  await ctx.close();
}

// --- Phone -------------------------------------------------------------------------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "de-DE" });
  // The phone's share menu, recorded: what would reach WhatsApp.
  await ctx.addInitScript(() => {
    window.__shared = null;
    Object.defineProperty(navigator, "canShare", { value: (d) => Array.isArray(d.files) && d.files.length > 0, configurable: true });
    Object.defineProperty(navigator, "share", {
      value: async (d) => {
        window.__shared = { files: d.files.map((f) => [f.name, f.type, f.size]), text: d.text };
      },
      configurable: true,
    });
  });
  const page = await ctx.newPage();
  // Past the first-visit style chooser, which has its own test.
  await page.addInitScript(() => new MutationObserver(() => document.querySelector("[data-first-style]")?.click()).observe(document, { childList: true, subtree: true }));
  // No tour and no country cards in front of the map (they have their own tests).
  await page.addInitScript(() => { localStorage.setItem("energiewende.tour.v1", "done"); localStorage.setItem("energiewende.briefing.v1", JSON.stringify(["de", "pl", "fr", "it", "at", "gb", "dk", "es", "lull"])); });
  const errors = [];
  watchErrors(page, errors);
  check((await endOfWeek(page)) === "end", "phone: end card after the bot's week");
  const btn = page.getByRole("button", { name: "Netz teilen" });
  await btn.waitFor();
  await btn.scrollIntoViewIfNeeded();
  await shot(page, "share-5-end-phone");
  await btn.tap();
  await page.getByText("Geteilt!").waitFor();
  const sent = await page.evaluate(() => window.__shared);
  check(sent !== null && sent.files.length === 1 && sent.files[0][1] === "image/png" && sent.files[0][2] > 50000, `phone: share menu got the picture (${sent?.files?.[0]?.join(", ")})`);
  check(sent !== null && sent.text.startsWith("Mein Stromnetz in Energiewende: Deutschland · Tag 7") && sent.text.includes("#netz="), "phone: text and link in the message");
  await shot(page, "share-6-shared-phone");

  const link = sent.text.split("\n").pop();
  await page.goto(link.replace(/^https?:\/\/[^/]+\//, URL));
  await page.locator(".shared-bar").waitFor();
  await page.waitForTimeout(600);
  await shot(page, "share-7-view-phone");
  const wide = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check(wide, "phone: the shared bar fits the screen");
  check(errors.length === 0, `phone: no console errors${errors.length ? ": " + errors.join(" | ") : ""}`);
  await ctx.close();
}

// --- A broken link -------------------------------------------------------------------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "de-DE" });
  const page = await ctx.newPage();
  // Past the first-visit style chooser, which has its own test.
  await page.addInitScript(() => new MutationObserver(() => document.querySelector("[data-first-style]")?.click()).observe(document, { childList: true, subtree: true }));
  // No tour and no country cards in front of the map (they have their own tests).
  await page.addInitScript(() => { localStorage.setItem("energiewende.tour.v1", "done"); localStorage.setItem("energiewende.briefing.v1", JSON.stringify(["de", "pl", "fr", "it", "at", "gb", "dk", "es", "lull"])); });
  await page.goto(`${URL}#netz=kaputt`);
  await page.getByText("Der geteilte Link ist kaputt").waitFor();
  check((await page.evaluate(() => window.__map.game.overlay.kind)) === "start", "broken link: the start screen and a hint");
  await ctx.close();
}

await browser.close();
console.log(failures === 0 ? "all ok" : `${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
