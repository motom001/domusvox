import type { House } from "@domusvox/core";
import { createDemoHouse } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import { createTranslator } from "../i18n/index.ts";
import { isLightFitting, partsInRoom, type Part } from "./parts.ts";
import { partLabels, showDevice } from "./SmartHome.tsx";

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
    expect(lights).toEqual([
      {
        id: "fitting",
        kind: "light",
        number: 1,
        what: "chandelier",
        category: "furniture",
        element: "electrical:chandelier",
      },
    ]);
    expect(isLightFitting("basis:ceiling_lamp")).toBe(true);
    expect(isLightFitting("sofa")).toBe(false);
    const shutterParts = partsInRoom(withFittings, roomId, "shutter");
    expect(shutterParts.every((p) => p.kind === "window")).toBe(true);
  });
});

describe("the device list (#47)", () => {
  const t = createTranslator("de");
  const spot = (id: string, number: number): Part => ({
    id,
    kind: "light",
    number,
    what: "recessed_spot",
    category: "furniture",
    element: "electrical:recessed_spot",
  });

  it("names parts from the catalogue and numbers only what repeats", () => {
    const names = new Map([
      ["electrical:recessed_spot", { de: "Einbaustrahler", en: "Recessed spot" }],
    ]);
    const parts: Part[] = [
      spot("a", 1),
      spot("b", 2),
      { ...spot("c", 3), element: "electrical:pendant_light", what: "pendant_light" },
      { ...spot("d", 4), name: "Esstischlampe" },
      { id: "w", kind: "window", number: 1 },
    ];
    expect([...partLabels(parts, t, names, "de").values()]).toEqual([
      "Einbaustrahler 1",
      "Einbaustrahler 2",
      "pendant light",
      "Esstischlampe",
      "Fenster 1",
    ]);
  });

  it("shows devices without a room, or not yet on anything", () => {
    const lamp = { kind: "light" } as Parameters<typeof showDevice>[0];
    const thermometer = { kind: "temperature" } as Parameters<typeof showDevice>[0];
    const inRoom = { roomId: "kitchen" };
    expect(showDevice(lamp, undefined, "noRoom")).toBe(true);
    expect(showDevice(lamp, inRoom, "noRoom")).toBe(false);
    expect(showDevice(lamp, inRoom, "noPart")).toBe(true);
    expect(showDevice(lamp, { ...inRoom, attachedTo: "spot" }, "noPart")).toBe(false);
    expect(showDevice(thermometer, inRoom, "noPart")).toBe(false);
    expect(showDevice(lamp, { ...inRoom, attachedTo: "spot" }, "all")).toBe(true);
  });
});
