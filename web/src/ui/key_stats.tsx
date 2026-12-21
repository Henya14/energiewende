// The numbers that decide the game, over the map (Henrik, 2026-12-19: "one of
// the most important things in the game, and it's really hidden on the left"):
// power price, green share today, CO₂ budget and, once there is an
// electrolyser, hydrogen. Each with what to watch out for in a few words; red
// when it needs attention. Shown again on the evening card, where the picks
// for tomorrow are made.
import * as Config from "../sim/config";
import * as Rules from "../sim/rules";
import type { Sim } from "../sim/sim";
import { starsFor, starText, thresholdsFor, thresholdText } from "../game/campaign";
import { scoreNow } from "../game/score";
import { L } from "../i18n";
import { fitsIn, fitsText } from "./price_chart";
import * as T from "./texts";

/** Roadmap r3: the H₂ meter shows once the player has an Elektrolyseur (built or in stock). */
export function showH2(sim: { classicRules: boolean; h2Stored: number; inventory: Record<string, number>; nodes: Map<number, { kind: number }> }): boolean {
  if (sim.classicRules) return false;
  if (sim.h2Stored > 0.0 || (sim.inventory.electrolyser ?? 0) > 0) return true;
  for (const n of sim.nodes.values()) if (n.kind === Config.Kind.ELECTROLYSER) return true;
  return false;
}

export function h2Tip(stored: number, capGwh: number): string {
  const now = Math.round(stored);
  const cap = Math.round(capGwh);
  return L(
    `Wasserstoff im ganzen Land: ${now} von ${cap} GWh.\nElektrolyseure machen ihn aus Ökostrom, der sonst abgeregelt würde.\nGaskraftwerke verbrennen ihn zuerst: ohne CO₂ und als Ökostrom.`,
    `Hydrogen in the whole country: ${now} of ${cap} GWh.\nElectrolysers make it from green power that would be curtailed.\nGas plants burn it first: CO₂-free and counted as green power.`,
  );
}

/** How far the CO₂ budget may run ahead of the week before it turns red. */
export const CO2_AHEAD = 0.1;
/** From this hour on a green share below the corridor is red: before it, a
 * calm morning says little about the day. */
const ECO_ALERT_HOUR = 12;

interface BarPart {
  /** Percent of the bar. */
  from: number;
  width: number;
  color: string;
}
export interface KeyStat {
  id: "price" | "green" | "co2" | "h2" | "score";
  name: string;
  /** Which day, after the name; a phone has no room for it. */
  when?: string;
  value: string;
  unit?: string;
  /** What it means now. */
  note: string;
  alert: boolean;
  bar: BarPart[];
  /** Percent of the bar: thin marks (the corridor, how much of the week is over). */
  marks: number[];
  tip: string;
}

const cut = (x: number): number => Math.min(100, Math.max(0, x * 100));

function priceStat(sim: Sim): KeyStat {
  const ct = Config.ctText;
  const at = fitsIn(sim.priceAhead(), Config.PRICE_CT.wind);
  const wind = fitsText(L("Windpark", "Wind farm"), at);
  const full = at !== 0;
  const base = cut(Config.PRICE_BASE / Config.PRICE_MAX);
  const fall = ct(sim.priceFall());
  const tip = [
    L(`Grundpreis ${ct(Config.PRICE_BASE)} + Bauen ${ct(sim.priceUp)} = ${ct(sim.price())} ct/kWh`, `Base price ${ct(Config.PRICE_BASE)} + building ${ct(sim.priceUp)} = ${ct(sim.price())} ct/kWh`),
    sim.priceUp > 0.0 ? L(`Fällt gerade um ${fall} ct pro Stunde.`, `Falling by ${fall} ct per hour right now.`) : L("Tiefer fällt er nicht.", "It does not fall any lower."),
    `${wind}.`,
  ].join("\n");
  return {
    id: "price",
    name: L("Strompreis", "Power price"),
    value: ct(sim.price()),
    unit: "ct/kWh",
    note: full ? (at < 0 ? L("Windpark in über 24 h", "Wind farm in over 24 h") : L(`Windpark in etwa ${at} h`, `Wind farm in about ${at} h`)) : L(`noch ${ct(sim.priceRoom())} ct zum Bauen`, `${ct(sim.priceRoom())} ct left to build`),
    alert: full,
    bar: [
      { from: 0, width: base, color: Config.C_INK_SOFT },
      { from: base, width: Math.min(100 - base, cut(sim.priceUp / Config.PRICE_MAX)), color: full ? Config.C_DANGER : Config.C_AMBER },
    ],
    marks: [],
    tip: `${tip}\n\n${T.TIP_PRICE}`,
  };
}

