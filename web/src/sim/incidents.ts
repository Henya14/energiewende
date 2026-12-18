// Roadmap r1: Zwischenfälle am Tag. Most game hours need no decision; from
// day 2 one or two incidents per day ask for one:
// - Sturm: a busy line is cut for 2-4 hours (capacity 0),
// - Kraftwerksausfall: a coal or gas plant is off for 3-5 hours,
// - Bedarfsspitze: a city needs 30-50 % more power for 2 hours.
// Each is announced 1-2 game hours ahead (toast with the place, a marker on
// the map), then a toast when it starts and when it ends.
//
// Determinism: the day's plan comes from its own Rng, seeded from the game's
// seed and the day. The sim's main rng is never touched, so spawns, upgrade
// offers and the golden traces stay as they were. The target is picked when
// the incident is announced (the grid of that moment), from the busiest few
// candidates with a roll drawn at planning time.
//
// State: plain records in Sim.incidents plus Sim.incidentDay; both are saved
// (save.ts restores Sim fields generically), so a game loaded in the middle
// of an incident goes on with it. The Godot rules (classicRules) have none.
import * as Config from "./config";
import { Kind as K } from "./config";
import { ceili, fmod, roundi } from "./gdmath";
import type { PowerLine } from "./power_line";
import type { PowerNode } from "./power_node";
import { Rng } from "./random";
import type { Sim } from "./sim";
import { Vec2 } from "./vec2";
import { L, placeName } from "../i18n";

export type IncidentKind = "storm" | "outage" | "spike";
/** plan: known only to the sim; soon: announced; on: happening; done: over. */
export type IncidentPhase = "plan" | "soon" | "on" | "done";

export interface Incident {
  kind: IncidentKind;
  phase: IncidentPhase;
  /** Game hours (Sim.hourTotal) of the warning, the start and the end. */
  announceAt: number;
  startAt: number;
  endAt: number;
  /** Storm: line id; outage and spike: node id. -1 until announced. */
  target: number;
  /** Spike: demand multiplier (1.3 .. 1.5); 1 for the other kinds. */
  factor: number;
  /** 0..999, drawn at planning time: picks among the candidates and the
   * spike's reason (football match or hot day). */
  roll: number;
}

/** The seed of one day's plan: the game seed mixed with the day. */
export function daySeed(seed: number, day: number): number {
  return ((seed | 0) ^ Math.imul(day + 1, 0x9e3779b1)) >>> 0;
}

/** The incidents of `day` (times only; targets come at the warning). Empty
 * before Config.INCIDENT_FROM_DAY and after the last day. */
export function planDay(seed: number, day: number): Incident[] {
  if (day < Config.INCIDENT_FROM_DAY || day > Config.DAYS_TO_WIN) return [];
  const rng = new Rng(daySeed(seed, day));
  const count = day === Config.INCIDENT_FROM_DAY ? 1 : rng.randiRange(1, Config.INCIDENT_MAX_PER_DAY);
  const kinds: IncidentKind[] = ["storm", "outage", "spike"];
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = rng.randiRange(0, i);
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  const out: Incident[] = [];
  const dayStart = (day - 1) * 24.0;
  const lastHour = Config.DAYS_TO_WIN * 24.0 - 1.0; // never on the game's last hour
  for (let i = 0; i < Math.min(count, Config.INCIDENT_SLOTS.length); i++) {
    const kind = kinds[i];
    const [lo, hi] = Config.INCIDENT_SLOTS[i];
    const start = dayStart + rng.randiRange(lo, hi);
    const lead = rng.randiRange(Config.INCIDENT_LEAD_HOURS[0], Config.INCIDENT_LEAD_HOURS[1]);
    const span = kind === "storm" ? Config.STORM_HOURS : kind === "outage" ? Config.OUTAGE_HOURS : Config.SPIKE_HOURS;
    const hours = rng.randiRange(span[0], span[1]);
    const pct = rng.randiRange(Config.SPIKE_PERCENT[0], Config.SPIKE_PERCENT[1]);
    const roll = rng.randiRange(0, 999);
    if (start + hours > lastHour) continue;
    out.push({ kind, phase: "plan", announceAt: start - lead, startAt: start, endAt: start + hours, target: -1, factor: kind === "spike" ? 1.0 + pct / 100.0 : 1.0, roll });
  }
  return out;
}

