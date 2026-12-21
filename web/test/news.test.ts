// "Was ist neu" (news.ts): once after an update, only for players who played
// before; the write that marks it seen may fail without harm.
import { countryById } from "../src/sim/countries";
import { describe, expect, it } from "vitest";
import * as Config from "../src/sim/config";
import { Game } from "../src/game/game";
import { HIGHSCORE_KEY } from "../src/game/highscores";
import { CAMPAIGN_ORDER, thresholdsFor } from "../src/game/campaign";
import { EXPORT_FULL_DAY_GWH, UNSERVED_FULL, greenFull } from "../src/game/score";
import { NEWS, NEWS_KEY, markNewsSeen, unseenNews } from "../src/game/news";
import { SETTINGS_KEY } from "../src/game/storage";
import { MapView } from "../src/map/map_view";
import { FakeStorage, seeded } from "./fakes";

function game(storage: FakeStorage | null): Game {
  return new Game(new MapView(), { storage, channel: null, fetch: (() => Promise.reject(new Error("offline"))) as never, feedbackUrl: "", random: seeded(7) });
}

describe("what's new", () => {
  it("a first visit shows no card, and the second visit none either (the e2e found this)", () => {
    const st = new FakeStorage();
    const g = game(st);
    expect(g.overlay.kind).toBe("start");
    expect(st.getItem(NEWS_KEY)).toBe(NEWS[0].id);
    st.setItem(SETTINGS_KEY, "{}"); // played in between
    expect(game(st).overlay.kind).toBe("start");
  });

  it("a player who played before sees the newest entry once", () => {
    const st = new FakeStorage();
    st.setItem(SETTINGS_KEY, JSON.stringify({ sound: true }));
    const g = game(st);
    expect(g.overlay).toMatchObject({ kind: "news", back: "start", entries: [NEWS[0]] });
    expect(st.getItem(NEWS_KEY)).toBe(NEWS[0].id);
    g.escape();
    expect(g.overlay.kind).toBe("start");
    expect(game(st).overlay.kind).toBe("start");
  });

  it("only entries newer than the one seen come", () => {
    const st = new FakeStorage();
    st.setItem(HIGHSCORE_KEY, "[]");
    st.setItem(NEWS_KEY, NEWS[0].id);
    expect(unseenNews(st)).toEqual([]);
    st.setItem(NEWS_KEY, "2000-01-01");
    // The big release repeats today's earlier entries, so they are not shown next to it.
    const covered = new Set(NEWS.flatMap((e) => e.covers ?? []));
    expect(unseenNews(st).map((e) => e.id)).toEqual(NEWS.filter((e) => !covered.has(e.id)).map((e) => e.id));
  });

  it("a failing write leaves nothing stored and the card comes again next time", () => {
    const st = new FakeStorage();
    st.setItem(SETTINGS_KEY, "{}");
    const set = st.setItem.bind(st);
    st.setItem = (k: string, v: string) => {
      if (k === NEWS_KEY) throw new Error("quota");
      set(k, v);
    };
    expect(() => markNewsSeen(st)).not.toThrow();
    expect(st.getItem(NEWS_KEY)).toBeNull();
    expect(game(st).overlay.kind).toBe("news");
    expect(game(st).overlay.kind).toBe("news");
  });

  it("without storage there is no card; from the menu it opens and goes back to the menu", () => {
    expect(game(null).overlay.kind).toBe("start");
    const g = game(new FakeStorage());
    g.startGame(Config.Mode.TOKENS, 5);
    g.openMenu();
    g.showOverlay({ kind: "news", back: "menu", entries: NEWS.slice(0, 1) });
    expect(g.overlay.kind).toBe("news");
    g.escape();
    expect(g.overlay.kind).toBe("menu");
  });

  it("ids sort by date, newest first", () => {
    for (let i = 1; i < NEWS.length; i++) expect(NEWS[i - 1].id > NEWS[i].id).toBe(true);
    // A letter after the date marks a second update on the same day ("2026-12-16b").
    for (const e of NEWS) expect(e.id).toMatch(/^\d{4}-\d{2}-\d{2}[a-z]?$/);
  });
});

