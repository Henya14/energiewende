// Port of the label layout of scripts/world_view.gd (lines 993-1346): every
// label, badge and tag is a rectangle. Problem badges are placed first, then
// line tags, then names, then the "Bald" note. A spot is only taken if it
// touches no piece or ring, no earlier label, the balance bar or the board
// edge; crossing a line is avoided when a free spot exists.
//
// Pure: no DOM. Text widths come from an injected measurer, so tests run in
// Node with a fake one and the page passes a canvas-based one.
import * as Config from "../sim/config";
import { Kind as K } from "../sim/config";
import { ceili, formatFixed, roundi } from "../sim/gdmath";
import * as Geo from "../sim/geo";
import { isShort } from "./shortage";
import * as Blackout from "../sim/blackout";
import type { PowerLine } from "../sim/power_line";
import type { PowerNode } from "../sim/power_node";
import type { Sim } from "../sim/sim";
import { Vec2 } from "../sim/vec2";
import {
  BALANCE,
  BOARD,
  FULL_LOAD,
  type LinePaths,
  type Rect,
  W_SMALL,
  lineWidth,
  encloses,
  grow,
  hasPoint,
  intersects,
  nodeExtent,
  orthogonal,
  pointAlong,
  segBox,
  segLens,
} from "./geometry";
import { Geometry2D } from "../sim/vec2";
import * as Rules from "../sim/rules";
import { L, placeName, plateLines } from "../i18n";

export const PLATE_H = 18.0;
export const BADGE_H = 20.0;
export const ROW_GAP = 3.0;
/** Extra height per further line of a plate with several lines. */
export const PLATE_LINE_H = 14.0;
/** Labels are re-laid out a few times per second, not every frame: numbers
 * change all the time, but labels should not jitter. */
export const LAYOUT_EVERY = 0.2;
/** And at most every few frames: on a slow machine (web) a frame can take
 * longer than LAYOUT_EVERY, and the layout must not then run every frame. */
export const LAYOUT_MIN_FRAMES = 6;

export interface FontSpec {
  family: "Nunito" | "Fraunces";
  weight: number;
  size: number;
}

/** Width and height of a text in a font, in design pixels. */
export type Measure = (text: string, font: FontSpec) => { w: number; h: number };

/** Fonts.body(700), Fonts.heading(600, 14), Fonts.body(800), Fonts.body(700). */
const F_ZONE = { family: "Nunito", weight: 700 } as const;
const F_PLATE = { family: "Fraunces", weight: 600 } as const;
const F_NUM = { family: "Nunito", weight: 800 } as const;
const F_SUB = { family: "Nunito", weight: 700 } as const;

export type RowStyle = "badge" | "plate" | "num" | "sub" | "ghost" | "ghost_sub" | "zone";

export interface Row {
  text: string;
  style: RowStyle;
  /** Text colour of "num" rows (css hex). */
  col?: string;
  /** A plate on several lines, each centred (border points). `text` keeps
   * the one-line name for everything that is not drawn. */
  lines?: string[];
}

export interface Size {
  w: number;
  h: number;
}

export interface Group {
  key: string;
  rows: Row[];
  sizes: Size[];
  center: Vec2;
  r: number;
  size: Size;
  pref: string;
  optional?: boolean;
}

/** A placed label: a node group, the "Bald" note, a zone name or a line tag. */
export interface Placed {
  key: string;
  rows: Row[];
  sizes: Size[];
  rect: Rect;
  side: string;
  /** Node groups: the piece the label belongs to (for the leader). */
  center?: Vec2;
  r?: number;
  /** Line tags: the point on the line the leader goes to. */
  anchor?: Vec2;
  tag?: boolean;
}

/** The view state the layout reads (a MapView satisfies this). */
export interface LayoutState {
  sim: Sim | null;
  hoverNode: number;
  selectedNode: number;
  infoLine: number;
  hoverLine: number;
  showAllNumbers: boolean;
  showZoneKind: number;
  /** Kind of the build tool in hand, or -1. */
  placeKind?: number;
}

/** [pos, extent] of a piece labels keep out of. */
type Solid = [Vec2, number];

