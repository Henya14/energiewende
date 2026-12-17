// Languages (i18n.ts): German by default (tests, golden traces), English on
// request; the choice is stored, place names are only translated for display.
import { afterEach, describe, expect, it } from "vitest";
import { L, browserLang, lang, pickLang, placeName, setLangForTest } from "../src/i18n";

afterEach(() => setLangForTest("de"));

describe("language", () => {
  it("tests run in German", () => {
    expect(lang()).toBe("de");
    expect(L("Weiterspielen", "Continue")).toBe("Weiterspielen");
  });

  it("the stored choice wins, then the browser; German only for German browsers", () => {
    expect(pickLang("en", ["de-DE"])).toBe("en");
    expect(pickLang("de", ["en-US"])).toBe("de");
    expect(pickLang(null, ["de-AT", "en"])).toBe("de");
    expect(pickLang(null, ["fr-FR", "en-GB"])).toBe("en");
    expect(pickLang("xx", ["fr-FR"])).toBe("en");
    expect(pickLang(null, null)).toBe("de");
    expect(browserLang([])).toBe("en");
  });

  it("English texts and place names only for display", () => {
    setLangForTest("en");
    expect(L("Weiterspielen", "Continue")).toBe("Continue");
    expect(placeName("Import Frankreich")).toBe("Import/export France");
    expect(placeName("Berlin")).toBe("Berlin");
    setLangForTest("de");
    expect(placeName("Import Frankreich")).toBe("Import/Export Frankreich");
  });
});
