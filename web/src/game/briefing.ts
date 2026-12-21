// Help that comes at the right moment (campaign rebalance, 2026-12-21):
//  - the country card before a game: what is different here and what to watch
//    out for, on purpose no recipe,
//  - the dark lull explained at noon of day 1, a reminder on day 2,
//  - notices over the map: the price after much rebuilding, gas plants on standby.
// The numbers in the texts come from the rules, so they cannot go stale.
import { L } from "../i18n";
import * as Config from "../sim/config";
import { countryById } from "../sim/countries";
import * as Rules from "../sim/rules";
import type { Sim } from "../sim/sim";
import type { Tool } from "./api";
import { greenFull } from "./score";
import { readText, writeText, type StorageLike } from "./storage";

export type BriefingTopic = "country" | "lull";

export interface BriefingPoint {
  icon: Tool;
  text: string;
}

export interface CountryBrief {
  different: BriefingPoint[];
  watch: BriefingPoint[];
}

const pct = (x: number): number => Math.round(x * 100);
const K = Config.Kind;

export function countryBrief(id: string): CountryBrief {
  const c = countryById(id);
  const coal = c?.places.filter((p) => p.kind === K.COAL).length ?? 0;
  const full = pct(greenFull({ country: id }));
  const spare: BriefingPoint = {
    icon: "line_small",
    text: L("Jeden Tag kommen neue Orte dazu. Jeder bringt eine kleine Trasse mit, 1 bis 2 in Reserve helfen bei Stürmen.", "New towns appear every day. Each brings a small line; 1 or 2 in reserve help with storms."),
  };
  const islands = (c?.places ?? []).filter((p) => p.fromDay !== undefined);
  switch (id) {
    case "at":
      return {
        different: [
          { icon: "battery", text: L(`Speicher dürfen in die Berge und fassen dort ${Rules.PUMPED_CAPACITY_FACTOR}-mal so viel.`, `Storage may go into the mountains and holds ${Rules.PUMPED_CAPACITY_FACTOR} times as much there.`) },
          { icon: "wind", text: L("Starken Wind gibt es nur ganz im Osten.", "Strong wind blows only in the far east.") },
        ],
        watch: [
          { icon: "hub", text: L("Trassen können nicht über Berge. Um sie herum geht es durch die Täler, notfalls mit einem Umspannwerk als Knick.", "Lines can't cross mountains. Go around through the valleys, with a substation as a corner if needed.") },
          { icon: "line_medium", text: L("Innsbruck und das Unterinntal liegen weit weg vom Rest. Lange Trassen kosten mehr.", "Innsbruck and the Lower Inn Valley are far from everything else. Long lines cost more.") },
          spare,
        ],
      };
    case "dk":
      return {
        different: [
          { icon: "line_big", text: L("Über Wasser gehen nur HGÜ-Trassen.", "Only HVDC lines cross water.") },
          { icon: "wind", text: L("Wind gibt es fast überall, auf See am meisten.", "There is wind almost everywhere, most of it at sea.") },
        ],
        watch: [
          { icon: "line_big", text: L("Kopenhagen und die Inseln brauchen HGÜ. Verbrauche sie nicht an Land.", "Copenhagen and the islands need HVDC. Don't use it up on land.") },
          { icon: "solar", text: L("Sonne gibt es wenig: Bei Flaute fehlt der Ersatz.", "There is little sun: when the wind drops, nothing steps in.") },
          spare,
        ],
      };
    case "fr":
      return {
        different: [
          { icon: "coal", text: L("Atomkraft statt Kohle: ohne CO₂, aber träge. Ein AKW ändert seine Leistung nur langsam.", "Nuclear power instead of coal: no CO₂, but sluggish. A plant changes its output only slowly.") },
          { icon: "solar", text: L("Wind im Norden, Sonne im Süden.", "Wind in the north, sun in the south.") },
        ],
        watch: [
          { icon: "battery", text: L("Jedes AKW fällt einen Tag für die Revision aus. Am Abend vorher sagt das Spiel Bescheid.", "Each nuclear plant is off for one maintenance day. The game tells you the evening before.") },
          { icon: "wind", text: L(`Volle Ökostrom-Punkte gibt es hier erst ab ${full} %.`, `Full green points need ${full} % here.`) },
          spare,
        ],
      };
    case "it":
      return {
        different: [
          { icon: "solar", text: L("Die Sonne scheint im Süden, der Strom wird im Norden gebraucht.", "The sun shines in the south, the power is needed in the north.") },
          { icon: "battery", text: L(`Hitzewelle: An ${Rules.HEAT_DAYS} Tagen brauchen Wohngebiete von ${Rules.HEAT_FROM} bis ${Rules.HEAT_TO} Uhr ${pct(Rules.HEAT_FACTOR - 1)} % mehr.`, `Heat wave: on ${Rules.HEAT_DAYS} days residential areas need ${pct(Rules.HEAT_FACTOR - 1)} % more from ${Rules.HEAT_FROM}:00 to ${Rules.HEAT_TO}:00.`) },
        ],
        watch: [
          { icon: "line_big", text: L("Lange Trassen von Süd nach Nord werden schnell voll.", "Long lines from south to north fill up quickly.") },
          { icon: "coal", text: L("Das CO₂-Budget ist klein.", "The CO₂ budget is small.") },
          spare,
        ],
      };
    case "gb":
      return {
        different: [
          { icon: "battery", text: L(`Tea Time: Jeden Tag um ${Rules.TEA_FROM} Uhr brauchen Wohngebiete eine halbe Stunde lang ${pct(Rules.TEA_FACTOR - 1)} % mehr.`, `Tea Time: every day at 5 pm residential areas need ${pct(Rules.TEA_FACTOR - 1)} % more for half an hour.`) },
          { icon: "wind", text: L("Der stärkste Wind weht auf See und in Schottland.", "The strongest wind blows at sea and in Scotland.") },
        ],
        watch: [
          { icon: "line_medium", text: L("Eine Trasse, die mittags reicht, kann um 17 Uhr voll sein.", "A line that is fine at noon can be full at 5 pm.") },
          { icon: "solar", text: L("Um diese Zeit liefert die Sonne nur noch wenig.", "At that hour the sun delivers only little.") },
          spare,
        ],
      };
    case "es":
      return {
        different: [
          { icon: "coal", text: L("Zwei träge AKW und zwei alte Kohlekraftwerke. In den Bergen fasst ein Speicher doppelt so viel.", "Two sluggish nuclear plants and two old coal plants. In the mountains, storage holds twice as much.") },
          { icon: "battery", text: L(`Spätes Abendessen: Jeden Tag von ${Rules.DINNER_FROM} bis ${Rules.DINNER_TO} Uhr brauchen Wohngebiete ${pct(Rules.DINNER_FACTOR - 1)} % mehr.`, `Late dinner: every day from ${Rules.DINNER_FROM}:00 to ${Rules.DINNER_TO}:00 residential areas need ${pct(Rules.DINNER_FACTOR - 1)} % more.`) },
        ],
        watch: [
          ...Object.entries(c?.offDays ?? {}).map(([name, day]) => ({ day, icon: "coal", text: L(`Tag ${day}: ${name} fällt für die Revision aus.`, `Day ${day}: ${name} is off for maintenance.`) })),
          ...(c?.heatDays ?? []).map((day) => ({ day, icon: "solar", text: L(`Tag ${day}: Hitzewelle, von ${Rules.HEAT_FROM} bis ${Rules.HEAT_TO} Uhr ${pct(Rules.HEAT_FACTOR - 1)} % mehr Verbrauch in Wohngebieten.`, `Day ${day}: heat wave, residential areas need ${pct(Rules.HEAT_FACTOR - 1)} % more from ${Rules.HEAT_FROM}:00 to ${Rules.HEAT_TO}:00.`) })),
          { day: Config.LULL_DAY, icon: "wind", text: L(`Tag ${Config.LULL_DAY}: Dunkelflaute.`, `Day ${Config.LULL_DAY}: dark lull.`) },
          ...(islands.length > 0 ? [{ day: islands[0].fromDay!, icon: "line_big", text: L(`Tag ${islands.map((p) => p.fromDay).join(" und ")}: ${islands.map((p) => p.name).join(" und ")} brauchen Strom. Übers Meer geht nur HGÜ, halte eine bereit.`, `Day ${islands.map((p) => p.fromDay).join(" and ")}: ${islands.map((p) => p.name).join(" and ")} need power. Only HVDC crosses the sea, keep one ready.`) }] : []),
        ].sort((a, b) => a.day - b.day).map(({ icon, text }) => ({ icon, text }) as BriefingPoint).concat(spare),
      };
    case "pl":
      return {
        different: [
          { icon: "coal", text: L(`${coal} alte Kohlekraftwerke. Abschalten bringt doppelte Strukturhilfe.`, `${coal} old coal plants. Shutting one down brings double transition aid.`) },
          { icon: "wind", text: L(`Volle Ökostrom-Punkte gibt es schon ab ${full} %.`, `Full green points start at ${full} %.`) },
        ],
        watch: [
          { icon: "demolish", text: L(`Nur ein Kraftwerk pro Tag geht vom Netz, und jedes kostet ${Config.ctText(Config.PRICE_SHUTDOWN)} ct Strompreis.`, `Only one plant a day can go, and each adds ${Config.ctText(Config.PRICE_SHUTDOWN)} ct to the power price.`) },
          { icon: "coal", text: L("Das CO₂-Budget schmilzt, solange viel Kohle läuft.", "The CO₂ budget melts while much coal is running.") },
          spare,
        ],
      };
    default:
      return {
        different: [
          { icon: "wind", text: L("Das Grundspiel ohne Sonderregel: Wind im Norden, Sonne im Süden.", "The basic game without a special rule: wind in the north, sun in the south.") },
          { icon: "coal", text: L(`${coal} alte Kohlekraftwerke tragen das Netz am Anfang.`, `${coal} old coal plants carry the grid at the start.`) },
        ],
        watch: [
          { icon: "coal", text: L("Alles, was du baust, hebt den Strompreis. Mit der Zeit fällt er wieder.", "Everything you build raises the power price. It falls again over time.") },
          { icon: "battery", text: L("Abends scheint keine Sonne. Dann helfen Speicher.", "There is no sun in the evening. That is when storage helps.") },
          spare,
        ],
      };
  }
}