/** Henrik, 2026-12-17 ("I don't want it to be luck"): an incident in the
 * Dunkelflaute decided games no skill could save, so none overlaps it; and
 * each comes Config.INCIDENT_EXTRA_LEAD hours earlier, time enough to react.
 * Applied after planDay, so its random draws (and every later day) stay. */
export function fairPlan(sim: Sim, plan: Incident[]): Incident[] {
  const from = sim.lullFrom;
  const to = from + Config.LULL_HOURS;
  return plan
    .filter((i) => from < 0.0 || i.endAt <= from || i.startAt >= to)
    .map((i) => ({ ...i, announceAt: i.announceAt - Config.INCIDENT_EXTRA_LEAD }));
}

/** A town's only line: cutting it would black the town out at once. */
function onlyLineOfPlace(sim: Sim, l: PowerLine): boolean {
  for (const end of [l.a, l.b]) {
    const n = sim.nodes.get(end);
    if (n === undefined || !n.isConsumer()) continue;
    let count = 0;
    for (const o of sim.lines.values()) if (o.a === end || o.b === end) count += 1;
    if (count <= 1) return true;
  }
  return false;
}

const live = (i: Incident) => i.phase === "soon" || i.phase === "on";

/** Nodes an announced or running incident already uses (a storm: both ends). */
function busyNodes(sim: Sim, except: Incident): Set<number> {
  const out = new Set<number>();
  for (const i of sim.incidents) {
    if (i === except || !live(i)) continue;
    if (i.kind === "storm") {
      const l = sim.lines.get(i.target);
      if (l !== undefined) out.add(l.a).add(l.b);
    } else out.add(i.target);
  }
  return out;
}

function pickTop<T>(items: T[], value: (x: T) => number, id: (x: T) => number, roll: number): T | null {
  if (items.length === 0) return null;
  items.sort((a, b) => value(b) - value(a) || id(a) - id(b));
  const top = items.slice(0, Config.INCIDENT_PICK_TOP);
  return top[roll % top.length];
}

/** The target for an incident at its warning, or -1 if nothing fits. */
export function pickTarget(sim: Sim, inc: Incident): number {
  const busy = busyNodes(sim, inc);
  if (inc.kind === "storm") {
    // Henrik, 2026-12-17 (luck): never a town's only line.
    const lines = [...sim.lines.values()].filter((l) => !l.auto && l.capacity > 0.0 && !busy.has(l.a) && !busy.has(l.b) && !onlyLineOfPlace(sim, l));
    const flowing = lines.filter((l) => Math.abs(l.flow) > 0.05);
    const l = pickTop(flowing.length > 0 ? flowing : lines, (x) => Math.abs(x.flow), (x) => x.id, inc.roll);
    return l === null ? -1 : l.id;
  }
  const nodes = [...sim.nodes.values()].filter((n) => !busy.has(n.id));
  if (inc.kind === "outage") {
    const plants = nodes.filter((n) => n.kind === K.COAL || n.kind === K.GAS);
    const p = pickTop(plants, (x) => x.produced, (x) => x.id, inc.roll);
    return p === null ? -1 : p.id;
  }
  let towns = nodes.filter((n) => n.kind === K.HOUSING);
  if (towns.length === 0) towns = nodes.filter((n) => n.kind === K.INDUSTRY);
  const t = pickTop(towns, (x) => x.baseDemand, (x) => x.id, inc.roll);
  return t === null ? -1 : t.id;
}

