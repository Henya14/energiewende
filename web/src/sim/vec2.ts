// Godot's Vector2 and the Geometry2D functions the sim uses, in single
// precision like the engine (real_t = float in official builds).
//
// Every component is a float32 value; every arithmetic step is rounded with
// Math.fround, one rounding per C++ float operation, in the order of
// core/math/vector2.h/.cpp and core/math/geometry_2d.h. A double holding two
// float operands computes +, -, *, / and sqrt exactly enough that fround of
// the double result equals the float result (no double-rounding issue).
//
// Checked against Godot 4.8 (macOS arm64 official build) for 3000 random
// cases (web/test/vec2.test.ts): the build does NOT contract a*b + c into a
// fused multiply-add, so plain per-operation rounding is exact.
//
// When GDScript stores a component (v.x) into a float variable it widens to
// double: reading .x here gives that double, nothing to do.
import { CMP_EPSILON, fround, isEqualApproxF } from "./gdmath";

const f = fround;

export class Vec2 {
  readonly x: number;
  readonly y: number;

  /** Vector2(x, y): each double argument is converted to float. */
  constructor(x = 0, y = 0) {
    this.x = f(x);
    this.y = f(y);
  }

  static readonly ZERO = new Vec2(0, 0);

  /** Vector2.from_angle(a): the angle is real_t, then cos/sin in float. */
  static fromAngle(angle: number): Vec2 {
    const a = f(angle);
    return new Vec2(Math.cos(a), Math.sin(a));
  }

  add(o: Vec2): Vec2 {
    return new Vec2(this.x + o.x, this.y + o.y);
  }
  sub(o: Vec2): Vec2 {
    return new Vec2(this.x - o.x, this.y - o.y);
  }
  /** Vector2 * float: the scalar becomes real_t first. */
  mul(s: number): Vec2 {
    const k = f(s);
    return new Vec2(this.x * k, this.y * k);
  }
  /** Vector2 * Vector2: per component. */
  mulVec(o: Vec2): Vec2 {
    return new Vec2(this.x * o.x, this.y * o.y);
  }
  div(s: number): Vec2 {
    const k = f(s);
    return new Vec2(this.x / k, this.y / k);
  }
  divVec(o: Vec2): Vec2 {
    return new Vec2(this.x / o.x, this.y / o.y);
  }
  neg(): Vec2 {
    return new Vec2(-this.x, -this.y);
  }

  /** x * x + y * y */
  lengthSquared(): number {
    return f(f(this.x * this.x) + f(this.y * this.y));
  }
  /** Math::sqrt(x * x + y * y) */
  length(): number {
    return f(Math.sqrt(this.lengthSquared()));
  }
  /** (x - o.x) * (x - o.x) + (y - o.y) * (y - o.y) */
  distanceSquaredTo(o: Vec2): number {
    const dx = f(this.x - o.x);
    const dy = f(this.y - o.y);
    return f(f(dx * dx) + f(dy * dy));
  }
  /** Math::sqrt((x - o.x) * (x - o.x) + (y - o.y) * (y - o.y)) */
  distanceTo(o: Vec2): number {
    return f(Math.sqrt(this.distanceSquaredTo(o)));
  }
  /** x * o.x + y * o.y */
  dot(o: Vec2): number {
    return f(f(this.x * o.x) + f(this.y * o.y));
  }
  /** x * o.y - y * o.x */
  cross(o: Vec2): number {
    return f(f(this.x * o.y) - f(this.y * o.x));
  }
  /** normalize(): l = x * x + y * y; if l != 0: l = sqrt(l); x /= l; y /= l. */
  normalized(): Vec2 {
    let l = this.lengthSquared();
    if (l !== 0) {
      l = f(Math.sqrt(l));
      return new Vec2(this.x / l, this.y / l);
    }
    return this;
  }
  /** Per component Math::lerp(float): from + (to - from) * weight. */
  lerp(to: Vec2, weight: number): Vec2 {
    const w = f(weight);
    return new Vec2(this.x + f(f(to.x - this.x) * w), this.y + f(f(to.y - this.y) * w));
  }
  /** Math::atan2(y, x) in float. */
  angle(): number {
    return f(Math.atan2(this.y, this.x));
  }
  /** (to - this).angle() */
  angleToPoint(to: Vec2): number {
    return to.sub(this).angle();
  }
  /** sine = sin(by); cosi = cos(by); (x * cosi - y * sine, x * sine + y * cosi). */
  rotated(by: number): Vec2 {
    const a = f(by);
    const sine = f(Math.sin(a));
    const cosi = f(Math.cos(a));
    return new Vec2(f(this.x * cosi) - f(this.y * sine), f(this.x * sine) + f(this.y * cosi));
  }
  /** Per component MAX / MIN. */
  max(o: Vec2): Vec2 {
    return new Vec2(this.x > o.x ? this.x : o.x, this.y > o.y ? this.y : o.y);
  }
  min(o: Vec2): Vec2 {
    return new Vec2(this.x < o.x ? this.x : o.x, this.y < o.y ? this.y : o.y);
  }
  isEqualApprox(o: Vec2): boolean {
    return isEqualApproxF(this.x, o.x) && isEqualApproxF(this.y, o.y);
  }
  /** Vector2 == Vector2: exact. */
  equals(o: Vec2): boolean {
    return this.x === o.x && this.y === o.y;
  }
  toString(): string {
    return `(${this.x}, ${this.y})`;
  }
}

