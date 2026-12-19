// Tooltip and label words of the left panel and the top buttons (hud.gd
// _build_left, menu.gd _build_top_bar). The tooltip box wraps by itself.
import * as Config from "../sim/config";
import { L } from "../i18n";

/** Play-test 4: the announced Dunkelflaute. The numbers are this game's: the
 * even wind of the new rules (it used to say 40 %, the Godot rule) and how
 * much more the homes of this country need (it was never said). */
export function lullTip(sim: { classicRules: boolean; lullColdPct(): number }): string {
  const h = Config.LULL_HOURS;
  const wind = Math.round((sim.classicRules ? Config.LULL_WIND : Config.LULL_WIND_EVEN) * 100);
  const sun = Math.round(Config.LULL_SUN * 100);
  const cold = sim.classicRules ? 0 : sim.lullColdPct();
  return L(
    `Dunkelflaute: ${h} Stunden wenig Wind (rund ${wind} %) und wenig Sonne (${sun} %).${cold > 0 ? ` Es ist kalt: Wohngebiete brauchen ${cold} % mehr Strom.` : ""} Vorher Speicher füllen; Import, Kohle und Gas müssen tragen.`,
    `Dark lull: ${h} hours of little wind (about ${wind} %) and little sun (${sun} %).${cold > 0 ? ` It is cold: residential areas need ${cold} % more power.` : ""} Fill your storage beforehand; import, coal and gas have to carry the load.`,
  );
}

/** The trade buttons next to the build tools (play-test 4; play-test 5: one
 * per step, small -> middle and middle -> HVDC). `label` for the desktop
 * panel, `short` under the phone icon, `tool` the icon (what you get). */
export function tradeText(kind: Config.LineTrade): { label: string; short: string; tip: string; aria: string; tool: "line_small" | "line_medium" | "line_big" } {
  const t = Config.LINE_TRADES[kind];
  const n = t.n;
  switch (kind) {
    case "small_medium":
      return {
        label: L(`${n} klein → 1 mittel`, `${n} small → 1 middle`),
        short: L("→ Mittel", "→ Middle"),
        tip: L(`Tauschen: ${n} kleine Trassen aus dem Vorrat gegen 1 mittlere. Mit Z zurücknehmen.`, `Trade: ${n} small lines from your stock for 1 middle line. Undo with Z.`),
        aria: L(`${n} kleine Trassen gegen 1 mittlere tauschen`, `Trade ${n} small lines for 1 middle line`),
        tool: "line_medium",
      };
    case "medium_big":
      return {
        label: L(`${n} mittel → 1 HGÜ`, `${n} middle → 1 HVDC`),
        short: L("→ HGÜ", "→ HVDC"),
        tip: L(`Tauschen: ${n} mittlere Trassen aus dem Vorrat gegen 1 HGÜ-Trasse. Mit Z zurücknehmen.`, `Trade: ${n} middle lines from your stock for 1 HVDC line. Undo with Z.`),
        aria: L(`${n} mittlere Trassen gegen 1 HGÜ tauschen`, `Trade ${n} middle lines for 1 HVDC`),
        tool: "line_big",
      };
    case "big_medium":
      return {
        label: L("1 HGÜ → 2 mittel", "1 HVDC → 2 middle"),
        short: L("→ 2 Mittel", "→ 2 Middle"),
        tip: L("Zurücktauschen: 1 HGÜ-Trasse aus dem Vorrat gegen 2 mittlere. Mit Z zurücknehmen.", "Trade back: 1 HVDC line from your stock for 2 middle lines. Undo with Z."),
        aria: L("1 HGÜ gegen 2 mittlere Trassen tauschen", "Trade 1 HVDC for 2 middle lines"),
        tool: "line_medium",
      };
    case "medium_small":
      return {
        label: L("1 mittel → 2 klein", "1 middle → 2 small"),
        short: L("→ 2 Klein", "→ 2 Small"),
        tip: L("Zurücktauschen: 1 mittlere Trasse aus dem Vorrat gegen 2 kleine. Mit Z zurücknehmen.", "Trade back: 1 middle line from your stock for 2 small lines. Undo with Z."),
        aria: L("1 mittlere gegen 2 kleine Trassen tauschen", "Trade 1 middle line for 2 small lines"),
        tool: "line_small",
      };
    default:
      return {
        label: L(`Tausch ${n}→1`, `Trade ${n}→1`),
        short: L("Tausch", "Trade"),
        tip: L(`Tauschen: ${n} kleine Trassen aus dem Vorrat gegen 1 HGÜ-Trasse. Mit Z zurücknehmen.`, `Trade: ${n} small lines from your stock for 1 HVDC line. Undo with Z.`),
        aria: L(`${n} kleine Trassen gegen 1 HGÜ tauschen`, `Trade ${n} small lines for 1 HVDC`),
        tool: "line_big",
      };
  }
}

