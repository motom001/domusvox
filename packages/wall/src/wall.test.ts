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
import { planLeaves } from "./components/leaves.ts";
import { liveLink } from "./components/DeviceControl.tsx";
import { stillProblem } from "./components/CameraView.tsx";
import { doorbellCamera, newRings } from "./components/DoorbellAlert.tsx";
import { statusLook, statusText } from "./status-text.ts";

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

  it("gives an all-clear only for what it can see (#845)", () => {
    const base = createDemoHouse();
    const quiet = {
      ...base,
      household: { devices: base.household.devices.filter((d) => d.kind === "window") },
    };
    const states = new Map(
      quiet.household.devices.map((d) => [d.id, { kind: "contact", open: false }] as const),
    );
    const say = (house: typeof base) =>
      statusText(summarize(house, states), house, createTranslator("en"), "en");
    expect(say(quiet)).toEqual({
      headline: "Everything DomusVox can see is closed and off.",
      lines: ["Out of sight: windows or doors in 4 rooms"],
    });
    const openings = (base.apartment.openings ?? []).filter((o) =>
      quiet.household.devices.some((d) => d.attachedTo === o.id),
    );
    expect(say({ ...quiet, apartment: { ...quiet.apartment, openings } })).toEqual({
      headline: "All windows and doors are closed and all lights are off.",
      lines: [],
    });
  });

  it("gives no green all-clear for a home without devices (#845)", () => {
    const base = createDemoHouse();
    const empty = { ...base, household: { devices: [] } };
    const summary = summarize(empty, new Map());
    expect(statusLook(summary)).toBe("unknown");
    expect(statusText(summary, empty, createTranslator("en"), "en").headline).toBe(
      "Nothing here reports yet whether something is open or on.",
    );
  });

  it("says in one line that a whole system is out of reach (D53)", () => {
    const house = createDemoHouse();
    const states = new Map(
      house.household.devices.map(
        (d) => [d.id, { kind: "unavailable", offline: "Homey" }] as const,
      ),
    );
    const lines = statusText(
      summarize(house, states),
      house,
      createTranslator("en"),
      "en",
      states,
    ).lines;
    // Doorbells and cameras never count in the status line (#264): a ring shows on its own.
    const counted = house.household.devices.filter(
      (d) => d.kind !== "doorbell" && d.kind !== "camera",
    ).length;
    expect(lines).toEqual([`Homey not reachable: ${String(counted)} devices unknown`]);
  });

  it("names the breaker when every device behind it is silent (#202)", () => {
    const house = createDemoHouse();
    const integration = new DemoIntegration(house);
    for (const id of ["living-room-light", "kitchen-light", "hallway-light", "guest-wc-light"])
      integration.set(id, { kind: "unavailable" });
    const states = integration.states();
    const lines = statusText(
      summarize(house, states),
      house,
      createTranslator("en"),
      "en",
      states,
    ).lines;
    expect(lines.filter((l) => l.includes("tripped"))).toEqual([
      "Circuit breaker F6 in the Hallway board may have tripped: 4 devices do not answer in " +
        "Living room, Kitchen, Hallway, and Guest toilet",
    ]);
    expect(lines.some((l) => l.includes("not responding"))).toBe(false);
  });

  it("names a sounding alarm first and a weak battery before leaving (#244)", () => {
    const base = createDemoHouse();
    const house = {
      ...base,
      household: {
        devices: [
          ...base.household.devices,
          {
            id: "kitchen-smoke",
            roomId: "kitchen",
            kind: "alarm" as const,
            name: { en: "Smoke alarm", de: "Rauchmelder" },
          },
          {
            id: "hall-smoke",
            roomId: "hallway",
            kind: "alarm" as const,
            name: { en: "Smoke alarm", de: "Rauchmelder" },
          },
        ],
      },
    };
    const integration = new DemoIntegration(house);
    integration.set("kitchen-smoke", { kind: "alarm", alarm: true, what: "smoke" });
    integration.set("hall-smoke", { kind: "alarm", alarm: false, lowBattery: true });
    const states = integration.states();
    const summary = summarize(house, states);
    const lines = statusText(summary, house, createTranslator("de"), "de", states).lines;
    expect(lines[0]).toBe("Rauchalarm in Küche");
    expect(lines).toContain("1 Batterie schwach: Rauchmelder, Flur");
  });

  it("names an unlocked front door before leaving (#236)", () => {
    const base = createDemoHouse();
    const house = {
      ...base,
      household: {
        devices: [
          ...base.household.devices,
          {
            id: "front-door-lock",
            roomId: "hallway",
            kind: "lock" as const,
            name: { en: "Front door", de: "Haustür" },
          },
        ],
      },
    };
    const integration = new DemoIntegration(house);
    integration.set("front-door-lock", { kind: "lock", locked: false });
    const summary = summarize(house, integration.states());
    expect(summary.unlocked.map((d) => d.id)).toEqual(["front-door-lock"]);
    expect(statusText(summary, house, createTranslator("de"), "de").lines).toContain(
      "1 Tür aufgeschlossen: Haustür",
    );
    integration.set("front-door-lock", { kind: "lock", locked: true });
    expect(summarize(house, integration.states()).unlocked).toEqual([]);
  });

  it("names a fan heater left on, and the open window in its room (#230)", () => {
    const base = createDemoHouse();
    const house = {
      ...base,
      apartment: {
        ...base.apartment,
        furniture: [
          ...(base.apartment.furniture ?? []),
          {
            id: "fan-heater",
            roomId: "bathroom",
            category: "fanHeater",
            footprint: [
              { x: 0, y: 0 },
              { x: 0.3, y: 0 },
              { x: 0.3, y: 0.2 },
              { x: 0, y: 0.2 },
            ],
            height: 0.3,
          },
        ],
      },
      household: {
        devices: [
          ...base.household.devices,
          {
            id: "heater-plug",
            roomId: "bathroom",
            kind: "plug" as const,
            name: { en: "Fan heater", de: "Heizlüfter" },
            attachedTo: "fan-heater",
          },
          {
            id: "fridge-plug",
            roomId: "kitchen",
            kind: "plug" as const,
            name: { en: "Fridge", de: "Kühlschrank" },
          },
        ],
      },
    };
    const integration = new DemoIntegration(house);
    integration.set("heater-plug", { kind: "plug", on: true });
    integration.set("fridge-plug", { kind: "plug", on: true });
    const t = createTranslator("de");
    let summary = summarize(house, integration.states());
    expect(summary.heatersOn.map((d) => d.id)).toEqual(["heater-plug"]);
    expect(statusText(summary, house, t, "de").lines).toContain("1 Heizgerät an: Badezimmer");
    integration.set("bathroom-window", { kind: "contact", open: true });
    summary = summarize(house, integration.states());
    expect(summary.heatingOutside.map((d) => d.id)).toEqual(["heater-plug"]);
    expect(statusText(summary, house, t, "de").lines).toContain(
      "1 Heizgerät an: Badezimmer bei offenem Fenster",
    );
    integration.set("heater-plug", { kind: "plug", on: false });
    expect(summarize(house, integration.states()).heatersOn).toEqual([]);
  });

  it("says that everything is fine in one sentence", () => {
    const house = createDemoHouse();
    const integration = new DemoIntegration(house);
    integration.set("kitchen-window", { kind: "contact", open: false });
    integration.set("living-room-light", { kind: "light", on: false });
    integration.set("hallway-light", { kind: "light", on: false });
    const summary = summarize(house, integration.states());
    expect(statusText(summary, house, createTranslator("en"), "en")).toEqual({
      headline: "Everything DomusVox can see is closed and off.",
      // Two windows of the demo house have no contact on purpose (#845).
      lines: ["Out of sight: Guest toilet and Study"],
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

describe("open and tilted on the plan (#211)", () => {
  it("says when a window is only tilted", () => {
    const house = createDemoHouse();
    const integration = new DemoIntegration(house);
    integration.set("bathroom-window", { kind: "contact", open: true, tilted: true });
    const summary = summarize(house, integration.states());
    expect(statusText(summary, house, createTranslator("de"), "de").lines[0]).toBe(
      "2 Fenster offen: Küche und Badezimmer (gekippt)",
    );
  });

  it("swings open leaves out and stands tilted ones off, closed ones stay", () => {
    const house = createDemoHouse();
    const integration = new DemoIntegration(house);
    integration.set("bathroom-window", { kind: "contact", open: true, tilted: true });
    const ground = planLeaves(house, "ground-floor", integration.states());
    expect(ground.map((l) => [l.key, l.state])).toEqual([["kitchen-window-0", "open"]]);
    expect(ground[0]?.arc).toMatch(/^M .* A /);
    const upper = planLeaves(house, "upper-floor", integration.states());
    expect(upper.map((l) => [l.key, l.state])).toEqual([["bathroom-window-0", "tilted"]]);
    expect(upper[0]?.arc).toBeUndefined();
  });
});

describe("camera pictures (#438)", () => {
  it("say calmly why there is no picture", () => {
    expect(stillProblem(200)).toBeUndefined();
    expect(stillProblem(401)).toBe("forbidden");
    expect(stillProblem(403)).toBe("forbidden");
    expect(stillProblem(404)).toBe("failed");
    expect(stillProblem(502)).toBe("failed");
  });
});

describe("cameras", () => {
  const camera = { id: "cam", roomId: "hall", kind: "camera" as const, name: "Yard" };
  it("opens a live picture the browser can show", () => {
    expect(liveLink({ ...camera, stream: "https://nvr.local/yard" })).toBe(
      "https://nvr.local/yard",
    );
    expect(liveLink({ ...camera, stream: "rtsp://nvr.local/yard" })).toBeUndefined();
    expect(liveLink(camera)).toBeUndefined();
  });
});

describe("doorbells (#264)", () => {
  const base = createDemoHouse();
  const house = {
    ...base,
    household: {
      devices: [
        {
          id: "bell",
          roomId: "hall",
          kind: "doorbell" as const,
          name: "Front door",
          attachedTo: "front-door",
        },
        {
          id: "cam-door",
          roomId: "garden",
          kind: "camera" as const,
          name: "Door camera",
          attachedTo: "front-door",
        },
        { id: "cam-hall", roomId: "hall", kind: "camera" as const, name: "Hall" },
        { id: "cam-yard", roomId: "garden", kind: "camera" as const, name: "Yard" },
      ],
    },
  };
  const all = (id: string) => (id === "bell" ? undefined : { still: `/api/devices/${id}/picture` });
  const bell = house.household.devices[0]!;

  it("show the camera that looks at the door", () => {
    // The system's own camera first, then one on the same door, then the only one in the room.
    expect(doorbellCamera(house, bell, "en", all, "cam-yard")?.id).toBe("cam-yard");
    expect(doorbellCamera(house, bell, "en", all)?.id).toBe("cam-door");
    expect(
      doorbellCamera(
        house,
        { id: "bell", roomId: "hall", kind: "doorbell", name: "Bell" },
        "en",
        all,
      )?.id,
    ).toBe("cam-hall");
    // A video doorbell shows its own picture.
    expect(
      doorbellCamera(house, bell, "en", (id) => (id === "bell" ? { still: "/bell" } : undefined))
        ?.id,
    ).toBe("bell");
    expect(doorbellCamera(house, bell, "en", () => undefined)).toBeUndefined();
  });

  it("notice a new ring, not the same one twice", () => {
    const quiet = new Map([["bell", { kind: "doorbell" as const, ringing: false }]]);
    const rings = new Map([["bell", { kind: "doorbell" as const, ringing: true, since: "a" }]]);
    const again = new Map([["bell", { kind: "doorbell" as const, ringing: true, since: "b" }]]);
    expect(newRings(quiet, rings)).toEqual(["bell"]);
    expect(newRings(rings, rings)).toEqual([]);
    expect(newRings(rings, again)).toEqual(["bell"]);
    expect(newRings(undefined, quiet)).toEqual([]);
  });
});
