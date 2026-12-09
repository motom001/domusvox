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

  it("carries a piece's variant, colours and optional parts without the house (#203, #237)", () => {
    const house = sample();
    const [first, ...rest] = house.apartment.furniture ?? [];
    const chosen: House = {
      ...house,
      apartment: {
        ...house.apartment,
        furniture: [
          {
            ...first!,
            element: "furniture_home:bar_stool",
            variant: "plain",
            colours: { seat: "petrol", frame: "black" },
            parts: { backrest: true },
          },
          ...rest,
        ],
      },
    };
    const read = ifcxToHouse(stack(chosen));
    expect(read.apartment.furniture?.find((f) => f.id === first!.id)).toMatchObject({
      element: "furniture_home:bar_stool",
      variant: "plain",
      colours: { seat: "petrol", frame: "black" },
      parts: { backrest: true },
    });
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

  describe("the roof (D57)", () => {
    const roofed = (): House => {
      const house = sample();
      return {
        ...house,
        building: {
          ...house.building,
          site: {
            outline: [
              { x: 0, y: 0 },
              { x: 10, y: 0 },
              { x: 10, y: 8 },
            ],
            sources: [],
            roof: "Satteldach",
            roofPitch: 38,
            roofOverhang: 0.4,
            roofColor: "#8a4b3c",
            roofProvenance: { origin: "plan" },
          },
        },
      };
    };
    const roofNode = (layers: ReturnType<typeof stack>) =>
      layers[0]!.data.find((n) => n.path === ifcxPath("roof", "demo"));

    it("is an IfcRoof of its standard type on the top floor with walls, and comes back", () => {
      const house = roofed();
      const layers = stack(house);
      const roof = roofNode(layers);
      expect(roof?.attributes?.["bsi::ifc::prop::PredefinedType"]).toBe("GABLE_ROOF");
      expect(roof?.attributes?.["domusvox::roof"]).toEqual({
        shape: "gabled",
        pitch: 38,
        overhang: 0.4,
        color: "#8a4b3c",
      });
      const top = [...house.building.floors].sort((a, b) => b.level - a.level)[0]!;
      const storey = layers[0]!.data.find(
        (n) => n.path === ifcxPath("storey", top.id) && n.children?.Roof,
      );
      expect(storey?.children?.Roof).toBe(ifcxPath("roof", "demo"));
      expect(schemaProblems(layers, { ...IFCX_STANDARD_SCHEMAS, ...DOMUSVOX_SCHEMAS })).toEqual([]);
      expect(ifcxToHouse(layers, house)).toEqual(house);
    });

    it("takes the shape from an architect's predefined type, and drops a removed roof", () => {
      const house = roofed();
      const layers = stack(house);
      const roof = ifcxPath("roof", "demo");
      const architect = {
        ...layers[0]!,
        header: { ...layers[0]!.header, id: "demo/architect" },
        data: [
          {
            path: roof,
            attributes: { "bsi::ifc::prop::PredefinedType": "HIP_ROOF", "domusvox::roof": null },
          },
        ],
      };
      const read = ifcxToHouse([...layers, architect], house);
      expect(read.building.site?.roof).toBe("hipped");
      expect(read.building.site?.roofPitch).toBeUndefined();
      expect(read.building.site?.roofProvenance).toEqual({ origin: "plan" });

      const plain = { ...house.building.site! };
      delete (plain as { roof?: string }).roof;
      const without = stack({ ...house, building: { ...house.building, site: plain } });
      const removal = diff(layers, without, "demo/no-roof");
      const gone = ifcxToHouse([...layers, removal], house).building.site;
      expect(gone?.roof).toBeUndefined();
      expect(gone?.roofPitch).toBeUndefined();
      expect(gone?.outline).toEqual(house.building.site?.outline);
    });
  });
});
