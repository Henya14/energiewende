// Roadmap r7, "Herausforderung des Tages": after the first win there was no
// reason to come back. Every calendar day has one country and one seed (map,
// weather, towns), the same for everyone; the best result of that day is kept
// in its own local leaderboard, and the end screen has a text to share.
//
// The day comes only from the date string the UI passes in ("YYYY-MM-DD",
// local time); nothing here and nothing in the sim reads the clock.
//
// Failure paths & concurrency (the leaderboard is ONE localStorage value):
// - One setItem replaces the whole list or throws and leaves the old list
//   (storage.ts writeText). A refused write reports `saved: false`, the end
//   screen says so; nothing is half-written.
// - The list is read right before the write, in the same synchronous step, so
//   an entry another tab wrote since this game started is kept.
// - The same game counts once: Game records each Sim once (WeakMap), and each
//   entry carries an id, so a second record of the same id writes nothing.
// - Two tabs ending at the same moment: localStorage has no compare-and-set,
//   so one entry can be lost. Harmless for a local list (as in highscores.ts).
// - A broken or foreign stored value is read entry by entry; invalid entries
//   are dropped, valid ones kept.
import * as Config from "../sim/config";
import { COUNTRIES, countryById } from "../sim/countries";
import { COUNTRY_EN, L } from "../i18n";
import { readText, writeText, type StorageLike } from "./storage";

export const DAILY_KEY = "energiewende.daily.v1";
/** Best games kept per date. */
export const DAILY_PER_DATE = 5;
/** Dates kept; older ones are dropped on the next write. */
export const DAILY_DATES = 14;

export interface DailyChallenge {
  /** "YYYY-MM-DD" */
  date: string;
  country: string;
  seed: number;
}

export interface DailyEntry {
  id: string;
  /** The challenge's date ("YYYY-MM-DD"), not the day it was finished. */
  date: string;
  score: number;
  /** Date.now() when the game ended. */
  at: number;
  won: boolean;
  /** Day reached (1..7). */
  day: number;
  country: string;
}

