import type { House } from "@domusvox/core";
import { createDemoHouse } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import { partsInRoom } from "./parts.ts";

describe("parts a sensor can sit on", () => {
  const house: House = createDemoHouse();
  it("lists the windows of a room first for a window sensor, numbered per kind", () => {
    const parts = partsInRoom(house, "living-room", "window");
    expect(parts.length).toBeGreaterThan(0);
    expect(parts[0]?.kind).toBe("window");
    expect(parts.filter((p) => p.kind === "window").map((p) => p.number)[0]).toBe(1);
  });

  it("offers doors first for a door sensor", () => {
    const parts = partsInRoom(house, "hallway", "door");
    expect(parts[0]?.kind).toBe("door");
  });
});
