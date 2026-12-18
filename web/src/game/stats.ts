// The data of scripts/ui/stats_panel.gd (the statistics window, key S):
// busiest lines, curtailed parks, the week so far. Pure functions of the sim;
// the HTML interface draws the rows. Hovering a row lights it up on the map
// (MapView.focusNode / focusLine), a click selects it (Game.selectFromStats).
import * as Config from "../sim/config";
import { Kind as K } from "../sim/config";
import { formatFixed, roundi, sortCustom } from "../sim/gdmath";
import type { PowerLine } from "../sim/power_line";
import type { PowerNode } from "../sim/power_node";
import { type DaySums, daySums, type Sim } from "../sim/sim";
import * as Rules from "../sim/rules";
import { achievementsInPlay, badgeFamilies } from "./achievements";
import { L, placeName as shownPlace } from "../i18n";

/** English names of the node kinds. Config.KIND_NAMES stays German: it is also
 * the stored name of every park the player builds (a data key). */
const KIND_EN: Readonly<Record<number, string>> = {
  [K.INDUSTRY]: "Industry",
  [K.HOUSING]: "Residential area",
  [K.COAL]: "Coal plant",
  [K.WIND]: "Wind farm",
  [K.SOLAR]: "Solar farm",
  [K.BATTERY]: "Storage",
  [K.HUB]: "Substation",
  [K.IMPORT]: "Import",
  [K.NUCLEAR]: "Nuclear plant",
  [K.GAS]: "Gas plant",
  [K.ELECTROLYSER]: "Electrolyser",
};

/** The name of a node kind as a person reads it. */
export function kindName(kind: number): string {
  const de = Config.KIND_NAMES[kind] ?? "";
  return L(de, KIND_EN[kind] ?? de);
}

/** A node's stored name as a person reads it: a generic park name becomes
 * its kind's name, everything else goes through placeName (cities stay). */
export function shownNodeName(n: PowerNode): string {
  return n.name === (Config.KIND_NAMES[n.kind] ?? "") ? kindName(n.kind) : shownPlace(n.name);
}

export const TABS: readonly string[] = [L("Trassen", "Lines"), L("Abgeregelt", "Curtailed"), L("Woche", "Week")];
/** Play-test: the window was too big. The top five are enough to find the bottleneck. */
export const ROWS = 5;
/** The rows are rebuilt this often (real seconds), not every frame. */
export const REFRESH_SECONDS = 0.5;
/** Shown when a tab has no rows. */
export const EMPTY_TEXT: readonly string[] = [
  L("Noch keine Trasse in Betrieb.", "No line in use yet."),
  L("Gerade wird kein Ökostrom abgeregelt.", "No green power is curtailed right now."),
  "",
];
export const BUTTON_TIP = L("Statistik (Taste S): volle Trassen, abgeregelte Parks, die Woche bisher", "Stats (key S): full lines, curtailed parks, the week so far");
export const ROW_TIP = L("Zeigt es auf der Karte. Klick: Details im Info-Fenster.", "Shows it on the map. Click: details in the info window.");
export const ACHIEVEMENTS_ROW_TIP = L("Klick: alle Erfolge mit Belohnung", "Click: all achievements with rewards");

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
  if (n.name !== "" && n.name !== (Config.KIND_NAMES[n.kind] ?? "")) return shownPlace(n.name);
  // A park in a named zone: "Windpark Nordsee offshore", "Solarpark Oberrhein".
  const zone = sim.zoneSlots(n.kind, n.pos).name;
  if (zone !== "") return `${kindName(n.kind)} ${shownPlace(zone)}`;
  let best: PowerNode | null = null;
  for (const m of sim.nodes.values()) {
    if (m.isConsumer() && (best === null || m.pos.distanceTo(n.pos) < best.pos.distanceTo(n.pos))) best = m;
  }
  return best === null ? kindName(n.kind) : L(`${kindName(n.kind)} bei ${best.name}`, `${kindName(n.kind)} near ${shownPlace(best.name)}`);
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
      sub: L(
        `${formatFixed(Math.abs(l.flow), 1)} von ${formatFixed(l.capacity, 1)} GW${full ? " · voll" : ""}`,
        `${formatFixed(Math.abs(l.flow), 1)} of ${formatFixed(l.capacity, 1)} GW${full ? " · full" : ""}`,
      ),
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
    value: `-${formatFixed(n.curtailed, 1)} GW (${roundi((100.0 * n.curtailed) / Math.max(n.available, 0.001))} %)`,
    sub: L(`liefert ${formatFixed(n.produced, 1)} von ${formatFixed(n.available, 1)} GW`, `delivers ${formatFixed(n.produced, 1)} of ${formatFixed(n.available, 1)} GW`),
    alert: true,
  }));
}

