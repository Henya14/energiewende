// The achievements screen: what is done, and how far each open one is.
// Play-test: "Erfolge is hard to read, what we achieved or what we did not".
// The rules are the simulation's (sim.ts _unlock calls); this only measures
// the way there, from the same data, and changes nothing.
import * as Config from "../sim/config";
import * as Rules from "../sim/rules";
import { Kind as K } from "../sim/config";
import { roundi } from "../sim/gdmath";
import { L } from "../i18n";
import type { Sim } from "../sim/sim";

export interface AchievementRow {
  id: string;
  title: string;
  /** Done: what was done ("2 Solarparks gebaut"). Open: what to do. */
  text: string;
  reward: string;
  done: boolean;
  /** 0..1, how far an open one is (done: 1). */
  progress: number;
  /** "1 / 2", "heute bisher 42 %" ("" when done). */
  progressText: string;
}

/** Built solar parks: the count sim._checkBuildAchievements uses. */
function builtSolar(sim: Sim): number {
  return sim.builtCounts().solar;
}

function count(v: number, goal: number): { progress: number; text: string } {
  const n = Math.min(goal, v);
  return { progress: n / goal, text: `${n} / ${goal}` };
}

function measure(id: string, sim: Sim): { progress: number; text: string } {
  const c = sim.builtCounts();
  const today = (goal: number): { progress: number; text: string } => {
    // Counted at the end of the day (sim._endOfDay): show today so far.
    const share = sim.dayGreenShare();
    return { progress: Math.min(1, share / goal), text: L(`heute bisher ${roundi(share * 100)} %`, `today so far ${roundi(share * 100)} %`) };
  };
  const day = Math.min(sim.day(), Config.DAYS_TO_WIN);
  switch (id) {
    case "solar_2":
      return count(builtSolar(sim), 2);
    case "solar_4":
      return count(c.solar, 4);
    case "solar_6":
      return count(c.solar, 6);
    case "wind_2":
      return count(c.wind, 2);
    case "wind_4":
      return count(c.wind, 4);
    case "wind_sea_2":
      return Rules.hasSeaZone() ? count(c.windSea, 2) : count(c.wind, Rules.LANDLOCKED_WIND_GOLD);
    case "eco_day":
      return today(Config.ECO_DAY_SHARE);
    case "eco_day_70":
      return today(Config.ECO_DAY_SILVER);
    case "eco_day_85":
      return today(Config.ECO_DAY_GOLD);
    case "coal_off":
      return count(sim.coalShutdowns, 1);
    case "coal_off_2":
      return count(sim.coalShutdowns, 2);
    case "coal_off_all": {
      const all = sim.coalShutdowns + sim.oldCoalLeft();
      return count(sim.coalShutdowns, Math.max(1, all));
    }
    case "battery_2":
      return count(c.battery, 2);
    case "battery_4":
      return count(c.battery, 4);
    case "battery_sea":
      return count(Rules.hasSeaZone() ? c.batterySea : c.batteryMountain, 1);
    case "day_3":
      return count(day, 3);
    case "day_5":
      return count(day, 5);
    case "week":
      return count(sim.day() - 1, Config.DAYS_TO_WIN);
    case "export_1":
      return count(sim.exportDays, 1);
    case "export_3":
      return count(sim.exportDays, 3);
    case "export_5":
      return count(sim.exportDays, 5);
    default:
      return { progress: 0, text: "" };
  }
}

/** All achievements, done ones first, each group in the config's order. */
export function achievementRows(sim: Sim | null): AchievementRow[] {
  const rows = Config.ACHIEVEMENTS.map(Rules.achievementFor).map((a): AchievementRow => {
    const done = sim !== null && sim.achieved.includes(a.id);
    // Play-test 5: a reward that still waits for an evening says so.
    const waits = done && sim.pendingRewards.includes(a.id);
    if (done) return { id: a.id, title: a.title, text: a.text, reward: waits ? a.reward + L(" · kommt am Abend", " · arrives in the evening") : a.reward, done, progress: 1, progressText: "" };
    const m = sim !== null ? measure(a.id, sim) : { progress: 0, text: "" };
    return { id: a.id, title: a.title, text: a.goal, reward: a.reward, done, progress: m.progress, progressText: m.text };
  });
  return [...rows.filter((r) => r.done), ...rows.filter((r) => !r.done)];
}

export interface BadgeStep {
  id: string;
  tier: number;
  done: boolean;
  /** Done: what was done. Open: what to do. */
  text: string;
  reward: string;
  progress: number;
  progressText: string;
}

export interface BadgeFamily {
  id: string;
  title: string;
  icon: string;
  /** Highest tier reached: 0 none, 1 bronze, 2 silver, 3 gold. */
  reached: number;
  steps: BadgeStep[];
}

/** The achievements as badge families, each with bronze, silver and gold.
 * Each tier counts on its own (a Speicher at sea can come before the second
 * Speicher); the big badge shows the best tier reached. */
export function badgeFamilies(sim: Sim | null): BadgeFamily[] {
  const rows = new Map(achievementRows(sim).map((r) => [r.id, r]));
  return Config.ACHIEVEMENT_FAMILIES.map((f) => {
    const steps = Config.ACHIEVEMENTS.filter((a) => a.family === f.id)
      .sort((a, b) => a.tier - b.tier)
      .map((a): BadgeStep => {
        const r = rows.get(a.id)!;
        return { id: a.id, tier: a.tier, done: r.done, text: r.text, reward: r.reward, progress: r.progress, progressText: r.progressText };
      });
    let reached = 0;
    for (const st of steps) if (st.done) reached = Math.max(reached, st.tier);
    return { id: f.id, title: f.title, icon: f.icon, reached, steps };
  });
}

/** The achievements sheet: which rewards still wait for an evening (play-test
 * 6: "the panel does not show what is waiting"). "" when none. */
export function waitingRewardText(sim: Sim): string {
  if (sim.pendingRewards.length === 0) return "";
  const name = (id: string): string => {
    const a = Rules.achievementFor(Config.ACHIEVEMENTS.find((x) => x.id === id)!);
    return `${a.reward} (${a.title})`;
  };
  return L("Wartet auf den Abend: ", "Waiting for the evening: ") + sim.pendingRewards.map(name).join(", ") + ".";
}

/** The evening card's line about rewards (play-test 5): what this evening
 * brought, and how many still wait. "" when there is nothing to say. */
export function eveningRewardText(sim: Sim): string {
  const name = (id: string): string => {
    const a = Rules.achievementFor(Config.ACHIEVEMENTS.find((x) => x.id === id)!);
    return `${a.reward} (${a.title})`;
  };
  const parts: string[] = [];
  if (sim.eveningRewards.length > 0) parts.push(L("Belohnung heute: ", "Reward today: ") + sim.eveningRewards.map(name).join(", ") + ".");
  const left = sim.pendingRewards.length;
  if (left > 0) {
    const per = Config.REWARDS_PER_EVENING;
    parts.push(L(`Noch ${left} ${left === 1 ? "Belohnung wartet" : "Belohnungen warten"} (${per} pro Abend).`, `${left} more ${left === 1 ? "reward waits" : "rewards wait"} (${per} per evening).`));
  }
  return parts.join(" ");
}
