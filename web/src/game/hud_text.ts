// The pure, static parts of scripts/ui/hud.gd: tool list, tool help, wind
// words, the eco line of the evening dialog, the font fitting rule and the
// tooltip wrapping. No DOM; the HTML interface (src/ui) imports these.
import * as Config from "../sim/config";
import { formatFixed, roundi } from "../sim/gdmath";
import type { Tool } from "./api";
import * as Geo from "../sim/geo";
import { mapHasRule, upgradeTitle } from "../sim/rules";
import { L } from "../i18n";

export interface ToolDef {
  id: Tool;
  /** Button text. */
  label: string;
  /** Inventory key ("" = the tool uses nothing). */
  key: string;
  /** Shortcut key. */
  shortcut: string;
}

/** hud.gd TOOLS: [id, label, inventory key, shortcut]. Keys 1-9 pick TOOLS[1..9], 0 select. */
export const TOOLS: readonly ToolDef[] = [
  { id: "select", label: L("Auswählen", "Select"), key: "", shortcut: "0" },
  { id: "line_small", label: L("Kleine Trasse", "Small line"), key: "line_small", shortcut: "1" },
  // Play-test 4: the middle line; the number keys stay as they were.
  { id: "line_medium", label: L("Mittlere Trasse", "Middle line"), key: "line_medium", shortcut: "M" },
  { id: "line_big", label: L("HGÜ-Trasse", "HVDC line"), key: "line_big", shortcut: "2" },
  { id: "wind", label: L("Windpark", "Wind farm"), key: "wind", shortcut: "3" },
  { id: "solar", label: L("Solarpark", "Solar farm"), key: "solar", shortcut: "4" },
  { id: "battery", label: L("Speicher", "Storage"), key: "battery", shortcut: "5" },
  { id: "hub", label: L("Umspannwerk", "Substation"), key: "hub", shortcut: "6" },
  { id: "buerger_pv", label: L("Bürger-PV", "Rooftop solar"), key: "buerger_pv", shortcut: "7" },
  { id: "coal", label: L("Kohlekraftwerk", "Coal plant"), key: "coal", shortcut: "8" },
  // Play-test 4: the gas plant; the number keys stay as they were.
  { id: "gas", label: L("Gaskraftwerk", "Gas plant"), key: "gas", shortcut: "G" },
  // Roadmap r3: Wasserstoff aus Überschuss.
  { id: "electrolyser", label: L("Elektrolyseur", "Electrolyser"), key: "electrolyser", shortcut: "E" },
  { id: "demolish", label: L("Abreißen", "Demolish"), key: "", shortcut: "9" },
];

/** hud.gd CARD_ICONS: upgrade / supply id -> icon name ("+" = research). */
export const CARD_ICONS: Readonly<Record<string, string>> = {
  r_gas: "gas", r_battery: "battery",
  s_wind: "wind", wind: "wind", wind_research: "wind+",
  s_solar: "solar", solar: "solar", solar_research: "solar+",
  s_lines: "line", big_line: "big_line", mid_lines: "mid_line", cables: "cable", superconductor: "big_line",
  s_battery: "battery", battery: "battery", hubs: "hub",
  buerger_pv: "roof", grant: "coin", gas: "gas",
  deal_coal: "coal", deal_modules: "solar", deal_offshore: "wind", deal_lease: "battery", deal_gas: "gas", deal_permit: "big_line", s_h2: "h2",
};

/** Largest font size from base down to minSize at which every word fits width.
 * `measure(word, size)` gives a word's width in pixels at that font size
 * (null measure: base, like Godot with no font). */
export function fitFontSize(
  measure: ((word: string, size: number) => number) | null,
  text: string,
  width: number,
  base: number,
  minSize: number,
): number {
  if (measure === null || width <= 1.0) return base;
  const words = text.replaceAll("\n", " ").split(" ").filter((w) => w !== "");
  let size = base;
  while (size > minSize) {
    let widest = 0.0;
    for (const w of words) widest = Math.max(widest, measure(w, size));
    if (widest <= width) break;
    size -= 1;
  }
  return size;
}

export interface WindLevel {
  /** "stark" | "mittel" | "schwach" */
  word: string;
  /** css colour */
  color: string;
}

