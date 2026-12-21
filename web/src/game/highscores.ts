// Local highscores: the best ten games per country in this browser (Henrik's
// picks, 2026-12-16: no server, no names, one list per country).
//
// Failure paths & concurrency:
// - The list is ONE localStorage value; one setItem replaces it whole or
//   throws and leaves the old list (storage.ts writeText). A refused write
//   reports `saved: false` and the end screen says so; nothing half-written.
// - The same game must count once even if the end fires twice (state
//   switches, overlays re-opening): Game keeps the recorded Sim instances and
//   each entry carries an id, so a second record of the same id is a no-op.
// - Two tabs ending a game at the same moment: each reads, adds and writes in
//   one synchronous step, but localStorage has no compare-and-set across tabs,
//   so in that rare case one tab's entry can be lost. Harmless for a local
//   list; accepted rather than adding a lock for it.
// - A broken or foreign stored value is read entry by entry; invalid entries
//   are dropped, valid ones kept.
import * as Config from "../sim/config";
import type { Score } from "./score";
import { readText, writeText, type StorageLike } from "./storage";

export const HIGHSCORE_KEY = "energiewende.highscores.v2";
export const MAX_ENTRIES = 10;

export interface HighscoreEntry {
  id: string;
  score: number;
  /** Date.now() when the game ended. */
  at: number;
  mode: number;
  won: boolean;
  /** Day reached (1..7). */
  day: number;
  /** Country id; entries from before the countries are Germany's. */
  country: string;
}

export interface RecordResult {
  /** 1-based place in this country's list, or 0 when it did not make the top ten. */
  rank: number;
  saved: boolean;
  /** This country's list after the record, best first. */
  list: HighscoreEntry[];
}

function valid(e: unknown): e is HighscoreEntry {
  if (e === null || typeof e !== "object") return false;
  const d = e as Record<string, unknown>;
  return (
    typeof d.id === "string" && d.id.length > 0 && d.id.length <= 40 &&
    Number.isInteger(d.score) && (d.score as number) >= 0 && (d.score as number) <= 100 &&
    typeof d.at === "number" && Number.isFinite(d.at) &&
    (d.mode === Config.Mode.TOKENS || d.mode === Config.Mode.MONEY) &&
    typeof d.won === "boolean" &&
    Number.isInteger(d.day) && (d.day as number) >= 1 && (d.day as number) <= Config.DAYS_TO_WIN &&
    (d.country === undefined || (typeof d.country === "string" && /^[a-z]{2}$/.test(d.country)))
  );
}

/** Best first; equal scores: the earlier game first (it got there first). */
function sorted(list: HighscoreEntry[]): HighscoreEntry[] {
  return [...list].sort((a, b) => b.score - a.score || a.at - b.at);
}

/** The best MAX_ENTRIES, and always the best won game among them: it holds the
 * country's star, and with it the finale's lock (campaign.ts). Without this,
 * ten lost games with more points would take the star away. */
function top(list: HighscoreEntry[]): HighscoreEntry[] {
  const all = sorted(list);
  const best = all.slice(0, MAX_ENTRIES);
  if (best.some((e) => e.won)) return best;
  const won = all.find((e) => e.won);
  return won === undefined ? best : [...best.slice(0, MAX_ENTRIES - 1), won];
}

/** One list per country and mode; only token games are shown (mode B is gone,
 * its entries stay stored but hidden). */
function sameList(e: HighscoreEntry, country: string, mode: number): boolean {
  return e.country === country && e.mode === mode;
}

/** Every valid stored entry (all countries, both modes), duplicates dropped. */
export function loadAllHighscores(storage: StorageLike | null): HighscoreEntry[] {
  const text = readText(storage, HIGHSCORE_KEY);
  if (text === null) return [];
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const out: HighscoreEntry[] = [];
  for (const e of data) {
    if (!valid(e) || seen.has(e.id)) continue;
    seen.add(e.id);
    out.push({ id: e.id, score: e.score, at: e.at, mode: e.mode, won: e.won, day: e.day, country: e.country ?? "de" });
  }
  return out;
}

/** The best ten token games of a country, best first. */
export function loadHighscores(storage: StorageLike | null, country = "de"): HighscoreEntry[] {
  return top(loadAllHighscores(storage).filter((e) => sameList(e, country, Config.Mode.TOKENS)));
}

/** Adds the game to its country's list and writes all lists in one step.
 * A known id is not added again; other countries' entries are kept as they are. */
export function recordHighscore(storage: StorageLike | null, entry: HighscoreEntry): RecordResult {
  // Read right before the write, in the same synchronous step: a list another
  // tab wrote since this game started is kept.
  const all = loadAllHighscores(storage);
  const mine = (l: HighscoreEntry[]): HighscoreEntry[] => top(l.filter((e) => sameList(e, entry.country, entry.mode)));
  const before = mine(all);
  const known = all.find((e) => e.id === entry.id);
  if (known !== undefined) {
    const at = before.findIndex((e) => e.id === entry.id);
    return { rank: at + 1, saved: true, list: before };
  }
  const list = mine([...all, entry]);
  const rank = list.findIndex((e) => e.id === entry.id) + 1;
  // Not in the top ten: nothing to write, the stored lists stay as they are.
  if (rank === 0) return { rank: 0, saved: true, list: before };
  const others = all.filter((e) => !sameList(e, entry.country, entry.mode));
  if (!writeText(storage, HIGHSCORE_KEY, JSON.stringify([...others, ...list]))) return { rank: 0, saved: false, list: before };
  return { rank, saved: true, list };
}

export function entryFor(id: string, s: Score, at: number, mode: number, won: boolean, day: number, country = "de"): HighscoreEntry {
  return { id, score: s.total, at, mode, won, day: Math.max(1, Math.min(day, Config.DAYS_TO_WIN)), country };
}
