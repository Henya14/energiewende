// The scenery's numbers (src/scenery/model.ts, a port of the non-drawing part
// of scripts/background.gd): the start screen's light loop, the hills, stars
// and turbines, the easing and the rotors. The drawing itself is checked by
// eye and by the frame budget in the e2e run.
import { describe, it } from "vitest";
import { BG_CYCLE_SECONDS } from "../src/sim/config";
import type { Sim } from "../src/sim/sim";
import { TAU } from "../src/sim/gdmath";
import { H, LAYERS, REDRAW_STEP, SceneryModel, W, hill, makeLandscape, menuDaylight } from "../src/scenery/model";
import { check, near } from "./gd_helpers";

/** Just what the scenery reads from a sim. */
function fakeSim(hour: number, wind: number): Sim {
  return { hourOfDay: () => hour, wind: () => wind } as unknown as Sim;
}

describe("scenery", () => {
  it("start screen light loop", () => {
    near(menuDaylight(0, 0.05), 1.0, "the start screen opens in daylight (phase 0.05)");
    near(menuDaylight(0, 0.5), 0.0, "phase 0.5 is the loop's night");
    near(menuDaylight(0, 0.25), 0.5, "a quarter of the loop is dawn or dusk");
    near(menuDaylight(BG_CYCLE_SECONDS, 0.05), menuDaylight(0, 0.05), "the loop repeats every BG_CYCLE_SECONDS", 1e-9);
    // Long calm plateaus: most of the loop is full day or full night.
    let plateau = 0;
    const steps = 1000;
    for (let i = 0; i < steps; i++) {
      const d = menuDaylight((i / steps) * BG_CYCLE_SECONDS, 0);
      if (d > 0.99 || d < 0.01) plateau += 1;
    }
    check(plateau / steps > 0.7, `long plateaus (${plateau / 10} % of the loop)`);
  });

  it("hills, stars and turbines", () => {
    for (const L of LAYERS) {
      for (let x = -2000; x <= W; x += 7) {
        const y = hill(L, x);
        check(Math.abs(y - L.base) <= L.amp * 1.35 + 1e-9, `hill at ${x} stays within its amplitude`);
        check(y < H, "the hill line is above the bottom edge");
      }
    }
    const a = makeLandscape();
    const b = makeLandscape();
    check(JSON.stringify(a) === JSON.stringify(b), "the landscape is the same every time (seed 5)");
    check(a.stars.length === 220, "220 stars");
    check(a.stars.every((s) => s.x >= 0 && s.x < W && s.y >= 0 && s.y < 430 && (s.size === 1.0 || s.size === 1.8)), "stars in the upper sky");
    check(a.stars.every((s) => s.alpha >= 0.15 && s.alpha <= 0.6), "stars are faint");
    check(a.turbines.length === LAYERS.reduce((n, L) => n + L.xs.length, 0), "one turbine per x position");
    for (const t of a.turbines) {
      const L = LAYERS[t.layer];
      near(t.base, hill(L, t.x), "a turbine stands on its hill", 1e-9);
      near(t.base - t.y, L.h, "tower height of its layer", 1e-9);
      check(t.speed >= 0.2 && t.speed <= 0.45, "rotor speed factor 0.2 .. 0.45");
      check(t.angle >= 0 && t.angle < TAU && t.blink >= 0 && t.blink < TAU, "random start angle and blink phase");
      // The blades never reach down into their own hill.
      check(t.y + 52 * t.s < t.base, "blades clear the ground");
    }
  });

  it("eased light, redraws and rotors", () => {
    const bg = new SceneryModel();
    check(bg.update(0.016, null), "the first frame draws the static layers");
    check(!bg.update(0.016, null), "a steady day draws nothing again");
    bg.phaseOffset = 0.5; // the start screen at its night: eased, not at once
    bg.update(0.1, null);
    check(bg.daylight() > 0.9, `start screen: no jump to night (${bg.daylight().toFixed(2)})`);
    let redraws = 0;
    for (let i = 0; i < 300; i++) if (bg.update(1 / 30, null)) redraws += 1;
    check(bg.daylight() < 0.05, "start screen: night after ten seconds");
    check(redraws > 10 && redraws < 1.0 / REDRAW_STEP, `sky and hills redrawn only in visible steps (${redraws} of 300 frames)`);

    const calm = new SceneryModel();
    const before = calm.turbines.map((t) => t.angle);
    for (let i = 0; i < 60; i++) calm.update(1 / 60, fakeSim(12, 0.05));
    check(calm.turbines.every((t, i) => t.angle === before[i]), "rotors stand still in a calm");
    const windy = new SceneryModel();
    for (let i = 0; i < 600; i++) windy.update(1 / 60, fakeSim(12, 0.9));
    check(windy.turbines.every((t, i) => t.angle !== before[i] && t.angle >= 0 && t.angle < TAU), "rotors turn in the wind");
    near(windy.wind(), 0.9, "a new game's wind is taken at once");

    const lights = windy.turbines.map((t) => windy.aviationLight(t, 0.0));
    check(lights.every((l) => l >= 0 && l <= 1), "aviation light 0..1");
    check(windy.turbines.every((t) => windy.aviationLight(t, 1.0) <= 0.2 + 1e-9), "by day the aviation lights are faint");
  });
});