function lineOf(sim: Sim, inc: Incident): PowerLine | undefined {
  return inc.kind === "storm" ? sim.lines.get(inc.target) : undefined;
}

function nodeOf(sim: Sim, inc: Incident): PowerNode | undefined {
  return inc.kind !== "storm" ? sim.nodes.get(inc.target) : undefined;
}

/** False when the target was demolished (or never found). */
function targetExists(sim: Sim, inc: Incident): boolean {
  return inc.kind === "storm" ? lineOf(sim, inc) !== undefined : nodeOf(sim, inc) !== undefined;
}

/** Where the incident shows on the map: the node, or the middle of the line. */
export function incidentPos(sim: Sim, inc: Incident): Vec2 | null {
  if (inc.kind === "storm") {
    const l = lineOf(sim, inc);
    if (l === undefined) return null;
    const a = sim.nodes.get(l.a)!.pos;
    const b = sim.nodes.get(l.b)!.pos;
    return new Vec2((a.x + b.x) / 2, (a.y + b.y) / 2);
  }
  return nodeOf(sim, inc)?.pos ?? null;
}

function nodeName(n: PowerNode): [string, string] {
  return [n.name, placeName(n.name)];
}

/** German and English name of the incident's place. */
function placeOf(sim: Sim, inc: Incident): [string, string] {
  if (inc.kind === "storm") {
    const l = lineOf(sim, inc)!;
    const [a, aEn] = nodeName(sim.nodes.get(l.a)!);
    const [b, bEn] = nodeName(sim.nodes.get(l.b)!);
    return [`${a} – ${b}`, `${aEn} – ${bEn}`];
  }
  return nodeName(nodeOf(sim, inc)!);
}

function clock(h: number): [string, string] {
  const hh = roundi(fmod(h, 24.0));
  return [`${hh} Uhr`, `${hh}:00`];
}

const pctOf = (inc: Incident) => roundi((inc.factor - 1.0) * 100);
const football = (inc: Incident) => inc.roll % 2 === 0;

/** Toast text of a warning, a start or an end. */
export function incidentMessage(sim: Sim, inc: Incident, what: "soon" | "on" | "done"): string {
  const [p, pEn] = placeOf(sim, inc);
  const lead = ceili(inc.startAt - sim.hourTotal);
  const dur = roundi(inc.endAt - inc.startAt);
  const [end, endEn] = clock(inc.endAt);
  switch (inc.kind) {
    case "storm":
      if (what === "soon")
        return L(
          `Sturmwarnung: In ${lead} h kappt ein Sturm die Leitung ${p} für ${dur} h. Eine zweite Verbindung oder ein Speicher hilft.`,
          `Storm warning: in ${lead} h a storm cuts the line ${pEn} for ${dur} h. A second connection or a storage helps.`,
        );
      if (what === "on") return L(`Sturm: Die Leitung ${p} ist gekappt bis ${end}`, `Storm: the line ${pEn} is cut until ${endEn}`);
      return L(`Sturm vorbei: Die Leitung ${p} geht wieder`, `Storm over: the line ${pEn} works again`);
    case "outage":
      if (what === "soon")
        return L(
          `Störung: ${p} fällt in ${lead} h für ${dur} h aus. Halte Speicher, Import oder andere Kraftwerke bereit.`,
          `Fault: ${pEn} goes off in ${lead} h for ${dur} h. Keep storage, import or other plants ready.`,
        );
      if (what === "on") return L(`Ausfall: ${p} liefert keinen Strom bis ${end}`, `Outage: ${pEn} delivers no power until ${endEn}`);
      return L(`${p} läuft wieder`, `${pEn} is running again`);
    case "spike":
      if (what === "soon")
        // Play-test 6: a "Hitzetag" in the cold, grey Dunkelflaute read wrong.
        return football(inc) || sim.inLull(inc.startAt) || sim.inLull(inc.endAt)
          ? L(
              `Fußballspiel in ${p}: In ${lead} h für ${dur} h ${pctOf(inc)} % mehr Strombedarf. Sorge für genug Leitung dorthin.`,
              `Football match in ${pEn}: in ${lead} h, ${pctOf(inc)} % more power for ${dur} h. Make sure enough line capacity gets there.`,
            )
          : L(
              `Hitzetag in ${p}: In ${lead} h laufen die Klimaanlagen, ${dur} h lang ${pctOf(inc)} % mehr Strombedarf.`,
              `Hot day in ${pEn}: in ${lead} h the air conditioners run, ${pctOf(inc)} % more power for ${dur} h.`,
            );
      if (what === "on") return L(`Bedarfsspitze in ${p}: +${pctOf(inc)} % bis ${end}`, `Demand peak in ${pEn}: +${pctOf(inc)} % until ${endEn}`);
      return L(`${p}: Der Strombedarf ist wieder normal`, `${pEn}: power demand is back to normal`);
  }
}

