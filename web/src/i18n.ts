// Languages: German (the original) and English (Henrik, 2026-12-16: "we need
// a translation to English"). The language is fixed for the life of the page:
// switching stores the choice and reloads, so every text, also the ones
// computed once when a module loads (config.ts, texts.ts), is in one language.
//
// The first visit follows the browser (German if it asks for German, else
// English); the DE/EN button on the start screen and in the menu switches.
//
// Use at every place a person reads:   L("Weiterspielen", "Continue")
// or with values:                      L(`${n} Trassen`, `${n} lines`)
// Never translate data keys: place names, node names, ids and save fields stay
// as they are (a save made in German must load in English). Names a person
// reads go through placeName() instead.
//
// Tests run without a browser: always German there, so the golden traces and
// every existing text check stay as they were.

export type Lang = "de" | "en";

export const LANG_KEY = "energiewende.lang.v1";

/** The browser's wish: German for de-*, English for everything else. */
export function browserLang(languages: readonly string[]): Lang {
  for (const l of languages) {
    const p = l.toLowerCase();
    if (p.startsWith("de")) return "de";
    if (p.startsWith("en")) return "en";
  }
  return "en";
}

/** Stored choice first, then the browser; German without a browser (tests). */
export function pickLang(stored: string | null, languages: readonly string[] | null): Lang {
  if (stored === "de" || stored === "en") return stored;
  if (languages === null) return "de";
  return browserLang(languages);
}

function detect(): Lang {
  if (typeof document === "undefined" || typeof navigator === "undefined") return "de";
  let stored: string | null = null;
  try {
    stored = globalThis.localStorage?.getItem(LANG_KEY) ?? null;
  } catch {
    stored = null; // storage blocked: follow the browser every time
  }
  const langs = navigator.languages && navigator.languages.length > 0 ? navigator.languages : [navigator.language ?? "en"];
  return pickLang(stored, langs);
}

let current: Lang = detect();

export function lang(): Lang {
  return current;
}

/** Tests only: render a text in the other language. */
export function setLangForTest(l: Lang): void {
  current = l;
}

/** The text in the page's language. */
export function L(de: string, en: string): string {
  return current === "en" ? en : de;
}

/** Stores the choice and reloads the page (one setItem; if it fails, the
 * reload shows the old language again: nothing half-switched). */
export function switchLang(to: Lang, beforeReload?: () => void): void {
  if (to === current) return;
  try {
    globalThis.localStorage?.setItem(LANG_KEY, to);
  } catch {
    return; // cannot remember it: stay as we are
  }
  beforeReload?.();
  globalThis.location?.reload();
}

/** English names for the German names a person reads on the map and in the
 * texts (border points, zones, regions). Data keeps the German name; only
 * what is shown goes through here. Unknown names stay as they are (cities). */
const PLACE_EN: Readonly<Record<string, string>> = {};

/** The name on a map plate, one string per line. Play-test 5: "Import/Export
 * Alpen" was too wide on one line; border points now read "Import/Export"
 * above their country, both lines centred. Other names stay on one line. */
export function plateLines(name: string): string[] {
  const shown = placeName(name);
  if (!/^Import /.test(name)) return [shown];
  const cut = shown.indexOf(" ");
  return [shown.slice(0, cut), shown.slice(cut + 1)];
}

export function placeName(name: string): string {
  // Border points are named "Import Frankreich" in the data (saves and tests
  // find them by it). Since they also export, play-test 4 asked for
  // "Import/Export" on the map and in the texts.
  const m = /^Import (.+)$/.exec(name);
  if (m !== null) return current === "en" ? `Import/export ${COUNTRY_EN[m[1]] ?? m[1]}` : `Import/Export ${m[1]}`;
  if (current !== "en") return name;
  const direct = PLACE_EN[name];
  if (direct !== undefined) return direct;
  return name;
}

/** Country and region words in German place names. */
export const COUNTRY_EN: Readonly<Record<string, string>> = {
  Deutschland: "Germany",
  Österreich: "Austria",
  Dänemark: "Denmark",
  Frankreich: "France",
  Italien: "Italy",
  Großbritannien: "Great Britain",
  Polen: "Poland",
  Skandinavien: "Scandinavia",
  Alpen: "Alps",
  Benelux: "Benelux",
  Schweiz: "Switzerland",
  Tschechien: "Czechia",
  Ungarn: "Hungary",
  Slowenien: "Slovenia",
  Schweden: "Sweden",
  Norwegen: "Norway",
  Niederlande: "Netherlands",
  Belgien: "Belgium",
  Irland: "Ireland",
  Spanien: "Spain",
  Litauen: "Lithuania",
  Slowakei: "Slovakia",
  Ukraine: "Ukraine",
};

/** Agents and later edits add zone and region names here. */
export function addPlaceNames(more: Readonly<Record<string, string>>): void {
  Object.assign(PLACE_EN as Record<string, string>, more);
}