/** hud.gd WindStrip.level: the word and colour for a wind share 0..1. */
export function windLevel(w: number): WindLevel {
  if (w >= 0.65) return { word: L("stark", "high"), color: Config.C_WIND };
  if (w >= 0.35) return { word: L("mittel", "medium"), color: Config.C_AMBER };
  return { word: L("schwach", "low"), color: Config.C_DANGER };
}

/** "Wind in 6 h: 40 % · flaut ab" (no arrows: the fonts have none). */
export function windForecast(now: number, later: number): string {
  return `Wind in ${Math.trunc(Config.WIND_FORECAST_HOURS)} h: ${roundi(later * 100)} % · ${windTrend(now, later)}`;
}

/** "frischt auf", "bleibt", "lässt nach", "flaut ab". */
export function windTrend(now: number, later: number): string {
  if (later > now + 0.1) return L("frischt auf", "picking up");
  if (later < now - 0.1) return later < 0.35 ? L("flaut ab", "dying down") : L("lässt nach", "easing");
  return L("bleibt", "steady");
}

/** The line under "Tag N geschafft": how green the day was and what it means. */
export function ecoSummary(finishedDay: number, share: number, tier: number, co2Day = 0.0): string {
  const pct = roundi(share * 100.0);
  const low = roundi(Config.ECO_LOW * 100.0);
  const high = roundi(Config.ECO_HIGH * 100.0);
  const co2Pct = roundi(co2Day * 100.0);
  const co2 = L(`CO₂ heute: ${co2Pct} % vom Tagesbudget`, `CO₂ today: ${co2Pct} % of the daily budget`);
  const from = Config.ECO_FROM_DAY;
  if (finishedDay < from) {
    return L(
      `Ökostrom heute: ${pct} %, ${co2}. Ab Tag ${from} zählt beides: unter ${low} % Ökostrom gibt es weniger Auswahl, über ${high} % mehr. Mehr CO₂ als das Tagesbudget kostet eine Stufe.`,
      `Green power today: ${pct} %, ${co2}. From day ${from} both count: below ${low} % green power you get fewer choices, above ${high} % more. More CO₂ than the daily budget costs one tier.`,
    );
  }
  let over = "";
  if (co2Day > Config.ECO_CO2_DAY_LIMIT) over = L(` Zu viel CO₂ (${co2Pct} % vom Tagesbudget): eine Stufe weniger.`, ` Too much CO₂ (${co2Pct} % of the daily budget): one tier down.`);
  const n = Config.ECO_CHOICES[tier];
  switch (tier) {
    case Config.EcoTier.LOW:
      return L(`Ökostrom heute: ${pct} %: nur ${n} Verbesserungen zur Auswahl.${over}`, `Green power today: ${pct} %: only ${n} upgrades to choose from.${over}`);
    case Config.EcoTier.HIGH:
      return L(`Ökostrom heute: ${pct} %, ${co2}: ${n} Verbesserungen zur Auswahl und doppelter Nachschub.`, `Green power today: ${pct} %, ${co2}: ${n} upgrades to choose from and double supplies.`);
  }
  return L(`Ökostrom heute: ${pct} % (Korridor ${low}–${high} %): ${n} Verbesserungen zur Auswahl.${over}`, `Green power today: ${pct} % (corridor ${low}–${high} %): ${n} upgrades to choose from.${over}`);
}

/** Colour of the eco line (hud.gd show_upgrades): red below, green above the corridor. */
export function ecoSummaryColor(finishedDay: number, tier: number): string {
  if (finishedDay < Config.ECO_FROM_DAY) return Config.C_INK;
  if (tier === Config.EcoTier.LOW) return Config.C_DANGER;
  if (tier === Config.EcoTier.HIGH) return Config.C_GREEN;
  return Config.C_INK;
}

/** Section headings of the evening dialog (hud.gd show_upgrades). */
export function upgradeHeads(finishedDay: number, tier: number): [string, string] {
  let supply = L("NACHSCHUB · wähle 1", "SUPPLIES · pick 1");
  if (tier === Config.EcoTier.HIGH && finishedDay >= Config.ECO_FROM_DAY) supply += L(" · Öko-Bonus: doppelt", " · Green bonus: double");
  return [supply, L("VERBESSERUNG · wähle 1", "UPGRADE · pick 1")];
}

export interface ToolHelp {
  title: string;
  text: string;
}

