// Golden master: replays the scenarios of tools/golden/trace.gd with the
// TypeScript sim and compares every game hour with the trace the Godot sim
// wrote (web/test/golden/*.json). Proves the port did not change the balance.
// Regenerate the traces: godot --headless --path .. --script res://tools/golden/trace.gd
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Sim } from "../src/sim/sim";

const STEP = 0.25;
// Loaded through Vite, so the test needs no Node file APIs.
const TRACES = import.meta.glob("./golden/*.json", { eager: true, import: "default" }) as Record<string, Trace>;

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
interface Trace {
  scenario: Scenario;
  hours: Json;
  events: Json;
  results: Json;
  end: Json;
}
interface Scenario {
  name: string;
  mode: number;
  seed: number;
  days: number;
  endless: boolean;
  demo: boolean;
  actions: Json[][];
}

function sortedInventory(inv: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of Object.keys(inv).sort()) out[k] = inv[k];
  return out;
}

function snapshot(sim: Sim): Json {
  const nodes: Json[] = [];
  for (const n of sim.nodes.values())
    nodes.push([n.id, n.kind, n.name, n.pos.x, n.pos.y, n.demand, n.delivered, n.produced, n.curtailed, n.pressure, n.stored, n.available, n.rooftopPv]);
  const lines: Json[] = [];
  for (const l of sim.lines.values()) lines.push([l.id, l.a, l.b, l.size, l.capacity, l.flow, l.auto, l.lengthPx]);
  return {
    hour_total: sim.hourTotal, day: sim.day(), state: sim.state,
    inventory: sortedInventory(sim.inventory as Record<string, number>), co2_used: sim.co2Used, wind: sim.wind(), sun: sim.sun(),
    totals: [sim.totalDelivered, sim.totalGreen, sim.totalCoal, sim.totalUnserved, sim.totalCurtailed],
    now: [sim.nowGreen, sim.nowStorage, sim.nowImport, sim.nowCoal, sim.nowDemand, sim.nowUnserved, sim.nowCurtailed, sim.nowCoalReserve],
    eco: [sim.ecoTier, sim.ecoShare, sim.ecoCo2], achieved: [...sim.achieved],
    next_spawn_at: sim.nextSpawnAt, upcoming: sim.upcoming()?.name ?? "",
    upgrade_choices: sim.upgradeChoices.map((u) => u.id),
    supply_choices: sim.supplyChoices.map((u) => u.id),
    end_reason: sim.endReason, nodes, lines,
  };
}

/** Node id by label (built in this scenario) or by place name. */
function idOf(sim: Sim, labels: Map<string, number>, key: string): number {
  if (labels.has(key)) return labels.get(key)!;
  for (const n of sim.nodes.values()) if (n.name === key) return n.id;
  return -1;
}

function lineBetween(sim: Sim, a: number, b: number): number {
  for (const l of sim.lines.values()) if ((l.a === a && l.b === b) || (l.a === b && l.b === a)) return l.id;
  return -1;
}

const RESULT_KEYS: [string, string][] = [
  ["ok", "ok"], ["reason", "reason"], ["uses_token", "usesToken"],
  ["node_id", "nodeId"], ["line_id", "lineId"], ["km", "km"], ["capacity", "capacity"],
];

function result(op: string, sim: Sim, r: object): Json {
  const out: Record<string, Json> = { op, hour: sim.hourTotal };
  const rec = r as Record<string, Json>;
  for (const [gd, ts] of RESULT_KEYS) if (rec[ts] !== undefined) out[gd] = rec[ts];
  return out;
}

