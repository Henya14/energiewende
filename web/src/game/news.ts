// "Was ist neu": one card after an update, for players who played before.
// Henrik, 2026-12-16: "kannst auch ein whats new popup machen?"
//
// Storage: one key holds the id of the newest entry seen. The card is marked
// seen when it opens (one setItem). If that write fails, the card only comes
// again on the next visit; two tabs at once both show it and both write the
// same id: harmless either way. A first visit (nothing stored by the game yet)
// shows no card but stores the newest id too: everything is new then, and the
// next visit must not list changes this player never saw the old way of.
import { L } from "../i18n";
import { HIGHSCORE_KEY } from "./highscores";
import { SAVE_KEY, SETTINGS_KEY, readText, writeText, type StorageLike } from "./storage";

export const NEWS_KEY = "energiewende.news.v1";

export interface NewsItem {
  title: string;
  text: string;
}

export interface NewsEntry {
  /** Sorts by date: a newer entry has a larger id. */
  id: string;
  date: string;
  items: NewsItem[];
}

/** Newest first. Add a new entry on top for the next update. */
export const NEWS: readonly NewsEntry[] = [
  {
    // Same day as the entry below, which was already live: a new id, so
    // players who saw that one still get this card.
    id: "2026-12-16b",
    date: L("16. Dezember 2026", "December 16, 2026"),
    items: [
      { title: L("Englisch", "English"), text: L("Das Spiel gibt es jetzt auch auf Englisch. Umschalten mit dem Knopf „English“ auf dem Startbildschirm oder im Menü.", "The game now speaks English too. Switch with the “Deutsch” button on the start screen or in the menu.") },
      { title: L("Verschieben per Ziehen", "Drag to move"), text: L("Ein eigenes Bauwerk anfassen und an den neuen Platz ziehen. Ein Hinweis oben auf der Karte sagt, was gerade passiert.", "Grab one of your buildings and drag it to its new spot. A hint at the top of the map says what is going on.") },
    ],
  },
  {
    id: "2026-12-16",
    date: L("16. Dezember 2026", "December 16, 2026"),
    items: [
      { title: L("Gaskraftwerk", "Gas plant"), text: L("Flüssiggas (LNG), 3 GW: springt vor der Kohle ein und hat halb so viel CO₂. Jedes Land startet mit einem. Taste G.", "Liquefied gas (LNG), 3 GW: steps in before coal with half the CO₂. Every country starts with one. Key G.") },
      { title: L("Dunkelflaute an Tag 5", "Dark lull on day 5"), text: L("36 Stunden kaum Wind und Sonne, vorher angekündigt. Speicher und Reserven einplanen.", "36 hours with hardly any wind or sun, announced ahead. Plan storage and reserves.") },
      { title: L("Kleine Trassen tragen mehr", "Small lines carry more"), text: L("Eine kleine Trasse reicht für jede kleine Stadt. Zwei kleine lassen sich gegen eine HGÜ tauschen.", "One small line is enough for any small city. Trade two small lines for one HVDC.") },
      { title: L("Bauwerke verschieben", "Move buildings"), text: L("Ein eigenes Bauwerk anfassen und an den neuen Platz ziehen. Oder in der Info-Karte auf „Verschieben“ und dann auf den neuen Platz tippen.", "Grab one of your buildings and drag it to its new spot. Or tap “Move” on the info card, then tap the new spot.") },
      { title: L("Umspannwerk", "Substation"), text: L("Halbiert den Verlust auf langen Trassen und bindet Speicher daneben an.", "Halves the loss on long lines and connects storage next to it.") },
      { title: L("Exportweltmeister", "Export Champion"), text: L("Neuer Erfolg: Liefere an einem Tag die Hälfte des Export-Limits ins Ausland. Bronze für 1 Exporttag, Silber für 3, Gold für 5.", "New achievement: deliver half the export limit abroad in one day. Bronze for 1 export day, Silver for 3, Gold for 5.") },
      { title: L("Härtere Bewertung", "Tougher rating"), text: L("Die volle Punktzahl gibt es nur noch für eine richtig gute Woche. Jeder Teil zeigt, wo die vollen Punkte anfangen.", "Full points now only for a really good week. Each part shows where full points start.") },
      { title: L("Länder", "Countries"), text: L("Deutschland: Import aus Frankreich und Benelux. Österreich: Kohle in Voitsberg, Pumpspeicher im Gebirge lassen sich anschließen. Jedes Land startet mit einem eigenen Vorrat.", "Germany: imports from France and Benelux. Austria: coal in Voitsberg, and you can connect pumped storage in the mountains. Every country starts with its own stock.") },
      { title: L("Mehr Gefühl", "More feel"), text: L("Erfolge erscheinen groß über der Karte, mit Klang. Versorgungsringe und Strom auf den Trassen leuchten. Die Musik wechselt zwischen mehreren Stücken.", "Achievements show up big over the map, with sound. Supply rings and power on the lines glow. The music switches between several tracks.") },
    ],
  },
];

/** Entries newer than the last one seen; none on a first visit or without storage. */
export function unseenNews(storage: StorageLike | null): NewsEntry[] {
  if (storage === null) return [];
  const seen = readText(storage, NEWS_KEY);
  if (seen === null) {
    const played = [SAVE_KEY, SETTINGS_KEY, HIGHSCORE_KEY].some((k) => readText(storage, k) !== null);
    if (!played) return [];
    return NEWS.slice(0, 1);
  }
  return NEWS.filter((e) => e.id > seen);
}

/** At page start: the entries to show (none on a first visit), and every
 * entry counts as seen from now on. */
export function takeUnseenNews(storage: StorageLike | null): NewsEntry[] {
  const news = unseenNews(storage);
  if (storage !== null && (news.length > 0 || readText(storage, NEWS_KEY) === null)) markNewsSeen(storage);
  return news;
}

/** Remember the newest entry as seen (one write; a failure is ignored, see above). */
export function markNewsSeen(storage: StorageLike | null): void {
  if (storage === null || NEWS.length === 0) return;
  writeText(storage, NEWS_KEY, NEWS[0].id);
}