/** Title and text for a tool: the info card and the tooltip use the same words. */
/** Play-test 5: the bend of a line follows the drag; F flips it. */
function bendHelp(): string {
  return L(
    "\n\nKnick: durch die gewünschte Ecke ziehen, oder beim Ziehen F drücken.",
    "\n\nBend: drag through the corner you want, or press F while dragging.",
  );
}

export function toolHelp(tool: string): ToolHelp {
  const h = _toolHelp(tool);
  if (tool === "line_small" || tool === "line_medium" || tool === "line_big") return { ...h, text: h.text + bendHelp() };
  return h;
}

function _toolHelp(tool: string): ToolHelp {
  switch (tool) {
    case "select":
      return {
        title: L("Auswählen", "Select"),
        text: L(
          "Klicke auf ein Gebiet, ein Kraftwerk oder eine Trasse, um Details zu sehen. Ein Klick ins Leere hebt die Auswahl auf.\n\nVerschieben: ein eigenes Bauwerk anfassen und an den neuen Platz ziehen (Kohle- und Gaskraftwerke bleiben stehen).\n\nZum Bauen links ein Werkzeug wählen (1–9). Nochmal klicken oder Esc: zurück zum Auswählen.",
          "Click an area, a plant or a line to see details. Click empty space to clear the selection.\n\nMove: grab one of your own buildings and drag it to its new spot (coal and gas plants stay put).\n\nTo build, pick a tool on the left (1–9). Click it again or press Esc: back to Select.",
        ),
      };
    case "line_small":
      return {
        title: L("Kleine Trasse", "Small line"),
        text: L(
          "Von einem Punkt zum anderen ziehen. Günstig, aber wenig Kapazität und mehr Verlust auf langen Strecken. Bis zu 3 Trassen nebeneinander.",
          "Drag from one point to another. Cheap, but low capacity and more loss over long distances. Up to 3 lines side by side.",
        ),
      };
    case "line_medium":
    {
      const gw = formatFixed(Config.LINE_CAPACITY_NEW[Config.LineSize.MEDIUM], 0);
      const auto = formatFixed(Config.AUTO_LINK_GW, 0);
      return {
        title: L("Mittlere Trasse", "Middle line"),
        text: L(
          `Zwischen klein und HGÜ: ${gw} GW, weniger Verlust als die kleine. Automatische Verbindungen haben immer ${auto} GW.\n\nAuf eine kleine Trasse klicken: zur mittleren aufwerten. Die kleine kommt zurück in den Vorrat.`,
          `Between small and HVDC: ${gw} GW, less loss than the small one. Automatic links always carry ${auto} GW.\n\nClick a small line to upgrade it to a middle one. The small one goes back to your stock.`,
        ),
      };
    }
    case "line_big":
    {
      const gw = formatFixed(Config.LINE_CAPACITY_NEW[Config.LineSize.BIG], 0);
      return {
        title: L("Große Trasse (HGÜ)", "Big line (HVDC)"),
        text: L(
          `Viel Kapazität (${gw} GW) und halber Verlust: gut für lange Wege von den Kraftwerken zu den Städten.\n\nAuf eine kleine oder mittlere Trasse klicken: zur großen aufwerten. Die alte kommt zurück in den Vorrat.`,
          `High capacity (${gw} GW) and half the loss: good for long ways from the plants to the cities.\n\nClick a small or middle line to upgrade it to a big one. The old one goes back to your stock.`,
        ),
      };
    }
    case "wind":
    {
      // Play-test 4: "the wind explanation only refers to Germany": the sea
      // sentence only where the country has offshore zones (not in Austria).
      let text = L(
        "Auf die Karte klicken. Türkise Zonen: viel Wind, je 4 Plätze. Parks nah beieinander verbinden sich selbst.",
        "Click the map. Turquoise zones: lots of wind, 4 spots each. Farms close together connect by themselves.",
      );
      if (hasSea()) text += L(" Auf See nur in den Offshore-Zonen.", " At sea only in the offshore zones.");
      return { title: L("Windpark", "Wind farm"), text };
    }
    case "solar":
      return {
        title: L("Solarpark", "Solar farm"),
        text: L(
          "Auf die Karte klicken. Gelbe Zonen: viel Sonne, je 4 Plätze. Parks nah beieinander verbinden sich selbst. Nachts kein Strom.",
          "Click the map. Yellow zones: lots of sun, 4 spots each. Farms close together connect by themselves. No power at night.",
        ),
      };
    case "battery":
    {
      // Only what this country allows: offshore zones, or the Pumpspeicher rule (Österreich).
      let text = L("Lädt mit Ökostrom, der sonst abgeregelt würde, und hilft abends und nachts.", "Charges with green power that would otherwise be curtailed, and helps in the evening and at night.");
      if (hasSea()) text += L(" Geht auch auf See in den Offshore-Zonen, direkt neben den Windparks.", " Also works at sea in the offshore zones, right next to the wind farms.");
      if (mapHasRule("pumped")) text += L(" Im Gebirge wird er zum Pumpspeicher und fasst doppelt so viel.", " In the mountains it becomes pumped storage and holds twice as much.");
      return { title: L("Speicher", "Storage"), text };
    }
    case "hub":
      return {
        title: L("Umspannwerk", "Substation"),
        text: L(
          `Verteilt kostenlos: verbindet sich ohne Trasse mit Städten und Gas- oder Kohlekraftwerken in der Nähe und mit Parks und Speichern direkt daneben. Auf eine Trasse gesetzt, teilt es sie und versorgt die Orte daneben mit.\n\nTrassen, die du zu einem Umspannwerk baust, tragen ${formatFixed(Config.HUB_CAPACITY_BONUS, 0)} GW mehr und verlieren nur halb so viel Strom. Auch zum Verzweigen und um Gebirge herum.`,
          `Distributes for free: connects without a line to nearby cities and gas or coal plants, and to farms and storage right next to it. Placed on a line, it splits the line and also supplies the places next to it.\n\nLines you build to a substation carry ${formatFixed(Config.HUB_CAPACITY_BONUS, 0)} GW more and lose only half as much power. Also good for branching and for going around mountains.`,
        ),
      };
    case "buerger_pv":
      return {
        title: L("Bürger-PV", "Rooftop solar"),
        text: L("Auf ein Wohngebiet klicken: Solar auf den Dächern senkt den Bedarf am Tag.", "Click a residential area: solar on the roofs lowers its demand during the day."),
      };
    case "coal":
    {
      const gw = formatFixed(Config.NEW_COAL_RATED, 0);
      return {
        title: L("Kohlekraftwerk", "Coal plant"),
        text: L(
          `Auf die Karte klicken. Liefert ${gw} GW, Tag und Nacht, egal wie das Wetter ist. Jede GWh Kohlestrom verbraucht CO₂-Budget.\n\nGut, um eine große Stadt zu überbrücken, bis genug Wind, Sonne und Speicher da sind. Danach abreißen.`,
          `Click the map. Delivers ${gw} GW, day and night, whatever the weather. Every GWh of coal power uses up CO₂ budget.\n\nGood for bridging a big city until there is enough wind, sun and storage. Demolish it afterwards.`,
        ),
      };
    }
    case "gas":
    {
      const gw = formatFixed(Config.RATED[Config.Kind.GAS], 0);
      const pct = Math.round(Config.GAS_CO2_PER_GWH * 100);
      return {
        title: L("Gaskraftwerk", "Gas plant"),
        text: L(
          `Auf die Karte klicken. Flüssiggas (LNG): liefert ${gw} GW, sobald Wind, Sonne, Speicher und Import nicht reichen, vor der Kohle. Jede GWh Gasstrom verbraucht ${pct} % von dem CO₂ einer GWh Kohlestrom.\n\nDie Reserve für die Dunkelflaute. Neben einem Umspannwerk verbindet es sich selbst.`,
          `Click the map. Liquefied gas (LNG): delivers ${gw} GW as soon as wind, sun, storage and import are not enough, before coal. Every GWh of gas power uses ${pct} % of the CO₂ of a GWh of coal power.\n\nThe reserve for the dark lull. Next to a substation it connects by itself.`,
        ),
      };
    }
    case "electrolyser":
    {
      const gw = formatFixed(Config.RATED[Config.Kind.ELECTROLYSER], 0);
      const eff = Math.round(Config.H2_EFFICIENCY * 100);
      const cap = formatFixed(Config.H2_CAP_GWH, 0);
      return {
        title: L("Elektrolyseur", "Electrolyser"),
        text: L(
          `Auf die Karte klicken, am besten neben Wind- oder Solarparks. Nimmt bis ${gw} GW Ökostrom, der sonst abgeregelt würde, und macht daraus Wasserstoff (${eff} % kommen zurück).\n\nGaskraftwerke verbrennen den Wasserstoff zuerst: ohne CO₂ und als Ökostrom. Ein gemeinsamer Speicher für das ganze Land fasst ${cap} GWh je Elektrolyseur: jeder weitere macht ihn größer und füllt ihn schneller.`,
          `Click the map, best next to wind or solar farms. Takes up to ${gw} GW of green power that would be curtailed and turns it into hydrogen (${eff} % comes back).\n\nGas plants burn the hydrogen first: CO₂-free and counted as green power. One shared store for the whole country holds ${cap} GWh per electrolyser: each extra one makes it bigger and fills it faster.`,
        ),
      };
    }
    case "demolish":
      return {
        title: L("Abreißen", "Demolish"),
        text: L(
          "Trasse oder Bauwerk anklicken. Es kommt zurück in den Vorrat, nur Kohle- und Gaskraftwerke nicht.\n\nAuf einem Wohngebiet mit Bürger-PV: nimmt ein Paket wieder ab, es kommt zurück in den Vorrat.",
          "Click a line or a building. It goes back to your stock, except coal and gas plants.\n\nOn a residential area with rooftop solar: removes one package, it goes back to your stock.",
        ),
      };
  }
  return { title: "", text: "" };
}

