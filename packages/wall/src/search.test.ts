import { describe, expect, it } from "vitest";
import { createDemoHouse } from "@domusvox/demo-house";
import { findDevices, isAsking, searchKinds, searchPlaces } from "./search.ts";

const house = createDemoHouse();
const floors = house.building.floors;

describe("search by finger (#127)", () => {
  it("offers only kinds the house has", () => {
    const kinds = searchKinds(house);
    expect(kinds.length).toBeGreaterThan(0);
    for (const kind of kinds)
      expect(findDevices(house, floors, { kind }, "en").length).toBeGreaterThan(0);
  });

  it("asks where only among places that have that kind", () => {
    const places = searchPlaces(house, floors, "lights");
    expect(places.length).toBeGreaterThan(0);
    for (const { floor, rooms } of places) {
      expect(rooms.length).toBeGreaterThan(0);
      for (const room of rooms) {
        expect(room.floorId).toBe(floor.id);
        expect(
          findDevices(house, floors, { kind: "lights", place: { roomId: room.id } }, "en").length,
        ).toBeGreaterThan(0);
      }
    }
  });

  it("narrows by kind, then by floor or room", () => {
    const lights = findDevices(house, floors, { kind: "lights" }, "en");
    expect(lights.every((f) => f.device.kind === "light")).toBe(true);
    const first = lights[0]!;
    const onFloor = findDevices(
      house,
      floors,
      { kind: "lights", place: { floorId: first.floor.id } },
      "en",
    );
    expect(onFloor.every((f) => f.floor.id === first.floor.id)).toBe(true);
    const inRoom = findDevices(
      house,
      floors,
      { kind: "lights", place: { roomId: first.room.id } },
      "en",
    );
    expect(inRoom.every((f) => f.room.id === first.room.id)).toBe(true);
    expect(inRoom.length).toBeLessThanOrEqual(onFloor.length);
  });

  it("finds by typed words in device, room and floor names, without minding accents or case", () => {
    const any = findDevices(house, floors, {}, "de")[0]!;
    const roomWord = (any.room.name as { de?: string; en: string }).de ?? any.room.name;
    const typed = (typeof roomWord === "string" ? roomWord : "")
      .toUpperCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "");
    const found = findDevices(house, floors, { text: typed }, "de");
    expect(found.some((f) => f.device.id === any.device.id)).toBe(true);
    expect(findDevices(house, floors, { text: "zzzz-nothing" }, "en")).toEqual([]);
  });

  it("shows nothing until something is asked", () => {
    expect(isAsking({})).toBe(false);
    expect(isAsking({ text: "  " })).toBe(false);
    expect(isAsking({ kind: "lights" })).toBe(true);
  });
});
