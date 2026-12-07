import type { House } from "@domusvox/core";
import { createDemoHouse } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import { isLightFitting, partsInRoom } from "./parts.ts";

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

  it("offers a smart plug the furniture of its room, no windows or doors (#230)", () => {
    const parts = partsInRoom(house, "living-room", "plug");
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.every((p) => p.kind === "furniture" || p.kind === "light")).toBe(true);
  });

  it("offers lamps only light fittings, and shutters only windows", () => {
    const base = createDemoHouse();
    const roomId = base.apartment.rooms[0]?.id ?? "";
    const withFittings: House = {
      ...base,
      apartment: {
        ...base.apartment,
        furniture: [
          ...(base.apartment.furniture ?? []),
          {
            id: "fitting",
            roomId,
            category: "furniture",
            element: "electrical:chandelier",
            footprint: [],
          },
          { id: "sofa", roomId, category: "sofa", footprint: [] },
        ] as NonNullable<House["apartment"]["furniture"]>,
      },
    };
    const lights = partsInRoom(withFittings, roomId, "light");
    expect(lights).toEqual([{ id: "fitting", kind: "light", number: 1, what: "chandelier" }]);
    expect(isLightFitting("basis:ceiling_lamp")).toBe(true);
    expect(isLightFitting("sofa")).toBe(false);
    const shutterParts = partsInRoom(withFittings, roomId, "shutter");
    expect(shutterParts.every((p) => p.kind === "window")).toBe(true);
  });
});
