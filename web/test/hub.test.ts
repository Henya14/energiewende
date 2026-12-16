// Play-test 4: the Umspannwerk links a Speicher next to it for free, and a line
// that ends at an Umspannwerk loses only half as much.
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { MapView } from "../src/map/map_view";
import * as Geo from "../src/sim/geo";
import { Vec2 } from "../src/sim/vec2";
import { add, BIG, emptySim, K, SMALL } from "./gd_helpers";

/** A sim with this game's rules (emptySim keeps the Godot rules for the traces). */
function newRules(): ReturnType<typeof emptySim> {
  const s = emptySim();
  s.classicRules = false;
  return s;
}

/** Flat land in Lower Saxony, far from mountains and the border. */
const FLAT = () => Geo.project(9.8, 52.8);
const at = (dx: number, dy: number) => FLAT().add(new Vec2(dx, dy));

function autoLinked(s: ReturnType<typeof emptySim>, a: number, b: number): boolean {
  return [...s.lines.values()].some((l) => l.auto && ((l.a === a && l.b === b) || (l.a === b && l.b === a)));
}

describe("Umspannwerk and Speicher", () => {
  it("a Speicher next to an Umspannwerk joins it for free, both ways round", () => {
    const s = newRules();
    const hub = s._newNode(K.HUB, at(0, 0), "UW");
    const b = s.place(K.BATTERY, at(Config.AUTO_LINK_PX - 5, 0));
    expect(b.ok, b.reason).toBe(true);
    expect(autoLinked(s, hub.id, b.nodeId!)).toBe(true);
    const smallBefore = s.inventory.line_small;
    // The other order: the Umspannwerk comes second.
    const bat = s._newNode(K.BATTERY, at(0, 120), "Sp");
    const h = s.place(K.HUB, at(0, 120 + Config.AUTO_LINK_PX - 5));
    expect(h.ok, h.reason).toBe(true);
    expect(autoLinked(s, bat.id, h.nodeId!)).toBe(true);
    expect(s.inventory.line_small).toBe(smallBefore); // free: no line token used
  });

  it("further away: no free link, and undo takes the free link back", () => {
    const s = newRules();
    const hub = s._newNode(K.HUB, at(0, 0), "UW");
    const far = s.place(K.BATTERY, at(Config.AUTO_LINK_PX + 5, 0));
    expect(far.ok, far.reason).toBe(true);
    expect(autoLinked(s, hub.id, far.nodeId!)).toBe(false);
    const near = s.place(K.BATTERY, at(0, 30));
    expect(near.ok, near.reason).toBe(true);
    expect(autoLinked(s, hub.id, near.nodeId!)).toBe(true);
    const lines = s.lines.size;
    expect(s.undo().ok).toBe(true);
    expect(s.nodes.has(near.nodeId!)).toBe(false);
    expect(s.lines.size).toBe(lines - 1);
  });

  it("the Godot rules (classic) keep the old behaviour", () => {
    const s = emptySim(); // emptySim keeps the Godot rules
    const hub = s._newNode(K.HUB, at(0, 0), "UW");
    const b = s.place(K.BATTERY, at(30, 0));
    expect(b.ok, b.reason).toBe(true);
    expect(autoLinked(s, hub.id, b.nodeId!)).toBe(false);
  });
});

describe("Umspannwerk halves the line loss", () => {
  function world(classic: boolean) {
    const s = emptySim();
    s.classicRules = classic;
    const coal = add(s, K.COAL, 450);
    const hub = add(s, K.HUB, 850);
    const town = s._newNode(K.HOUSING, new Vec2(700, 520), "Stadt");
    // Same length to the hub and to the town (both 400 px from the plant).
    town.pos = coal.pos.add(new Vec2(0, 400));
    return { s, coal, hub, town };
  }

  // An HGÜ: a small line's loss stops at 4.1 of 4.5 GW (play-test 4), the HGÜ's does not.
  it("same length: the line to the Umspannwerk keeps more capacity", () => {
    const { s, coal, hub, town } = world(false);
    const toHub = s.linePreview(coal.id, hub.id, BIG);
    const toTown = s.linePreview(coal.id, town.id, BIG);
    expect(toHub.ok && toTown.ok).toBe(true);
    expect(toHub.km).toBeCloseTo(toTown.km, 6);
    const lossHub = 1 - toHub.efficiency;
    const lossTown = 1 - toTown.efficiency;
    expect(lossTown).toBeGreaterThan(0.05);
    expect(lossHub).toBeCloseTo(lossTown * Config.HUB_LOSS_FACTOR, 9);
    expect(toHub.viaHub).toBe(true);
    expect(toTown.viaHub).toBe(false);
    // What the drag tag says is what the built line gets.
    const built = s.buildLine(coal.id, hub.id, BIG);
    const line = s.lines.get(built.lineId!)!;
    expect(line.capacity).toBeCloseTo(toHub.capacity, 9);
    expect(MapView.linePreviewText(toHub)).toContain("Verlust, halbiert)");
    expect(MapView.linePreviewText(toTown)).not.toContain("halbiert");
  });

  it("classic rules: no halving", () => {
    const { s, coal, hub, town } = world(true);
    expect(s.linePreview(coal.id, hub.id, SMALL).efficiency).toBeCloseTo(s.linePreview(coal.id, town.id, SMALL).efficiency, 9);
  });
});