/** Shorthand for new Vec2(x, y). */
export function vec2(x: number, y: number): Vec2 {
  return new Vec2(x, y);
}

// --- Geometry2D (core/math/geometry_2d.h) -------------------------------------

const EPS_F = f(CMP_EPSILON);
const TINY_F = f(1e-20);

export const Geometry2D = {
  getClosestPointToSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
    const pp = p.sub(a);
    const n = b.sub(a);
    const l2 = n.lengthSquared();
    if (l2 < TINY_F) return a; // Both points are the same, just give any.
    const d = f(n.dot(pp) / l2);
    if (d <= 0.0) return a; // Before first point.
    if (d >= 1.0) return b; // After first point.
    return a.add(n.mul(d)); // Inside.
  },

  /** The intersection point, or null (GDScript returns null then). */
  segmentIntersectsSegment(fromA: Vec2, toA: Vec2, fromB: Vec2, toB: Vec2): Vec2 | null {
    const B = toA.sub(fromA);
    let C = fromB.sub(fromA);
    let D = toB.sub(fromA);

    const ABlen = B.dot(B);
    if (ABlen <= 0) return null;
    const Bn = B.div(ABlen);
    C = new Vec2(f(C.x * Bn.x) + f(C.y * Bn.y), f(C.y * Bn.x) - f(C.x * Bn.y));
    D = new Vec2(f(D.x * Bn.x) + f(D.y * Bn.y), f(D.y * Bn.x) - f(D.x * Bn.y));

    // Fail if C x B and D x B have the same sign (segments don't intersect).
    if ((C.y < -EPS_F && D.y < -EPS_F) || (C.y > EPS_F && D.y > EPS_F)) return null;

    // Fail if segments are parallel or colinear.
    if (isEqualApproxF(C.y, D.y)) return null;

    // D.x + (C.x - D.x) * D.y / (D.y - C.y), evaluated left to right in float.
    const ABpos = f(D.x + f(f(f(C.x - D.x) * D.y) / f(D.y - C.y)));

    // Fail if segment C-D crosses line A-B outside of segment A-B.
    if (ABpos < 0 || ABpos > 1) return null;

    return fromA.add(B.mul(ABpos));
  },

  isPointInPolygon(p: Vec2, polygon: readonly Vec2[]): boolean {
    const c = polygon.length;
    if (c < 3) return false;
    let furtherAway = new Vec2(-1e20, -1e20);
    let furtherAwayOpposite = new Vec2(1e20, 1e20);
    for (let i = 0; i < c; i++) {
      furtherAway = furtherAway.max(polygon[i]);
      furtherAwayOpposite = furtherAwayOpposite.min(polygon[i]);
    }
    // Make point outside that won't intersect with points in segment from p_point.
    furtherAway = furtherAway.add(furtherAway.sub(furtherAwayOpposite).mulVec(new Vec2(1.221313, 1.512312)));

    let intersections = 0;
    for (let i = 0; i < c; i++) {
      const v1 = polygon[i];
      const v2 = polygon[(i + 1) % c];
      const res = Geometry2D.segmentIntersectsSegment(v1, v2, p, furtherAway);
      if (res !== null) {
        intersections++;
        // Point is in one of the polygon edges.
        if (res.isEqualApprox(p)) return true;
      }
    }
    return (intersections & 1) === 1;
  },
};
