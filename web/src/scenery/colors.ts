// Godot's Color math as the scenery uses it (lerp, darkened), on plain
// [r, g, b, a] tuples of 0..1, plus the CSS string for a canvas.

export type Rgba = readonly [number, number, number, number];

/** Color("26304a") / Color("#26304a"). */
export function hex(s: string): Rgba {
  const h = s.startsWith("#") ? s.slice(1) : s;
  const v = (i: number): number => parseInt(h.slice(i, i + 2), 16) / 255;
  return [v(0), v(2), v(4), h.length >= 8 ? v(6) : 1.0];
}

/** Color.lerp: every channel, alpha too. */
export function lerpColor(a: Rgba, b: Rgba, t: number): Rgba {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
}

/** Color.darkened(amount): rgb times (1 - amount), alpha kept. */
export function darkened(c: Rgba, amount: number): Rgba {
  const k = 1.0 - amount;
  return [c[0] * k, c[1] * k, c[2] * k, c[3]];
}

/** Color(c, alpha). */
export function withAlpha(c: Rgba, alpha: number): Rgba {
  return [c[0], c[1], c[2], alpha];
}

export function css(c: Rgba): string {
  const ch = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 255);
  const a = Math.min(1, Math.max(0, c[3]));
  return `rgba(${ch(c[0])},${ch(c[1])},${ch(c[2])},${a.toFixed(4)})`;
}