export function rowFont(style: RowStyle): FontSpec {
  const size = rowFontSize(style);
  switch (style) {
    case "zone":
      return { ...F_ZONE, size };
    case "plate":
    case "ghost":
      return { ...F_PLATE, size };
    case "sub":
    case "ghost_sub":
      return { ...F_SUB, size };
  }
  return { ...F_NUM, size };
}

export function rowFontSize(style: RowStyle): number {
  switch (style) {
    case "sub":
    case "ghost_sub":
      return 12;
    case "zone":
      return 11;
  }
  return 13;
}

export const SIDES = ["below", "right", "left", "above", "belowL", "belowR", "aboveL", "aboveR", "belowRight", "belowLeft", "aboveRight", "aboveLeft"] as const;

export function sidePos(side: string, c: Vec2, r: number, w: number, h: number, gap: number): [number, number] {
  switch (side) {
    case "right":
      return [c.x + r + gap, c.y - h / 2];
    case "left":
      return [c.x - r - gap - w, c.y - h / 2];
    case "below":
      return [c.x - w / 2, c.y + r + gap];
    case "above":
      return [c.x - w / 2, c.y - r - gap - h];
    case "belowRight":
      return [c.x + r * 0.6 + gap, c.y + r * 0.6 + gap * 0.5];
    case "belowLeft":
      return [c.x - r * 0.6 - gap - w, c.y + r * 0.6 + gap * 0.5];
    case "aboveRight":
      return [c.x + r * 0.6 + gap, c.y - r * 0.6 - gap * 0.5 - h];
    case "aboveLeft":
      return [c.x - r * 0.6 - gap - w, c.y - r * 0.6 - gap * 0.5 - h];
    case "belowL":
      return [c.x - w + r * 0.5, c.y + r + gap];
    case "belowR":
      return [c.x - r * 0.5, c.y + r + gap];
    case "aboveL":
      return [c.x - w + r * 0.5, c.y - r - gap - h];
  }
  return [c.x - r * 0.5, c.y - r - gap - h]; // aboveR
}

/** Placed label rects that a rect inside `area` could touch (hardHit pads by
 * 4). Filtering once per label keeps the layout close to linear in the number
 * of pieces instead of testing every spot against every piece. */
export function nearRects(placed: readonly Rect[], area: Rect): Rect[] {
  const grown = grow(area, 5.0);
  const out: Rect[] = [];
  for (const p of placed) if (intersects(grown, p, true)) out.push(p);
  return out;
}

/** Pieces ([pos, extent]) that a rect inside `area` could touch. */
export function nearSolid(solid: readonly Solid[], area: Rect): Solid[] {
  const out: Solid[] = [];
  for (const s of solid) {
    const qx = Math.min(Math.max(s[0].x, area.x), area.x + area.w);
    const qy = Math.min(Math.max(s[0].y, area.y), area.y + area.h);
    if (Math.hypot(qx - s[0].x, qy - s[0].y) < s[1] + 3.0) out.push(s);
  }
  return out;
}

function segmentHitsRect(a: Vec2, b: Vec2, r: Rect): boolean {
  if (hasPoint(r, a.x, a.y) || hasPoint(r, b.x, b.y)) return true;
  const c = [new Vec2(r.x, r.y), new Vec2(r.x + r.w, r.y), new Vec2(r.x + r.w, r.y + r.h), new Vec2(r.x, r.y + r.h)];
  for (let i = 0; i < 4; i++) {
    if (Geometry2D.segmentIntersectsSegment(a, b, c[i], c[(i + 1) % 4]) !== null) return true;
  }
  return false;
}

const HARD_AREA = grow(BOARD, -6.0);

/** Label layout and its timing state (world_view.gd _layout* fields). */
export class LabelLayout {
  layout: Placed[] = [];
  layoutAge = 99.0;
  layoutFrames = 99;
  layoutSig = "";
  /** item key -> side used last time (keeps labels still) */
  layoutSide = new Map<string, string>();
  /** Counters for tests: how many spots were tested and against how many pieces. */
  hardHits = 0;
  solidSeen = 0;

  /** Where labels may go: the board, or on a phone in portrait the part of
   * the board the screen shows at zoom 1 (the camera fits the land there, so
   * the board's left and right edges are off screen). */
  area: Rect = HARD_AREA;

  constructor(public measure: Measure) {}