describe("the big release of 2026-12-16", () => {
  it("covers everything from today once: a player who saw nothing of today gets one card", () => {
    const st = new FakeStorage();
    st.setItem(HIGHSCORE_KEY, "[]");
    st.setItem(NEWS_KEY, "2026-12-15");
    // The big release of 2026-12-17 comes on top of it; the covered ones never show.
    expect(unseenNews(st).map((e) => e.id)).toEqual(["2026-12-21a", "2026-12-19b", "2026-12-19a", "2026-12-18d", "2026-12-18c", "2026-12-18b", "2026-12-18a", "2026-12-17i", "2026-12-17h", "2026-12-17g", "2026-12-17f", "2026-12-17e", "2026-12-16c"]);
    // Every item of the covered entries is in the big one (the drag hint only once).
    const big = NEWS.find((e) => e.id === "2026-12-16c")!;
    expect(big.headline).toBeTruthy();
    const titles = new Set(big.items.map((i) => i.title));
    for (const id of big.covers ?? []) {
      const old = NEWS.find((e) => e.id === id)!;
      for (const it of old.items) if (it.title !== "Verschieben per Ziehen") expect(titles.has(it.title), it.title).toBe(true);
    }
    // Two groups: tonight first, then earlier today; no item without a group.
    const groups = [...new Set(big.items.map((i) => i.group))];
    expect(groups).toEqual(["Neu heute Abend", "Heute schon gekommen"]);
  });

  it("a player who saw the earlier card of today still gets the big one", () => {
    const st = new FakeStorage();
    st.setItem(HIGHSCORE_KEY, "[]");
    st.setItem(NEWS_KEY, "2026-12-16b");
    expect(unseenNews(st).map((e) => e.id)).toEqual(["2026-12-21a", "2026-12-19b", "2026-12-19a", "2026-12-18d", "2026-12-18c", "2026-12-18b", "2026-12-18a", "2026-12-17i", "2026-12-17h", "2026-12-17g", "2026-12-17f", "2026-12-17e", "2026-12-16c"]);
  });

  it("every line exists in English too", async () => {
    const { vi } = await import("vitest");
    const de = NEWS.find((e) => e.id === "2026-12-16c")!;
    vi.resetModules();
    const i18n = await import("../src/i18n");
    i18n.setLangForTest("en");
    try {
      const en = (await import("../src/game/news")).NEWS.find((e) => e.id === "2026-12-16c")!;
      expect(en.items).toHaveLength(de.items.length);
      expect(en.headline).toBe("Big update");
      expect(en.date).toBe("December 16, 2026");
      en.items.forEach((it, k) => {
        expect(it.text, it.title).not.toBe(de.items[k].text);
        expect(it.text).not.toMatch(/[äöüß]| und | der | die | das /);
        expect(it.group).toBe(k < 10 ? "New tonight" : "Earlier today");
      });
    } finally {
      i18n.setLangForTest("de");
      vi.resetModules();
    }
  });
});

describe("the big release of 2026-12-17", () => {
  it("covers today's four entries: whoever saw any of them, or none, gets this one card", () => {
    for (const seen of ["2026-12-16c", "2026-12-17", "2026-12-17b", "2026-12-17c", "2026-12-17d"]) {
      const st = new FakeStorage();
      st.setItem(HIGHSCORE_KEY, "[]");
      st.setItem(NEWS_KEY, seen);
      expect(unseenNews(st).map((e) => e.id), seen).toEqual(["2026-12-21a", "2026-12-19b", "2026-12-19a", "2026-12-18d", "2026-12-18c", "2026-12-18b", "2026-12-18a", "2026-12-17i", "2026-12-17h", "2026-12-17g", "2026-12-17f", "2026-12-17e"]);
    }
  });

  it("groups today's changes by topic, not by the hour they came (Henrik)", () => {
    const big = NEWS.find((e) => e.id === "2026-12-17e")!;
    expect(big.headline).toBe("Großes Update");
    expect(big.covers).toEqual(["2026-12-17d", "2026-12-17c", "2026-12-17b", "2026-12-17"]);
    expect([...new Set(big.items.map((i) => i.group))]).toEqual(["Ein härterer Start", "Bauen", "Wetter", "Länder und Karten", "Besser zu sehen"]);
    const all = big.items.map((i) => `${i.title} ${i.text}`).join(" ");
    expect(all).not.toMatch(/heute Abend|Heute schon/);
    // The covered entries' main points are still in it.
    for (const fact of ["ein Viertel", "2 von 8 GW", "Rechtsklick", "Pro Tag geht nur ein Kraftwerk", "eigene Leitungen", "am Abend", "gewonnene Spiele", "mittlere Trasse", "Taste M", "F drücken", "Umspannwerk", "Offshore-Paket", "24 statt 36", "mittags am Tag davor", "Trapani", "Kärnten", "Polen", "Import/Export", "Speicher", "„Kohle“"]) {
      expect(all, fact).toContain(fact);
    }
  });

  it("every line exists in English too", async () => {
    const { vi } = await import("vitest");
    const de = NEWS.find((e) => e.id === "2026-12-17e")!;
    vi.resetModules();
    const i18n = await import("../src/i18n");
    i18n.setLangForTest("en");
    try {
      const en = (await import("../src/game/news")).NEWS.find((e) => e.id === "2026-12-17e")!;
      expect(en.items).toHaveLength(de.items.length);
      expect(en.headline).toBe("Big update");
      en.items.forEach((it, k) => {
        expect(it.text, it.title).not.toBe(de.items[k].text);
        expect(it.text).not.toMatch(/[äöüß]| und | der | die | das /);
        expect(["A harder start", "Building", "Weather", "Countries and maps", "Easier to see"]).toContain(it.group);
      });
    } finally {
      i18n.setLangForTest("de");
      vi.resetModules();
    }
  });
});

