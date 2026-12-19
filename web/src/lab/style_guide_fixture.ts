import { Kind as K, LineSize, Mode } from "../sim/config";
import * as Geo from "../sim/geo";
import type { Incident, IncidentKind } from "../sim/incidents";
import type { PowerNode } from "../sim/power_node";
import { Sim } from "../sim/sim";
import { L } from "../i18n";

export type GuideIncident = "none" | IncidentKind;

/** A self-contained, paused specimen, not a playable or saved game. */
export function makeStyleGuideFixture(): { sim: Sim; targets: Record<IncidentKind, number> } {
  const sim = new Sim();
  sim.start(Mode.TOKENS, 5, "de");
  sim.nodes.clear();
  sim.lines.clear();
  sim.spawnPool = [
    { name: L("Neues Wohngebiet", "New residential area"), kind: K.HOUSING, lon: 11.1, lat: 53.8, demand: 2, tier: 1 },
  ];
  sim.incidents = [];

  const node = (kind: number, name: string, lon: number, lat: number): PowerNode => {
    const n = sim._newNode(kind, Geo.project(lon, lat), name);
    if (n.isConsumer()) {
      n.baseDemand = 2.4;
      n.demand = 2.4;
      n.delivered = 2.4;
    }
    return n;
  };
  const wind = node(K.WIND, "Wind", 7.1, 54.45);
  const solar = node(K.SOLAR, "Solar", 12.35, 49.0);
  const battery = node(K.BATTERY, L("Speicher · 50%", "Battery · 50%"), 9.0, 51.3);
  battery.stored = 20;
  battery.capacity = 40;
  const hub = node(K.HUB, L("Umspannwerk", "Substation"), 9.35, 52.3);
  const industry = node(K.INDUSTRY, L("Industrie", "Industry"), 7.35, 51.35);
  const housing = node(K.HOUSING, L("Wohngebiet", "Homes"), 13.2, 52.45);
  const rooftop = node(K.HOUSING, L("Dach-Solar", "Rooftop solar"), 10.1, 50.55);
  rooftop.rooftopPv = 1;
  const blackout = node(K.HOUSING, L("Ohne Strom", "Without power"), 12.1, 51.5);
  blackout.delivered = 0;
  const coal = node(K.COAL, L("Kohle", "Coal"), 6.7, 50.65);
  const gas = node(K.GAS, "Gas", 13.2, 50.5);
  const nuclear = node(K.NUCLEAR, L("Atomkraft", "Nuclear"), 11.6, 48.0);
  const hydrogen = node(K.ELECTROLYSER, L("Wasserstoff · 50%", "Hydrogen · 50%"), 9.4, 48.4);
  const border = node(K.IMPORT, "Import Benelux", 6.1, 52.8);
  sim.h2Stored = 30;

  const connect = (a: PowerNode, b: PowerNode, size: number, source: number): number => {
    const path = [a.pos, b.pos];
    const line = sim._createLine(a.id, b.id, size, { path, length: a.pos.distanceTo(b.pos) });
    line.flow = line.capacity * 0.35;
    line.flowBySource[source] = line.flow;
    return line.id;
  };
  connect(wind, hub, LineSize.SMALL, 0);
  const storm = connect(hub, housing, LineSize.MEDIUM, 0);
  connect(hub, industry, LineSize.BIG, 2);
  connect(battery, rooftop, LineSize.SMALL, 1);
  connect(solar, gas, LineSize.MEDIUM, 0);
  connect(coal, industry, LineSize.SMALL, 2);
  connect(nuclear, hydrogen, LineSize.BIG, 2);
  connect(border, industry, LineSize.SMALL, 0);
  sim.revision += 1;
  return { sim, targets: { storm, outage: coal.id, spike: housing.id } };
}

export function setGuideIncident(sim: Sim, targets: Record<IncidentKind, number>, kind: GuideIncident): void {
  const incident: Incident | null = kind === "none" ? null : {
    kind, phase: "on", target: targets[kind], announceAt: 0,
    startAt: sim.hourTotal, endAt: sim.hourTotal + 3, factor: kind === "spike" ? 1.4 : 1, roll: 0,
  };
  sim.incidents = incident ? [incident] : [];
  sim.revision += 1;
}
