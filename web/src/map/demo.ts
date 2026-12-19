// Port of main.gd's screenshot mode (_run_scenario_from_args, _demo_build,
// _demo_bundle, _demo_autoconnect): URL parameters set up the same game state
// as Godot's `--scenario=play --mode=0 --hours=30` etc., so the two can be
// compared. Pure: no DOM (the page passes the parsed parameters).
import * as Config from "../sim/config";
import { Kind as K, LineSize } from "../sim/config";
import * as Geo from "../sim/geo";
import { Sim } from "../sim/sim";
import { Vec2 } from "../sim/vec2";
import type { MapView } from "./map_view";

/** main.gd MAX_SIM_FRAME_SECONDS: a long frame does not become hours of game time. */
export const MAX_SIM_FRAME_SECONDS = 0.1;

export const PLACE_KINDS: Readonly<Record<string, number>> = { wind: K.WIND, solar: K.SOLAR, battery: K.BATTERY, hub: K.HUB, coal: K.COAL, gas: K.GAS, electrolyser: K.ELECTROLYSER };

/** Game hours one frame of `delta` real seconds advances at a speed factor
 * (main.gd sim_hours_for_frame, with the factor instead of the button index). */
export function simHoursForFrame(delta: number, speed: number): number {
  return (Math.min(delta, MAX_SIM_FRAME_SECONDS) * 24.0) / Config.REAL_SECONDS_PER_DAY * speed;
}

export type Args = Record<string, string>;

/** "?scenario=play&mode=0" -> { scenario: "play", mode: "0" }; a bare key gives "". */
export function parseArgs(search: string): Args {
  const out: Args = {};
  for (const [k, v] of new URLSearchParams(search)) out[k] = v;
  return out;
}

export function find(sim: Sim, nodeName: string): number {
  for (const n of sim.nodes.values()) if (n.name === nodeName) return n.id;
  return -1;
}

/** main.gd _on_tool_selected, the part that touches the map. */
export function selectTool(view: MapView, t: string): void {
  view.dragFrom = -1;
  view.dragPreview = {};
  view.placeKind = PLACE_KINDS[t] ?? -1;
  view.placePreview = {};
  view.showZoneKind = t === "wind" ? K.WIND : t === "solar" ? K.SOLAR : -1;
}

export function demoBuild(sim: Sim): void {
  sim.inventory.line_big += 2;
  sim.inventory.wind += 1;
  sim.inventory.battery += 1;
  const w1 = sim.place(K.WIND, Geo.project(7.2, 54.3));
  const w2 = sim.place(K.WIND, Geo.project(8.3, 53.55));
  const hub = sim.place(K.HUB, Geo.project(8.0, 52.4));
  const sol = sim.place(K.SOLAR, Geo.project(7.4, 50.55));
  const bat = sim.place(K.BATTERY, Geo.project(7.65, 51.25));
  if (w1.ok && hub.ok) sim.buildLine(w1.nodeId!, hub.nodeId!, LineSize.BIG);
  if (w2.ok && hub.ok) sim.buildLine(w2.nodeId!, hub.nodeId!, LineSize.SMALL);
  const ruhr = find(sim, "Rhein-Ruhr");
  if (hub.ok) sim.buildLine(hub.nodeId!, ruhr, LineSize.BIG);
  if (sol.ok) sim.buildLine(sol.nodeId!, find(sim, "Rhein-Ruhr"), LineSize.SMALL);
  if (bat.ok) sim.buildLine(bat.nodeId!, ruhr, LineSize.SMALL);
}

/** Two lines that merge toward Hannover from opposite sides (park in the
 * north-west, Rhein-Ruhr in the south-west), and Hannover on to Berlin. */
export function demoBundle(sim: Sim): void {
  sim.inventory.line_big += 2;
  sim.inventory.line_small += 2;
  sim.inventory.wind += 1;
  const w = sim.place(K.WIND, Geo.project(7.6, 53.25));
  if (w.ok) sim.buildLine(w.nodeId!, find(sim, "Hannover"), LineSize.BIG);
  sim.buildLine(find(sim, "Rhein-Ruhr"), find(sim, "Hannover"), LineSize.SMALL);
  sim.buildLine(find(sim, "Hannover"), find(sim, "Berlin"), LineSize.BIG);
}

/** Connects new consumers to the nearest node. */
export function demoAutoconnect(sim: Sim): void {
  for (const n of [...sim.nodes.values()]) {
    if (!n.isConsumer()) continue;
    let connected = false;
    for (const l of sim.lines.values()) {
      if (l.a === n.id || l.b === n.id) {
        connected = true;
        break;
      }
    }
    if (connected) continue;
    let best = -1;
    let bestD = Infinity;
    for (const m of sim.nodes.values()) {
      if (m.id === n.id) continue;
      const d = m.pos.distanceTo(n.pos);
      if (d < bestD && sim.linePreview(n.id, m.id, LineSize.SMALL).reason === "") {
        bestD = d;
        best = m.id;
      }
    }
    if (best !== -1) {
      // A small line that cannot carry the evening peak would end the demo in a blackout.
      let size: number = LineSize.SMALL;
      if (sim.linePreview(n.id, best, size).capacity < n.baseDemand * sim.growth() * 1.4) size = LineSize.BIG;
      const key = Sim.lineKey(size);
      sim.inventory[key] = (sim.inventory[key] ?? 0) + 1;
      sim.buildLine(n.id, best, size);
    }
  }
}