describe("the balance release of 2026-12-17 (less luck, more skill)", () => {
  it("comes after the big release and names what changed for the player", () => {
    const st = new FakeStorage();
    st.setItem(HIGHSCORE_KEY, "[]");
    st.setItem(NEWS_KEY, "2026-12-17e");
    expect(unseenNews(st).map((e) => e.id)).toEqual(["2026-12-21a", "2026-12-19b", "2026-12-19a", "2026-12-18d", "2026-12-18c", "2026-12-18b", "2026-12-18a", "2026-12-17i", "2026-12-17h", "2026-12-17g", "2026-12-17f"]);
    const text = JSON.stringify(NEWS.find((e) => e.id === "2026-12-17f"));
    for (const fact of ["Dunkelflaute", "2 Stunden früher", "einzige Trasse", "★★★ ab 92", "★★★ ab 75", "jedes dritte", "HGÜ"]) expect(text, fact).toContain(fact);
  });

  it("every line exists in English too", async () => {
    const { vi } = await import("vitest");
    const de = NEWS.find((e) => e.id === "2026-12-17f")!;
    vi.resetModules();
    const i18n = await import("../src/i18n");
    i18n.setLangForTest("en");
    try {
      const en = (await import("../src/game/news")).NEWS.find((e) => e.id === "2026-12-17f")!;
      expect(en.items).toHaveLength(de.items.length);
      expect(en.headline).toBe("Less luck, more skill");
      const text = JSON.stringify(en);
      expect(text).not.toMatch(/[äöüß]| und | der | die | das /);
      for (const fact of ["dark lull", "2 hours earlier", "only line", "★★★ from 92", "★★★ from 75", "every third", "HVDC"]) expect(text, fact).toContain(fact);
    } finally {
      i18n.setLangForTest("de");
      vi.resetModules();
    }
  });
});

describe("the achievements release of 2026-12-17", () => {
  it("comes right after the share release and names the new rules", () => {
    const st = new FakeStorage();
    st.setItem(HIGHSCORE_KEY, "[]");
    st.setItem(NEWS_KEY, "2026-12-17f");
    expect(unseenNews(st).map((e) => e.id)).toEqual(["2026-12-21a", "2026-12-19b", "2026-12-19a", "2026-12-18d", "2026-12-18c", "2026-12-18b", "2026-12-18a", "2026-12-17i", "2026-12-17h", "2026-12-17g"]);
    const text = JSON.stringify(NEWS.find((e) => e.id === "2026-12-17g"));
    for (const fact of ["6 Windparks, 2 davon auf See", "am Netz", "Ende Tag 4", "Polen: Tag 5", "18 statt 21", "HGÜ"]) expect(text, fact).toContain(fact);
  });

  it("every line exists in English too", async () => {
    const { vi } = await import("vitest");
    const de = NEWS.find((e) => e.id === "2026-12-17g")!;
    vi.resetModules();
    const i18n = await import("../src/i18n");
    i18n.setLangForTest("en");
    try {
      const en = (await import("../src/game/news")).NEWS.find((e) => e.id === "2026-12-17g")!;
      expect(en.items).toHaveLength(de.items.length);
      expect(en.headline).toBe("Achievements that fit every country");
      const text = JSON.stringify(en);
      expect(text).not.toMatch(/[äöüß]| und | der | die | das /);
      for (const fact of ["6 wind farms, 2 of them at sea", "on the grid", "end of day 4", "Poland: day 5", "18 instead of 21", "HVDC"]) expect(text, fact).toContain(fact);
    } finally {
      i18n.setLangForTest("de");
      vi.resetModules();
    }
  });
});