function greenStat(sim: Sim): KeyStat {
  const share = sim.greenShareShown();
  const evening = sim.state === "upgrade";
  const [lo, hi] = [Math.round(Config.ECO_LOW * 100), Math.round(Config.ECO_HIGH * 100)];
  const day = evening ? sim.day() - 1 : sim.day();
  let note = share >= Config.ECO_HIGH ? L("beste Auswahl am Abend", "best picks this evening") : share >= Config.ECO_LOW ? L(`ab ${hi} %: beste Auswahl`, `from ${hi} %: best picks`) : L(`ab ${lo} %: mehr Auswahl`, `from ${lo} %: more picks`);
  if (day <= 1) note = L("zählt ab Tag 2", "counts from day 2");
  return {
    id: "green",
    name: L("Ökostrom", "Green power"),
    when: evening ? L(`Tag ${day}`, `day ${day}`) : L("heute", "today"),
    value: `${Math.round(share * 100)} %`,
    note,
    alert: day > 1 && share < Config.ECO_LOW && (evening || sim.hourOfDay() >= ECO_ALERT_HOUR),
    bar: [{ from: 0, width: cut(share), color: Config.C_GREEN }],
    marks: [lo, hi],
    tip: T.TIP_ECO,
  };
}

/** Share of the week that is over, as the final score counts it. */
export function weekOver(sim: Pick<Sim, "hourTotal">): number {
  return Math.min(1, Math.max(0, (sim.hourTotal - Config.START_HOUR) / (Config.DAYS_TO_WIN * 24.0 - Config.START_HOUR)));
}

function co2Stat(sim: Sim): KeyStat {
  const share = sim.co2Share();
  const week = weekOver(sim);
  const alert = share > week + CO2_AHEAD;
  return {
    id: "co2",
    name: L("CO₂-Budget", "CO₂ budget"),
    value: `${Math.round(share * 100)} %`,
    note: alert ? L("zu schnell verbraucht", "used up too fast") : L(`Woche: ${Math.round(week * 100)} % vorbei`, `week: ${Math.round(week * 100)} % over`),
    alert,
    bar: [{ from: 0, width: cut(share), color: alert ? Config.C_DANGER : Config.C_COAL }],
    marks: [cut(week)],
    tip: `${T.TIP_CO2}\n\n${L("Der Strich zeigt, wie viel der Woche vorbei ist. Liegt der Balken weit darüber, wird das Budget knapp.", "The mark shows how much of the week is over. A bar well beyond it means the budget gets tight.")}`,
  };
}

function h2Stat(sim: Sim): KeyStat {
  const cap = Rules.h2Cap(sim);
  return {
    id: "h2",
    name: L("Wasserstoff", "Hydrogen"),
    value: `${Math.round(sim.h2Stored)}`,
    unit: `/ ${Math.round(cap)} GWh`,
    note: cap > 0 ? L("für Gaskraftwerke", "for gas plants") : L("Elektrolyseur nötig", "needs electrolyser"),
    alert: false,
    bar: [{ from: 0, width: cap > 0 ? cut(sim.h2Stored / cap) : 0, color: Config.C_H2 }],
    marks: [],
    tip: h2Tip(sim.h2Stored, cap),
  };
}

/** The points so far, with the way to the next star. On a computer a card in
 * the row over the map, on a phone a chip in the status block (ScoreChip). */