function act(sim: Sim, a: Json[], labels: Map<string, number>): Json {
  const s = (i: number) => a[i] as string;
  const n = (i: number) => a[i] as number;
  switch (a[0]) {
    case "give": {
      const inv = sim.inventory as Record<string, number>;
      for (const [k, v] of Object.entries(a[2] as Record<string, number>)) inv[k] = (inv[k] ?? 0) + v;
      return { op: "give", hour: sim.hourTotal };
    }
    case "place": {
      const r = sim.place(n(3), Geo.project(n(4), n(5)));
      if (r.ok) labels.set(s(2), r.nodeId!);
      return result("place " + s(2), sim, r);
    }
    case "line":
      return result("line", sim, sim.buildLine(idOf(sim, labels, s(2)), idOf(sim, labels, s(3)), n(4)));
    case "upgrade":
      return result("upgrade", sim, sim.upgradeLine(lineBetween(sim, idOf(sim, labels, s(2)), idOf(sim, labels, s(3)))));
    case "undo":
      return result("undo", sim, sim.undo());
    case "pv":
      return result("pv", sim, sim.applyBuergerPv(idOf(sim, labels, s(2))));
    case "unpv":
      return result("unpv", sim, sim.removeBuergerPv(idOf(sim, labels, s(2))));
    case "remove_line":
      sim.removeLine(lineBetween(sim, idOf(sim, labels, s(2)), idOf(sim, labels, s(3))));
      return { op: "remove_line", hour: sim.hourTotal, lines: sim.lines.size };
    case "remove_node":
      sim.removeNode(idOf(sim, labels, s(2)));
      return { op: "remove_node", hour: sim.hourTotal, nodes: sim.nodes.size };
    case "shutdown":
      return { op: "shutdown", hour: sim.hourTotal, ok: sim.shutdownCoal(idOf(sim, labels, s(2))) };
    case "connect_all": {
      const inv = sim.inventory as Record<string, number>;
      inv["line_big"] = (inv["line_big"] ?? 0) + 20;
      demoAutoconnect(sim);
      return { op: "connect_all", hour: sim.hourTotal, lines: sim.lines.size };
    }
  }
  return { op: "unknown " + String(a[0]) };
}

// --- The demo player, as in main.gd (_demo_build, _demo_autoconnect) ---------

function demoBuild(sim: Sim): void {
  const K = Config.Kind;
  const inv = sim.inventory as Record<string, number>;
  inv.line_big += 2;
  inv.wind += 1;
  inv.battery += 1;
  const w1 = sim.place(K.WIND, Geo.project(7.2, 54.3));
  const w2 = sim.place(K.WIND, Geo.project(8.3, 53.55));
  const hub = sim.place(K.HUB, Geo.project(8.0, 52.4));
  const sol = sim.place(K.SOLAR, Geo.project(7.4, 50.55));
  const bat = sim.place(K.BATTERY, Geo.project(7.65, 51.25));
  let ruhr = -1;
  for (const n of sim.nodes.values()) if (n.name === "Rhein-Ruhr") ruhr = n.id;
  if (w1.ok && hub.ok) sim.buildLine(w1.nodeId!, hub.nodeId!, Config.LineSize.BIG);
  if (w2.ok && hub.ok) sim.buildLine(w2.nodeId!, hub.nodeId!, Config.LineSize.SMALL);
  if (hub.ok) sim.buildLine(hub.nodeId!, ruhr, Config.LineSize.BIG);
  if (sol.ok) sim.buildLine(sol.nodeId!, ruhr, Config.LineSize.SMALL);
  if (bat.ok) sim.buildLine(bat.nodeId!, ruhr, Config.LineSize.SMALL);
}

function demoAutoconnect(sim: Sim): void {
  for (const n of sim.nodes.values()) {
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
      if (d < bestD && sim.linePreview(n.id, m.id, Config.LineSize.SMALL).reason === "") {
        bestD = d;
        best = m.id;
      }
    }
    if (best !== -1) {
      let size: number = Config.LineSize.SMALL;
      if (sim.linePreview(n.id, best, size).capacity < n.baseDemand * sim.growth() * 1.4) size = Config.LineSize.BIG;
      const inv = sim.inventory as Record<string, number>;
      inv[Sim.lineKey(size)] += 1;
      sim.buildLine(n.id, best, size);
    }
  }
}