/**
 * main.gd _run_scenario_from_args for the map: builds the game state the
 * parameters describe and sets the view fields (tool, previews, numbers,
 * picks). Returns null for scenarios without a game (start, menu, credits).
 */
export function runScenario(args: Args, view: MapView): Sim | null {
  const scenario = args.scenario ?? "play";
  if (scenario === "start" || scenario === "menu" || scenario === "credits") return null;
  const sim = new Sim();
  sim.start(parseInt(args.mode ?? "0", 10) || 0, 5, args.country ?? "de");
  view.sim = sim;
  selectTool(view, "select");
  if (scenario === "play" || scenario === "upgrade" || scenario === "build") demoBuild(sim);
  const hours = parseFloat(args.hours ?? "0") || 0;
  let guard = 0;
  while (sim.hourTotal < Config.START_HOUR + hours && sim.state !== "lost" && sim.state !== "won" && guard < 5000) {
    if (sim.state === "upgrade") {
      // endday=N: skip the evening picks before day N ends.
      if (scenario === "upgrade" && sim.day() - 1 >= parseInt(args.endday ?? "1", 10)) break;
      sim.chooseUpgrade(0);
    }
    // eco=0.8: every day ends with this green share.
    if ("eco" in args) sim.dayGreen = sim.dayDelivered * parseFloat(args.eco);
    sim.advance(0.25);
    if ("endless" in args) keepAlive(sim);
    demoAutoconnect(sim);
    guard += 1;
  }
  if ("offer" in args && sim.state === "upgrade") {
    const ids = args.offer.split(",");
    sim.upgradeChoices = Config.UPGRADES.filter((u) => ids.includes(u.id));
  }
  if (scenario === "bundle") demoBundle(sim);
  if (scenario === "build") {
    const tool = args.tool ?? "wind";
    const kind = PLACE_KINDS[tool] ?? K.WIND;
    selectTool(view, tool);
    const p = Geo.project(parseFloat(args.lon ?? "8.6"), parseFloat(args.lat ?? "53.6"));
    const parks = parseInt(args.parks ?? "0", 10) || 0;
    const key = Sim.BUILD_KEYS[kind];
    sim.inventory[key] = (sim.inventory[key] ?? 0) + parks + 1;
    for (let i = 0; i < parks; i++) sim.place(kind, p.add(new Vec2(-36 - 34 * i, 10 * (i % 2))));
    if ("place" in args) {
      sim.inventory[key] += 1;
      sim.place(kind, p);
    }
    view.placeKind = kind;
    view.placePos = p;
    view.placePreview = "place" in args ? {} : sim.placePreview(kind, p);
  }
  if ("drag" in args) {
    const from = find(sim, "Rhein-Ruhr");
    const to = find(sim, args.drag);
    if (from !== -1 && to !== -1) {
      selectTool(view, "line_big");
      view.dragFrom = from;
      view.dragPos = sim.nodes.get(to)!.pos;
      view.dragPreview = { ...sim.linePreview(from, to, LineSize.BIG), size: LineSize.BIG };
    }
  }
  if ("numbers" in args) view.showAllNumbers = true;
  // roofpv=Berlin: one Bürger-PV package on that area.
  if ("roofpv" in args && find(sim, args.roofpv) !== -1) {
    sim.inventory.buerger_pv = (sim.inventory.buerger_pv ?? 0) + 1;
    sim.applyBuergerPv(find(sim, args.roofpv));
  }
  // pick=Hamburg: a place selected. pickline=A,B: the line A-B selected.
  if ("pick" in args && find(sim, args.pick) !== -1) view.selectedNode = find(sim, args.pick);
  if ("pickline" in args) {
    const ends = args.pickline.split(",");
    const ia = find(sim, ends[0]);
    const ib = ends.length > 1 ? find(sim, ends[1]) : -1;
    for (const l of sim.lines.values()) {
      if ((l.a === ia && (ib === -1 || l.b === ib)) || (l.b === ia && (ib === -1 || l.a === ib))) {
        view.selectedNode = -1;
        view.infoLine = l.id;
        break;
      }
    }
  }
  return sim;
}

/**
 * One frame of the running demo (main.gd _process at a speed factor). The
 * evening pick is taken automatically (first upgrade) and new areas are
 * connected like in the scenario loop, so the demo keeps running for
 * measuring. Events become pulses on the map; the toasts belong to the HUD.
 */
/** endless=1 (measuring only): no blackout and no CO₂ limit, so the demo grid
 * keeps growing for a whole week, as in the golden-master "endless" games. */
export function keepAlive(sim: Sim): void {
  for (const n of sim.nodes.values()) n.pressure = 0.0;
  sim.co2Used = 0.0;
}

export function advanceDemo(sim: Sim, view: MapView, delta: number, speed: number, endless = false): void {
  if (speed > 0) {
    if (sim.state === "upgrade") sim.chooseUpgrade(0);
    if (sim.state === "running") {
      const before = sim.nodes.size;
      sim.advance(simHoursForFrame(delta, speed));
      if (endless) keepAlive(sim);
      if (sim.nodes.size !== before) demoAutoconnect(sim);
    }
  }
  for (const e of sim.events) if (e.pos !== null) view.addPulse(e.pos);
  sim.events.length = 0;
}
