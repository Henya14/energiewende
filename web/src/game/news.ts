// "Was ist neu": one card after an update, for players who played before.
// Henrik, 2026-12-16: "kannst auch ein whats new popup machen?"
//
// Storage: one key holds the id of the newest entry seen. The card is marked
// seen when it opens (one setItem). If that write fails, the card only comes
// again on the next visit; two tabs at once both show it and both write the
// same id: harmless either way. A first visit (nothing stored by the game yet)
// shows no card but stores the newest id too: everything is new then, and the
// next visit must not list changes this player never saw the old way of.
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
    id: "2026-12-16",
    date: "16. Dezember 2026",
    items: [
      { title: "Gaskraftwerk", text: "Flüssiggas (LNG), 3 GW: springt vor der Kohle ein und hat halb so viel CO₂. Jedes Land startet mit einem. Taste G." },
      { title: "Dunkelflaute an Tag 5", text: "36 Stunden kaum Wind und Sonne, vorher angekündigt. Speicher und Reserven einplanen." },
      { title: "Kleine Trassen tragen mehr", text: "Eine kleine Trasse reicht für jede kleine Stadt. Zwei kleine lassen sich gegen eine HGÜ tauschen." },
      { title: "Bauwerke verschieben", text: "Ein eigenes Bauwerk anfassen und an den neuen Platz ziehen. Oder in der Info-Karte auf „Verschieben“ und dann auf den neuen Platz tippen." },
      { title: "Umspannwerk", text: "Halbiert den Verlust auf langen Trassen und bindet Speicher daneben an." },
      { title: "Exportweltmeister", text: "Neuer Erfolg: Liefere an einem Tag die Hälfte des Export-Limits ins Ausland. Bronze für 1 Exporttag, Silber für 3, Gold für 5." },
      { title: "Härtere Bewertung", text: "Die volle Punktzahl gibt es nur noch für eine richtig gute Woche. Jeder Teil zeigt, wo die vollen Punkte anfangen." },
      { title: "Länder", text: "Deutschland: Import aus Frankreich und Benelux. Österreich: Kohle in Voitsberg, Pumpspeicher im Gebirge lassen sich anschließen. Jedes Land startet mit einem eigenen Vorrat." },
      { title: "Mehr Gefühl", text: "Erfolge erscheinen groß über der Karte, mit Klang. Versorgungsringe und Strom auf den Trassen leuchten. Die Musik wechselt zwischen mehreren Stücken." },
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