  /** Labels are laid out again when something visible changed, else every
   * LAYOUT_EVERY seconds but never on consecutive frames when frames are slow. */
  layoutDue(sig: string): boolean {
    return sig !== this.layoutSig || (this.layoutAge >= LAYOUT_EVERY && this.layoutFrames >= LAYOUT_MIN_FRAMES);
  }

  /** world_view.gd _signature(). */
  static signature(v: LayoutState): string {
    const sim = v.sim!;
    const soon = sim.areasAhead().map((a) => a.name).join();
    return `${sim.nodes.size}|${sim.lines.size}|${v.hoverNode}|${v.selectedNode}|${v.infoLine}|${v.hoverLine}|${v.showAllNumbers}|${soon}|${v.showZoneKind}|${v.placeKind ?? -1}`;
  }

  /** Rows for one node, with style badge | plate | num | sub | ghost | ghost_sub. */
  static nodeRows(v: LayoutState, n: PowerNode): Row[] {
    const sim = v.sim!;
    const detail = v.showAllNumbers || n.id === v.hoverNode || n.id === v.selectedNode;
    switch (n.kind) {
      case K.INDUSTRY:
      case K.HOUSING: {
        const rows: Row[] = [];
        const num = `${formatFixed(n.delivered, 1)} / ${formatFixed(n.demand, 1)} GW`;
        // Play-testing: "2.7 / 3.0 GW" on a town looked like a line's load.
        // A short problem badge per kind: towns say what is missing, lines say they are full.
        const left = sim.classicRules || n.blackoutStage !== Blackout.STAGE_RED ? Infinity : Blackout.hoursToBlackout(n);
        if (isShort(n) && Number.isFinite(left)) {
          // Roadmap r4, stage 2 (rot): the countdown right at the city.
          const gw = formatFixed(n.demand - n.delivered, 1);
          rows.push({ text: L(`Blackout in ${Blackout.hoursText(left)} · −${gw} GW`, `Blackout in ${Blackout.hoursText(left)} · −${gw} GW`), style: "badge" });
        } else if (isShort(n)) {
          const gw = formatFixed(n.demand - n.delivered, 1);
          rows.push({ text: L(`fehlt ${gw} GW`, `missing ${gw} GW`), style: "badge" });
        } else if (Blackout.isShed(sim, n)) {
          rows.push({ text: L(`Lastabwurf · noch ${Blackout.hoursText(Blackout.shedLeft(sim, n))}`, `Load shed · ${Blackout.hoursText(Blackout.shedLeft(sim, n))} left`), style: "sub" });
        } else if (detail) {
          rows.push({ text: num, style: "num", col: Config.C_GREEN });
        }
        rows.push({ text: placeName(n.name), style: "plate" });
        return rows;
      }
      case K.COAL:
      case K.NUCLEAR:
      case K.GAS: {
        // Play-test 5: "show the coal and gas plant text only when you click
        // them or pick their category when building". New rules: the name
        // shows on hover or selection, or while that kind's build tool is in
        // hand. Classic keeps it always on.
        if (!sim.classicRules && !detail && v.placeKind !== n.kind) return [];
        const rows: Row[] = [];
        if (detail) rows.push({ text: `${formatFixed(n.produced, 1)} / ${formatFixed(n.available, 0)} GW`, style: "num", col: n.kind === K.COAL ? Config.C_COAL : n.kind === K.GAS ? Config.C_GAS : Config.C_NUCLEAR });
        rows.push({ text: placeName(n.name), style: "plate" });
        return rows;
      }
      case K.WIND:
      case K.SOLAR: {
        // Play-test 2: parks speak only when the mouse is on them or they are selected.
        if (!detail) return [];
        const rows: Row[] = [{ text: `${formatFixed(n.produced, 1)} GW`, style: "num", col: Config.C_GREEN }];
        if (n.curtailed > 0.1) {
          const gw = formatFixed(n.curtailed, 1);
          rows.push({ text: L(`+${gw} abgeregelt`, `+${gw} curtailed`), style: "sub" });
        } else if (n.kind === K.SOLAR && sim.sun() <= 0.0) rows.push({ text: L("Nacht", "Night"), style: "sub" });
        return rows;
      }
      case K.BATTERY:
        if (detail) return [{ text: `${formatFixed(n.stored, 0)} / ${formatFixed(Rules.batteryCapacity(n), 0)} GWh`, style: "num", col: Config.C_STORAGE }];
        break;
      case K.ELECTROLYSER:
        // Roadmap r3: what it takes now and the country's hydrogen store.
        if (detail) {
          return [
            { text: L(`${formatFixed(n.h2In, 1)} GW → H₂`, `${formatFixed(n.h2In, 1)} GW → H₂`), style: "num", col: Config.C_H2 },
            { text: `H₂ ${formatFixed(sim.h2Stored, 0)} / ${formatFixed(Rules.h2Cap(sim), 0)} GWh`, style: "sub" },
          ];
        }
        break;
      case K.IMPORT: {
        const rows: Row[] = [];
        if (detail) {
          const gw = formatFixed(n.produced, 1);
          const left = formatFixed(n.stored, 0);
          rows.push({ text: L(`${gw} GW · noch ${left} GWh`, `${gw} GW · ${left} GWh left`), style: "num", col: Config.C_IMPORT });
        }
        rows.push({ text: placeName(n.name), style: "plate", lines: plateLines(n.name) });
        return rows;
      }
    }
    return [];
  }