/** Tooltip of the undo button (hud.gd refresh). */
export function undoTip(undoLabel: string): string {
  if (undoLabel === "") return L("Nichts zum Zurücknehmen", "Nothing to undo");
  const hours = Math.trunc(Config.UNDO_HOURS);
  return wrap(
    L(
      `Nimmt zurück: ${undoLabel}.\nGeht für Aktionen der letzten ${hours} Spielstunden. In der Pause vergeht keine Zeit.`,
      `Undoes: ${undoLabel}.\nWorks for actions in the last ${hours} game hours. No time passes while paused.`,
    ),
    46,
  );
}

/** hud.gd _wrap: Godot tooltips do not wrap, so the text is wrapped by word count. */
export function wrap(text: string, width: number): string {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(" ").filter((w) => w !== "")) {
      if (line !== "" && chars(line) + 1 + chars(word) > width) {
        out.push(line);
        line = word;
      } else {
        line = line === "" ? word : line + " " + word;
      }
    }
    out.push(line);
  }
  return out.join("\n");
}

/** String.length() in Godot counts characters, not UTF-16 units. */
function chars(s: string): number {
  return [...s].length;
}

/** The country has offshore zones (Austria has none). */
function hasSea(): boolean {
  return Geo.zones().some((z) => z.offshore ?? false);
}

