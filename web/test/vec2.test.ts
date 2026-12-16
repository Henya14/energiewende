/* Generator (Godot 4.8, run headless in a scratch project):
   extends SceneTree
   func rv(rng: RandomNumberGenerator) -> Vector2:
   	var s: float = [1.0, 10.0, 100.0, 1000.0][rng.randi_range(0, 3)]
   	return Vector2(rng.randf_range(-s, s) + rng.randf() * 0.001, rng.randf_range(-s, s))
   func _initialize() -> void:
   	var rng := RandomNumberGenerator.new()
   	rng.seed = 7
   	var cases := []
   	for i in 400:
   		var a := rv(rng)
   		var b := rv(rng)
   		var c := rv(rng)
   		var d := rv(rng)
   		var t := rng.randf_range(-0.5, 1.5)
   		var ang := rng.randf_range(-7.0, 7.0)
   		var dd := rng.randf_range(-1000.0, 1000.0)
   		var e := {}
   		e.in = [a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y, t, ang, dd]
   		e.dist = a.distance_to(b)
   		e.len = a.length()
   		e.len2 = a.length_squared()
   		e.dot = a.dot(b)
   		var n := a.normalized()
   		e.norm = [n.x, n.y]
   		var s := a + b
   		var m := a - b
   		var k := a * t
   		var q := a / t
   		e.add = [s.x, s.y, m.x, m.y, k.x, k.y, q.x, q.y]
   		var l := a.lerp(b, t)
   		e.lerp = [l.x, l.y]
   		e.angle = a.angle()
   		e.angle_to_point = a.angle_to_point(b)
   		var r := a.rotated(ang)
   		e.rot = [r.x, r.y]
   		var fa := Vector2.from_angle(ang) * dd
   		e.from_angle = [fa.x, fa.y]
   		var ctor := Vector2(dd * 0.123456789, ang / 3.0)
   		e.ctor = [ctor.x, ctor.y]
   		var cp := Geometry2D.get_closest_point_to_segment(a, b, c)
   		e.closest = [cp.x, cp.y]
   		var cp2 := Geometry2D.get_closest_point_to_segment(a, b, b + (c - b) * 0.001)
   		e.closest2 = [cp2.x, cp2.y]
   		var si = Geometry2D.segment_intersects_segment(a, b, c, d)
   		e.seg = null if si == null else [si.x, si.y]
   		var poly := PackedVector2Array([b, c, d, b + (c - a) * 0.5, a * 0.3 + d * 0.7])
   		e.inpoly = Geometry2D.is_point_in_polygon(a, poly)
   		e.inpoly2 = Geometry2D.is_point_in_polygon(c * 0.5 + d * 0.5, PackedVector2Array([b, c, d]))
   		cases.append(e)
   	var f := FileAccess.open("res://godot_vec2.json", FileAccess.WRITE)
   	f.store_string(JSON.stringify(cases, "", false, true))
   	f.close()
   	quit()
*/
import { describe, expect, it } from "vitest";
import { Geometry2D, Vec2 } from "../src/sim/vec2";
import godot from "./godot_vec2.json";

// Vector2 and Geometry2D results from Godot 4.8 for 400 random cases; the
// port must match them bit for bit (float32 math, no fused multiply-add).
type Case = Record<string, any>;
const cases = godot as Case[];

/** Same float, or (with ulps) at most that many float steps apart. */
function same(got: unknown, want: unknown, ulps: number): boolean {
  if (ulps === 0 || typeof want !== "object" && typeof want !== "number") return JSON.stringify(got) === JSON.stringify(want);
  const g = ([] as unknown[]).concat(got) as number[];
  const w = ([] as unknown[]).concat(want) as number[];
  return g.length === w.length && g.every((x, i) => Math.abs(x - w[i]) <= ulps * Math.max(Math.abs(w[i]), 1e-30) * 2 ** -23);
}

function check(name: string, fn: (e: Case, a: Vec2, b: Vec2, c: Vec2, d: Vec2, t: number, ang: number, dd: number) => unknown, key: string, ulps = 0) {
  it(name, () => {
    let bad = 0;
    let first = "";
    for (const e of cases) {
      const [ax, ay, bx, by, cx, cy, dx, dy, t, ang, dd] = e.in;
      const got = fn(e, new Vec2(ax, ay), new Vec2(bx, by), new Vec2(cx, cy), new Vec2(dx, dy), t, ang, dd);
      if (!same(got, e[key], ulps)) {
        bad++;
        if (!first) first = `${JSON.stringify(e.in)}: got ${JSON.stringify(got)} want ${JSON.stringify(e[key])}`;
      }
    }
    expect(first).toBe("");
    expect(bad).toBe(0);
  });
}
const xy = (v: Vec2 | null) => (v === null ? null : [v.x, v.y]);