/** One step of the incident clock; Sim._step calls it before the flow solve.
 * Plans a new day once, then moves each incident through its phases. */
export function incidentTick(sim: Sim): void {
  if (sim.classicRules) return;
  const day = sim.day();
  if (sim.incidentDay < day) {
    sim.incidentDay = day;
    // Yesterday's incidents are over: keep the list (and the save) small.
    sim.incidents = sim.incidents.filter((i) => i.phase === "soon" || i.phase === "on");
    sim.incidents.push(...fairPlan(sim, planDay(sim.rng.getSeed(), day)));
  }
  const h = sim.hourTotal;
  for (const inc of sim.incidents) {
    if (inc.phase === "plan" && h >= inc.announceAt) {
      // A plan whose start already passed (an old save loaded late) is dropped.
      inc.target = h < inc.startAt ? pickTarget(sim, inc) : -1;
      if (inc.target === -1) {
        inc.phase = "done";
        continue;
      }
      inc.phase = "soon";
      sim.events.push({ text: incidentMessage(sim, inc, "soon"), pos: incidentPos(sim, inc) });
    }
    if (inc.phase !== "soon" && inc.phase !== "on") continue;
    // The player demolished the target: nothing left to hit, quietly over.
    if (!targetExists(sim, inc)) {
      inc.phase = "done";
      continue;
    }
    if (inc.phase === "soon" && h >= inc.startAt) {
      inc.phase = "on";
      sim.events.push({ text: incidentMessage(sim, inc, "on"), pos: incidentPos(sim, inc) });
    }
    if (inc.phase === "on" && h >= inc.endAt) {
      inc.phase = "done";
      const l = lineOf(sim, inc);
      if (l !== undefined) sim._applyCapacity(l); // the storm's 0 GW goes back to normal
      sim.events.push({ text: incidentMessage(sim, inc, "done"), pos: incidentPos(sim, inc) });
    }
  }
}

/** The running incident of this kind on this target, or null. */
export function activeOn(sim: Sim, kind: IncidentKind, target: number): Incident | null {
  for (const i of sim.incidents) if (i.phase === "on" && i.kind === kind && i.target === target) return i;
  return null;
}

/** The announced or running storm on this line, or null. */
export function stormOn(sim: Sim, lineId: number): Incident | null {
  return sim.incidents.find((i) => live(i) && i.kind === "storm" && i.target === lineId) ?? null;
}

/** Called from Sim.solve before the flow push: a storm line carries nothing.
 * _applyCapacity (build, upgrade, move) may restore it; this runs on every
 * solve, so the cut holds until the storm ends. */
export function applyStorms(sim: Sim): void {
  for (const i of sim.incidents) {
    if (i.phase !== "on" || i.kind !== "storm") continue;
    const l = sim.lines.get(i.target);
    if (l !== undefined) l.capacity = 0.0;
  }
}

