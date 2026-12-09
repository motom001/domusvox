import { createDemoHouse } from "@domusvox/demo-house";
import { houseToOpenPlan } from "@domusvox/openplan3d";
import { describe, expect, it } from "vitest";
import { createTranslator } from "../i18n/index.ts";
import { goneRooms, planShape } from "./OpenPlan3D.tsx";

describe("openPlan3D's project kept through names changed in DomusVox (#195)", () => {
  const house = createDemoHouse();
  const shape = (h: typeof house) =>
    JSON.stringify(planShape(houseToOpenPlan(h, { language: "de" })));

  it("is the same plan when only a room's name or use changed", () => {
    const renamed = {
      ...house,
      apartment: {
        ...house.apartment,
        rooms: house.apartment.rooms.map((r, i) =>
          i === 0 ? { ...r, name: { en: "Studio", de: "Atelier" }, use: "office" as const } : r,
        ),
      },
    };
    expect(shape(renamed)).toBe(shape(house));
  });

  it("is another plan when a room grew", () => {
    const grown = {
      ...house,
      apartment: {
        ...house.apartment,
        rooms: house.apartment.rooms.map((r, i) =>
          i === 0 ? { ...r, area: { ...r.area, width: r.area.width + 0.5 } } : r,
        ),
      },
    };
    expect(shape(grown)).not.toBe(shape(house));
  });
});

describe("rooms a save from openPlan3D took out (#195)", () => {
  const house = createDemoHouse();
  const t = createTranslator("de");
  const withDevice = house.apartment.rooms.find((r) =>
    house.household.devices.some((d) => d.roomId === r.id),
  )!;
  const other = house.apartment.rooms.find(
    (r) => r.id !== withDevice.id && r.floorId === withDevice.floorId,
  )!;

  it("names a gone room with its devices and the room they are in now", () => {
    const after = {
      ...house,
      apartment: {
        ...house.apartment,
        rooms: house.apartment.rooms.filter((r) => r.id !== withDevice.id),
      },
      household: {
        ...house.household,
        devices: house.household.devices.map((d) =>
          d.roomId === withDevice.id ? { ...d, roomId: other.id } : d,
        ),
      },
    };
    const said = goneRooms(house, after, t, "de");
    const name = (n: string | Readonly<Record<string, string>>) =>
      typeof n === "string" ? n : (n.de ?? n.en ?? "");
    expect(said).toContain(name(withDevice.name));
    expect(said).toContain(name(other.name));
    const device = house.household.devices.find((d) => d.roomId === withDevice.id)!;
    expect(said).toContain(name(device.name));
  });

  it("does not name a room found again under another id with the same name", () => {
    const after = {
      ...house,
      apartment: {
        ...house.apartment,
        rooms: house.apartment.rooms.map((r) =>
          r.id === other.id ? { ...r, id: `${r.id}-again` } : r,
        ),
      },
    };
    expect(goneRooms(house, after, t, "de")).toBe("");
  });

  it("says nothing when every room is still there", () => {
    expect(goneRooms(house, house, t, "de")).toBe("");
  });
});