describe("Vec2 matches Godot's Vector2 bit for bit", () => {
  check("distance_to", (_e, a, b) => a.distanceTo(b), "dist");
  check("length", (_e, a) => a.length(), "len");
  check("length_squared", (_e, a) => a.lengthSquared(), "len2");
  check("dot", (_e, a, b) => a.dot(b), "dot");
  check("normalized", (_e, a) => xy(a.normalized()), "norm");
  check("+ - * /", (_e, a, b, _c, _d, t) => [...xy(a.add(b))!, ...xy(a.sub(b))!, ...xy(a.mul(t))!, ...xy(a.div(t))!], "add");
  check("lerp", (_e, a, b, _c, _d, t) => xy(a.lerp(b, t)), "lerp");
  // sin, cos and atan2 come from the C library (sinf, cosf, atan2f on macOS)
  // and from V8: they agree to the last bit in most cases but not all
  // (atan2f about 5 % one float step apart). The sim only uses from_angle
  // for the 16 spawn directions, which match exactly (test below).
  check("angle (within 1 float step)", (_e, a) => a.angle(), "angle", 1);
  check("angle_to_point (within 1 float step)", (_e, a, b) => a.angleToPoint(b), "angle_to_point", 1);
  check("rotated (within 2 float steps)", (_e, a, _b, _c, _d, _t, ang) => xy(a.rotated(ang)), "rot", 2);
  check("from_angle * r (within 1 float step)", (_e, _a, _b, _c, _d, _t, ang, dd) => xy(Vec2.fromAngle(ang).mul(dd)), "from_angle", 1);
  it("from_angle: the 16 spawn directions are exact", () => {
    // Godot 4.8: Vector2.from_angle(i * TAU / 16.0) for i in 16.
    const want = [[1.0,0.0],[0.9238795042037964,0.3826834559440613],[0.7071067690849304,0.7071067690849304],[0.3826834261417389,0.9238795042037964],[-4.371138828673793e-08,1.0],[-0.3826833963394165,0.9238795638084412],[-0.7071067690849304,0.7071067690849304],[-0.9238795042037964,0.38268348574638367],[-1.0,-8.742277657347586e-08],[-0.9238795042037964,-0.3826834261417389],[-0.7071068286895752,-0.7071067094802856],[-0.38268357515335083,-0.9238795042037964],[1.1924880638503055e-08,-1.0],[0.3826836049556732,-0.9238794445991516],[0.7071066498756409,-0.70710688829422],[0.9238795638084412,-0.3826834261417389]];
    for (let i = 0; i < 16; i++) expect(xy(Vec2.fromAngle((i * 2 * Math.PI) / 16.0))).toEqual(want[i]);
  });
  check("constructor from doubles", (_e, _a, _b, _c, _d, _t, ang, dd) => xy(new Vec2(dd * 0.123456789, ang / 3.0)), "ctor");
});

describe("Geometry2D matches Godot bit for bit", () => {
  check("get_closest_point_to_segment", (_e, a, b, c) => xy(Geometry2D.getClosestPointToSegment(a, b, c)), "closest");
  check("get_closest_point_to_segment, short segment", (_e, a, b, c) =>
    xy(Geometry2D.getClosestPointToSegment(a, b, b.add(c.sub(b).mul(0.001)))), "closest2");
  check("segment_intersects_segment", (_e, a, b, c, d) => xy(Geometry2D.segmentIntersectsSegment(a, b, c, d)), "seg");
  check("is_point_in_polygon", (_e, a, b, c, d) =>
    Geometry2D.isPointInPolygon(a, [b, c, d, b.add(c.sub(a).mul(0.5)), a.mul(0.3).add(d.mul(0.7))]), "inpoly");
  check("is_point_in_polygon, triangle", (_e, _a, b, c, d) => Geometry2D.isPointInPolygon(c.mul(0.5).add(d.mul(0.5)), [b, c, d]), "inpoly2");
});
