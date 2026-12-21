// The big release starts everyone afresh (Henrik, 2026-12-21): old saves and
// scores do not count any more, are not deleted, and their owners are no newcomers.
import { expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Sim } from "../src/sim/sim";
import { toJson } from "../src/sim/save";
import { campaignState, countryLocked } from "../src/game/campaign";
import { loadHighscores } from "../src/game/highscores";
import { NEWS, unseenNews } from "../src/game/news";
import { loadContinuable, loadSettings, saveGame } from "../src/game/storage";
import { tourDue } from "../src/game/tour";
import { FakeStorage } from "./fakes";

const OLD_SAVE = "energiewende.save.v2", OLD_SCORES = "energiewende.highscores.v1";

function oldPlayer(): FakeStorage {
  const st = new FakeStorage();
  const s = new Sim();
  s.start(Config.Mode.TOKENS, 3, "de");
  st.setItem(OLD_SAVE, toJson(s));
  st.setItem(OLD_SCORES, JSON.stringify(["de", "pl", "fr", "it", "at", "gb", "dk"].map((country, i) => ({ id: `o${i}`, score: 100, at: i + 1, mode: 0, won: true, day: 7, country }))));
  st.setItem("energiewende.finale.v1", "1");
  st.setItem("energiewende.settings.v2", JSON.stringify({ sound: false, style: "swiss", styleChosen: true }));
  st.setItem("energiewende.news.v1", "2026-12-19a");
  return st;
}

it("old games, scores and stars do not count; settings stay; nothing is deleted", () => {
  const st = oldPlayer();
  const before = [st.getItem(OLD_SAVE), st.getItem(OLD_SCORES)];
  expect(loadContinuable(st)).toBeNull();
  expect(loadHighscores(st, "de")).toEqual([]);
  const camp = campaignState(st);
  expect([camp.total, camp.next, countryLocked(camp, "es")]).toEqual([0, "de", true]);
  expect(loadSettings(st)).toMatchObject({ sound: false, style: "swiss" });
  const s = new Sim();
  s.start(Config.Mode.TOKENS, 4, "de");
  saveGame(st, s);
  expect(loadContinuable(st)).not.toBeNull();
  expect([st.getItem(OLD_SAVE), st.getItem(OLD_SCORES)]).toEqual(before);
});

it("an old player reads the news and gets no beginner's tour; a newcomer the other way round", () => {
  const st = oldPlayer();
  expect(unseenNews(st)[0].id).toBe(NEWS[0].id);
  expect(tourDue(st, "de")).toBe(false);
  expect(unseenNews(new FakeStorage())).toEqual([]);
  expect(tourDue(new FakeStorage(), "de")).toBe(true);
});

it("the release note says so, with the balance picture on top", () => {
  const e = NEWS.find((x) => x.id === "2026-12-21a")!;
  expect(e.picture).toBe("balance");
  expect(e.items[0].text).toContain("Bestwerte und Sterne beginnen deshalb bei null");
  expect(JSON.stringify(e)).not.toContain("Bestwerte bleiben");
});