/** Where wind is strong in the active country, from its climate and its sea
 * zones: "Stark im Norden und auf See." in Germany, "Stark im Süden und auf
 * See." in Italy, "Stark im Norden." in Austria. */
export function windWhere(): string {
  const c = Geo.country().climate;
  const north = c.windNorth >= c.windSouth + 0.15;
  const south = c.windSouth >= c.windNorth + 0.15;
  if (hasSea()) {
    if (north) return L("Stark im Norden und auf See.", "Strong in the north and at sea.");
    if (south) return L("Stark im Süden und auf See.", "Strong in the south and at sea.");
    return L("Am stärksten auf See.", "Strongest at sea.");
  }
  if (north) return L("Stark im Norden.", "Strong in the north.");
  if (south) return L("Stark im Süden.", "Strong in the south.");
  return L("Stark in den türkisen Zonen.", "Strong in the turquoise zones.");
}

/** The title of an evening card for the active country. Play-test 4: "rewards
 * depending on the country: in Austria no offshore can be built". The package
 * stays (its wind farms work on land; the balance per country counts on it),
 * only the name fits a country without sea. */
export function cardTitle(id: string, title: string): string {
  return upgradeTitle(id, title);
}

/** The text of an evening card for the active country. Play-test 4: the wind
 * cards said "strong in the north and at sea" in every country. */
export function cardText(id: string, text: string): string {
  return id === "wind" || id === "s_wind" ? windWhere() : text;
}