  rowSize(row: Row): Size {
    if (row.lines !== undefined && row.lines.length > 1) {
      const w = Math.max(...row.lines.map((t) => this.measure(t, rowFont(row.style)).w));
      return { w: Math.ceil(w) + 14, h: PLATE_H + PLATE_LINE_H * (row.lines.length - 1) };
    }
    const w = this.measure(row.text, rowFont(row.style)).w;
    if (row.style === "badge") return { w: Math.ceil(w) + 16, h: BADGE_H };
    if (row.style === "zone") return { w: Math.ceil(w) + 6, h: 14.0 };
    return { w: Math.ceil(w) + 14, h: PLATE_H };
  }

  group(key: string, rows: Row[], center: Vec2, r: number, pref: string): Group {
    const sizes: Size[] = [];
    let w = 0.0;
    let h = 0.0;
    for (const row of rows) {
      const s = this.rowSize(row);
      sizes.push(s);
      w = Math.max(w, s.w);
      h += s.h;
    }
    h += ROW_GAP * (rows.length - 1);
    return { key, rows, sizes, center, r, size: { w, h }, pref };
  }

  makeLayout(v: LayoutState, paths: LinePaths): Placed[] {
    const sim = v.sim!;
    const solid: Solid[] = [];
    for (const n of sim.nodes.values()) solid.push([n.pos, nodeExtent(n)]);
    const ahead = sim.areasAhead();
    for (const soon of ahead) solid.push([soon.pos, 17.0]);
    const problems: Group[] = [];
    const names: Group[] = [];
    for (const n of sim.nodes.values()) {
      const rows = LabelLayout.nodeRows(v, n);
      if (rows.length === 0) continue;
      const g = this.group(`n${n.id}`, rows, n.pos, nodeExtent(n), n.labelSide);
      if (rows[0].style === "badge") problems.push(g);
      else names.push(g);
    }
    const placed: Rect[] = [];
    const out: (Placed | null)[] = [];
    for (const g of problems) out.push(this.placeGroup(v, paths, g, placed, solid));
    // New areas right after the problems: their names must never be the ones
    // left out (Henrik, 2026-12-18: "make sure that the cities are visible").
    for (const soon of ahead) {
      const kindText = soon.kind === K.INDUSTRY ? L("Industrie", "Industry") : L("Wohnen", "Residential");
      const { hour, gw } = sim.areaWhen(soon);
      const near = sim.classicRules || soon.hours <= Config.SPAWN_WARNING_HOURS;
      const g2 = this.group(
        `soon${soon.name}`,
        [
          { text: near ? L("Bald: ", "Soon: ") + placeName(soon.name) : L(`Neu um ${hour} Uhr: ${soon.name}`, `New at ${hour}:00: ${placeName(soon.name)}`), style: "ghost" },
          { text: `${kindText} ${gw} GW · in ${near ? ceili(soon.hours) : roundi(soon.hours)} h`, style: "ghost_sub" },
        ],
        soon.pos,
        17.0,
        "right",
      );
      out.push(this.placeGroup(v, paths, g2, placed, solid));
    }
    for (const line of sim.lines.values()) {
      const tag = this.lineTag(v, paths, line, placed, solid);
      if (tag !== null) out.push(tag);
    }
    for (const g of names) out.push(this.placeGroup(v, paths, g, placed, solid));
    if (v.showZoneKind !== -1) {
      const zones = Geo.zones();
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        if (z.kind === v.showZoneKind) {
          const gz = this.group(`z${i}`, [{ text: `${placeName(z.name)} · ${roundi(z.factor * 100)} %`, style: "zone" }], z.center, z.radius * 0.35, "above");
          gz.optional = true;
          // No room for one long row (Parndorfer Platte next to Wien and the
          // edge of the map had no name, Henrik, 2026-12-18): two short ones.
          const gz2 = this.group(gz.key, [{ text: placeName(z.name), style: "zone" }, { text: `${roundi(z.factor * 100)} %`, style: "zone" }], gz.center, gz.r, gz.pref);
          gz2.optional = true;
          out.push(this.placeGroup(v, paths, gz, placed, solid) ?? this.placeGroup(v, paths, gz2, placed, solid));
        }
      }
    }
    return out.filter((g): g is Placed => g !== null);
  }

  placeGroup(v: LayoutState, paths: LinePaths, g: Group, placed: Rect[], solid: Solid[]): Placed | null {
    // Last frame's side first, so labels stay put while numbers change.
    const order: string[] = [this.layoutSide.get(g.key) ?? g.pref, g.pref];
    for (const s of SIDES) if (!order.includes(s)) order.push(s);
    let fallback: { rect: Rect; side: string } | null = null;
    let best: { rect: Rect; side: string } | null = null;
    // Every candidate spot lies in this box (largest gap below), so only
    // pieces and labels near it can be in the way.
    const extX = g.r + 58.0 + g.size.w;
    const extY = g.r + 58.0 + g.size.h;
    const area: Rect = { x: g.center.x - extX, y: g.center.y - extY, w: extX * 2.0, h: extY * 2.0 };
    const nearPlaced = nearRects(placed, area);
    const nearSol = nearSolid(solid, area);
    for (const gap of [3.0, 8.0, 14.0, 22.0, 32.0, 44.0, 58.0]) {
      for (const side of order) {
        const [x, y] = sidePos(side, g.center, g.r, g.size.w, g.size.h, gap);
        const rc: Rect = { x, y, w: g.size.w, h: g.size.h };
        if (this.hardHit(rc, nearPlaced, nearSol)) continue;
        if (!this.lineHit(v, paths, rc, -1)) {
          best = { rect: rc, side };
          break;
        }
        if (fallback === null) fallback = { rect: rc, side };
      }
      if (best !== null) break;
    }
    if (best === null) best = fallback;
    if (best === null) {
      // No free spot: leave it out rather than cover a piece or another label.
      // A problem badge falls back to the badge alone (the name can go).
      if (g.rows.length > 1 && g.rows[0].style === "badge") {
        return this.placeGroup(v, paths, this.group(g.key, [g.rows[0]], g.center, g.r, g.pref), placed, solid);
      }
      return null;
    }
    this.layoutSide.set(g.key, best.side);
    placed.push(best.rect);
    return { key: g.key, rows: g.rows, sizes: g.sizes, center: g.center, r: g.r, rect: best.rect, side: best.side };
  }

  lineTag(v: LayoutState, paths: LinePaths, line: PowerLine, placed: Rect[], solid: Solid[]): Placed | null {
    const full = line.loadRatio() >= FULL_LOAD;
    // Play-test 2: a full line's badge appears only when the line is selected
    // or under the mouse (or with "Zahlen zeigen").
    if (!(v.showAllNumbers || line.id === v.infoLine || line.id === v.hoverLine)) return null;
    const path = paths.drawnPaths.get(line.id) ?? line.path;
    const lens = segLens(path);
    let total = 0.0;
    for (const l of lens) total += l;
    // Short lines in dense areas would cover their own nodes.
    if (total < 60.0 && !(full || line.id === v.infoLine)) return null;
    const cap = formatFixed(line.capacity, 1);
    const text = full ? L(`Trasse voll · ${cap} GW`, `Line full · ${cap} GW`) : `${formatFixed(Math.abs(line.flow), 1)} / ${cap} GW`;
    const row: Row = { text, style: full ? "badge" : "num", col: Config.C_INK };
    const size = this.rowSize(row);
    // Spots run along the whole line, and the closest free one wins: first
    // close to the line anywhere along it, only then further out. Never cover a
    // piece, a ring or another label; first try spots that cross no other
    // line, then accept crossing lines.
    let best: Rect | null = null;
    let anchor = Vec2.ZERO;
    const along: { at: Vec2; nrm: Vec2; reach: number; placed: Rect[]; solid: Solid[] }[] = [];
    for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88]) {
      const at = pointAlong(path, lens, total * t);
      const dir = pointAlong(path, lens, Math.min(total, total * t + 4.0))
        .sub(pointAlong(path, lens, Math.max(0.0, total * t - 4.0)))
        .normalized();
      const nrm = orthogonal(dir);
      // Per spot along the line: only the pieces and labels a badge there can
      // touch. Badge centres lie at most 44 px + reach out.
      const reach = (Math.abs(nrm.x) * size.w) / 2.0 + (Math.abs(nrm.y) * size.h) / 2.0;
      const extX = Math.abs(nrm.x) * (44.0 + reach) + size.w / 2 + 1.0;
      const extY = Math.abs(nrm.y) * (44.0 + reach) + size.h / 2 + 1.0;
      const area: Rect = { x: at.x - extX, y: at.y - extY, w: extX * 2.0, h: extY * 2.0 };
      along.push({ at, nrm, reach, placed: nearRects(placed, area), solid: nearSolid(solid, area) });
    }
    search: for (const allowLines of [false, true]) {
      for (const d of [16.0, 22.0, 30.0, 40.0, 52.0]) {
        for (const a of along) {
          for (const side of [1.0, -1.0]) {
            // Keep the badge's near edge d px from the line, whatever its shape.
            const k = (d - 8.0 + a.reach) * side;
            const rc: Rect = { x: a.at.x + a.nrm.x * k - size.w / 2, y: a.at.y + a.nrm.y * k - size.h / 2, w: size.w, h: size.h };
            if (this.hardHit(rc, a.placed, a.solid)) continue;
            if (!allowLines && this.lineHit(v, paths, rc, line.id)) continue;
            best = rc;
            anchor = a.at;
            break search;
          }
        }
      }
    }
    if (best === null) return null; // the full line still pulses red; never cover anything
    placed.push(best);
    return { key: `l${line.id}`, rows: [row], sizes: [size], rect: best, side: "below", anchor, tag: true };
  }

  hardHit(rc: Rect, placed: readonly Rect[], solid: readonly Solid[]): boolean {
    this.hardHits += 1;
    this.solidSeen += solid.length;
    if (!encloses(this.area, rc)) return true;
    const padded = grow(rc, 4.0);
    if (intersects(padded, BALANCE)) return true;
    for (const p of placed) if (intersects(padded, p)) return true;
    for (const s of solid) {
      const qx = Math.min(Math.max(s[0].x, rc.x), rc.x + rc.w);
      const qy = Math.min(Math.max(s[0].y, rc.y), rc.y + rc.h);
      if (Math.hypot(qx - s[0].x, qy - s[0].y) < s[1] + 2.0) return true;
    }
    return false;
  }

  lineHit(v: LayoutState, paths: LinePaths, rc: Rect, skip: number): boolean {
    const sim = v.sim!;
    for (const [id, path] of paths.drawnPaths) {
      if (id === skip) continue;
      const line = sim.lines.get(id);
      const pad = (line !== undefined ? lineWidth(line.size) : W_SMALL) / 2.0 + 1.0;
      const box = grow(rc, pad);
      // Cheap box tests first: most lines and segments are far away.
      if (!intersects(box, paths.pathBoxes.get(id) ?? box, true)) continue;
      for (let i = 0; i < path.length - 1; i++) {
        if (!intersects(box, segBox(path[i], path[i + 1]), true)) continue;
        if (segmentHitsRect(path[i], path[i + 1], box)) return true;
      }
    }
    return false;
  }
}