export function scoreStat(sim: Sim): KeyStat {
  const s = scoreNow(sim);
  const stars = starsFor(sim.country, s.total);
  const marks = thresholdsFor(sim.country);
  const next = marks[stars];
  const goal = "★".repeat(stars + 1);
  return {
    id: "score",
    name: L("Punkte", "Points"),
    when: L("bisher", "so far"),
    value: `${s.total}`,
    unit: starText(stars),
    note: next === undefined ? L("reicht für ★★★", "enough for ★★★") : L(`noch ${next - s.total} bis ${goal}`, `${next - s.total} more to ${goal}`),
    alert: false,
    bar: [{ from: 0, width: cut(s.total / 100), color: Config.C_AMBER }],
    marks: [...marks],
    tip: [
      L("So viele Punkte gibt es, wenn du die Woche schaffst und alles so bleibt wie jetzt.", "The points you get if you last the week and everything stays as it is now."),
      s.parts.map((p) => `${p.title}: ${p.points} / ${p.max}`).join("\n"),
      thresholdText(sim.country),
    ].join("\n\n"),
  };
}

export function ScoreChip({ sim }: { sim: Sim | null }) {
  if (sim === null) return null;
  const k = scoreStat(sim);
  return (
    <div class="ph-score" data-key="score" data-tip={k.tip}>
      <span class="ph-score-name">{k.name}</span>
      <span class="ph-score-value">{k.value}</span>
      <span class="ph-score-stars">{k.unit}</span>
    </div>
  );
}

export function keyStats(sim: Sim): KeyStat[] {
  return [...(sim.classicRules ? [] : [priceStat(sim)]), greenStat(sim), co2Stat(sim), ...(showH2(sim) ? [h2Stat(sim)] : [])];
}

function StatIcon({ id }: { id: string }) {
  return (
    <svg class={`key-icon key-icon-${id}`} viewBox="0 0 24 24" aria-hidden="true">
      {id === "price" && <path d="M13 2 5 13h6l-1 9 9-12h-6z" />}
      {id === "green" && <><path d="M4 19C3 9 8 4 20 3c0 11-5 17-16 16Z" /><path d="M5 19 16 8" fill="none" /></>}
      {id === "co2" && <><path d="M4 20V9l5 3V9l5 3V6h4v14Z" /><path d="M7 16h1m4 0h1m4 0h1" fill="none" /></>}
      {id === "score" && <path d="m12 2 3 7 7 .6-5.4 4.7 1.7 7.2L12 17.6l-6.3 3.9 1.7-7.2L2 9.6 9 9Z" />}
      {id === "h2" && <path d="M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13Z" />}
    </svg>
  );
}

/** `look`: "top" over the map, "phone" there without the notes unless red,
 * "evening" inside the evening card, low. */
export function KeyStats({ sim, look }: { sim: Sim | null; look: "top" | "phone" | "evening" }) {
  if (sim === null) return null;
  return (
    <div class={`keys ${look}`}>
      {[...keyStats(sim), ...(look === "top" ? [scoreStat(sim)] : [])].map((k) => (
        <div key={k.id} class={k.alert ? "key alert" : "key"} data-key={k.id} data-tip={k.tip}>
          <span class="key-name">
            <span class={`sheet-icon icon-${k.id}`} aria-hidden="true" />
            <StatIcon id={k.id} />
            {k.name}
            {k.when !== undefined && <span class="key-when"> {k.when}</span>}
          </span>
          <span class="key-value">
            {k.value}
            {k.unit !== undefined && <small> {k.unit}</small>}
          </span>
          <div class="meter-bar">
            {k.bar.map((b, i) => (
              <div key={i} class="price-part" style={{ left: `${b.from}%`, width: `${b.width}%`, background: b.color }} />
            ))}
            {k.marks.map((m, i) => (
              <div key={i} class="meter-mark" style={{ left: `${m}%` }} />
            ))}
          </div>
          <span class="key-note">{k.note}</span>
        </div>
      ))}
    </div>
  );
}
