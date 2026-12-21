// Kampagne mit Sternen (roadmap r8): a long-term goal over the seven
// countries without locking any of them (Henrik: every country stays freely
// choosable). Each country gives 1-3 stars from its best score; the path below
// recommends which country to play next; all stars together bring a small
// start bonus (sim/start_bonus.ts, new rules only).
//
// Failure paths & concurrency: there are none of its own. The stars are
// derived from the local highscores (highscores.ts) every time they are shown,
// so there is no second stored value that could disagree with the list, no
// extra localStorage write, and nothing to migrate. Broken or foreign stored
// entries are already dropped by loadAllHighscores; a blocked storage gives
// zero stars and no bonus.
import { L } from "../i18n";
import { COUNTRIES, countryById } from "../sim/countries";
import type { Inventory } from "../sim/config";
import { startBonus } from "../sim/start_bonus";
import { loadHighscores } from "./highscores";
import { readText, writeText, type StorageLike } from "./storage";

/** The recommended order. Germany first (the home map), the hardest last.
 * 2026-12-21, by what the human-like bots win (192 games per style and map):
 * Sven's style wins 64 % in Germany, 84 % in Poland, 80 % in France, then
 * 72, 66, 62 and 50 % in Denmark. Each level brings one new twist. */
export const CAMPAIGN_ORDER: readonly string[] = ["de", "pl", "fr", "it", "at", "gb", "dk"];

/** Every country as the screens list them: in CAMPAIGN_ORDER, with its number
 * there (Henrik, 2026-12-21); one not in the campaign comes last, without.
 * COUNTRIES keeps its own order: the daily challenge counts through it. */
export function countriesInOrder(): { country: (typeof COUNTRIES)[number]; no: number | null }[] {
  const at = (id: string): number => (CAMPAIGN_ORDER.includes(id) ? CAMPAIGN_ORDER.indexOf(id) : CAMPAIGN_ORDER.length);
  return [...COUNTRIES].sort((a, b) => at(a.id) - at(b.id)).map((country) => ({ country, no: CAMPAIGN_ORDER.includes(country.id) ? at(country.id) + 1 : null }));
}

/** Scores for 1, 2 and 3 stars per country. Around the end screen's labels
 * (45 "Ausbaufähig", 65 "Gut", 80 "Sehr gut"); a few points lower where the
 * play tests and the bot found the country harder, higher where easier. */
export const STAR_THRESHOLDS: Readonly<Record<string, readonly [number, number, number]>> = {
  // 2026-12-19: three stars are for a strong week, at most 5 points below the
  // smart bot's typical score (test/roadmap_r9.test.ts). Since the easier dark
  // lull of 2026-12-18 it scores 90 in Germany. One and two stars unchanged.
  // 2026-12-21, after the rebalance: three stars are out of reach for safe play
  // (old coal kept through the lull; its best of 192 games in brackets), and
  // the player who hunts for 100 points gets there. France has no old coal.
  de: [40, 60, 92], // (91)
  at: [45, 65, 90], // (89)
  dk: [40, 60, 97], // (96)
  fr: [60, 78, 97],
  it: [35, 55, 88], // (87)
  pl: [40, 60, 90], // (74)
  gb: [35, 55, 90], // (89)
};
const DEFAULT_THRESHOLDS: readonly [number, number, number] = [40, 60, 80];

export const MAX_STARS = 3;

export function thresholdsFor(country: string): readonly [number, number, number] {
  return STAR_THRESHOLDS[country] ?? DEFAULT_THRESHOLDS;
}

/** 0..3 stars for a best score in a country (no score: 0). */
export function starsFor(country: string, best: number | null | undefined): number {
  if (typeof best !== "number" || !Number.isFinite(best)) return 0;
  return thresholdsFor(country).filter((t) => best >= t).length;
}

export interface CountryStars {
  country: string;
  /** Best token score so far, or null before the first finished game. */
  best: number | null;
  stars: number;
  /** The previous country in CAMPAIGN_ORDER has at least one star (the first
   * is always open). Only a recommendation: every country can be played. */
  open: boolean;
}

export interface CampaignState {
  /** In CAMPAIGN_ORDER. */
  countries: CountryStars[];
  total: number;
  /** The country the path recommends next, or null when every star is won. */
  next: string | null;
  /** The start bonus of a new game (new rules). */
  bonus: Inventory;
}