/** Called from Sim._updatePowerValues for each node after its normal values:
 * a failed plant offers nothing, a city in a spike needs more. */
export function applyNode(sim: Sim, n: PowerNode): void {
  for (const i of sim.incidents) {
    if (i.phase !== "on" || i.target !== n.id) continue;
    if (i.kind === "outage") n.available = 0.0;
    else if (i.kind === "spike") n.demand *= i.factor;
  }
}

/** Short HUD line for the left panel: "Sturm Köln – Bonn in 2 h · ...", or "". */
export function incidentText(sim: Sim): string {
  const parts: string[] = [];
  for (const i of sim.incidents) {
    if (!live(i) || !targetExists(sim, i)) continue;
    const [p, pEn] = placeOf(sim, i);
    // Kind and time first, the place last: the panel line is cut at its end
    // when it is too long, and the time is what the player needs.
    const kind = i.kind === "storm" ? L("Sturm", "Storm") : i.kind === "outage" ? L("Ausfall", "Outage") : L(`Spitze +${pctOf(i)} %`, `Peak +${pctOf(i)} %`);
    const when = i.phase === "soon" ? L(`in ${ceili(i.startAt - sim.hourTotal)} h`, `in ${ceili(i.startAt - sim.hourTotal)} h`) : L(`noch ${ceili(i.endAt - sim.hourTotal)} h`, `${ceili(i.endAt - sim.hourTotal)} h left`);
    parts.push(L(`${kind} ${when}: ${p}`, `${kind} ${when}: ${pEn}`));
  }
  return parts.join(" · ");
}

/** Tooltip of the HUD line: what incidents are and what helps. */
export function incidentTip(): string {
  return L(
    "Zwischenfälle ab Tag 2: Ein Sturm kappt eine Leitung, ein Kraftwerk fällt aus oder eine Stadt braucht kurz mehr Strom. Sie werden 1–2 Stunden vorher angesagt und auf der Karte markiert. Zweite Leitungen, Speicher und Reserven helfen.",
    "Incidents from day 2: a storm cuts a line, a plant fails or a city briefly needs more power. They are announced 1–2 hours ahead and marked on the map. Second lines, storage and reserves help.",
  );
}

/** Extra text for the info card of a node or line hit by an incident, or "". */
export function incidentNote(sim: Sim, id: number, isLine: boolean): string {
  for (const i of sim.incidents) {
    if (!live(i) || i.target !== id || (i.kind === "storm") !== isLine) continue;
    const [end, endEn] = clock(i.endAt);
    const [start, startEn] = clock(i.startAt);
    const soon = i.phase === "soon";
    switch (i.kind) {
      case "storm":
        return soon
          ? L(`\n\nSturmwarnung: ab ${start} gekappt, bis ${end}. Baue eine zweite Verbindung.`, `\n\nStorm warning: cut from ${startEn} until ${endEn}. Build a second connection.`)
          : L(`\n\nSturm: gekappt bis ${end}, trägt so lange keinen Strom.`, `\n\nStorm: cut until ${endEn}, carries no power until then.`);
      case "outage":
        return soon
          ? L(`\n\nStörung angesagt: aus von ${start} bis ${end}.`, `\n\nFault ahead: off from ${startEn} until ${endEn}.`)
          : L(`\n\nAusgefallen bis ${end}: liefert keinen Strom.`, `\n\nOut until ${endEn}: delivers no power.`);
      case "spike":
        return soon
          ? L(`\n\nBedarfsspitze angesagt: +${pctOf(i)} % von ${start} bis ${end}.`, `\n\nDemand peak ahead: +${pctOf(i)} % from ${startEn} until ${endEn}.`)
          : L(`\n\nBedarfsspitze: +${pctOf(i)} % bis ${end}.`, `\n\nDemand peak: +${pctOf(i)} % until ${endEn}.`);
    }
  }
  return "";
}
