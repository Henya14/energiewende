// Roadmap r8, Kampagne mit Sternen: 1-3 stars per country from the best score,
// a recommended path over the countries (never a lock) and a small start
// bonus from all stars, in new rules only.
import { afterAll, describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import * as Geo from "../src/sim/geo";
import { Game } from "../src/game/game";
import { MapView } from "../src/map/map_view";
import { Sim } from "../src/sim/sim";
import { fromJson, toJson } from "../src/sim/save";
import { CAMPAIGN_ORDER, STAR_THRESHOLDS, campaignFromBest, campaignState, starText, starsFor, thresholdText } from "../src/game/campaign";
import { startBonus, startBonusText } from "../src/sim/start_bonus";
import { HIGHSCORE_KEY, loadHighscores, type HighscoreEntry } from "../src/game/highscores";
import { SAVE_KEY } from "../src/game/storage";
import { COUNTRIES } from "../src/sim/countries";
import { FakeStorage, seeded } from "./fakes";

afterAll(() => Geo.setCountry("de"));

const entry = (id: string, country: string | undefined, score: number, mode: number = Config.Mode.TOKENS): Partial<HighscoreEntry> => ({
  id, score, at: 1000 + score, mode, won: true, day: 7, ...(country === undefined ? {} : { country }),
});
function storageWith(entries: unknown): FakeStorage {
  const st = new FakeStorage();
  st.map.set(HIGHSCORE_KEY, typeof entries === "string" ? entries : JSON.stringify(entries));
  return st;
}
const newGame = (storage: FakeStorage | null) =>
  new Game(new MapView(), { storage, channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });

function sim(stars: number, classic = false, country = "de", seed = 5): Sim {
  const s = new Sim();
  s.classicRules = classic;
  s.campaignStars = stars;
  s.start(Config.Mode.TOKENS, seed, country);
  return s;
}

describe("Sterne aus dem Bestwert", () => {
  it("jedes Land hat drei steigende Schwellen in der Tabelle", () => {
    for (const c of COUNTRIES) {
      const t = STAR_THRESHOLDS[c.id];
      expect(t, c.id).toBeDefined();
      expect(t[0]).toBeLessThan(t[1]);
      expect(t[1]).toBeLessThan(t[2]);
      expect(t[2]).toBeLessThanOrEqual(100);
    }
    expect([...CAMPAIGN_ORDER].sort()).toEqual(COUNTRIES.map((c) => c.id).sort());
  });

  it("zählt die erreichten Schwellen", () => {
    expect(starsFor("de", null)).toBe(0);
    expect(starsFor("de", 39)).toBe(0);
    expect(starsFor("de", 40)).toBe(1);
    expect(starsFor("de", 59)).toBe(1);
    expect(starsFor("de", 60)).toBe(2);
    expect(starsFor("de", 91)).toBe(2);
    expect(starsFor("de", 92)).toBe(3);
    expect(starsFor("de", 100)).toBe(3);
    expect(starsFor("gb", 35)).toBe(1); // harder country, lower bar
    expect(starsFor("at", 40)).toBe(0); // easier country, higher bar
    expect(starsFor("xx", 60)).toBe(2); // unknown country: the default table
    expect(starsFor("de", Number.NaN)).toBe(0);
  });

  it("Karte erklärt die Schwellen, Sterne als Zeichen", () => {
    expect(thresholdText("de")).toBe("★ ab 40 · ★★ ab 60 · ★★★ ab 92 Punkten");
    expect(starText(0)).toBe("☆☆☆");
    expect(starText(2)).toBe("★★☆");
    expect(starText(9)).toBe("★★★");
  });

  it("der beste Token-Wert je Land zählt, Spiele im alten Geld-Modus nicht", () => {
    const st = storageWith([entry("a", "de", 45), entry("b", "de", 62), entry("c", "at", 90), entry("d", "fr", 95, Config.Mode.MONEY)]);
    const camp = campaignState(st);
    const by = (id: string) => camp.countries.find((c) => c.country === id)!;
    expect(by("de")).toMatchObject({ best: 62, stars: 2 });
    expect(by("at")).toMatchObject({ best: 90, stars: 3 });
    expect(by("fr")).toMatchObject({ best: null, stars: 0 });
    expect(camp.total).toBe(5);
  });
});

describe("Kampagnen-Weg: welches Land als Nächstes", () => {
  it("ohne Spiele: Deutschland zuerst, nur das erste Land ist dran", () => {
    const camp = campaignFromBest({});
    expect(camp.next).toBe("de");
    expect(camp.countries.map((c) => c.open)).toEqual([true, false, false, false, false, false, false, false]);
    expect(camp.total).toBe(0);
    expect(camp.bonus).toEqual({});
  });

  it("1 Stern im vorigen Land macht das nächste dran", () => {
    const camp = campaignFromBest({ de: 41 });
    expect(camp.next).toBe("pl");
    expect(camp.countries[1]).toMatchObject({ country: "pl", open: true });
    expect(camp.countries[2].open).toBe(false);
  });

  it("freies Spiel bleibt frei: Sterne in Polen zählen, empfohlen wird trotzdem die Lücke vorn", () => {
    const camp = campaignFromBest({ pl: 90 });
    expect(camp.total).toBe(3);
    expect(camp.next).toBe("de");
    expect(camp.countries.find((c) => c.country === "fr")!.open).toBe(true); // after pl
  });

  it("alle mit 1 Stern: das erste Land unter 3 Sternen; alles voll: keins", () => {
    const one = Object.fromEntries(CAMPAIGN_ORDER.map((id) => [id, STAR_THRESHOLDS[id][0]]));
    expect(campaignFromBest(one).next).toBe("de");
    const full = Object.fromEntries(CAMPAIGN_ORDER.map((id) => [id, 100]));
    expect(campaignFromBest({ ...full, fr: 60 }).next).toBe("fr");
    expect(campaignFromBest(full).next).toBeNull();
    expect(campaignFromBest(full).total).toBe(24);
  });
});

describe("Startbonus aus allen Sternen", () => {
  it("je 3 Sterne +1 kleine Trasse, je 6 Sterne +1 Speicher, gedeckelt", () => {
    expect(startBonus(0)).toEqual({});
    expect(startBonus(2)).toEqual({});
    expect(startBonus(3)).toEqual({ line_small: 1 });
    expect(startBonus(5)).toEqual({ line_small: 1 });
    expect(startBonus(6)).toEqual({ line_small: 2, battery: 1 });
    expect(startBonus(12)).toEqual({ line_small: 4, battery: 2 });
    expect(startBonus(21)).toEqual({ line_small: Config.CAMPAIGN_MAX_LINES, battery: Config.CAMPAIGN_MAX_BATTERIES });
    expect(startBonus(-4)).toEqual({});
    expect(startBonus(Number.NaN)).toEqual({});
    expect(startBonusText(startBonus(6))).toBe("+2 kleine Trassen, +1 Speicher");
    expect(startBonusText(startBonus(3))).toBe("+1 kleine Trasse");
  });

  it("neue Regeln: der Vorrat bekommt den Bonus, ein Toast sagt es", () => {
    const base = sim(0);
    const more = sim(6);
    expect(more.inventory.line_small).toBe(base.inventory.line_small + 2);
    expect(more.inventory.battery).toBe(base.inventory.battery + 1);
    for (const key of Object.keys(base.inventory)) if (key !== "line_small" && key !== "battery") expect(more.inventory[key], key).toBe(base.inventory[key]);
    const toast = more.events.find((e) => e.text.startsWith("Kampagne:"));
    expect(toast?.text).toBe("Kampagne: Deine 6 Sterne bringen +2 kleine Trassen, +1 Speicher zum Start.");
    expect(base.events.some((e) => e.text.startsWith("Kampagne:"))).toBe(false);
    // The rest of the start is the same game (same map, same rng use).
    expect(more.ruleDays).toEqual(base.ruleDays);
    expect(more.rng.getState()).toBe(base.rng.getState());
  });

  it("klassische Regeln (Goldene Spuren): kein Bonus, kein Toast", () => {
    const base = sim(0, true);
    const more = sim(21, true);
    expect(more.inventory).toEqual(base.inventory);
    expect(more.events.map((e) => e.text)).toEqual(base.events.map((e) => e.text));
  });

  it("das Spiel liest die Sterne beim Start frisch aus der Bestenliste", () => {
    const st = storageWith([entry("a", "de", 92), entry("b", "at", 70)]); // 3 + 2 = 5 stars
    const g = newGame(st);
    expect(g.campaign().total).toBe(5);
    g.startGame(Config.Mode.TOKENS, 5, "dk");
    expect(g.sim!.campaignStars).toBe(5);
    expect(g.sim!.inventory.line_small).toBe(sim(0, false, "dk").inventory.line_small + 1);
    expect(g.sim!.events.some((e) => e.text.includes("Deine 5 Sterne"))).toBe(true);
    g.dispose();
  });

  it("die Kampagne schreibt nichts: nur die Bestenliste ist gespeichert", () => {
    const st = storageWith([entry("a", "de", 80)]);
    const before = st.map.get(HIGHSCORE_KEY);
    campaignState(st);
    campaignState(st);
    expect(st.writes).toBe(0);
    expect(st.map.get(HIGHSCORE_KEY)).toBe(before);
    expect([...st.map.keys()]).toEqual([HIGHSCORE_KEY]);
  });
});

describe("kaputter Speicher und alte Daten", () => {
  it("kaputter Text oder fremde Form: null Sterne, kein Bonus, Start geht", () => {
    for (const bad of ["{{nicht json", "42", JSON.stringify({ de: 99 }), JSON.stringify([null, "x", { id: "a", score: 999 }])]) {
      const st = storageWith(bad);
      expect(campaignState(st).total, bad).toBe(0);
      const g = newGame(st);
      g.startGame(Config.Mode.TOKENS, 5, "de");
      expect(g.sim!.campaignStars).toBe(0);
      expect(g.sim!.inventory.line_small).toBe(sim(0).inventory.line_small);
      g.dispose();
    }
  });

  it("ungültige Einträge fallen weg, gültige zählen weiter", () => {
    const st = storageWith([{ ...entry("bad", "de", 100), score: 101 }, entry("ok", "de", 61), { ...entry("bad2", "at", 90), day: 0 }]);
    const camp = campaignState(st);
    expect(camp.countries[0]).toMatchObject({ country: "de", best: 61, stars: 2 });
    expect(camp.total).toBe(2);
  });

  it("gesperrter Speicher (getItem wirft) oder gar keiner: null Sterne", () => {
    const st = new FakeStorage();
    st.getItem = () => {
      throw new Error("SecurityError");
    };
    expect(campaignState(st).total).toBe(0);
    expect(campaignState(null).total).toBe(0);
    const g = newGame(null);
    g.startGame(Config.Mode.TOKENS, 5, "de");
    expect(g.sim!.campaignStars).toBe(0);
    g.dispose();
  });

  it("alte Bestenliste ohne Land zählt für Deutschland und bleibt lesbar", () => {
    const st = storageWith([entry("old", undefined, 66)]);
    expect(loadHighscores(st, "de")[0]).toMatchObject({ id: "old", score: 66, country: "de" });
    expect(campaignState(st).countries[0]).toMatchObject({ country: "de", stars: 2 });
  });

  it("alter Spielstand ohne campaignStars lädt und hat 0; ein neuer behält seinen Wert", () => {
    const s = sim(6);
    const data = JSON.parse(toJson(s));
    expect(data.sim.props.campaignStars).toBe(6);
    const loaded = fromJson(JSON.stringify(data))!;
    expect(loaded.campaignStars).toBe(6);
    expect(loaded.inventory).toEqual(s.inventory);
    delete data.sim.props.campaignStars;
    const old = fromJson(JSON.stringify(data));
    expect(old).not.toBeNull();
    expect(old!.campaignStars).toBe(0);
    expect(old!.inventory).toEqual(s.inventory); // the bonus already given stays, nothing is added again
  });

  it("Weiterspielen gibt keinen zweiten Bonus", () => {
    const st = storageWith([entry("a", "de", 80), entry("b", "at", 85)]); // 6 stars
    const g = newGame(st);
    g.startGame(Config.Mode.TOKENS, 5, "de");
    const lines = g.sim!.inventory.line_small;
    expect(g.saveNow()).toBe("saved");
    expect(st.map.has(SAVE_KEY)).toBe(true);
    g.dispose();
    const g2 = newGame(st);
    expect(g2.continueGame()).toBe(true);
    expect(g2.sim!.inventory.line_small).toBe(lines);
    g2.dispose();
  });
});