/** What happens in the dark lull, for this game's country. */
export function lullPoints(sim: { lullColdPct(): number }): BriefingPoint[] {
  return [
    { icon: "wind", text: L("Windparks liefern nur etwa ein Zehntel ihrer vollen Leistung.", "Wind farms deliver only about a tenth of their full power.") },
    { icon: "solar", text: L("Solarparks liefern weniger als die Hälfte.", "Solar farms deliver less than half.") },
    { icon: "buerger_pv", text: L(`Es ist kalt: Wohngebiete brauchen ${sim.lullColdPct()} % mehr Strom.`, `It is cold: residential areas need ${sim.lullColdPct()} % more power.`) },
  ];
}

export function lullLead(): string {
  return L(
    `An Tag ${Config.LULL_DAY} ab ${Config.LULL_FROM_HOUR} Uhr, ${Config.LULL_HOURS} Stunden lang: grau, kalt und fast ohne Wind.`,
    `On day ${Config.LULL_DAY} from ${Config.LULL_FROM_HOUR}:00, for ${Config.LULL_HOURS} hours: grey, cold and almost no wind.`,
  );
}

export function lullPrepare(): string {
  return L("Sammle bis dahin Reserven: volle Speicher, Gaskraftwerke und Importe.", "Build up reserves until then: full storage, gas plants and imports.");
}