export interface DailyRecordResult {
  /** 1-based place in this date's list, or 0 when it did not make it. */
  rank: number;
  saved: boolean;
  /** This date's list after the record, best first. */
  list: DailyEntry[];
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Days since 1970-01-01 for a valid "YYYY-MM-DD", else null (no clock involved). */
export function dayNumber(date: string): number | null {
  const m = DATE_RE.exec(date);
  if (m === null) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  // 2026-02-31 rolls over to March: not a real date.
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return Math.round(t / 86_400_000);
}

export function isDailyDate(date: string): boolean {
  return dayNumber(date) !== null;
}

/** The local calendar day of `d` as "YYYY-MM-DD" (the UI passes `new Date()`). */
export function localDateKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** "16.12.2026" in German, "2026-12-16" in English. */
export function dateText(date: string): string {
  const m = DATE_RE.exec(date);
  if (m === null) return date;
  return L(`${m[3]}.${m[2]}.${m[1]}`, date);
}

/** The country's name in the player's language. */
export function countryName(id: string): string {
  const n = countryById(id)?.name ?? id;
  return L(n, COUNTRY_EN[n] ?? n);
}

/** FNV-1a, 32 bit: a stable number from a string. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Not in the daily challenge: Spain, the campaign's finale, is locked for most
 * players (Henrik, 2026-12-21). COUNTRIES keeps its order, so the challenges
 * of the other countries stay the same. */
const DAILY_COUNTRIES = COUNTRIES.filter((c) => c.rule !== "finale");

/** The countries in a shuffled order for one round of n days (seeded by the round). */
function roundOrder(round: number): string[] {
  const ids = DAILY_COUNTRIES.map((c) => c.id);
  let x = hash(`energiewende-daily-round:${round}`) || 1;
  for (let i = ids.length - 1; i > 0; i--) {
    // xorshift32
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    const j = x % (i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

/** The challenge of a date, or null for a string that is no date. Each round of
 * n days (n = number of countries) has every country once, so no country comes
 * twice in a row, also not across two rounds. */
export function dailyChallenge(date: string): DailyChallenge | null {
  const day = dayNumber(date);
  if (day === null) return null;
  const n = DAILY_COUNTRIES.length;
  const round = Math.floor(day / n);
  const order = roundOrder(round);
  // The round's first country equals the last of the round before: swap the
  // first two (the last one never moves, so this needs no chain of rounds).
  if (n > 2 && order[0] === roundOrder(round - 1)[n - 1]) [order[0], order[1]] = [order[1], order[0]];
  const country = order[day - round * n];
  // Sim seeds are 1..2^31-2.
  const seed = (hash(`energiewende-daily-seed:${date}`) % 2147483646) + 1;
  return { date, country, seed };
}

// --- Leaderboard -----------------------------------------------------------------

function valid(e: unknown): e is DailyEntry {
  if (e === null || typeof e !== "object") return false;
  const d = e as Record<string, unknown>;
  return (
    typeof d.id === "string" && d.id.length > 0 && d.id.length <= 40 &&
    typeof d.date === "string" && isDailyDate(d.date) &&
    Number.isInteger(d.score) && (d.score as number) >= 0 && (d.score as number) <= 100 &&
    typeof d.at === "number" && Number.isFinite(d.at) &&
    typeof d.won === "boolean" &&
    Number.isInteger(d.day) && (d.day as number) >= 1 && (d.day as number) <= Config.DAYS_TO_WIN &&
    typeof d.country === "string" && /^[a-z]{2}$/.test(d.country)
  );
}

/** Best first; equal scores: the earlier game first. */
function sorted(list: DailyEntry[]): DailyEntry[] {
  return [...list].sort((a, b) => b.score - a.score || a.at - b.at);
}

/** Every valid stored entry, duplicates dropped. */
export function loadAllDaily(storage: StorageLike | null): DailyEntry[] {
  const text = readText(storage, DAILY_KEY);
  if (text === null) return [];
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const out: DailyEntry[] = [];
  for (const e of data) {
    if (!valid(e) || seen.has(e.id)) continue;
    seen.add(e.id);
    out.push({ id: e.id, date: e.date, score: e.score, at: e.at, won: e.won, day: e.day, country: e.country });
  }
  return out;
}

/** The best games of one date, best first. */
export function loadDaily(storage: StorageLike | null, date: string): DailyEntry[] {
  return sorted(loadAllDaily(storage).filter((e) => e.date === date)).slice(0, DAILY_PER_DATE);
}

/** The best DAILY_PER_DATE per date, only the DAILY_DATES newest dates. */
export function pruneDaily(all: DailyEntry[]): DailyEntry[] {
  // "YYYY-MM-DD" sorts by text like by time.
  const dates = [...new Set(all.map((e) => e.date))].sort().reverse().slice(0, DAILY_DATES);
  return dates.flatMap((d) => sorted(all.filter((e) => e.date === d)).slice(0, DAILY_PER_DATE));
}

/** Adds the game to its date's list and writes everything in one step (old
 * dates pruned). A known id is not added again. */
export function recordDaily(storage: StorageLike | null, entry: DailyEntry): DailyRecordResult {
  // Read right before the write, in the same synchronous step.
  const all = loadAllDaily(storage);
  const mine = (l: DailyEntry[]) => sorted(l.filter((e) => e.date === entry.date)).slice(0, DAILY_PER_DATE);
  const before = mine(all);
  if (all.some((e) => e.id === entry.id)) {
    return { rank: before.findIndex((e) => e.id === entry.id) + 1, saved: true, list: before };
  }
  const next = pruneDaily([...all, entry]);
  const list = mine(next);
  const rank = list.findIndex((e) => e.id === entry.id) + 1;
  // Not among the best of its date (or the date is too old to keep): nothing to write.
  if (rank === 0) return { rank: 0, saved: true, list: before };
  if (!writeText(storage, DAILY_KEY, JSON.stringify(next))) return { rank: 0, saved: false, list: before };
  return { rank, saved: true, list };
}

// --- Share text ------------------------------------------------------------------

/** Three lines: what, where and how; ten squares for the points. */
export function shareText(e: Pick<DailyEntry, "date" | "score" | "won" | "day">, countryName: string): string {
  const full = Math.max(0, Math.min(10, Math.round(e.score / 10)));
  const squares = "🟩".repeat(full) + "⬜".repeat(10 - full);
  const how = e.won ? L("Woche geschafft", "Week done") : L(`bis Tag ${e.day}`, `to day ${e.day}`);
  return [
    `Energiewende · ${L("Herausforderung des Tages", "Daily challenge")} ${dateText(e.date)}`,
    `${countryName} · ${e.score} ${L("von 100 Punkten", "of 100 points")} · ${how}`,
    `${squares} ${e.won ? "✅" : "❌"}`,
  ].join("\n");
}

/** Copies through the clipboard API; false when it is missing or refuses
 * (the UI then marks the text for copying by hand). */
export async function copyText(text: string, clipboard: { writeText(t: string): Promise<void> } | undefined | null): Promise<boolean> {
  if (clipboard === undefined || clipboard === null) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
