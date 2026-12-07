import { answered, summarize, type DeviceState } from "@domusvox/core";
import { createDemoHouse, initialDemoStates } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import { stateLabel } from "./components/DeviceControl.tsx";
import { createTranslator } from "./i18n/index.ts";
import { statusText } from "./status-text.ts";

describe("electric door locks (#236)", () => {
  const house = createDemoHouse();
  const t = createTranslator("en");

  it("sit on the front door of the demo house, locked", () => {
    const lock = house.household.devices.find((d) => d.kind === "lock");
    expect(lock?.attachedTo).toBe("front-door-opening");
    expect(initialDemoStates(house).get("front-door-lock")).toEqual({ kind: "lock", locked: true });
  });

  it("name an unlocked or stuck door before leaving", () => {
    const states = new Map<string, DeviceState>(initialDemoStates(house));
    states.set("front-door-lock", { kind: "lock", locked: false, jammed: true });
    const summary = summarize(house, states);
    expect(summary.unlocked.map((d) => d.id)).toEqual(["front-door-lock"]);
    expect(statusText(summary, house, t, "en", states).lines).toContain(
      "1 door not locked: Front door lock",
    );
  });

  it("say their state in words and count a lock on its way as answered", () => {
    expect(stateLabel({ kind: "lock", locked: true }, "en", t)).toBe("Locked");
    expect(stateLabel({ kind: "lock", locked: false, jammed: true }, "en", t)).toBe(
      "Stuck, not locked",
    );
    const command = { deviceId: "front-door-lock", action: "lock" } as const;
    expect(answered(command, { kind: "lock", locked: false, moving: "locking" })).toBe(true);
    expect(answered(command, { kind: "lock", locked: false })).toBe(false);
  });
});
