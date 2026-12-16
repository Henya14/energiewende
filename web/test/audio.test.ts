// The sound decisions (src/audio/director.ts, scripts/audio.gd without the
// players) with a fake output, and the generated samples (src/audio/synth.ts).
// The Godot test (meta_tests.gd test_sounds_are_built_and_effects_follow_the_sim)
// is ported in save.test.ts; these are the parts it does not reach.
import { describe, it } from "vitest";
import { ACHIEVEMENT_PITCH, SoundDirector, WARN_COOLDOWN, linearToDb } from "../src/audio/director";
import { PIECES } from "../src/audio/score";
import { PAD_RATE, make } from "../src/audio/synth";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";
import { fakeOutput, seeded } from "./fakes";
import { K, check, near } from "./gd_helpers";

function started(seed = 3): Sim {
  const s = new Sim();
  s.start(Config.Mode.TOKENS, seed);
  return s;
}

function consumers(s: Sim): number[] {
  return [...s.nodes.keys()].filter((id) => s.nodes.get(id)!.isConsumer());
}

describe("audio", () => {
  it("ambient starts on the first input with a piece's first chord", () => {
    const out = fakeOutput();
    const a = new SoundDirector(out, seeded(1));
    a.tick(30);
    check(out.log.length === 0, "nothing plays before the first input");
    a.unlock();
    check(a.playing() && out.log[0] === "ambient:on", "the first input starts the ambient");
    a.tick(0.016);
    const m = a.music();
    check(m.phase === "piece" && m.piece >= 0 && a.chord() === 0 && out.log.includes("chord:0"), "a piece starts with its first chord at once");
    for (let i = 0; i < 60 * 40; i++) a.tick(1 / 60);
    const chords = out.log.filter((l) => l.startsWith("chord:"));
    check(chords.length >= 3, `the chords go on (${chords.length} in 40 s)`);
    check(a.chord() >= 0 && a.chord() < PIECES[a.music().piece].chords.length, "the chord is one of the piece's");
    a.setEnabled(false);
    check(!a.playing() && out.log[out.log.length - 1] === "ambient:off", "sound off stops the ambient");
    const n = out.log.length;
    a.tick(60);
    a.play("place");
    check(out.log.length === n && a.lastEffect === "place", "muted: nothing reaches the output, the decision is still made");
    a.setEnabled(true);
    a.tick(0.016);
    check(a.playing() && a.chord() === 0 && a.music().phase === "piece", "sound on again starts a piece with its first chord");
  });

  it("the wind layer follows the game wind", () => {
    const out = fakeOutput();
    const a = new SoundDirector(out, seeded(1));
    a.unlock();
    const s = started();
    a.observe(s);
    for (let i = 0; i < 60 * 30; i++) a.tick(1 / 60);
    near(out.lastWind[0], linearToDb(0.012 + 0.06 * s.wind()), "wind volume follows the game wind", 0.1);
    near(out.lastWind[1], 0.85 + 0.3 * s.wind(), "wind pitch follows the game wind", 0.01);
    s.state = "upgrade";
    a.observe(s);
    for (let i = 0; i < 60 * 30; i++) a.tick(1 / 60);
    near(out.lastWind[0], linearToDb(0.012 + 0.06 * 0.3), "a calm breeze while the game stands", 0.1);
  });

  it("day end, big lines, warnings with cooldown and re-arming", () => {
    const played: string[] = [];
    const a = new SoundDirector(fakeOutput(played), seeded(1));
    a.unlock();
    const s = started();
    const [c1, c2] = consumers(s);
    check(c2 !== undefined, "two consumers at the start");
    s.nodes.get(c1)!.pressure = 0.9;
    a.observe(s);
    check(played.length === 0, "a loaded game near blackout does not warn at once");
    s.nodes.get(c2)!.pressure = 0.5;
    a.observe(s);
    check(played.join() === "warning", "a second consumer near blackout warns");
    s.nodes.get(c1)!.pressure = 0.05; // recovered: armed again
    a.observe(s);
    s.nodes.get(c1)!.pressure = 0.5;
    a.tick(WARN_COOLDOWN / 2);
    a.observe(s);
    check(played.length === 1, "no second warning within the cooldown (it counts as warned)");
    a.tick(WARN_COOLDOWN);
    a.observe(s);
    check(played.length === 1, "not later either, until it recovers");
    s.nodes.get(c1)!.pressure = 0.05;
    a.observe(s);
    s.nodes.get(c1)!.pressure = 0.4;
    a.observe(s);
    check(played.join() === "warning,warning", "after the cooldown a re-armed consumer warns again");

    // A small line upgraded to a big one in place: the same number of lines, one more big.
    const w = s.place(K.WIND, Geo.project(8.3, 53.55));
    a.observe(s);
    check(played[played.length - 1] === "place", "placing knocks");
    s.inventory.line_big = (s.inventory.line_big ?? 0) + 1;
    const built = s.buildLine(w.nodeId!, c1, Config.LineSize.BIG);
    a.observe(s);
    check(built.ok && played[played.length - 1] === "line", "a big line plucks");
    s.state = "upgrade";
    a.observe(s);
    check(played[played.length - 1] === "chime", "the day end chimes");
    a.observe(s);
    check(played.filter((p) => p === "chime").length === 1, "once");
    s.state = "lost";
    a.observe(s);
    check(played[played.length - 1] === "chime" && played.filter((p) => p === "chime").length === 1, "no chime for a loss (as in Godot)");
    s.state = "won";
    a.observe(s);
    check(played.filter((p) => p === "chime").length === 2, "a win chimes");
    a.observe(started(4));
    check(played.filter((p) => p === "chime").length === 2, "a new game is only the baseline");
  });

  it("a reached achievement chimes a third higher, once; a new game only sets the baseline", () => {
    const played: string[] = [];
    const a = new SoundDirector(fakeOutput(played), seeded(1));
    a.unlock();
    const s = started();
    a.observe(s);
    s.achieved.push("solar_2");
    a.observe(s);
    check(played.join() === "chime" && a.lastPitch === ACHIEVEMENT_PITCH, `achievement chime (${played.join()}, ${a.lastPitch})`);
    a.observe(s);
    check(played.length === 1, "once");
    const loaded = started(4);
    loaded.achieved.push("solar_2", "eco_day");
    a.observe(loaded);
    check(played.length === 1, "a loaded game with achievements is only the baseline");
  });

  it("samples: same formulas, wind normalised, pad loops cleanly", () => {
    const w1 = make("wind", seeded(5));
    const w2 = make("wind", seeded(5));
    check(w1.samples.every((v, i) => v === w2.samples[i]), "the same random source gives the same sound");
    let peak = 0;
    for (const v of w1.samples) peak = Math.max(peak, Math.abs(v));
    near(peak, 0.8, "the wind's loudest sample is 0.8 (no clipping)", 1e-6);
    check(w1.samples.length === PAD_RATE * 4 && w1.rate === PAD_RATE && w1.loop, "four seconds of wind at the pad rate, looping");
    const pad = make("pad");
    check(pad.samples.length === PAD_RATE * 2, "two seconds of pad");
    // The sample after the last is the first again: the jump is no bigger than one step.
    const last = pad.samples[pad.samples.length - 1];
    const step = Math.abs(pad.samples[1] - pad.samples[0]);
    check(Math.abs(pad.samples[0] - last) <= step * 1.5 + 1e-6, "the pad loop has no click");
    // Many random sources: the effects never clip.
    for (let seed = 1; seed <= 20; seed++) {
      for (const name of ["place", "line", "demolish"] as const) {
        let p = 0;
        for (const v of make(name, seeded(seed)).samples) p = Math.max(p, Math.abs(v));
        check(p < 1.0, `${name} (seed ${seed}) peak ${p.toFixed(3)} < 1`);
      }
    }
  });
});
