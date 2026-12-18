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
  return sim.builtCounts(!sim.classicRules).solar;
}

function count(v: number, goal: number): { progress: number; text: string } {
  const n = Math.min(goal, v);
  return { progress: n / goal, text: `${n} / ${goal}` };
}

/** Two goals at once ("5 / 6 · auf See 1 / 2"): progress over both. */
function both(v: number, goal: number, w: number, goal2: number, where: string): { progress: number; text: string } {
  const a = Math.min(goal, v);
  const b = Math.min(goal2, w);
  return { progress: (a + b) / (goal + goal2), text: `${a} / ${goal} · ${where} ${b} / ${goal2}` };
}

function measure(id: string, sim: Sim): { progress: number; text: string } {
  // The same count the simulation unlocks by (only parks on the grid).
  const c = sim.builtCounts(!sim.classicRules);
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
      return Rules.hasSeaZone() ? both(c.wind, Rules.WIND_GOLD, c.windSea, Rules.WIND_GOLD_SEA, L("auf See", "at sea")) : count(c.wind, Rules.WIND_GOLD);
    case "eco_day":
      return today(Config.ECO_DAY_SHARE);
    case "eco_day_70":
      return today(Config.ECO_DAY_SILVER);
    case "eco_day_85":
      return today(Config.ECO_DAY_GOLD);
    case "coal_off":
      return count(sim.phaseOutDone(), 1);
    case "coal_off_2":
      return count(sim.phaseOutDone(), Math.max(1, sim.phaseOutDone() + sim.oldPlantsLeft()));
    case "coal_off_all": {
      const all = Math.max(1, sim.phaseOutDone() + sim.oldPlantsLeft());
      const m = count(sim.phaseOutDone(), all);
      return { progress: m.progress, text: `${m.text} · ${L(`bis Ende Tag ${Rules.coalGoldDay(sim)}`, `by the end of day ${Rules.coalGoldDay(sim)}`)}` };
    }
    case "battery_2":
      return count(c.battery, 2);
    case "battery_4":
      return count(c.battery, 4);
    case "battery_sea":
      return Rules.hasSeaZone()
        ? both(c.battery, Rules.STORAGE_GOLD, c.batterySea, 1, L("auf See", "at sea"))
        : both(c.battery, Rules.STORAGE_GOLD, c.batteryMountain, 1, L("im Gebirge", "in the mountains"));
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

/** The achievements of this game: a country without old coal plants
 * (France) has no Coal Phase-out badge (Henrik, 2026-12-17). */
export function achievementsInPlay(sim: Sim | null): readonly Config.Achievement[] {
  return Rules.hasCoalBadge(sim) ? Config.ACHIEVEMENTS : Config.ACHIEVEMENTS.filter((a) => a.family !== "coal");
}

/** The coal gold can no longer be reached: its deadline is over. */
export function coalGoldMissed(sim: Sim): boolean {
  return !sim.classicRules && !sim.achieved.includes("coal_off_all") && sim.day() > Rules.coalGoldDay(sim);
}

/** All achievements, done ones first, each group in the config's order. */
export function achievementRows(sim: Sim | null): AchievementRow[] {
  const rows = achievementsInPlay(sim).map(Rules.achievementFor).map((a): AchievementRow => {
    const done = sim !== null && sim.achieved.includes(a.id);
    // The coal gold names its deadline, or says that it is over.
    if (!done && sim !== null && a.id === "coal_off_all" && !sim.classicRules) {
      const d = Rules.coalGoldDay(sim);
      if (coalGoldMissed(sim)) {
        return { id: a.id, title: a.title, text: L(`Verpasst: nicht alle bis Ende Tag ${d} abgeschaltet`, `Missed: not all shut down by the end of day ${d}`), reward: a.reward, done, progress: 0, progressText: L("Frist vorbei", "deadline over") };
      }
      const m = measure(a.id, sim);
      const text = sim.phaseOutKind() === Config.Kind.NUCLEAR
        ? L(`Alle AKW bis Ende Tag ${d} abschalten`, `Shut down all nuclear plants by the end of day ${d}`)
        : L(`Alle alten Kohlekraftwerke bis Ende Tag ${d} abschalten`, `Shut down all old coal plants by the end of day ${d}`);
      return { id: a.id, title: a.title, text, reward: a.reward, done, progress: m.progress, progressText: m.text };
    }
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
  const inPlay = achievementsInPlay(sim);
  return Config.ACHIEVEMENT_FAMILIES.filter((f) => inPlay.some((a) => a.family === f.id)).map((f) => {
    const steps = inPlay.filter((a) => a.family === f.id)
      .sort((a, b) => a.tier - b.tier)
      .map((a): BadgeStep => {
        const r = rows.get(a.id)!;
        return { id: a.id, tier: a.tier, done: r.done, text: r.text, reward: r.reward, progress: r.progress, progressText: r.progressText };
      });
    let reached = 0;
    for (const st of steps) if (st.done) reached = Math.max(reached, st.tier);
    return { id: f.id, title: Rules.familyTitle(f), icon: f.icon, reached, steps };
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

const PIECES: Readonly<Record<string, readonly [string, string]>> = {
  wind: ["Windpark", "wind farm"], solar: ["Solarpark", "solar farm"], battery: ["Speicher", "storage"],
  line_small: ["kleine Trasse", "small line"], line_medium: ["mittlere Trasse", "middle line"], line_big: ["HGÜ-Trasse", "HVDC line"], hub: ["Umspannwerk", "substation"],
  gas: ["Gaskraftwerk", "gas plant"], coal: ["Kohlekraftwerk", "coal plant"], electrolyser: ["Elektrolyseur", "electrolyser"], buerger_pv: ["Bürger-PV", "rooftop solar"],
};

/** "+1 Windpark, +1 HGÜ-Trasse": the pieces that come every day. A piece
 * without a name here shows its key: a missing one ("gas") once threw and left
 * the 3rd evening without a card. */
export function deliveryText(give: Readonly<Config.Inventory>): string {
  return Object.entries(give).map(([key, n]) => `+${n} ${PIECES[key] === undefined ? key : L(PIECES[key][0], PIECES[key][1])}`).join(", ");
}

/** The evening card's line about rewards (play-test 5): what this evening
 * brought, and how many still wait. "" when there is nothing to say. */
export function eveningRewardText(sim: Sim): string {
  const name = (id: string): string => {
    const a = Rules.achievementFor(Config.ACHIEVEMENTS.find((x) => x.id === id)!);
    return `${a.reward} (${a.title})`;
  };
  const parts: string[] = [];
  const delivery = deliveryText(sim.dailyDelivery());
  if (delivery !== "") parts.push(L(`Lieferung heute: ${delivery}.`, `Delivery today: ${delivery}.`));
  if (sim.eveningRewards.length > 0) parts.push(L("Belohnung heute: ", "Reward today: ") + sim.eveningRewards.map(name).join(", ") + ".");
  const left = sim.pendingRewards.length;
  if (left > 0) {
    const per = Config.REWARDS_PER_EVENING;
    parts.push(L(`Noch ${left} ${left === 1 ? "Belohnung wartet" : "Belohnungen warten"} (${per} pro Abend).`, `${left} more ${left === 1 ? "reward waits" : "rewards wait"} (${per} per evening).`));
  }
  return parts.join(" ");
}