export const TIP_MODE = L(
  "Das Land und seine Spezialregel. Du baust aus einem Vorrat (Münzen neben den Werkzeugen). Nach jedem Tag gibt es Nachschub.",
  "The country and its special rule. You build from a stock (coins next to the tools). After each day you get supplies.",
);
export const TIP_DAY = L(
  "Ziel: Halte 7 Tage durch, ohne Blackout und unter dem CO₂-Budget. Nach jedem Tag wählst du ein Upgrade.\n\nDie Uhr zählt die Spielzeit: Abends brauchen Wohngebiete am meisten Strom, nachts liefert Solar nichts.",
  "Goal: last 7 days without a blackout and within the CO₂ budget. After each day you pick an upgrade.\n\nThe clock shows game time: residential areas need the most power in the evening, solar delivers nothing at night.",
);
export const TIP_WEATHER_PHONE = L(
  `Wetter jetzt, in Prozent der vollen Leistung. Der Wind ändert sich langsam, die Sonne folgt der Uhrzeit.\n\nDie Vorschau zeigt die nächsten 24 Stunden: blaue Balken Wind, gelbe Kurve Sonne, grau die Dunkelflaute. Kommt eine Flaute, rechtzeitig Speicher füllen.`,
  `Weather now, in percent of full output. The wind changes slowly, the sun follows the clock.\n\nThe forecast shows the next 24 hours: blue bars wind, yellow curve sun, gray the dark lull. If a lull is coming, fill your storage in time.`,
);
export const TIP_WEATHER = L(
  `Wetter jetzt, in Prozent der vollen Leistung. Der Wind ändert sich langsam, die Sonne folgt der Uhrzeit.\n\nDie Vorschau zeigt die nächsten 24 Stunden: blaue Balken Wind, gelbe Kurve Sonne, grau die Dunkelflaute. \n\nDarunter der Bedarf: dunkel die Industrie (rund um die Uhr gleich), gelb die Wohngebiete (viel am Morgen und Abend), rot die höchste Stunde. Eine rote Linie zeigt, wann ein neues Gebiet kommt. Kommt eine Flaute, rechtzeitig Speicher füllen.`,
  `Weather now, in percent of full output. The wind changes slowly, the sun follows the clock.\n\nThe forecast shows the next 24 hours: blue bars wind, yellow curve sun, gray the dark lull. \n\nBelow it the demand: dark is industry (the same all day), yellow residential areas (high in the morning and evening), red the highest hour. A red line shows when a new area comes. If a lull is coming, fill your storage in time.`,
);
export const SPEED_LABELS = [L("Pause", "Pause"), L("0,5×", "0.5×"), "1×", "2×"] as const;
export const SPEED_TIPS = [
  L("Pause (Leertaste): In Ruhe planen und bauen, die Zeit steht.", "Pause (Space): plan and build in peace, time stands still."),
  L("Halbes Tempo.", "Half speed."),
  L("Normales Tempo: ein Tag dauert 2,5 Minuten.", "Normal speed: a day takes 2.5 minutes."),
  L("Doppeltes Tempo.", "Double speed."),
] as const;
const ct = Config.ctText;
export const TIP_PRICE = L(
  `Strompreis: Jeder Bau treibt ihn hoch (kleine Zahl am Werkzeug, in ct/kWh). Danach fällt er jede Stunde wieder: bei viel Wind und Sonne schnell, in der Flaute langsam.\n\nGrundpreis ${ct(Config.PRICE_BASE)} ct/kWh, Obergrenze ${ct(Config.PRICE_MAX)} ct/kWh: Dann gehen erst mal kein neues Kraftwerk (Wind, Sonne, Gas, Kohle), kein Elektrolyseur, keine Bürger-PV und kein Abschalten, bis er genug gefallen ist. Umspannwerke und Speicher gehen immer.\n\nTrassen kosten nach Länge: kurze wenig, lange viel. Auch sie gehen immer, heben den Preis aber über die Obergrenze. Dann dauert es länger, bis der Rest wieder geht.\n\nEin altes Kraftwerk abschalten: +${ct(Config.PRICE_SHUTDOWN)} ct/kWh. Abreißen senkt den Preis um die Hälfte von dem, was der Bau gekostet hat.`,
  `Power price: every build pushes it up (the small number on the tool, in ct/kWh). Then it falls again every hour: fast with much wind and sun, slowly in a lull.\n\nBase price ${ct(Config.PRICE_BASE)} ct/kWh, limit ${ct(Config.PRICE_MAX)} ct/kWh: then no new power plant (wind, sun, gas, coal), electrolyser, citizen PV or shutdown until it has fallen enough. Substations and storage always work.\n\nLines cost by length: short ones little, long ones a lot. They always work too, but push the price above the limit. Then the rest has to wait longer.\n\nShutting down an old plant: +${ct(Config.PRICE_SHUTDOWN)} ct/kWh. Demolishing lowers the price by half of what the build added.`,
);
export const TIP_CO2 = L(
  "CO₂-Budget der Woche: so viel ist schon verbraucht. Jede GWh Kohlestrom kostet Budget. Bei 100 % ist das Spiel verloren.\n\nZiel: Kohle nur laufen lassen, wenn Wind, Sonne und Speicher nicht reichen. Ein neues Kohlekraftwerk kann einen Engpass überbrücken, kostet aber Budget.",
  "The week's CO₂ budget: this much is used up already. Every GWh of coal power costs budget. At 100 % you lose the game.\n\nGoal: only run coal when wind, sun and storage are not enough. A new coal plant can bridge a shortage, but it costs budget.",
);
const ecoLo = Math.round(Config.ECO_LOW * 100);
const ecoHi = Math.round(Config.ECO_HIGH * 100);
const [ch0, ch1, ch2] = [Config.ECO_CHOICES[0], Config.ECO_CHOICES[1], Config.ECO_CHOICES[2]];
export const TIP_ECO = L(
  `Ökostrom-Anteil heute: so viel des heute gelieferten Stroms kam aus Wind, Sonne und Speichern.\n\nDie hellen Striche zeigen den Korridor (${ecoLo}–${ecoHi} %). Wie der Tag endet, bestimmt die Wahl am Abend:\n· unter ${ecoLo} %: nur ${ch0} Verbesserungen\n· ${ecoLo}–${ecoHi} %: ${ch1} Verbesserungen\n· über ${ecoHi} %: ${ch2} Verbesserungen und doppelter Nachschub\n\nTag 1 zählt noch nicht.`,
  `Green power share today: how much of the power delivered today came from wind, sun and storage.\n\nThe light marks show the corridor (${ecoLo}–${ecoHi} %). How the day ends decides the evening choice:\n· below ${ecoLo} %: only ${ch0} upgrades\n· ${ecoLo}–${ecoHi} %: ${ch1} upgrades\n· above ${ecoHi} %: ${ch2} upgrades and double supplies\n\nDay 1 does not count yet.`,
);
export const KEY_HINT = L(
  "Esc: zurück zum Auswählen · Z: zurück\nRechtsklick: abreißen\nLeertaste: Pause · Tab: Zahlen",
  "Esc: back to Select · Z: undo\nRight-click: demolish\nSpace: Pause · Tab: numbers",
);

/** menu.gd _build_top_bar: [text, tooltip]. */
export const TOP_TIPS = {
  feedback: L("Fehler, Ideen, Balancing an das Team schicken (pausiert das Spiel)", "Send bugs, ideas, balancing to the team (pauses the game)"),
  credits: L("Schriften, Klänge, Engine", "Fonts, sounds, engine"),
  menu: L("Speichern, neues Spiel, Ton (pausiert das Spiel)", "Save, new game, sound (pauses the game)"),
  fullscreen: L("Ganzer Bildschirm (nochmal tippen: zurück)", "Full screen (tap again: back)"),
  achievements: L("Was du in diesem Spiel erreicht hast und was noch geht", "What you reached in this game and what is still open"),
} as const;
