// Tooltip and label words of the left panel and the top buttons (hud.gd
// _build_left, menu.gd _build_top_bar). The tooltip box wraps by itself.
import * as Config from "../sim/config";

/** Play-test 4: the announced Dunkelflaute. */
export const TIP_LULL = `Dunkelflaute: ${Config.LULL_HOURS} Stunden kaum Wind (${Math.round(Config.LULL_WIND * 100)} %) und wenig Sonne (${Math.round(Config.LULL_SUN * 100)} %). Vorher Speicher füllen; Import, Kohle und Gas müssen tragen.`;

/** The trade button next to the build tools (play-test 4). */
export const TRADE_LABEL = `Tausch ${Config.TRADE_SMALL_FOR_BIG}→1`;
export const TRADE_TIP = `Tauschen: ${Config.TRADE_SMALL_FOR_BIG} kleine Trassen aus dem Vorrat gegen 1 HGÜ-Trasse. Mit Z zurücknehmen.`;

export const TIP_MODE =
  "Das Land und seine Spezialregel. Du baust aus einem Vorrat (Münzen neben den Werkzeugen). Nach jedem Tag gibt es Nachschub.";
export const TIP_DAY =
  "Ziel: Halte 7 Tage durch, ohne Blackout und unter dem CO₂-Budget. Nach jedem Tag wählst du ein Upgrade.\n\nDie Uhr zählt die Spielzeit: Abends brauchen Wohngebiete am meisten Strom, nachts liefert Solar nichts.";
export const TIP_WEATHER = `Wetter jetzt, in Prozent der vollen Leistung. Der Wind ändert sich langsam, die Sonne folgt der Uhrzeit.\n\nDie Vorschau zeigt den Wind in ${Math.trunc(Config.WIND_FORECAST_HOURS)} Stunden: Kommt eine Flaute, rechtzeitig Speicher füllen.`;
export const SPEED_LABELS = ["Pause", "0,5×", "1×", "2×"] as const;
export const SPEED_TIPS = [
  "Pause (Leertaste): In Ruhe planen und bauen, die Zeit steht.",
  "Halbes Tempo.",
  "Normales Tempo: ein Tag dauert 2,5 Minuten.",
  "Doppeltes Tempo.",
] as const;
export const TIP_CO2 =
  "CO₂-Budget der Woche: so viel ist schon verbraucht. Jede GWh Kohlestrom kostet Budget. Bei 100 % ist das Spiel verloren.\n\nZiel: Kohle nur laufen lassen, wenn Wind, Sonne und Speicher nicht reichen. Ein neues Kohlekraftwerk kann einen Engpass überbrücken, kostet aber Budget.";
export const TIP_ECO = `Ökostrom-Anteil heute: so viel des heute gelieferten Stroms kam aus Wind, Sonne und Speichern.\n\nDie hellen Striche zeigen den Korridor (${Math.round(Config.ECO_LOW * 100)}–${Math.round(Config.ECO_HIGH * 100)} %). Wie der Tag endet, bestimmt die Wahl am Abend:\n· unter ${Math.round(Config.ECO_LOW * 100)} %: nur ${Config.ECO_CHOICES[0]} Verbesserungen\n· ${Math.round(Config.ECO_LOW * 100)}–${Math.round(Config.ECO_HIGH * 100)} %: ${Config.ECO_CHOICES[1]} Verbesserungen\n· über ${Math.round(Config.ECO_HIGH * 100)} %: ${Config.ECO_CHOICES[2]} Verbesserungen und doppelter Nachschub\n\nTag 1 zählt noch nicht.`;
export const KEY_HINT = "Esc: zurück zum Auswählen · Z: zurück\nRechtsklick: abreißen\nLeertaste: Pause · Tab: Zahlen";

/** menu.gd _build_top_bar: [text, tooltip]. */
export const TOP_TIPS = {
  feedback: "Fehler, Ideen, Balancing an das Team schicken (pausiert das Spiel)",
  credits: "Schriften, Klänge, Engine",
  menu: "Speichern, neues Spiel, Ton (pausiert das Spiel)",
  fullscreen: "Ganzer Bildschirm (nochmal tippen: zurück)",
} as const;
