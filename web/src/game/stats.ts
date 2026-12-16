// The data of scripts/ui/stats_panel.gd (the statistics window, key S):
// busiest lines, curtailed parks, the week so far. Pure functions of the sim;
// the HTML interface draws the rows. Hovering a row lights it up on the map
// (MapView.focusNode / focusLine), a click selects it (Game.selectFromStats).
import * as Config from "../sim/config";
import { Kind as K } from "../sim/config";
import { formatFixed, roundi, sortCustom } from "../sim/gdmath";
import type { PowerLine } from "../sim/power_line";
import type { PowerNode } from "../sim/power_node";
import type { Sim } from "../sim/sim";
import { badgeFamilies } from "./achievements";

export const TABS: readonly string[] = ["Trassen", "Abgeregelt", "Woche"];
/** Play-test: the window was too big. The top five are enough to find the bottleneck. */
export const ROWS = 5;
/** The rows are rebuilt this often (real seconds), not every frame. */
export const REFRESH_SECONDS = 0.5;
/** Shown when a tab has no rows. */
export const EMPTY_TEXT: readonly string[] = ["Noch keine Trasse in Betrieb.", "Gerade wird kein Ökostrom abgeregelt.", ""];
export const BUTTON_TIP = "Statistik (Taste S): volle Trassen, abgeregelte Parks, die Woche bisher";
export const ROW_TIP = "Zeigt es auf der Karte. Klick: Details im Info-Fenster.";
export const ACHIEVEMENTS_ROW_TIP = "Klick: alle Erfolge mit Belohnung";

export interface StatsRow {
  title: string;
  value: string;
  sub?: string;
  /** Value in red. */
  alert?: boolean;
  node?: number;
  line?: number;
  /** "achievements": a click opens the achievements overlay. */
  action?: string;
}

/** "Rhein-Ruhr" for named places, "Windpark bei Hamburg" for parks and the like. */
export function placeName(sim: Sim, n: PowerNode): string {
  if (n.name !== "" && n.name !== (Config.KIND_NAMES[n.kind] ?? "")) return n.name;
  // A park in a named zone: "Windpark Nordsee offshore", "Solarpark Oberrhein".
  const zone = sim.zoneSlots(n.kind, n.pos).name;
  if (zone !== "") return `${Config.KIND_NAMES[n.kind]} ${zone}`;
  let best: PowerNode | null = null;
  for (const m of sim.nodes.values()) {
    if (m.isConsumer() && (best === null || m.pos.distanceTo(n.pos) < best.pos.distanceTo(n.pos))) best = m;
  }
  return best === null ? Config.KIND_NAMES[n.kind] : `${Config.KIND_NAMES[n.kind]} bei ${best.name}`;
}

export function lineName(sim: Sim, line: PowerLine): string {
  return `${placeName(sim, sim.nodes.get(line.a)!)} – ${placeName(sim, sim.nodes.get(line.b)!)}`;
}

/** Lines by load, fullest first (only those that carry something). */
export function busiestLines(sim: Sim): StatsRow[] {
  const lines = [...sim.lines.values()].filter((l) => l.capacity > 0.0 && Math.abs(l.flow) > 0.05);
  sortCustom(lines, (a, b) => a.loadRatio() > b.loadRatio());
  return lines.map((l) => {
    const full = l.loadRatio() >= 0.97;
    return {
      line: l.id,
      title: lineName(sim, l),
      value: `${roundi(l.loadRatio() * 100.0)} %`,
      sub: `${formatFixed(Math.abs(l.flow), 1)} von ${formatFixed(l.capacity, 1)} GW${full ? " · voll" : ""}`,
      alert: full,
    };
  });
}

/** Wind and solar parks that lose power right now, most first. */
export function curtailedParks(sim: Sim): StatsRow[] {
  const parks = [...sim.nodes.values()].filter((n) => (n.kind === K.WIND || n.kind === K.SOLAR) && n.curtailed > 0.05);
  sortCustom(parks, (a, b) => a.curtailed > b.curtailed);
  return parks.map((n) => ({
    node: n.id,
    title: placeName(sim, n),
    value: `-${formatFixed(n.curtailed, 1)} GW`,
    sub: `liefert ${formatFixed(n.produced, 1)} von ${formatFixed(n.available, 1)} GW`,
    alert: true,
  }));
}

