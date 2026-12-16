// Kampagne mit Sternen (roadmap r8): the start bonus that the stars of all
// countries bring. Pure: the game layer counts the stars (game/campaign.ts)
// and puts the total into Sim.campaignStars before Sim.start.
import * as Config from "./config";
import type { Inventory } from "./config";
import { L } from "../i18n";

/** Extra start tokens for `stars` stars in all: every 3 stars +1 small line
 * (at most 4), every 6 stars +1 Speicher (at most 2). Empty for 0..2 stars. */
export function startBonus(stars: number): Inventory {
  const n = Number.isFinite(stars) ? Math.max(0, Math.floor(stars)) : 0;
  const out: Inventory = {};
  const lines = Math.min(Config.CAMPAIGN_MAX_LINES, Math.floor(n / Config.CAMPAIGN_STARS_PER_LINE));
  const batteries = Math.min(Config.CAMPAIGN_MAX_BATTERIES, Math.floor(n / Config.CAMPAIGN_STARS_PER_BATTERY));
  if (lines > 0) out.line_small = lines;
  if (batteries > 0) out.battery = batteries;
  return out;
}

/** "+2 kleine Trassen, +1 Speicher", or "" when there is no bonus. */
export function startBonusText(bonus: Inventory): string {
  const parts: string[] = [];
  const lines = bonus.line_small ?? 0;
  const batteries = bonus.battery ?? 0;
  if (lines > 0) parts.push(lines === 1 ? L("+1 kleine Trasse", "+1 small line") : L(`+${lines} kleine Trassen`, `+${lines} small lines`));
  if (batteries > 0) parts.push(L(`+${batteries} Speicher`, batteries === 1 ? "+1 storage" : `+${batteries} storage units`));
  return parts.join(", ");
}

/** The rule in one line, for the start screen. */
export function startBonusRule(): string {
  return L(
    `Je ${Config.CAMPAIGN_STARS_PER_LINE} Sterne: +1 kleine Trasse (bis +${Config.CAMPAIGN_MAX_LINES}). Je ${Config.CAMPAIGN_STARS_PER_BATTERY} Sterne: +1 Speicher (bis +${Config.CAMPAIGN_MAX_BATTERIES}).`,
    `Every ${Config.CAMPAIGN_STARS_PER_LINE} stars: +1 small line (up to +${Config.CAMPAIGN_MAX_LINES}). Every ${Config.CAMPAIGN_STARS_PER_BATTERY} stars: +1 storage (up to +${Config.CAMPAIGN_MAX_BATTERIES}).`,
  );
}
