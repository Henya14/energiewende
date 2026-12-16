// Local highscores: the best ten games in this browser (Henrik's pick,
// 2026-12-16: no server, no names).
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

export const HIGHSCORE_KEY = "energiewende.highscores.v1";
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
}

export interface RecordResult {
  /** 1-based place in the list, or 0 when it did not make the top ten. */
  rank: number;
  saved: boolean;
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
    Number.isInteger(d.day) && (d.day as number) >= 1 && (d.day as number) <= Config.DAYS_TO_WIN
  );
}

/** Best first; equal scores: the earlier game first (it got there first). */
function sorted(list: HighscoreEntry[]): HighscoreEntry[] {
  return [...list].sort((a, b) => b.score - a.score || a.at - b.at);
}

export function loadHighscores(storage: StorageLike | null): HighscoreEntry[] {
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
    out.push({ id: e.id, score: e.score, at: e.at, mode: e.mode, won: e.won, day: e.day });
  }
  return sorted(out).slice(0, MAX_ENTRIES);
}

/** Adds the game and writes the list in one step. A known id is not added again. */
export function recordHighscore(storage: StorageLike | null, entry: HighscoreEntry): RecordResult {
  // Read right before the write, in the same synchronous step: a list another
  // tab wrote since this game started is kept.
  const before = loadHighscores(storage);
  const known = before.findIndex((e) => e.id === entry.id);
  if (known !== -1) return { rank: known + 1, saved: true, list: before };
  const list = sorted([...before, entry]).slice(0, MAX_ENTRIES);
  const rank = list.findIndex((e) => e.id === entry.id) + 1;
  // Not in the top ten: nothing to write, the stored list stays as it is.
  if (rank === 0) return { rank: 0, saved: true, list: before };
  if (!writeText(storage, HIGHSCORE_KEY, JSON.stringify(list))) return { rank: 0, saved: false, list: before };
  return { rank, saved: true, list };
}

export function entryFor(id: string, s: Score, at: number, mode: number, won: boolean, day: number): HighscoreEntry {
  return { id, score: s.total, at, mode, won, day: Math.max(1, Math.min(day, Config.DAYS_TO_WIN)) };
}
