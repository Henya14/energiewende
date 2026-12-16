// The pure, static parts of scripts/ui/hud.gd: tool list, tool help, wind
// words, the eco line of the evening dialog, the font fitting rule and the
// tooltip wrapping. No DOM; the HTML interface (src/ui) imports these.
import * as Config from "../sim/config";
import { formatFixed, roundi } from "../sim/gdmath";
import type { Tool } from "./api";
import * as Geo from "../sim/geo";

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
  { id: "select", label: "Auswählen", key: "", shortcut: "0" },
  { id: "line_small", label: "Kleine Trasse", key: "line_small", shortcut: "1" },
  { id: "line_big", label: "HGÜ-Trasse", key: "line_big", shortcut: "2" },
  { id: "wind", label: "Windpark", key: "wind", shortcut: "3" },
  { id: "solar", label: "Solarpark", key: "solar", shortcut: "4" },
  { id: "battery", label: "Speicher", key: "battery", shortcut: "5" },
  { id: "hub", label: "Umspannwerk", key: "hub", shortcut: "6" },
  { id: "buerger_pv", label: "Bürger-PV", key: "buerger_pv", shortcut: "7" },
  { id: "coal", label: "Kohlekraftwerk", key: "coal", shortcut: "8" },
  // Play-test 4: the gas plant; the number keys stay as they were.
  { id: "gas", label: "Gaskraftwerk", key: "gas", shortcut: "G" },
  { id: "demolish", label: "Abreißen", key: "", shortcut: "9" },
];

/** hud.gd CARD_ICONS: upgrade / supply id -> icon name ("+" = research). */
export const CARD_ICONS: Readonly<Record<string, string>> = {
  s_wind: "wind", wind: "wind", wind_research: "wind+",
  s_solar: "solar", solar: "solar", solar_research: "solar+",
  s_lines: "line", big_line: "big_line", cables: "cable",
  s_battery: "battery", battery: "battery", hubs: "hub",
  buerger_pv: "roof", grant: "coin", gas: "gas",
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
  if (w >= 0.65) return { word: "stark", color: Config.C_WIND };
  if (w >= 0.35) return { word: "mittel", color: Config.C_AMBER };
  return { word: "schwach", color: Config.C_DANGER };
}

/** "Wind in 6 h: 40 % · flaut ab" (no arrows: the fonts have none). */
export function windForecast(now: number, later: number): string {
  let trend = "bleibt";
  if (later > now + 0.1) trend = "frischt auf";
  else if (later < now - 0.1) trend = later < 0.35 ? "flaut ab" : "lässt nach";
  return `Wind in ${Math.trunc(Config.WIND_FORECAST_HOURS)} h: ${roundi(later * 100)} % · ${trend}`;
}

/** The line under "Tag N geschafft": how green the day was and what it means. */
export function ecoSummary(finishedDay: number, share: number, tier: number, co2Day = 0.0): string {
  const pct = roundi(share * 100.0);
  const low = roundi(Config.ECO_LOW * 100.0);
  const high = roundi(Config.ECO_HIGH * 100.0);
  const co2 = `CO₂ heute: ${roundi(co2Day * 100.0)} % vom Tagesbudget`;
  if (finishedDay < Config.ECO_FROM_DAY) {
    return `Ökostrom heute: ${pct} %, ${co2}. Ab Tag ${Config.ECO_FROM_DAY} zählt beides: unter ${low} % Ökostrom gibt es weniger Auswahl, über ${high} % mehr. Mehr CO₂ als das Tagesbudget kostet eine Stufe.`;
  }
  let over = "";
  if (co2Day > Config.ECO_CO2_DAY_LIMIT) over = ` Zu viel CO₂ (${co2.startsWith("CO₂ heute: ") ? co2.slice("CO₂ heute: ".length) : co2}): eine Stufe weniger.`;
  switch (tier) {
    case Config.EcoTier.LOW:
      return `Ökostrom heute: ${pct} %: nur ${Config.ECO_CHOICES[tier]} Verbesserungen zur Auswahl.${over}`;
    case Config.EcoTier.HIGH:
      return `Ökostrom heute: ${pct} %, ${co2}: ${Config.ECO_CHOICES[tier]} Verbesserungen zur Auswahl und doppelter Nachschub.`;
  }
  return `Ökostrom heute: ${pct} % (Korridor ${low}–${high} %): ${Config.ECO_CHOICES[tier]} Verbesserungen zur Auswahl.${over}`;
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
  let supply = "NACHSCHUB · wähle 1";
  if (tier === Config.EcoTier.HIGH && finishedDay >= Config.ECO_FROM_DAY) supply += " · Öko-Bonus: doppelt";
  return [supply, "VERBESSERUNG · wähle 1"];
}

