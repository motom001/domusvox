import { DEVICE_KINDS, HOUSE_SCHEMA } from "@domusvox/core";
import schema from "@domusvox/core/house.schema.json" with { type: "json" };
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import demoHouse from "./demo-house.json" with { type: "json" };

const validate = new Ajv2020({ allErrors: true }).compile(schema);

describe("house JSON Schema", () => {
  it("accepts the demo house", () => {
    expect(validate(demoHouse), JSON.stringify(validate.errors)).toBe(true);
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
});
