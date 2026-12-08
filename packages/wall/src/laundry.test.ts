import type { DeviceState } from "@domusvox/core";
import { createDemoHouse, initialDemoStates } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import { laundryText } from "./components/LaundryLine.tsx";
import { createTranslator } from "./i18n/index.ts";
import { LAUNDRY_MS, laundryHints, loadLaundry, toggleLaundry } from "./laundry.ts";

function memory() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
  };
}

describe("laundry mode (#229)", () => {
  const house = createDemoHouse();
  const t = createTranslator("en");
  const now = Date.parse("2026-12-08T09:00:00Z");

  it("lasts a day per room and home, and ends with another tap", () => {
    const storage = memory();
    toggleLaundry("demo", "bathroom", storage, now);
    expect([...loadLaundry("demo", storage, now)]).toEqual([["bathroom", now + LAUNDRY_MS]]);
    expect(loadLaundry("home-1", storage, now).size).toBe(0);
    expect(loadLaundry("demo", storage, now + LAUNDRY_MS).size).toBe(0);
    toggleLaundry("demo", "bathroom", storage, now);
    expect(loadLaundry("demo", storage, now).size).toBe(0);
  });

  it("asks for air when the drying room gets humid", () => {
    const states = initialDemoStates(house);
    const [hint] = laundryHints(house, states, new Map([["bathroom", now + LAUNDRY_MS]]));
    expect(hint).toEqual({ kind: "airNow", roomId: "bathroom", humidity: 74 });
    if (hint) {
      expect(laundryText(hint, house, "en", t)).toBe(
        "Bathroom: laundry is drying and the humidity is 74 %. Air for ten minutes now.",
      );
    }
  });

  it("asks to close the window when the room gets cold, and is calm otherwise", () => {
    const states = new Map<string, DeviceState>(initialDemoStates(house));
    states.set("bathroom-window", { kind: "contact", open: true });
    states.set("bathroom-temperature", { kind: "temperature", celsius: 14.5 });
    const rooms = new Map([["bathroom", now + LAUNDRY_MS]]);
    expect(laundryHints(house, states, rooms)).toEqual([
      { kind: "closeWindow", roomId: "bathroom", celsius: 14.5 },
    ]);
    states.set("bathroom-temperature", { kind: "temperature", celsius: 21 });
    expect(laundryHints(house, states, rooms)[0]?.kind).toBe("drying");
  });
});
