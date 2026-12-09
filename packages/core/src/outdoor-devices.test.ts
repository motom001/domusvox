import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { houseToIfcx } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import { houseState } from "./assistant.ts";
import { roomMould } from "./mould.ts";
import {
  isOutside,
  outdoorAreaOf,
  parseHouse,
  summarize,
  withOutdoorArea,
  type DeviceState,
  type House,
} from "./index.ts";

/** The demo house with a site, a garden and a terrace, and devices outside (#614). */
const house = (): House => {
  const base = Object.fromEntries(
    Object.entries(demo).filter(([key]) => key !== "$comment"),
  ) as unknown as House;
  return {
    ...base,
    building: {
      ...base.building,
      site: {
        outline: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 8 },
        ],
        sources: [],
        outdoor: [
          { id: "garden", kind: "garden", use: "private" },
          { id: "terrace", kind: "terrace", use: "private" },
        ],
      },
    },
    household: {
      devices: [
        ...base.household.devices,
        { id: "garden-light", roomId: "garden", kind: "light", name: "Gartenlicht" },
        { id: "garden-gate", roomId: "garden", kind: "gate", name: "Gartentor" },
        { id: "terrace-climate", roomId: "terrace", kind: "humidity", name: "Terrasse" },
        { id: "terrace-temp", roomId: "terrace", kind: "temperature", name: "Außen" },
      ],
    },
  };
};

const states = (entries: Record<string, DeviceState>) => new Map(Object.entries(entries));

describe("devices outside (#614)", () => {
  it("may sit in an outdoor area of the site, not in a made-up room", () => {
    const h = house();
    expect(() => parseHouse(h)).not.toThrow();
    expect(isOutside(h, h.household.devices.at(-1)!)).toBe(true);
    expect(isOutside(h, h.household.devices[0]!)).toBe(false);
    expect(outdoorAreaOf(h, "terrace")?.kind).toBe("terrace");
    const lost: House = {
      ...h,
      household: {
        devices: [{ id: "x", roomId: "pond", kind: "light", name: "Teich" }],
      },
    };
    expect(() => parseHouse(lost)).toThrow(/roomId must name an existing room or outdoor area/);
  });

  it("adds an outdoor area of a kind only once, and only where there is a site", () => {
    const h = house();
    expect(withOutdoorArea(h, "garden")).toEqual({ house: h, id: "garden" });
    const added = withOutdoorArea(h, "balcony");
    expect(added?.id).toBe("balcony");
    expect(added?.house.building.site?.outdoor?.at(-1)).toEqual({
      id: "balcony",
      kind: "balcony",
      use: "private",
    });
    const building = { ...h.building };
    delete (building as { site?: unknown }).site;
    expect(withOutdoorArea({ ...h, building }, "garden")).toBeUndefined();
  });

  it("keeps them when written to IFCX and read back", () => {
    const h = house();
    const layers = houseToIfcx(h, { id: "demo", timestamp: "2026-12-09T00:00:00Z" });
    const read = ifcxToHouse([layers.built, layers.furnishing, layers.smartHome], h);
    expect(read.household.devices.filter((d) => isOutside(h, d)).map((d) => d.roomId)).toEqual([
      "garden",
      "garden",
      "terrace",
      "terrace",
    ]);
    expect(JSON.stringify(layers.built)).toContain("IfcExternalSpatialElement");
  });

  it("leaves garden lights and silent sensors out of the status line, not an open gate", () => {
    const h = house();
    const indoor = Object.fromEntries(
      h.household.devices
        .filter((d) => !isOutside(h, d))
        .map((d): [string, DeviceState] => [
          d.id,
          d.kind === "light"
            ? { kind: "light", on: false }
            : d.kind === "temperature"
              ? { kind: "temperature", celsius: 20 }
              : { kind: "contact", open: false },
        ]),
    );
    const calm = summarize(h, states({ ...indoor, "garden-light": { kind: "light", on: true } }));
    expect(calm.lightsOn).toEqual([]);
    expect(calm.unavailable.map((d) => d.id)).not.toContain("terrace-temp");
    const gate = summarize(
      h,
      states({ ...indoor, "garden-gate": { kind: "contact", open: true } }),
    );
    expect(gate.openGates.map((d) => d.id)).toEqual(["garden-gate"]);
  });

  it("names the area for assistants", () => {
    const h = house();
    const state = houseState(
      h,
      states({ "terrace-temp": { kind: "temperature", celsius: 4 } }),
      "en",
    );
    expect(state.temperatures).toContainEqual({ room: "terrace", celsius: 4 });
  });

  it("gives the mould check no outside humidity", () => {
    const h = house();
    const wet = states({ "terrace-climate": { kind: "humidity", percent: 95 } });
    for (const room of h.apartment.rooms) {
      expect(roomMould(h, wet, room.id)?.basis.humiditySource ?? "assumed").toBe("assumed");
    }
  });
});
