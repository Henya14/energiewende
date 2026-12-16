// Roadmap 10, Tagesrückblick: the evening card shows the finished day as a
// small chart and names its problem hour with one tip. The simulation showed
// players could not see why a day got tight; this answers "why?" in one line.
import { L } from "../i18n";
import { Sim, type DayLog } from "../sim/sim";

export type ReviewKind = "stuck" | "short_night" | "short_day" | "wasted" | "coal" | "good";

export interface DayReview {
  kind: ReviewKind;
  /** Hour of day (0..23) to mark on the chart, -1: none. */
  hour: number;
  text: string;
}

const sum = (a: readonly number[]) => a.reduce((x, y) => x + y, 0.0);
const f1 = (x: number) => L(x.toFixed(1).replace(".", ","), x.toFixed(1));

/** Unserved below this (GWh in the day) counts as a day without a shortage. */
const SHORT_GWH = 0.3;
/** Curtailed green power above this (GWh in the day) is worth a tip. */
const WASTE_GWH = 15.0;

export function reviewDay(log: DayLog): DayReview {
  const unserved = sum(log.unserved);
  if (unserved > SHORT_GWH) {
    let hour = 0;
    for (let h = 1; h < 24; h++) if (log.unserved[h] > log.unserved[hour]) hour = h;
    const gw = log.unserved[hour];
    // Power was thrown away in the same hour as someone went short: the plants
    // had it, the lines could not carry it there.
    if (log.curtailed[hour] > 0.2) {
      return {
        kind: "stuck",
        hour,
        text: L(
          `Um ${hour} Uhr fehlten ${f1(gw)} GW, obwohl ${f1(log.curtailed[hour])} GW Ökostrom verpufften: Der Strom kam nicht an. Eine HGÜ-Trasse oder ein Umweg über ein Umspannwerk hilft.`,
          `At ${clock(hour)} ${f1(gw)} GW were missing while ${f1(log.curtailed[hour])} GW of green power went to waste: the power could not get there. An HVDC line or a detour via a substation helps.`,
        ),
      };
    }
    if (Sim.sunAt(hour + 0.5) <= 0.0) {
      return {
        kind: "short_night",
        hour,
        text: L(
          `Um ${hour} Uhr fehlten ${f1(gw)} GW, im Dunkeln: Speicher, Gas oder Import über einen Grenzpunkt tragen durch die Nacht.`,
          `At ${clock(hour)} ${f1(gw)} GW were missing, in the dark: storage, gas or imports from a border point carry you through the night.`,
        ),
      };
    }
    return {
      kind: "short_day",
      hour,
      text: L(
        `Um ${hour} Uhr fehlten ${f1(gw)} GW: Es gab zu wenig Erzeugung. Mehr Wind- oder Solarparks nahe an den Städten helfen.`,
        `At ${clock(hour)} ${f1(gw)} GW were missing: there was too little generation. More wind or solar farms close to the cities help.`,
      ),
    };
  }
  const curtailed = sum(log.curtailed);
  if (curtailed > WASTE_GWH) {
    let hour = 0;
    for (let h = 1; h < 24; h++) if (log.curtailed[h] > log.curtailed[hour]) hour = h;
    return {
      kind: "wasted",
      hour,
      text: L(
        `Heute verpufften ${Math.round(curtailed)} GWh Ökostrom, am meisten um ${hour} Uhr: Speicher heben ihn für den Abend auf, ein Grenzpunkt verkauft ihn.`,
        `Today ${Math.round(curtailed)} GWh of green power went to waste, most at ${clock(hour)}: storage keeps it for the evening, a border point sells it.`,
      ),
    };
  }
  const delivered = sum(log.demand) - unserved;
  const coal = sum(log.coal);
  if (delivered > 0.01 && coal / delivered > 0.5) {
    let hour = 0;
    for (let h = 1; h < 24; h++) if (log.coal[h] > log.coal[hour]) hour = h;
    return {
      kind: "coal",
      hour,
      text: L(
        `Gut versorgt, aber ${Math.round((coal / delivered) * 100)} % kamen aus Kohle: Mehr Wind und Sonne schonen das CO₂-Budget.`,
        `Well supplied, but ${Math.round((coal / delivered) * 100)} % came from coal: more wind and sun spare the CO₂ budget.`,
      ),
    };
  }
  return {
    kind: "good",
    hour: -1,
    text: L("Gut versorgt, wenig verschwendet. Weiter so!", "Well supplied, little wasted. Keep it up!"),
  };
}

function clock(hour: number): string {
  if (hour === 0) return "midnight";
  if (hour === 12) return "noon";
  return hour < 12 ? `${hour} am` : `${hour - 12} pm`;
}