// Week row titles the power box looks up again (barStats): one constant each,
// so the lookup finds them in either language.
const T_GREEN = L("Ökostrom bisher", "Green power so far");
const T_CO2 = L("CO₂-Budget verbraucht", "CO₂ budget used");
const T_CURTAILED = L("Abgeregelt", "Curtailed");
const T_EXPORTED = L("Exportiert", "Exported");
const T_UNSERVED = L("Nicht geliefert", "Unserved");
const T_SUPPLIED = L("Gebiete versorgt", "Areas supplied");

/** Curtailed power as a share of all wind and sun could have given (Sven,
 * 2026-12-17: "not only the amount, also the percent"); null before any. */
export function curtailedPct(sim: Sim): number | null {
  return sim.totalGreenMade > 0.5 ? roundi((100.0 * sim.totalCurtailed) / sim.totalGreenMade) : null;
}

/** The days of the week for the end screen: the finished ones and, after a
 * loss, the day it broke off (its hours so far). */
export function weekDays(sim: Sim): DaySums[] {
  const out = [...sim.weekLog];
  const now = daySums(out.length > 0 ? out[out.length - 1].day + 1 : sim.day(), sim.dayLog);
  if (now.demand > 0.05 && sim.state !== "won") out.push(now);
  return out;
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
  const goals = badgeFamilies(sim).map((f) => `${f.title}: ${f.reached > 0 ? Config.TIER_NAMES[f.reached] : L("noch offen", "still open")}`);
  return [
    { title: T_GREEN, value: `${roundi(sim.greenShare() * 100.0)} %` },
    { title: L("Kohlestrom bisher", "Coal power so far"), value: `${roundi((100.0 * sim.totalCoal) / delivered)} %` },
    ...(sim.totalGas > 0.05 ? [{ title: L("Gasstrom bisher", "Gas power so far"), value: `${roundi((100.0 * sim.totalGas) / delivered)} %` }] : []),
    { title: T_CO2, value: `${roundi(sim.co2Share() * 100.0)} %`, alert: sim.co2Share() > 0.75 },
    { title: T_CURTAILED, value: curtailedPct(sim) === null ? `${roundi(sim.totalCurtailed)} GWh` : `${roundi(sim.totalCurtailed)} GWh (${curtailedPct(sim)} %)` },
    { title: T_EXPORTED, value: `${roundi(sim.totalExport)} GWh` },
    {
      title: L("Alte Kohle abgeschaltet", "Old coal shut down"),
      value: L(`${sim.coalShutdowns} von ${sim.coalShutdowns + sim.oldCoalLeft()}`, `${sim.coalShutdowns} of ${sim.coalShutdowns + sim.oldCoalLeft()}`),
    },
    { title: T_UNSERVED, value: `${roundi(sim.totalUnserved)} GWh`, alert: sim.nowUnserved > 0.05 },
    { title: T_SUPPLIED, value: L(`${served} von ${consumers}`, `${served} of ${consumers}`), alert: served < consumers },
    {
      title: L("Gebaut", "Built"),
      value: "",
      sub: L(
        `Wind ${counts.get(K.WIND) ?? 0} · Sonne ${counts.get(K.SOLAR) ?? 0} · Speicher ${counts.get(K.BATTERY) ?? 0} · Trassen ${sim.lines.size}`,
        `Wind ${counts.get(K.WIND) ?? 0} · Sun ${counts.get(K.SOLAR) ?? 0} · Storage ${counts.get(K.BATTERY) ?? 0} · Lines ${sim.lines.size}`,
      ),
    },
    {
      title: L("Erfolge", "Achievements"),
      value: L(`${sim.achieved.length} von ${achievementsInPlay(sim).length}`, `${sim.achieved.length} of ${achievementsInPlay(sim).length}`),
      sub: goals.join("\n"),
      action: "achievements",
    },
  ];
}

