// Roadmap r1: incidents on the map (src/sim/incidents.ts), drawn every frame
// on the anim layer.
// - announced: a dashed amber ring (place) or a dashed amber band (line) that
//   turns, with a tag "Sturm in 2 h";
// - storm: the line red and dashed with a break mark in the middle;
// - outage: the plant greyed out with an "off" sign (circle and slash);
// - spike: a breathing orange ring and "+40 %".
import * as Config from "../sim/config";
import { LineSize } from "../sim/config";
import { TAU, ceili, roundi } from "../sim/gdmath";
import { type Incident, incidentPos } from "../sim/incidents";
import type { Sim } from "../sim/sim";
import type { Vec2 } from "../sim/vec2";
import { L } from "../i18n";
import { type ColorLike, arc, circle, line, polyline, withAlpha } from "./draw";
import { W_BIG, W_SMALL, nodeExtent, nodeRadius } from "./geometry";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const C_WARN = Config.C_AMBER;
const C_GREY = "#8b8478";

function label(inc: Incident, sim: Sim): string {
  if (inc.phase === "soon") {
    const h = ceili(inc.startAt - sim.hourTotal);
    if (inc.kind === "storm") return L(`Sturm in ${h} h`, `Storm in ${h} h`);
    if (inc.kind === "outage") return L(`Ausfall in ${h} h`, `Outage in ${h} h`);
    return L(`+${roundi((inc.factor - 1) * 100)} % in ${h} h`, `+${roundi((inc.factor - 1) * 100)} % in ${h} h`);
  }
  const left = ceili(inc.endAt - sim.hourTotal);
  if (inc.kind === "storm") return L(`Sturm · noch ${left} h`, `Storm · ${left} h left`);
  if (inc.kind === "outage") return L(`Aus · noch ${left} h`, `Off · ${left} h left`);
  return L(`+${roundi((inc.factor - 1) * 100)} % · noch ${left} h`, `+${roundi((inc.factor - 1) * 100)} % · ${left} h left`);
}

/** Dashed ring that turns slowly. */
function dashedRing(c: Ctx, p: Vec2, r: number, col: ColorLike, time: number, width: number): void {
  for (let i = 0; i < 14; i++) {
    const a0 = (i * TAU) / 14 + time * 0.4;
    arc(c, p.x, p.y, r, a0, a0 + TAU / 28, col, width);
  }
}

/** Every announced or running incident. `tag` draws a small label (MapView._drawTag). */
export function drawIncidents(c: Ctx, sim: Sim, paths: ReadonlyMap<number, Vec2[]>, time: number, tag: (x: number, y: number, s: string, ok: boolean) => void): void {
  if (sim.incidents.length === 0) return;
  const pulse = 0.5 + 0.5 * Math.sin(time * 3.0);
  for (const inc of sim.incidents) {
    if (inc.phase !== "soon" && inc.phase !== "on") continue;
    const pos = incidentPos(sim, inc);
    if (pos === null) continue;
    if (inc.kind === "storm") {
      const l = sim.lines.get(inc.target);
      const path = l !== undefined ? paths.get(l.id) : undefined;
      if (l === undefined || path === undefined) continue;
      const w = l.size === LineSize.BIG ? W_BIG : W_SMALL;
      if (inc.phase === "soon") {
        polyline(c, path, withAlpha(C_WARN, 0.25 + 0.3 * pulse), w + 10.0);
      } else {
        polyline(c, path, withAlpha(Config.C_DANGER, 0.35 + 0.25 * pulse), w + 8.0);
        // The break: a gap in plate colour and a red zigzag across it.
        circle(c, pos.x, pos.y, w + 5.0, Config.C_PLATE);
        const z = w + 4.0;
        line(c, pos.x - z, pos.y - z, pos.x - z * 0.2, pos.y + z * 0.1, Config.C_DANGER_DARK, 3.0);
        line(c, pos.x - z * 0.2, pos.y + z * 0.1, pos.x + z * 0.2, pos.y - z * 0.1, Config.C_DANGER_DARK, 3.0);
        line(c, pos.x + z * 0.2, pos.y - z * 0.1, pos.x + z, pos.y + z, Config.C_DANGER_DARK, 3.0);
      }
      tag(pos.x + 12, pos.y - 12, label(inc, sim), inc.phase === "soon");
      continue;
    }
    const n = sim.nodes.get(inc.target);
    if (n === undefined) continue;
    const ext = nodeExtent(n);
    if (inc.phase === "soon") {
      dashedRing(c, n.pos, ext + 8.0, withAlpha(C_WARN, 0.55 + 0.4 * pulse), time, 3.0);
    } else if (inc.kind === "outage") {
      const r = nodeRadius(n) + 3.0;
      circle(c, n.pos.x, n.pos.y, r, withAlpha(C_GREY, 0.7));
      arc(c, n.pos.x, n.pos.y, r * 0.7, 0.0, TAU, Config.C_DANGER_DARK, 3.0);
      line(c, n.pos.x - r * 0.5, n.pos.y + r * 0.5, n.pos.x + r * 0.5, n.pos.y - r * 0.5, Config.C_DANGER_DARK, 3.0);
    } else {
      arc(c, n.pos.x, n.pos.y, ext + 6.0 + 4.0 * pulse, 0.0, TAU, withAlpha("#e8892b", 0.85), 4.0);
    }
    tag(n.pos.x + ext + 4, n.pos.y - ext, label(inc, sim), inc.phase === "soon");
  }
}