describe("Sven's release of 2026-12-17", () => {
  it("comes right after the share release and names every change, in both languages", async () => {
    const st = new FakeStorage();
    st.setItem(HIGHSCORE_KEY, "[]");
    st.setItem(NEWS_KEY, "2026-12-17g");
    expect(unseenNews(st).map((e) => e.id)).toEqual(["2026-12-21a", "2026-12-19b", "2026-12-19a", "2026-12-18d", "2026-12-18c", "2026-12-18b", "2026-12-18a", "2026-12-17i", "2026-12-17h"]);
    const de = JSON.stringify(NEWS.find((e) => e.id === "2026-12-17h"));
    for (const fact of ["sofort", "Einschalten", "Bereitschaft", "Import", "1 HGÜ → 2 mittlere", "+2 Speicher oder +1 Gaskraftwerk", "Atomausstieg", "Weiter immer weiter", "Sturm"]) expect(de, fact).toContain(fact);
    const { vi } = await import("vitest");
    vi.resetModules();
    const i18n = await import("../src/i18n");
    i18n.setLangForTest("en");
    try {
      const en = (await import("../src/game/news")).NEWS.find((e) => e.id === "2026-12-17h")!;
      const text = JSON.stringify(en);
      expect(text).not.toMatch(/[äöüß]| und | der | die | das /);
      for (const fact of ["at once", "Switch on", "Standby", "1 HVDC → 2 middle", "+2 storage or +1 gas plant", "nuclear phase-out", "On and On", "storm"]) expect(text, fact).toContain(fact);
    } finally {
      i18n.setLangForTest("de");
      vi.resetModules();
    }
  });
});

describe("the share release of 2026-12-17 (Netz teilen)", () => {
  it("comes after Sven's", () => {
    expect(NEWS.find((e) => e.id === "2026-12-17i")!.id).toBe("2026-12-17i");
    const st = new FakeStorage();
    st.setItem(NEWS_KEY, "2026-12-17h");
    expect(unseenNews(st).map((e) => e.id)).toEqual(["2026-12-21a", "2026-12-19b", "2026-12-19a", "2026-12-18d", "2026-12-18c", "2026-12-18b", "2026-12-18a", "2026-12-17i"]);
  });

  it("every line exists in English too", async () => {
    const { vi } = await import("vitest");
    const de = NEWS.find((e) => e.id === "2026-12-17i")!;
    vi.resetModules();
    const i18n = await import("../src/i18n");
    i18n.setLangForTest("en");
    try {
      const en = (await import("../src/game/news")).NEWS.find((e) => e.id === "2026-12-17i")!;
      expect(en.items).toHaveLength(de.items.length);
      expect(en.headline).toBe("Show off your grid");
      const text = JSON.stringify(en);
      expect(text).not.toMatch(/[äöüß]| und | der | die | das /);
      for (const fact of ["Share grid", "WhatsApp", "own game stays", "Play it yourself"]) expect(text, fact).toContain(fact);
    } finally {
      i18n.setLangForTest("de");
      vi.resetModules();
    }
  });

  it("tells where the button is and that the own game stays", () => {
    const text = JSON.stringify(NEWS.find((e) => e.id === "2026-12-17i")!);
    expect(text).toContain("Netz teilen");
    expect(text).toContain("WhatsApp");
    expect(text).toContain("eigene Spielstand bleibt");
  });
});

describe("the balance release of 2026-12-18 (dark lull)", () => {
  it("names the number of this build", () => {
    // The number of that build; Germany's lull got milder again on 2026-12-20.
    expect(JSON.stringify(NEWS.find((e) => e.id === "2026-12-18b"))).toContain("20 % mehr Strom statt 30 %");
  });
});