/** Play-test 4: "auf dem Laptop ... eine Zeile mit den Statistiken". The power
 * box shows these week numbers in one row: the same rows as the week tab (one
 * source, so box and window never disagree), with short titles to fit. */
const BAR_STATS: readonly [string, string][] = [
  [T_GREEN, L("Ökostrom", "Green power")],
  [T_CO2, L("CO₂-Budget", "CO₂ budget")],
  [T_EXPORTED, L("Export", "Export")],
  [T_CURTAILED, L("Abgeregelt", "Curtailed")],
  [T_UNSERVED, L("Nicht geliefert", "Unserved")],
  [T_SUPPLIED, L("Versorgt", "Supplied")],
];

export function barStats(sim: Sim): StatsRow[] {
  const rows = weekRows(sim);
  // "2 von 2" -> "2/2": the same number, shorter, so the row fits on a laptop.
  const out = BAR_STATS.map(([title, short]) => {
    const r = rows.find((x) => x.title === title)!;
    return { ...r, title: short, value: r.value.replace(L(" von ", " of "), "/") };
  });
  const st = storageRow(sim);
  if (st !== null) out.unshift(st);
  return out;
}

/** Play-test 4: "how full are my storages, are they charging, how long do
 * they last?" All Speicher together: fill, charging (▲) or feeding in (▼)
 * GW, and while feeding in the hours until empty at that rate. Null without
 * a Speicher. */
export function storageRow(sim: Sim): StatsRow | null {
  let stored = 0.0;
  let cap = 0.0;
  let flow = 0.0;
  let any = false;
  for (const n of sim.nodes.values()) {
    if (n.kind !== K.BATTERY) continue;
    any = true;
    stored += n.stored;
    cap += Rules.batteryCapacity(n);
    flow += n.batteryFlow;
  }
  if (!any || cap <= 0.0) return null;
  const pct = roundi((stored / cap) * 100);
  const gw = formatFixed(Math.abs(flow), 1);
  let value = `${pct} %`;
  let sub = L(`${formatFixed(stored, 0)} von ${formatFixed(cap, 0)} GWh gespeichert`, `${formatFixed(stored, 0)} of ${formatFixed(cap, 0)} GWh stored`);
  if (flow > 0.05) {
    value += ` ▲${gw} GW`;
    sub += L(`\nLädt gerade mit ${gw} GW`, `\nCharging at ${gw} GW`);
  } else if (flow < -0.05) {
    const hours = stored / -flow;
    const h = hours >= 1.0 ? `${roundi(hours)} h` : `${roundi(hours * 60)} min`;
    value += ` ▼${gw} GW · ${h}`;
    sub += L(`\nSpeist gerade ${gw} GW ein: reicht so noch ${h}`, `\nFeeding in ${gw} GW: lasts ${h} at this rate`);
  }
  return { title: L("Speicher", "Storage"), value, sub, alert: flow < -0.05 && stored / -flow < 2.0 };
}

/** The rows of a tab as the window shows them (the top five, the week in full). */
export function tabRows(sim: Sim, tab: number): StatsRow[] {
  const rows = tab === 0 ? busiestLines(sim) : tab === 1 ? curtailedParks(sim) : weekRows(sim);
  return tab !== 2 ? rows.slice(0, ROWS) : rows;
}