// --- "Don't show again" -----------------------------------------------------------

export const BRIEFING_KEY = "energiewende.briefing.v1";

/** The hidden cards: country ids and "lull". Anything unreadable hides none. */
function hiddenCards(storage: StorageLike | null): Set<string> {
  try {
    const data: unknown = JSON.parse(readText(storage, BRIEFING_KEY) ?? "[]");
    return new Set(Array.isArray(data) ? data.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function briefingHidden(storage: StorageLike | null, card: string): boolean {
  return hiddenCards(storage).has(card);
}

/** One write of the whole list, read fresh just before. If it fails, or another
 * tab writes in the same moment, a card shows once more: harmless. */
export function setBriefingHidden(storage: StorageLike | null, card: string, hidden: boolean): boolean {
  const all = hiddenCards(storage);
  if (hidden) all.add(card);
  else all.delete(card);
  return writeText(storage, BRIEFING_KEY, JSON.stringify([...all].sort()));
}

// --- Notices over the map -----------------------------------------------------------

export interface Notice {
  /** Closed notices stay closed for this id. */
  id: string;
  text: string;
  /** The button besides "×". */
  action?: { kind: "gas_on" | "lull"; label: string };
}

/** Game hours: the explanation at noon of day 1, the reminder in the morning of day 2. */
export const LULL_CARD_AT = 12.0;
export const LULL_REMIND_FROM = 24.0 + Config.START_HOUR;
export const LULL_REMIND_TO = 48.0;
/** Tear-downs and moves in a day from which a high price counts as rebuilding. */
export const REBUILD_MIN = 3;

/** Tear-downs and moves in the day's action counts (Sim.onAction). */
export function rebuilds(actions: Readonly<Record<string, number>>): number {
  let n = 0;
  for (const key in actions) if (["remove_line", "remove_node", "move_node"].includes(key.split(":")[0])) n += actions[key];
  return n;
}

/** The one notice to show now, or null. It follows the state of the game: when
 * its reason is gone, so is the notice. `closed`: ids the player closed. */
export function currentNotice(sim: Sim, actions: Readonly<Record<string, number>>, closed: ReadonlySet<string>, remindLull: boolean): Notice | null {
  if (sim.classicRules || sim.state !== "running") return null;
  const windCt = Config.PRICE_CT.wind;
  const rebuild = `rebuild${sim.day()}`;
  if (!closed.has(rebuild) && rebuilds(actions) >= REBUILD_MIN && sim.priceBlocked(windCt) !== "") {
    const price = Math.round(sim.price());
    const hours = sim.priceWait(windCt);
    return {
      id: rebuild,
      text: L(
        `Viel umgebaut: Der Strompreis steht bei ${price} ct/kWh, ein Windpark passt erst in etwa ${hours} h wieder. Abreißen gibt nur die Hälfte zurück, „Zurück“ (Z) alles.`,
        `A lot of rebuilding: the power price is at ${price} ct/kWh, a wind farm fits again in about ${hours} h. Demolishing gives back only half, "Undo" (Z) all of it.`,
      ),
    };
  }
  if (!closed.has("gas") && sim.inLull(sim.hourTotal)) {
    const gas = [...sim.nodes.values()].filter((n) => n.kind === K.GAS);
    const waiting = gas.filter((n) => !n.gasOn).length;
    if (waiting > 0) {
      return {
        id: "gas",
        text: L(
          waiting === 1
            ? "1 Gaskraftwerk wartet, bis der Speicher leer ist. Eingeschaltet schont es ihn für den Abend, kostet aber CO₂."
            : `${waiting} Gaskraftwerke warten, bis der Speicher leer ist. Eingeschaltet schonen sie ihn für den Abend, kosten aber CO₂.`,
          waiting === 1
            ? "1 gas plant waits until the storage is empty. Switched on, it saves the storage for the evening, but costs CO₂."
            : `${waiting} gas plants wait until the storage is empty. Switched on, they save the storage for the evening, but cost CO₂.`,
        ),
        action: { kind: "gas_on", label: waiting === 1 ? L("Einschalten", "Switch on") : L("Alle einschalten", "Switch on all") },
      };
    }
  }
  if (remindLull && !closed.has("lull") && sim.lullFrom >= 0 && sim.hourTotal >= LULL_REMIND_FROM && sim.hourTotal < LULL_REMIND_TO) {
    return {
      id: "lull",
      text: L(`Denk an die Dunkelflaute an Tag ${Config.LULL_DAY}: Speicher, Gas und Importe sammeln.`, `Remember the dark lull on day ${Config.LULL_DAY}: collect storage, gas and imports.`),
      action: { kind: "lull", label: L("Was passiert da?", "What happens?") },
    };
  }
  return null;
}
