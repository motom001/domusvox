import type { DeviceState, House } from "@domusvox/core";
import { createDemoHouse } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import { stateLabel } from "./components/DeviceControl.tsx";
import { createTranslator } from "./i18n/index.ts";
import { runningParts } from "./running.ts";

describe("appliances that run (#226)", () => {
  const base = createDemoHouse();
  const house: House = {
    ...base,
    household: {
      devices: [
        ...base.household.devices,
        {
          id: "washer-plug",
          roomId: "laundry",
          kind: "plug",
          name: { en: "Washing machine" },
          attachedTo: "washer",
        },
        { id: "loose-plug", roomId: "laundry", kind: "plug", name: { en: "Plug" } },
      ],
    },
  };

  it("are the furniture whose smart plug is on", () => {
    const states = new Map<string, DeviceState>([
      ["washer-plug", { kind: "plug", on: true }],
      ["loose-plug", { kind: "plug", on: true }],
    ]);
    expect([...runningParts(house, states)]).toEqual(["washer"]);
    // A washing machine that is done draws almost nothing.
    states.set("washer-plug", { kind: "plug", on: true, watts: 1.2 });
    expect(runningParts(house, states).size).toBe(0);
    states.set("washer-plug", { kind: "plug", on: true, watts: 1900 });
    expect([...runningParts(house, states)]).toEqual(["washer"]);
    states.set("washer-plug", { kind: "plug", on: false });
    expect(runningParts(house, states).size).toBe(0);
    states.set("washer-plug", { kind: "unavailable" });
    expect(runningParts(house, states).size).toBe(0);
  });

  it("say what a measuring plug draws, in words", () => {
    const t = createTranslator("de");
    expect(stateLabel({ kind: "plug", on: true, watts: 1830 }, "de", t)).toBe("An, 1.830\u00a0W");
    expect(stateLabel({ kind: "plug", on: false, watts: 0 }, "de", t)).toBe("Aus");
  });

  it("say how much water a watering controller let through (#242)", () => {
    const t = createTranslator("de");
    expect(stateLabel({ kind: "valve", open: true, litres: 1250 }, "de", t)).toMatch(
      /^Offen, 1\.250\sl verbraucht$/u,
    );
    expect(stateLabel({ kind: "other", on: true }, "de", t)).toBe("An");
    expect(stateLabel({ kind: "other" }, "de", t)).toBe("Nur angezeigt, Art noch unbekannt");
  });
});