export interface ToolHelp {
  title: string;
  text: string;
}

/** Title and text for a tool: the info card and the tooltip use the same words. */
export function toolHelp(tool: string): ToolHelp {
  switch (tool) {
    case "select":
      return { title: "Auswählen", text: "Klicke auf ein Gebiet, ein Kraftwerk oder eine Trasse, um Details zu sehen. Ein Klick ins Leere hebt die Auswahl auf.\n\nVerschieben: ein eigenes Bauwerk anfassen und an den neuen Platz ziehen.\n\nZum Bauen links ein Werkzeug wählen (1–9). Nochmal klicken oder Esc: zurück zum Auswählen." };
    case "line_small":
      return { title: "Kleine Trasse", text: "Von einem Punkt zum anderen ziehen. Günstig, aber wenig Kapazität und mehr Verlust auf langen Strecken. Bis zu 3 Trassen nebeneinander." };
    case "line_big":
      return { title: "Große Trasse (HGÜ)", text: "Viel Kapazität und halber Verlust: gut für den langen Weg von Nord nach Süd.\n\nAuf eine kleine Trasse klicken: zur großen aufwerten. Die kleine kommt zurück in den Vorrat." };
    case "wind":
      return { title: "Windpark", text: "Auf die Karte klicken. Türkise Zonen: viel Wind, je 4 Plätze. Parks nah beieinander verbinden sich selbst. Auf See nur in den Offshore-Zonen." };
    case "solar":
      return { title: "Solarpark", text: "Auf die Karte klicken. Gelbe Zonen: viel Sonne, je 4 Plätze. Parks nah beieinander verbinden sich selbst. Nachts kein Strom." };
    case "battery":
    {
      // Only what this country allows: offshore zones, or the Pumpspeicher rule (Österreich).
      let text = "Lädt mit Ökostrom, der sonst abgeregelt würde, und hilft abends und nachts.";
      if (Geo.zones().some((z) => z.offshore ?? false)) text += " Geht auch auf See in den Offshore-Zonen, direkt neben den Windparks.";
      if (Geo.country().rule === "pumped") text += " Im Gebirge wird er zum Pumpspeicher und fasst dreimal so viel.";
      return { title: "Speicher", text };
    }
    case "hub":
      return { title: "Umspannwerk", text: "Verteilt kostenlos: verbindet sich ohne Trasse mit Städten in der Nähe und mit Parks und Speichern direkt daneben. Auf eine Trasse gesetzt, teilt es sie und versorgt die Orte daneben mit.\n\nTrassen an einem Umspannwerk verlieren nur halb so viel Strom. Auch zum Verzweigen und um Gebirge herum." };
    case "buerger_pv":
      return { title: "Bürger-PV", text: "Auf ein Wohngebiet klicken: Solar auf den Dächern senkt den Bedarf am Tag." };
    case "coal":
      return { title: "Kohlekraftwerk", text: `Auf die Karte klicken. Liefert ${formatFixed(Config.NEW_COAL_RATED, 0)} GW, Tag und Nacht, egal wie das Wetter ist. Jede GWh Kohlestrom verbraucht CO₂-Budget.\n\nGut, um eine große Stadt zu überbrücken, bis genug Wind, Sonne und Speicher da sind. Danach abreißen.` };
    case "gas":
      return { title: "Gaskraftwerk", text: `Auf die Karte klicken. Flüssiggas (LNG): liefert ${formatFixed(Config.RATED[Config.Kind.GAS], 0)} GW, sobald Wind, Sonne, Speicher und Import nicht reichen, vor der Kohle. Jede GWh Gasstrom verbraucht ${Math.round(Config.GAS_CO2_PER_GWH * 100)} % von dem CO₂ einer GWh Kohlestrom.\n\nDie Reserve für die Dunkelflaute.` };
    case "demolish":
      return { title: "Abreißen", text: "Trasse oder Kraftwerk anklicken. Der Vorrat (oder die Hälfte des Preises) kommt zurück.\n\nAuf einem Wohngebiet mit Bürger-PV: nimmt ein Paket wieder ab, es kommt zurück in den Vorrat." };
  }
  return { title: "", text: "" };
}

/** Tooltip of the undo button (hud.gd refresh). */
export function undoTip(undoLabel: string): string {
  if (undoLabel === "") return "Nichts zum Zurücknehmen";
  return wrap(`Nimmt zurück: ${undoLabel}.\nGeht für Aktionen der letzten ${Math.trunc(Config.UNDO_HOURS)} Spielstunden. In der Pause vergeht keine Zeit.`, 46);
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
