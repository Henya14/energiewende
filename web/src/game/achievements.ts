// The achievements screen: what is done, and how far each open one is.
// Play-test: "Erfolge is hard to read, what we achieved or what we did not".
// The rules are the simulation's (sim.ts _unlock calls); this only measures
// the way there, from the same data, and changes nothing.
import * as Config from "../sim/config";
import { Kind as K } from "../sim/config";
import { roundi } from "../sim/gdmath";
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

/** What to do for an open one (Config.ACHIEVEMENTS says what was done). */
const GOAL: Record<string, string> = {
  solar_2: "2 Solarparks bauen",
  eco_day: "Einen ganzen Tag über 50 % Ökostrom",
  coal_off: "Ein altes Kohlekraftwerk abschalten",
};

/** Built solar parks: the count sim._checkBuildAchievements uses. */
function builtSolar(sim: Sim): number {
  let solar = 0;
  for (const n of sim.nodes.values()) if (n.kind === K.SOLAR && n.built) solar += 1;
  return solar;
}

function measure(id: string, sim: Sim): { progress: number; text: string } {
  switch (id) {
    case "solar_2": {
      const v = Math.min(2, builtSolar(sim));
      return { progress: v / 2, text: `${v} / 2` };
    }
    case "eco_day": {
      // Counted at the end of the day (sim._endOfDay): show today so far.
      const share = sim.dayGreenShare();
      return { progress: Math.min(1, share / Config.ECO_DAY_SHARE), text: `heute bisher ${roundi(share * 100)} %` };
    }
    case "coal_off":
      return { progress: 0, text: "0 / 1" };
    default:
      return { progress: 0, text: "" };
  }
}

/** All achievements, done ones first, each group in the config's order. */
export function achievementRows(sim: Sim | null): AchievementRow[] {
  const rows = Config.ACHIEVEMENTS.map((a): AchievementRow => {
    const done = sim !== null && sim.achieved.includes(a.id);
    if (done) return { id: a.id, title: a.title, text: a.text, reward: a.reward, done, progress: 1, progressText: "" };
    const m = sim !== null ? measure(a.id, sim) : { progress: 0, text: "" };
    return { id: a.id, title: a.title, text: GOAL[a.id] ?? a.text, reward: a.reward, done, progress: m.progress, progressText: m.text };
  });
  return [...rows.filter((r) => r.done), ...rows.filter((r) => !r.done)];
}
