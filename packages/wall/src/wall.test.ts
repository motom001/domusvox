import { COMPASS, summarize } from "@domusvox/core";
import { createDemoHouse, DemoIntegration } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import {
  createTranslator,
  detectLanguage,
  languageName,
  LANGUAGES,
  type MessageKey,
} from "./i18n/index.ts";
import { statusText } from "./status-text.ts";

describe("i18n", () => {
  it("detects German and falls back to English", () => {
    expect(detectLanguage(["de-AT", "en"])).toBe("de");
    expect(detectLanguage(["fr-FR", "en-GB"])).toBe("en");
    expect(detectLanguage(["fr-FR"])).toBe("en");
  });

  it("finds every message file, English first, each named in its own language", () => {
    expect(LANGUAGES[0]).toBe("en");
    expect(LANGUAGES).toContain("de");
    expect(languageName("de")).toBe("Deutsch");
    expect(languageName("en")).toBe("English");
  });

  it("falls back to English for a language without a file", () => {
    expect(createTranslator("xx")("view.list")).toBe("List");
  });

  it("fills placeholders and picks plural forms", () => {
    const de = createTranslator("de");
    expect(de("status.lightsOn", { count: 1, places: "Küche" })).toBe("1 Licht an: Küche");
    expect(de("status.lightsOn", { count: 2, places: "Küche und Flur" })).toBe(
      "2 Lichter an: Küche und Flur",
    );
  });
});

describe("status line text", () => {
  it("names the rooms in the reader's language", () => {
    const house = createDemoHouse();
    const summary = summarize(house, new DemoIntegration(house).states());
    expect(statusText(summary, house, createTranslator("en"), "en")).toEqual({
      headline: "Before you leave:",
      lines: ["1 window open: Kitchen", "2 lights on: Living room and Hallway"],
    });
    expect(statusText(summary, house, createTranslator("de"), "de").lines).toEqual([
      "1 Fenster offen: Küche",
      "2 Lichter an: Wohnzimmer und Flur",
    ]);
  });

  it("says that everything is fine in one sentence", () => {
    const house = createDemoHouse();
    const integration = new DemoIntegration(house);
    integration.set("kitchen-window", { kind: "contact", open: false });
    integration.set("living-room-light", { kind: "light", on: false });
    integration.set("hallway-light", { kind: "light", on: false });
    const summary = summarize(house, integration.states());
    expect(statusText(summary, house, createTranslator("en"), "en")).toEqual({
      headline: "All windows and doors are closed and all lights are off.",
      lines: [],
    });
  });
});

describe("setup texts", () => {
  it("has a text for every plausibility finding and compass direction", () => {
    const codes = [
      "rooms-larger-than-floor",
      "rooms-much-smaller",
      "room-longer-than-house",
      "fewer-windows",
      "more-windows",
    ];
    for (const language of ["en", "de"]) {
      const t = createTranslator(language);
      for (const code of codes) {
        const key = `setup.finding.${code}` as MessageKey;
        expect(t(key)).not.toBe(key);
      }
      for (const c of COMPASS) {
        const key = `compass.${c}` as MessageKey;
        expect(t(key)).not.toBe(key);
      }
    }
  });
});