/** The path from best scores per country (missing = not played yet). */
export function campaignFromBest(best: Readonly<Record<string, number | null | undefined>>): CampaignState {
  const countries: CountryStars[] = [];
  let prevStars = 1;
  for (const id of CAMPAIGN_ORDER) {
    const b = best[id];
    const score = typeof b === "number" && Number.isFinite(b) ? b : null;
    const stars = starsFor(id, score);
    countries.push({ country: id, best: score, stars, open: prevStars >= 1 });
    prevStars = stars;
  }
  const total = countries.reduce((s, c) => s + c.stars, 0);
  return { countries, total, next: nextCountry(countries), bonus: startBonus(total) };
}

/** First open country without a star; once each has one, the first open
 * country below three stars; null when all stars are won. */
export function nextCountry(countries: readonly CountryStars[]): string | null {
  const first = countries.find((c) => c.open && c.stars === 0) ?? countries.find((c) => c.open && c.stars < MAX_STARS);
  return first?.country ?? null;
}

/** The campaign as the local highscores say now (read fresh every time). */
export function campaignState(storage: StorageLike | null): CampaignState {
  const best: Record<string, number | null> = {};
  // Play-test 6: a lost game with 84 points gave three stars; only a won
  // game counts for the campaign.
  for (const c of COUNTRIES) best[c.id] = loadHighscores(storage, c.id).find((e) => e.won)?.score ?? null;
  return campaignFromBest(best);
}

/** "★★☆" */
export function starText(stars: number): string {
  const n = Math.max(0, Math.min(MAX_STARS, stars));
  return "★".repeat(n) + "☆".repeat(MAX_STARS - n);
}

/** "★ ab 40 · ★★ ab 60 · ★★★ ab 80 Punkten" */
export function thresholdText(country: string): string {
  const [a, b, c] = thresholdsFor(country);
  return L(`★ ab ${a} · ★★ ab ${b} · ★★★ ab ${c} Punkten`, `★ from ${a} · ★★ from ${b} · ★★★ from ${c} points`);
}

/** Short country code for the path line ("DE"). */
export function countryCode(id: string): string {
  return countryById(id) !== null ? id.toUpperCase() : id;
}

// --- The finale (Henrik, 2026-12-17) --------------------------------------------------
// Once every country of the campaign has its first star, a jury ceremony spins
// through grand titles and stops on the joke rank. It comes up once, at the end
// of the won game that completes the campaign; the campaign box can replay it.
//
// Storage: one key, written in one setItem before the ceremony shows (state
// first, then what makes it visible). If the write fails the ceremony shows
// anyway and comes again after the next won game: harmless. Two tabs finishing
// at once both show it and both write "1": also harmless.

export const FINALE_KEY = "energiewende.finale.v1";

/** The rank, in every language: Henrik wants it untranslated. */
export const FINALE_RANK = "Du bist doof";

/** Grand titles the roulette spins through before it stops on FINALE_RANK. */
export function finaleTitles(): string[] {
  return [
    L("Netzmeisterin", "Grid master"),
    L("Kilowatt-Kaiser", "Kilowatt emperor"),
    L("Großmeister der Energiewende", "Grandmaster of the energy transition"),
    L("Sonnenkönigin", "Sun queen"),
    L("Kanzler der Kabel", "Chancellor of cables"),
    L("Windflüsterer", "Wind whisperer"),
    L("Herrin der Hochspannung", "Lady of high voltage"),
    L("Baron von Batterie", "Baron of batteries"),
  ];
}

/** Every country of the path has at least one star. */
export function campaignComplete(c: CampaignState): boolean {
  return c.countries.length > 0 && c.countries.every((x) => x.stars >= 1);
}

export function finaleSeen(storage: StorageLike | null): boolean {
  return readText(storage, FINALE_KEY) === "1";
}

/** False when the storage refuses (then the ceremony may come again). */
export function markFinaleSeen(storage: StorageLike | null): boolean {
  return writeText(storage, FINALE_KEY, "1");
}

/** Delays (ms) between the roulette's steps: fast at first, then slower, like
 * a wheel running out. The last step lands on FINALE_RANK. */
export function rouletteDelays(steps = 22): number[] {
  return Array.from({ length: steps }, (_, k) => Math.round(55 + k * k));
}