function run(sc: Scenario) {
  const sim = new Sim();
  // The traces come from the Godot sim: only its three achievements exist there.
  sim.classicRules = true;
  sim.start(sc.mode, sc.seed);
  const labels = new Map<string, number>();
  const results: Json[] = [];
  const hours: Json[] = [];
  const events: Json[] = [];
  if (sc.demo) demoBuild(sim);
  const actions = sc.actions.map((a) => [...a]);
  let lastHour = -1;
  const endHour = Config.START_HOUR + 24.0 * sc.days;
  while (sim.hourTotal < endHour && sim.state !== "won" && sim.state !== "lost") {
    while (actions.length > 0 && sim.hourTotal >= (actions[0][1] as number)) results.push(act(sim, actions.shift()!, labels));
    if (sim.state === "upgrade") {
      sim.chooseUpgrade(0, 0);
      results.push({ op: "choose", hour: sim.hourTotal, inventory: sortedInventory(sim.inventory as Record<string, number>) });
    }
    sim.advance(STEP);
    if (sc.endless) {
      for (const n of sim.nodes.values()) n.pressure = 0.0;
      sim.co2Used = 0.0;
    }
    if (sc.demo) demoAutoconnect(sim);
    for (const e of sim.events) events.push({ hour: sim.hourTotal, text: e.text });
    sim.events.length = 0;
    const h = Math.floor(sim.hourTotal);
    if (h !== lastHour) {
      lastHour = h;
      hours.push(snapshot(sim));
    }
  }
  return { hours, events, results, end: snapshot(sim) };
}

/** First difference between the Godot value and the TS value, or "". Numbers
 * agree within 1e-6 relative (float formatting in the JSON round trip). */
export function firstDiff(want: Json, got: Json, path: string): string {
  if (typeof want === "number" && typeof got === "number") {
    const tol = 1e-6 * Math.max(1, Math.abs(want));
    return Math.abs(want - got) <= tol ? "" : `${path}: Godot ${want}, TS ${got}`;
  }
  if (Array.isArray(want) && Array.isArray(got)) {
    for (let i = 0; i < Math.min(want.length, got.length); i++) {
      const d = firstDiff(want[i], got[i], `${path}[${i}]`);
      if (d) return d;
    }
    return want.length === got.length ? "" : `${path}: Godot length ${want.length}, TS length ${got.length}`;
  }
  if (want && got && typeof want === "object" && typeof got === "object" && !Array.isArray(want) && !Array.isArray(got)) {
    const keys = new Set([...Object.keys(want), ...Object.keys(got)]);
    for (const k of keys) {
      if (!(k in want) || !(k in got)) return `${path}.${k}: only in ${k in want ? "Godot" : "TS"}`;
      const d = firstDiff(want[k], got[k], `${path}.${k}`);
      if (d) return d;
    }
    return "";
  }
  return want === got ? "" : `${path}: Godot ${JSON.stringify(want)}, TS ${JSON.stringify(got)}`;
}

/** Money mode (B) is gone from the TS sim. The Godot traces still carry its
 * fields; in token mode they are always 0, so they are dropped before comparing. */
const GODOT_ONLY = new Set(["money", "cost", "refund"]);

function withoutGodotOnly(j: Json): Json {
  if (Array.isArray(j)) return j.map(withoutGodotOnly);
  if (j !== null && typeof j === "object") {
    const out: { [k: string]: Json } = {};
    for (const [k, v] of Object.entries(j)) {
      if (GODOT_ONLY.has(k)) {
        // Proof that dropping it loses nothing: token mode never pays money.
        if (v !== 0) throw new Error(`Godot trace has ${k} = ${JSON.stringify(v)} in token mode`);
        continue;
      }
      out[k] = withoutGodotOnly(v);
    }
    return out;
  }
  return j;
}

describe("golden master: the TS sim plays exactly like the Godot sim", () => {
  for (const file of Object.keys(TRACES).sort()) {
    it(file, () => {
      const raw = TRACES[file];
      const trace = { ...raw, hours: withoutGodotOnly(raw.hours), results: withoutGodotOnly(raw.results), end: withoutGodotOnly(raw.end) };
      const got = run(trace.scenario);
      // Results and events first: a wrong refusal explains every later hour.
      expect(firstDiff(trace.results, got.results as Json, "results")).toBe("");
      expect(firstDiff(trace.events, got.events as Json, "events")).toBe("");
      expect(firstDiff(trace.hours, got.hours as Json, "hours")).toBe("");
      expect(firstDiff(trace.end, got.end, "end")).toBe("");
    });
  }
});