/** The week so far, in words. */
export function weekRows(sim: Sim): StatsRow[] {
  let served = 0;
  let consumers = 0;
  const counts = new Map<number, number>();
  for (const n of sim.nodes.values()) {
    counts.set(n.kind, (counts.get(n.kind) ?? 0) + 1);
    if (n.isConsumer()) {
      consumers += 1;
      if (n.servedRatio() >= Config.SERVED_RATIO) served += 1;
    }
  }
  const delivered = Math.max(sim.totalDelivered, 0.001);
  // Play-test: the achievements were not found. Each one gets a short line
  // here, and a click opens the full list (also in Menü, Erfolge).
  // stats_panel.gd:284 tests `sim.achievement(a.id)`, the static lookup that
  // is never empty, so Godot shows "geschafft" for every one; here it is
  // whether this game reached it.
  // Play-test 3: one line per badge family, its best tier so far.
  const goals = badgeFamilies(sim).map((f) => `${f.title}: ${f.reached > 0 ? Config.TIER_NAMES[f.reached] : "noch offen"}`);
  return [
    { title: "Ökostrom bisher", value: `${roundi(sim.greenShare() * 100.0)} %` },
    { title: "Kohlestrom bisher", value: `${roundi((100.0 * sim.totalCoal) / delivered)} %` },
    ...(sim.totalGas > 0.05 ? [{ title: "Gasstrom bisher", value: `${roundi((100.0 * sim.totalGas) / delivered)} %` }] : []),
    { title: "CO₂-Budget verbraucht", value: `${roundi(sim.co2Share() * 100.0)} %`, alert: sim.co2Share() > 0.75 },
    { title: "Abgeregelt", value: `${roundi(sim.totalCurtailed)} GWh` },
    { title: "Exportiert", value: `${roundi(sim.totalExport)} GWh` },
    { title: "Alte Kohle abgeschaltet", value: `${sim.coalShutdowns} von ${sim.coalShutdowns + sim.oldCoalLeft()}` },
    { title: "Nicht geliefert", value: `${roundi(sim.totalUnserved)} GWh`, alert: sim.nowUnserved > 0.05 },
    { title: "Gebiete versorgt", value: `${served} von ${consumers}`, alert: served < consumers },
    {
      title: "Gebaut",
      value: "",
      sub: `Wind ${counts.get(K.WIND) ?? 0} · Sonne ${counts.get(K.SOLAR) ?? 0} · Speicher ${counts.get(K.BATTERY) ?? 0} · Trassen ${sim.lines.size}`,
    },
    { title: "Erfolge", value: `${sim.achieved.length} von ${Config.ACHIEVEMENTS.length}`, sub: goals.join("\n"), action: "achievements" },
  ];
}

/** Play-test 4: "auf dem Laptop ... eine Zeile mit den Statistiken". The power
 * box shows these week numbers in one row: the same rows as the week tab (one
 * source, so box and window never disagree), with short titles to fit. */
const BAR_STATS: readonly [string, string][] = [
  ["Ökostrom bisher", "Ökostrom"],
  ["CO₂-Budget verbraucht", "CO₂-Budget"],
  ["Exportiert", "Export"],
  ["Abgeregelt", "Abgeregelt"],
  ["Nicht geliefert", "Nicht geliefert"],
  ["Gebiete versorgt", "Versorgt"],
];

export function barStats(sim: Sim): StatsRow[] {
  const rows = weekRows(sim);
  // "2 von 2" -> "2/2": the same number, shorter, so the row fits on a laptop.
  return BAR_STATS.map(([title, short]) => {
    const r = rows.find((x) => x.title === title)!;
    return { ...r, title: short, value: r.value.replace(" von ", "/") };
  });
}

/** The rows of a tab as the window shows them (the top five, the week in full). */
export function tabRows(sim: Sim, tab: number): StatsRow[] {
  const rows = tab === 0 ? busiestLines(sim) : tab === 1 ? curtailedParks(sim) : weekRows(sim);
  return tab !== 2 ? rows.slice(0, ROWS) : rows;
}
