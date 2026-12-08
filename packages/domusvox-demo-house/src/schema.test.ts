import { DEVICE_KINDS, HOUSE_SCHEMA, OPENING_KINDS } from "@domusvox/core";
import schema from "@domusvox/core/house.schema.json" with { type: "json" };
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import demoHouse from "./demo-house.json" with { type: "json" };

const validate = new Ajv2020({ allErrors: true }).compile(schema);

describe("house JSON Schema", () => {
  it("accepts the demo house", () => {
    expect(validate(demoHouse), JSON.stringify(validate.errors)).toBe(true);
  });

  it("accepts outlines, walls and openings and matches the opening kinds", () => {
    const house = {
      ...structuredClone(demoHouse),
      apartment: {
        rooms: demoHouse.apartment.rooms.map((r) => ({
          ...r,
          outline: [
            { x: r.area.x, y: r.area.y },
            { x: r.area.x + r.area.width, y: r.area.y },
            { x: r.area.x, y: r.area.y + r.area.depth },
          ],
        })),
        walls: [
          {
            id: "w1",
            floorId: "ground-floor",
            roomIds: ["kitchen"],
            start: { x: 0, y: 0 },
            end: { x: 1, y: 0 },
          },
        ],
        openings: [
          {
            id: "o1",
            floorId: "ground-floor",
            kind: "window",
            wallId: "w1",
            roomIds: ["kitchen"],
            start: { x: 0.2, y: 0 },
            end: { x: 0.8, y: 0 },
            sillHeight: 0.9,
          },
        ],
      },
    };
    expect(validate(house), JSON.stringify(validate.errors)).toBe(true);
    expect(schema.properties.apartment.properties.openings.items.properties.kind.enum).toEqual([
      ...OPENING_KINDS,
    ]);
  });

  it("matches the model in the core", () => {
    const { properties } = schema;
    expect(properties.schema.const).toBe(HOUSE_SCHEMA);
    expect(properties.household.properties.devices.items.properties.kind.enum).toEqual([
      ...DEVICE_KINDS,
    ]);
  });

  it("rejects an unknown device kind and a bad id", () => {
    const broken = structuredClone(demoHouse) as unknown as {
      household: { devices: { id: string; kind: string }[] };
    };
    broken.household.devices[0]!.kind = "toaster";
    broken.household.devices[1]!.id = "Kitchen Light";
    expect(validate(broken)).toBe(false);
    expect(validate.errors?.map((e) => e.instancePath)).toEqual(
      expect.arrayContaining(["/household/devices/0/kind", "/household/devices/1/id"]),
    );
  });

  it("accepts wall layers on a wall and on the building (#570)", () => {
    const layers = [{ material: "solid_brick", thickness: 365 }];
    const house = structuredClone(demoHouse) as unknown as {
      building: Record<string, unknown>;
    };
    house.building.outsideWallLayers = layers;
    expect(validate(house), JSON.stringify(validate.errors)).toBe(true);
    house.building.outsideWallLayers = [{ material: "cheese", thickness: 1 }];
    expect(validate(house)).toBe(false);
  });
});