describe("the release of 2026-12-21 (an easier Germany, 100 points possible)", () => {
  it("names the numbers of this build", () => {
    const text = JSON.stringify(NEWS.find((e) => e.id === "2026-12-21a"));
    expect(text).toContain(`${Math.round((countryById("de")!.balance!.lullCold! - 1) * 100)} % mehr Strom statt 20 %`);
    expect(countryById("de")!.balance!.newRulesInventory).toBeUndefined();
    expect(countryById("at")!.balance!.newRulesInventory).toBeUndefined();
    expect(text).toContain(`Österreich ${thresholdsFor("at")[2]} statt 88`);
    expect(text).toContain(`Deutschland ${thresholdsFor("de")[2]} statt 87`);
    for (const [name, id, before] of [["Polen", "pl", 75], ["Italien", "it", 85], ["Dänemark", "dk", 88], ["Großbritannien", "gb", 90]] as const) expect(text).toContain(`${name} ${thresholdsFor(id)[2]} statt ${before}`);
    for (const id of ["dk", "pl"]) expect(text).toContain(`ersten Stern jetzt ab ${thresholdsFor(id)[0]} statt 35 Punkten und den zweiten ab ${thresholdsFor(id)[1]} statt 55`);
    // Bigger lines (0.8), added to the same note the same day.
    const gw = (n: number): string => String(n).replace(".", ",");
    const { SMALL, MEDIUM, BIG } = Config.LineSize;
    expect(text).toContain(`klein ${gw(Config.LINE_CAPACITY_NEW[SMALL])} GW, mittel ${gw(Config.LINE_CAPACITY_NEW[MEDIUM])} statt 6, HGÜ ${gw(Config.LINE_CAPACITY_NEW[BIG])} statt 8`);
    expect(text).toContain(`Supraleiter bringen +${Config.UPGRADES.find((u) => u.id === "superconductor")!.bigBonus} statt +3 GW, automatische Verbindungen bleiben bei ${Config.AUTO_LINK_GW} GW`);
    expect(Config.NEW_AREA_GIFT_EVERY).toBe(1);
    expect(text).toContain("Jeder neue Ort bringt jetzt eine kleine Trasse mit");
    expect(thresholdsFor("fr")[2]).toBe(97);
    expect(text).toContain(`${CAMPAIGN_ORDER.map((id) => countryById(id)!.name).join(", ")}.`);
    const full = (id: string): number => Math.round(greenFull({ country: id }) * 100);
    expect(text).toContain(`Bisher überall ab 90 % Ökostrom. Jetzt in Polen schon ab ${full("pl")} %, Dänemark und Österreich ab ${full("dk")} %, Spanien ab ${full("es")} %, Italien, Großbritannien und Frankreich ab ${full("it")} %. In Deutschland bleibt es bei ${full("de")} %`);
    expect([full("gb"), full("fr"), full("at")]).toEqual([full("it"), full("it"), full("dk")]);
    expect(text).toContain(`brauchen Wohngebiete ${Math.round((countryById("at")!.balance!.lullCold! - 1) * 100)} % mehr Strom statt 30 %`);
    expect(countryById("fr")!.balance!.newRulesInventory!.wind).toBe(-1);
    expect(text).toContain("Frankreich startet mit einem Windpark weniger");
    expect(text).toContain(`${Math.round((countryById("gb")!.balance!.lullCold! - 1) * 100)} % mehr Strom statt 5 %`);
    expect(text).toContain(`höchstens ${String(UNSERVED_FULL * 100).replace(".", ",")} %`);
    expect(text).toContain(`reichen jetzt ${EXPORT_FULL_DAY_GWH} GWh am Tag`);
  });
  it("is the newest and never names the surprise", () => {
    expect(NEWS[0].id).toBe("2026-12-21a");
    expect(JSON.stringify(NEWS[0])).not.toMatch(/schabi/i);
  });
});

describe("the release of 2026-12-19 (key numbers on top)", () => {
  it("names the numbers of this build", () => {
    const e = NEWS.find((entry) => entry.id === "2026-12-19a")!;
    const text = JSON.stringify(e);
    for (const [name, id] of [["Deutschland", "de"], ["Österreich", "at"], ["Dänemark", "dk"], ["Frankreich", "fr"], ["Italien", "it"], ["Großbritannien", "gb"]]) {
      // The marks of that build; most went up on 2026-12-21.
      const then: Record<string, number> = { at: 88, de: 87, dk: 88, fr: 97, it: 85, gb: 90 };
      expect(text).toContain(`${name} ${then[id]}`);
    }
    expect(text).toContain("Polen bleibt bei 75");
    expect(text).toContain(`startet bei ${Config.PRICE_BASE} statt 25`);
    expect(text).toContain(`Windpark kostet ${Config.PRICE_CT.wind} ct`);
    expect(text).toContain(`Limit von ${Config.PRICE_MAX} ct/kWh`);
    expect(text).not.toMatch(/schabi/i);
  });
});

describe("the style release of 2026-12-19", () => {
  it("comes right before the easier Germany and never names the surprise", () => {
    expect(NEWS[1].id).toBe("2026-12-19b");
    const st = new FakeStorage();
    st.setItem(NEWS_KEY, "2026-12-19a");
    expect(unseenNews(st).map((e) => e.id)).toEqual(["2026-12-21a", "2026-12-19b"]);
    expect(JSON.stringify(NEWS[1])).not.toMatch(/schabi/i);
  });
});
