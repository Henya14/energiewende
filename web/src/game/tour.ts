// The guided first game (campaign rebalance, 2026-12-21): two of the four
// players in the statistics quit on day 1. In the very first game, in Germany,
// a short tour shows one thing at a time while the game is paused. The "?"
// card starts it again.
import { L } from "../i18n";
import * as Config from "../sim/config";
import { HIGHSCORE_KEY } from "./highscores";
import { SAVE_KEY, playedOldVersion, readText, writeText, type StorageLike } from "./storage";

export interface TourStep {
  id: string;
  /** What lights up: everything on the page that matches (one layout at a time).
   * Empty: nothing, the card stands in the middle. */
  target: string;
  title: string;
  text: string;
  /** What to look out for, set apart below the text. */
  warn?: string;
}

/** The first entry is the welcome, not counted as a step (Henrik, 2026-12-21:
 * a click on Germany and the tour was suddenly there). */
export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: "welcome",
    target: "",
    title: L("Willkommen!", "Welcome!"),
    text: L("Das ist dein Spielfeld. Sollen wir dir in 7 kurzen Schritten zeigen, wie es funktioniert? Das Spiel wartet so lange.", "This is your playing field. Shall we show you how it works in 7 short steps? The game waits for you."),
  },
  {
    id: "map",
    target: ".ew-stage",
    title: L("Dein Stromnetz", "Your power grid"),
    text: L(`Versorge ${Config.DAYS_TO_WIN} Tage lang alle Orte mit Strom. Es kommen immer neue dazu. Ein grüner Ring heißt: Hier ist genug da.`, `Supply every town with power for ${Config.DAYS_TO_WIN} days. New ones keep coming. A green ring means: enough power here.`),
  },
  {
    id: "parts",
    target: ".tools, .toolbar",
    title: L("Deine Bauteile", "Your parts"),
    text: L("Die Zahl sagt, wie viele du noch hast. Jeden Abend suchst du dir Nachschub aus.", "The number says how many you have left. Every evening you pick new supplies."),
  },
  {
    id: "price",
    target: '.keys [data-key="price"]',
    title: L("Der Strompreis", "The power price"),
    text: L(`Jeder Bau hebt ihn, mit der Zeit fällt er wieder. Am Limit von ${Config.PRICE_MAX} ct gehen nur noch Trassen, Umspannwerke und Speicher.`, `Every build raises it, and it falls again over time. At the limit of ${Config.PRICE_MAX} ct only lines, substations and storage are possible.`),
  },
  {
    id: "bar",
    target: ".bbar",
    title: L("Reicht der Strom?", "Is there enough power?"),
    text: L("Die Farben zeigen, woher der Strom kommt, das Dreieck, wie viel gebraucht wird. Endet die Farbe vor dem Dreieck, fehlt Strom.", "The colours show where the power comes from, the triangle how much is needed. If the colour ends before the triangle, power is missing."),
  },
  {
    id: "day",
    target: ".lp-day, .lp-weather, .ph-day, .ph-wind",
    title: L("Tag, Nacht und Wetter", "Day, night and weather"),
    text: L("Nachts scheint keine Sonne, und der Wind wechselt. Speicher heben Strom für diese Stunden auf.", "There is no sun at night, and the wind changes. Storage keeps power for those hours."),
    warn: L(`Achtung, Tag ${Config.LULL_DAY}: Dann kommt die Dunkelflaute, ${Config.LULL_HOURS} Stunden mit kaum Wind und wenig Sonne. Sammle bis dahin Speicher und Gaskraftwerke.`, `Watch out for day ${Config.LULL_DAY}: the dark lull comes, ${Config.LULL_HOURS} hours with hardly any wind and little sun. Collect storage and gas plants until then.`),
  },
  {
    id: "gas",
    target: '[data-tool="gas"]',
    title: L("Gas wartet erst einmal", "Gas waits at first"),
    text: L("Ein Gaskraftwerk springt erst an, wenn der Speicher leer ist. Wähle es auf der Karte aus, dann kannst du es früher einschalten.", "A gas plant only starts when the storage is empty. Select it on the map to switch it on earlier."),
  },
  {
    id: "start",
    target: ".lp-speed, .ph-speed",
    title: L("Jetzt du", "Your turn"),
    text: L("Das Spiel ist noch angehalten. Setz einen Windpark in einen blauen Kreis und zieh eine Trasse von dort zu einem Ort. Dann drück 1×.", "The game is still paused. Put a wind farm in a blue circle and drag a line from there to a town. Then press 1×."),
  },
];

// --- Only once ---------------------------------------------------------------------

/** "open" from the start of the first game, "done" once finished or skipped. */
export const TOUR_KEY = "energiewende.tour.v1";

/** Whether a new game in `country` begins with the tour. Asked before the new
 * game is saved: a save or a finished game means this is not the first one. */
export function tourDue(storage: StorageLike | null, country: string): boolean {
  if (country !== "de") return false;
  const state = readText(storage, TOUR_KEY);
  if (state !== null) return state === "open";
  return !playedOldVersion(storage) && [SAVE_KEY, HIGHSCORE_KEY].every((k) => readText(storage, k) === null);
}

/** Closed in the middle of the tour: the saved game picks it up again. */
export function tourOpen(storage: StorageLike | null): boolean {
  return readText(storage, TOUR_KEY) === "open";
}

/** A refused write only shows the tour once more, or not again after a reload. */
export function markTour(storage: StorageLike | null, state: "open" | "done"): boolean {
  return writeText(storage, TOUR_KEY, state);
}

// --- Where the card goes ----------------------------------------------------------------

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The card beside the lit box: right, left, below, above, whichever has room;
 * else (the box fills the screen) at its bottom edge. Always inside the view. */
export function placeCard(lit: Box, card: { w: number; h: number }, view: { w: number; h: number }, gap = 14, edge = 10): { x: number; y: number } {
  const inX = (x: number): number => Math.max(edge, Math.min(x, view.w - card.w - edge));
  const inY = (y: number): number => Math.max(edge, Math.min(y, view.h - card.h - edge));
  const midX = inX(lit.x + lit.w / 2 - card.w / 2);
  const midY = inY(lit.y + lit.h / 2 - card.h / 2);
  if (lit.x + lit.w + gap + card.w + edge <= view.w) return { x: lit.x + lit.w + gap, y: midY };
  if (lit.x - gap - card.w >= edge) return { x: lit.x - gap - card.w, y: midY };
  if (lit.y + lit.h + gap + card.h + edge <= view.h) return { x: midX, y: lit.y + lit.h + gap };
  if (lit.y - gap - card.h >= edge) return { x: midX, y: lit.y - gap - card.h };
  return { x: midX, y: inY(lit.y + lit.h - card.h - gap) };
}
