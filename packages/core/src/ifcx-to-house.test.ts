import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { diff, schemaProblems } from "./ifcx.ts";
import { DOMUSVOX_SCHEMAS, houseToIfcx, IFCX_STANDARD_SCHEMAS, ifcxPath } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import type { House } from "./model.ts";
import { wallsFromRooms } from "./plan-edit.ts";

const sample = (): House => {
  // The sample file's own note is no part of the house.
  let house = Object.fromEntries(
    Object.entries(demo).filter(([key]) => key !== "$comment"),
  ) as unknown as House;
  for (const floor of house.building.floors) house = wallsFromRooms(house, floor.id);
  return house;
};
const stack = (house: House) => {
  const layers = houseToIfcx(house, { id: "demo", timestamp: "2026-12-06T00:00:00Z" });
  return [layers.built, layers.furnishing, layers.smartHome];
};

describe("ifcxToHouse (#344)", () => {
  it("gives back the same house it was written from", () => {
    const house = sample();
    expect(ifcxToHouse(stack(house), house)).toEqual(house);
  });

  it("gives back the whole house from DomusVox's own layer, without the house itself", () => {
    const house = sample();
    const layers = houseToIfcx(house);
    expect(
      ifcxToHouse([layers.built, layers.furnishing, layers.smartHome, layers.domusvox]),
    ).toEqual(house);
    expect(
      schemaProblems([layers.domusvox], { ...IFCX_STANDARD_SCHEMAS, ...DOMUSVOX_SCHEMAS }),
    ).toEqual([]);
  });

  it("reads the parts IFCX carries without the house it came from", () => {
    const house = sample();
    const read = ifcxToHouse(stack(house));
    expect(read.building.floors.map((f) => f.id)).toEqual(house.building.floors.map((f) => f.id));
    expect(read.apartment.rooms.map((r) => [r.id, r.floorId, r.area])).toEqual(
      house.apartment.rooms.map((r) => [r.id, r.floorId, r.area]),
    );
    expect(read.apartment.walls?.map((w) => [w.id, w.start, w.end])).toEqual(
      house.apartment.walls?.map((w) => [w.id, w.start, w.end]),
    );
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
    expect(read.apartment.openings?.map((o) => [o.id, o.wallId]).sort()).toEqual(
      house.apartment.openings?.map((o) => [o.id, o.wallId]).sort(),
    );
    expect(
      read.apartment.openings
        ?.slice()
        .sort(byId)
        .map((o) => [o.start, o.end]),
    ).toEqual(
      house.apartment.openings
        ?.slice()
        .sort(byId)
        .map((o) => [o.start, o.end]),
    );
    expect(read.apartment.furniture?.length).toBe(house.apartment.furniture?.length);
    expect(
      read.household.devices
        .slice()
        .sort(byId)
        .map((d) => [d.id, d.kind, d.roomId]),
    ).toEqual(
      house.household.devices
        .slice()
        .sort(byId)
        .map((d) => [d.id, d.kind, d.roomId]),
    );
  });

  it("takes a change another program made as a layer on top", () => {
    const house = sample();
    const layers = stack(house);
    const wall = house.apartment.walls?.[0];
    if (!wall) throw new Error("the sample has walls");
    const room = house.apartment.rooms[0];
    if (!room) throw new Error("the sample has rooms");
    const change = {
      ...layers[0]!,
      header: { ...layers[0]!.header, id: "demo/architect" },
      data: [
        {
          path: ifcxPath("wall", wall.id),
          attributes: {
            "bsi::ifc::prop::Width": 0.3,
            "domusvox::origin": { origin: "plan" },
          },
        },
        {
          path: ifcxPath("space", room.id),
          attributes: { "bsi::ifc::prop::Name": "Salon", "domusvox::name": null },
        },
      ],
    };
    const read = ifcxToHouse([...layers, change], house);
    const changed = read.apartment.walls?.find((w) => w.id === wall.id);
    expect(changed?.thickness).toBe(0.3);
    expect(changed?.provenance).toEqual({ origin: "plan" });
    expect(read.apartment.rooms.find((r) => r.id === room.id)?.name).toBe("Salon");
    expect((read.apartment.walls ?? []).filter((w) => w !== changed)).toEqual(
      (house.apartment.walls ?? []).filter((w) => w.id !== wall.id),
    );
  });

  it("leaves out what IFCX no longer has, and the diff of both says so", () => {
    const house = sample();
    const device = house.household.devices[0];
    if (!device) throw new Error("the sample has devices");
    const fewer: House = {
      ...house,
      household: { devices: house.household.devices.slice(1) },
    };
    const layers = stack(house);
    const next = stack(fewer);
    const removal = diff(layers, next, "demo/remove-device");
    const read = ifcxToHouse([...layers, removal], house);
    expect(read.household.devices.map((d) => d.id)).not.toContain(device.id);
    expect(read.household.devices).toEqual(fewer.household.devices);
  });
});
