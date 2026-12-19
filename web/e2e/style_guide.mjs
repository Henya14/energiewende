// Needs the Vite dev server: node e2e/style_guide.mjs
import { strict as assert } from "node:assert";
import { chromium } from "playwright-core";

const url = new URL("style-guide.html", process.env.URL ?? "http://localhost:5173/");
const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url.href);
    const originalStorage = await page.evaluate(() => JSON.stringify(localStorage));
    const styles = page.getByRole("group", { name: "Select visual style" });
    const views = page.getByRole("group", { name: "Select preview" });
    await page.getByLabel("Time of day").selectOption("18");
    await page.getByLabel("Incident").selectOption("storm");
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    assert.ok(await page.locator(".comparison-controls").evaluate((el) => el.getBoundingClientRect().top >= 0));
    for (const name of ["Cosy sunset", "Minimal pixel grid", "Swiss transit plan", "Original"]) {
      await styles.getByRole("button", { name, exact: true }).click();
      assert.equal(await page.getByLabel("Time of day").inputValue(), "18");
      assert.equal(await page.getByLabel("Incident").inputValue(), "storm");
      assert.equal(await views.getByRole("button", { name: "Map", exact: true }).getAttribute("aria-pressed"), "true");
    }

    await views.getByRole("button", { name: "Game interface" }).click();
    await page.locator("section.sheet").getByRole("button", { name: "Evening cards", exact: true }).click();
    const frame = page.frameLocator(".interface-frame");
    await page.locator(".interface-frame").scrollIntoViewIfNeeded();
    await frame.getByRole("button", { name: "Next", exact: true }).click();
    await frame.locator(".eve-part .pick").first().waitFor();
    const iframe = page.locator(".interface-frame");
    await iframe.evaluate((el) => { el.contentWindow.guideTestMarker = 42; });
    for (const [name, id] of [["Cosy sunset", "cosy"], ["Minimal pixel grid", "minimal"], ["Swiss transit plan", "swiss"], ["Original", "original"]]) {
      await styles.getByRole("button", { name, exact: true }).click();
      await frame.locator(`.ew-root[data-style="${id}"]`).waitFor();
      assert.equal(await iframe.evaluate((el) => el.contentWindow.guideTestMarker), 42);
      assert.ok(await frame.locator(".eve-part .pick").count() > 0, "evening step must remain open");
      assert.ok(await frame.locator(".keys.evening .key").count() >= 2, "evening card retains its live stats");
      if (id !== "original") {
        await frame.locator(`.ew-root[data-style="${id}"][data-art-ready="true"]`).waitFor();
        const alertColor = await frame.locator(".keys.evening .key").first().evaluate((el) => {
          el.classList.add("alert");
          const color = getComputedStyle(el).borderTopColor;
          el.classList.remove("alert");
          return color;
        });
        assert.equal(alertColor, "rgb(192, 57, 43)", `${id}: evening warning border stays visible`);
      }
    }

    await views.getByRole("button", { name: "Artwork" }).click();
    const sheetSelect = page.locator(".preview-controls select");
    await sheetSelect.selectOption("5");
    await styles.getByRole("button", { name: "Cosy sunset" }).click();
    assert.equal(await sheetSelect.inputValue(), "5");
    assert.equal(await page.locator(".asset").count(), 12);
    await styles.getByRole("button", { name: "Swiss transit plan" }).click();
    assert.equal(await sheetSelect.inputValue(), "5");
    assert.equal(await page.locator(".asset").count(), 12);
    assert.equal(await page.evaluate(() => JSON.stringify(localStorage)), originalStorage);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);

    // Sample pixels around a right-angle bend, not just the drawing calls.
    const pixels = await page.evaluate(async () => {
      const { drawStyledLine } = await import("/src/map/styled_line.ts");
      const { drawStyledBattery } = await import("/src/map/styled_battery.ts");
      const { drawStyledMountains } = await import("/src/map/styled_mountains.ts");
      const { drawPixelTerrain } = await import("/src/map/pixel_terrain.ts");
      const { drawTerrain } = await import("/src/map/terrain.ts");
      const { LineSize } = await import("/src/sim/config.ts");
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 100;
      const ctx = canvas.getContext("2d");
      const failures = [];
      for (const style of ["cosy", "minimal", "swiss"]) {
        ctx.clearRect(0, 0, 100, 100);
        drawStyledLine(ctx, [{ x: 15, y: 30 }, { x: 50, y: 30 }, { x: 50, y: 75 }], style, 14, LineSize.BIG);
        for (const [x, y] of [[45, 25], [50, 25], [54, 27], [54, 30], [50, 34], [46, 30]]) {
          const [r, g, b, a] = ctx.getImageData(x, y, 1, 1).data;
          if (a < 250 || (r > 190 && b > 165 && g < 95)) failures.push(`${style}: ${x},${y} = ${r},${g},${b},${a}`);
        }
      }
      for (const [style, color] of [["cosy", [112, 214, 161]], ["minimal", [125, 202, 146]], ["swiss", [80, 182, 164]]]) {
        const counts = [];
        for (const level of [0, 0.5, 1]) {
          ctx.clearRect(0, 0, 100, 100);
          drawStyledBattery(ctx, 50, 50, 20, level, style);
          const data = ctx.getImageData(0, 0, 100, 100).data;
          let count = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] === color[0] && data[i + 1] === color[1] && data[i + 2] === color[2]) count++;
          }
          counts.push(count);
        }
        if (!(counts[0] === 0 && counts[1] > 0 && counts[2] > counts[1])) failures.push(`${style}: battery ${counts}`);
      }
      const texture = document.createElement("canvas");
      texture.width = texture.height = 10;
      const textureCtx = texture.getContext("2d");
      textureCtx.fillStyle = "#87a45a";
      textureCtx.fillRect(0, 0, 10, 10);
      ctx.clearRect(0, 0, 100, 100);
      drawTerrain(ctx, texture, [
        [{ x: 10, y: 10 }, { x: 40, y: 10 }, { x: 40, y: 40 }, { x: 10, y: 40 }],
        [{ x: 60, y: 60 }, { x: 80, y: 60 }, { x: 80, y: 80 }, { x: 60, y: 80 }],
      ], { x: 0, y: 0, w: 100, h: 100 });
      for (const [x, y, expected] of [[20, 20, 255], [70, 70, 255], [50, 50, 0], [90, 90, 0]]) {
        const alpha = ctx.getImageData(x, y, 1, 1).data[3];
        if (alpha !== expected) failures.push(`terrain clip ${x},${y}: ${alpha}`);
      }
      const mountain = [[{ x: 15, y: 15 }, { x: 85, y: 15 }, { x: 85, y: 85 }, { x: 15, y: 85 }]];
      const land = [[{ x: 25, y: 25 }, { x: 75, y: 25 }, { x: 75, y: 75 }, { x: 25, y: 75 }]];
      ctx.clearRect(0, 0, 100, 100);
      drawPixelTerrain(ctx, land, { x: 0, y: 0, w: 100, h: 100 });
      if (!ctx.getImageData(25, 25, 50, 50).data.some((value, i) => i % 4 === 3 && value > 0)) failures.push("pixel terrain missing inside land");
      if (ctx.getImageData(20, 50, 1, 1).data[3] !== 0) failures.push("pixel terrain outside land");
      for (const style of ["cosy", "minimal", "swiss"]) {
        ctx.clearRect(0, 0, 100, 100);
        drawStyledMountains(ctx, mountain, land, style);
        if (ctx.getImageData(50, 50, 1, 1).data[3] === 0) failures.push(`${style}: mountain missing inside land`);
        for (const [x, y] of [[10, 10], [20, 50], [80, 50]]) {
          if (ctx.getImageData(x, y, 1, 1).data[3] !== 0) failures.push(`${style}: mountain outside land at ${x},${y}`);
        }
      }
      return failures;
    });
    assert.deepEqual(pixels, []);
    console.log(`Style guide, persistent interface and line joins: ${viewport.width}px OK`);
    await page.close();
  }
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await page.goto(url.href);
  const styles = page.getByRole("group", { name: "Select visual style" });
  const background = page.locator(".map-background");
  const pixel = () => background.evaluate((canvas) => Array.from(canvas.getContext("2d").getImageData(5, 5, 1, 1).data).slice(0, 3));
  for (const name of ["Original", "Cosy sunset", "Minimal pixel grid", "Swiss transit plan"]) {
    await page.getByLabel("Time of day").selectOption("12");
    await styles.getByRole("button", { name, exact: true }).click();
    await page.waitForTimeout(3000);
    const day = await pixel();
    await page.getByLabel("Time of day").selectOption("23");
    await page.waitForTimeout(3000);
    const night = await pixel();
    assert.ok(day.reduce((a, b) => a + b) > night.reduce((a, b) => a + b) + 10, `${name} day ${day} vs night ${night}`);
    console.log(`${name} day–night background changes OK`);
  }
  await page.getByLabel("Time of day").selectOption("12");
  await styles.getByRole("button", { name: "Minimal pixel grid", exact: true }).click();
  await page.waitForTimeout(3000);
  const before = await background.evaluate((canvas) => canvas.toDataURL());
  await page.waitForTimeout(500);
  assert.notEqual(await background.evaluate((canvas) => canvas.toDataURL()), before, "Minimal turbines animate");
  console.log("Minimal background turbines animate OK");
  const dawn = page.getByLabel("Time of day").locator('option[value="6"]');
  assert.equal(await dawn.count(), 1, "sunrise is selectable");
  await page.getByLabel("Time of day").selectOption("6");
  await page.waitForTimeout(3000);
  const sunrise = await background.evaluate((canvas) => canvas.toDataURL());
  await page.getByLabel("Time of day").selectOption("18");
  await page.waitForTimeout(3000);
  assert.notEqual(await background.evaluate((canvas) => canvas.toDataURL()), sunrise, "sunrise and sunset render differently");
  for (const country of ["at", "de", "dk"]) {
    for (const style of ["cosy", "minimal", "swiss"]) {
      const errors = [];
      const onError = (error) => errors.push(error.message);
      page.on("pageerror", onError);
      await page.goto(new URL(`./?scenario=play&country=${country}&style=${style}`, url).href);
      await page.locator(`.ew-root[data-style="${style}"][data-art-ready="true"]`).waitFor();
      if (style === "cosy") {
        await page.waitForFunction(() => performance.getEntriesByType("resource")
          .some((entry) => entry.name.endsWith("/styles/cosy/relief.jpg") && entry.responseEnd > 0));
      }
      assert.equal(await page.evaluate(() => window.__map.sim.country), country);
      if (country === "de" && style === "swiss") {
        const colors = await page.evaluate(() => {
          const canvas = document.createElement("canvas");
          canvas.width = 1280;
          canvas.height = 720;
          const ctx = canvas.getContext("2d");
          window.__map.view._drawBoard(ctx);
          return [[420, 60], [600, 400], [970, 400]]
            .map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3));
        });
        const [sea, land, paper] = colors;
        const difference = (a, b) => a.reduce((sum, channel, i) => sum + Math.abs(channel - b[i]), 0);
        assert.ok(difference(sea, land) >= 70, `Swiss sea ${sea} and land ${land} must be distinguishable`);
        assert.ok(difference(land, paper) >= 30, `Swiss land ${land} and paper ${paper} must be distinguishable`);
      }
      await page.waitForFunction((id) => {
        const view = window.__map.view;
        return view._beadArtwork.has(id) && view._beadScale > 0;
      }, style);
      const beadsMatch = await page.evaluate(async (style) => {
        const { createStyledBeadSprites } = await import("/src/map/styled_beads.ts");
        const view = window.__map.view;
        const expected = createStyledBeadSprites(style, view._beadScale, view._beadArtwork.get(style));
        return Array.from(expected, ([color, sprite]) => view._beadSprites.get(color)?.toDataURL() === sprite.toDataURL()).every(Boolean);
      }, style);
      assert.equal(beadsMatch, true, `${country} ${style}: live renderer uses curated energy beads`);
      const borderErrors = await page.evaluate(async (style) => {
        const { BOARD } = await import("/src/map/geometry.ts");
        const canvas = document.createElement("canvas");
        canvas.width = 1280;
        canvas.height = 720;
        const ctx = canvas.getContext("2d");
        window.__map.view._drawBoard(ctx);
        const color = style === "cosy" ? [177, 138, 98] : style === "minimal" ? [52, 72, 89] : [166, 182, 183];
        const inset = style === "cosy" ? 7 : 0;
        const failures = [];
        for (let offset = 30; offset < BOARD.w - 30; offset += 10) {
          for (const [x, y] of [
            [BOARD.x + offset, BOARD.y + inset],
            [BOARD.x + offset, BOARD.y + BOARD.h - 1 - inset],
            [BOARD.x + inset, BOARD.y + offset],
            [BOARD.x + BOARD.w - 1 - inset, BOARD.y + offset],
          ]) {
            const actual = ctx.getImageData(x, y, 1, 1).data;
            if (color.some((value, i) => actual[i] !== value)) failures.push(`${x},${y}: ${Array.from(actual)}`);
          }
        }
        return failures;
      }, style);
      assert.deepEqual(borderErrors, [], `${country} ${style}: board border must remain unobscured`);
      assert.deepEqual(errors, []);
      page.off("pageerror", onError);
      console.log(`${style} map loads for ${country} OK`);
    }
  }
  await page.close();
  for (const locale of ["en-US", "de-DE"]) {
    const localized = await browser.newPage({ viewport: { width: 1440, height: 800 }, locale });
    await localized.goto(new URL("./?scenario=play&country=de&style=cosy", url).href);
    await localized.locator('.ew-root[data-style="cosy"][data-art-ready="true"]').waitFor();
    assert.equal(await localized.locator(".tools").evaluate((el) => getComputedStyle(el).display), "grid");
    const clipped = await localized.locator(".tools .tool-name").evaluateAll((els) =>
      els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
    assert.deepEqual(clipped, [], `${locale}: Cosy tool names must fit`);
    const toolCount = await localized.locator(".tools .tool").count();
    assert.ok(toolCount > 10, "all build tools remain available");
    await localized.locator(".tools .tool").nth(4).click();
    // The mark arrives with the next redraw, not with the click itself.
    await localized.locator(".tools .tool.on").and(localized.locator(".tools .tool").nth(4)).waitFor();
    await localized.close();
  }
  const viewports = [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 844, height: 390 }];
  for (const { viewport, locale } of viewports.flatMap((viewport) => ["de-DE", "en-US"].map((locale) => ({ viewport, locale })))) {
    const hud = await browser.newPage({ viewport, locale });
    const errors = [];
    hud.on("pageerror", (error) => errors.push(error.message));
    for (const style of ["cosy", "minimal", "swiss"]) {
      await hud.goto(new URL(`./?scenario=play&country=de&style=${style}`, url).href);
      await hud.locator(`.ew-root[data-style="${style}"][data-art-ready="true"]`).waitFor();
      assert.equal(await hud.locator(".dial-art").first().evaluate((el) => getComputedStyle(el).display), "block");
      assert.equal(await hud.locator(".dial-original").first().evaluate((el) => getComputedStyle(el).visibility), "hidden");
      assert.equal(await hud.locator(".keys .key").count(), 4);
      assert.ok(await hud.locator(".key-value").first().innerText());
      assert.ok(await hud.locator(".key .meter-bar").count() > 0);
      const alertColor = await hud.locator(".keys .key").first().evaluate((el) => {
        el.classList.add("alert");
        const color = getComputedStyle(el).borderTopColor;
        el.classList.remove("alert");
        return color;
      });
      assert.equal(alertColor, "rgb(192, 57, 43)", `${style}: warning border stays visible`);
      const selectedTool = hud.locator(viewport.width === 1440 ? ".tools .tool.on" : ".tb-tool.on").first();
      assert.ok(await selectedTool.count(), `${style}: selected tool is marked`);
      // Desktop rows mark the choice by their fill alone, the phone bar by a ring.
      assert.ok(await selectedTool.evaluate((el) => {
        const look = getComputedStyle(el);
        return look.boxShadow !== "none" || look.backgroundColor !== "rgba(0, 0, 0, 0)";
      }), `${style}: the selected tool stands out`);
      const fold = hud.locator(".bb-fold").first();
      const initiallyExpanded = await fold.getAttribute("aria-expanded");
      assert.ok(["true", "false"].includes(initiallyExpanded));
      await fold.click();
      await hud.waitForFunction((initial) => document.querySelector(".bb-fold")?.getAttribute("aria-expanded") !== initial, initiallyExpanded);
      assert.notEqual(await fold.getAttribute("aria-expanded"), initiallyExpanded);
      await fold.click();
      await hud.waitForFunction((initial) => document.querySelector(".bb-fold")?.getAttribute("aria-expanded") === initial, initiallyExpanded);
      assert.equal(await fold.getAttribute("aria-expanded"), initiallyExpanded);
      if (viewport.width === 390) {
        const names = await hud.locator(".keys.phone .key-name").evaluateAll((els) =>
          els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
        assert.deepEqual(names, [], `${style} ${locale}: phone HUD labels fit`);
      }
      await hud.evaluate(() => { window.__map.sim.hourTotal = 12; });
      await hud.waitForFunction(() => document.querySelector(".dial-art")?.style.backgroundPosition === "66.6667% 100%");
      await hud.evaluate(() => { window.__map.sim.hourTotal = 23; });
      await hud.waitForFunction(() => document.querySelector(".dial-art")?.style.backgroundPosition === "100% 100%");
      assert.equal(await hud.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
    await hud.goto(new URL("./?scenario=play&country=de&style=original", url).href);
    await hud.locator('.ew-root[data-style="original"]').waitFor();
    assert.equal(await hud.locator(".dial-art").first().evaluate((el) => getComputedStyle(el).display), "none");
    assert.equal(await hud.locator(".dial-original").first().evaluate((el) => getComputedStyle(el).visibility), "visible");
    assert.equal(await hud.locator(".key-icon").first().evaluate((el) => getComputedStyle(el).display), "none");
    assert.deepEqual(errors, []);
    await hud.close();
  }
} finally {
  await browser.close();
}
