import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import type { DeviceState } from "./integration.ts";
import type { Device, House } from "./model.ts";
import { parseHouse } from "./validate.ts";
import { countsBeforeLeaving, leadsOutside, summarize } from "./status.ts";

const demoHouse = (): House => parseHouse(demo);

/** The demo house with door contacts on the bedroom door and on a door to a garage. */
function withInnerDoors(mark?: Partial<Device>): House {
  const h = demoHouse();
  const garage = {
    id: "garage",
    floorId: h.apartment.rooms.find((r) => r.id === "hallway")?.floorId ?? "",
    name: { en: "Garage", de: "Garage" },
    area: { x: -6, y: 5, width: 6, depth: 3 },
  };
  const garageDoor = {
    id: "hallway-garage-door",
    floorId: garage.floorId,
    kind: "door" as const,
    roomIds: ["hallway", "garage"],
    start: { x: 0, y: 5.2 },
    end: { x: 0, y: 6.1 },
  };
  const devices: Device[] = [
    ...h.household.devices,
    {
      id: "bedroom-door",
      roomId: "bedroom",
      kind: "door",
      name: { en: "Bedroom door", de: "Schlafzimmertür" },
      attachedTo: "landing-bedroom-door",
      ...mark,
    },
    {
      id: "garage-door-contact",
      roomId: "hallway",
      kind: "door",
      name: { en: "Door to the garage", de: "Tür zur Garage" },
      attachedTo: "hallway-garage-door",
    },
  ];
  return {
    ...h,
    apartment: {
      ...h.apartment,
      rooms: [...h.apartment.rooms, garage],
      openings: [...(h.apartment.openings ?? []), garageDoor],
    },
    household: { ...h.household, devices },
  };
}

/** Every device answers, closed and off, except the ones given. */
function statesOf(house: House, changed: Record<string, DeviceState>): Map<string, DeviceState> {
  const states = new Map<string, DeviceState>();
  for (const d of house.household.devices) {
    if (d.kind === "window" || d.kind === "door" || d.kind === "gate") {
      states.set(d.id, { kind: "contact", open: false });
    } else if (d.kind === "light") states.set(d.id, { kind: "light", on: false });
    else if (d.kind === "temperature") states.set(d.id, { kind: "temperature", celsius: 21 });
    else if (d.kind === "humidity") states.set(d.id, { kind: "humidity", percent: 50 });
    else if (d.kind === "alarm") states.set(d.id, { kind: "alarm", alarm: false });
    else if (d.kind === "lock") states.set(d.id, { kind: "lock", locked: true });
    else if (d.kind === "plug") states.set(d.id, { kind: "plug", on: false });
    else if (d.kind === "shutter") states.set(d.id, { kind: "cover", position: 0 });
  }
  for (const [id, state] of Object.entries(changed)) states.set(id, state);
  return states;
}

describe("only doors to the outside hold you back (#733)", () => {
  it("knows from the plan which doors lead outside", () => {
    const h = withInnerDoors();
    const opening = (id: string) => {
      const o = h.apartment.openings?.find((x) => x.id === id);
      if (!o) throw new Error(id);
      return o;
    };
    expect(leadsOutside(h, opening("front-door-opening"))).toBe(true);
    expect(leadsOutside(h, opening("hallway-garage-door"))).toBe(true);
    expect(leadsOutside(h, opening("landing-bedroom-door"))).toBe(false);
  });

  it("says all good with the bedroom door open", () => {
    const h = withInnerDoors();
    const base = summarize(h, statesOf(h, {}));
    const s = summarize(h, statesOf(h, { "bedroom-door": { kind: "contact", open: true } }));
    expect(s.openDoors).toEqual([]);
    expect(s.level).toBe(base.level);
    // Nor does it hold you back when it does not answer.
    const silent = summarize(h, statesOf(h, { "bedroom-door": { kind: "unavailable" } }));
    expect(silent.unavailable.map((d) => d.id)).not.toContain("bedroom-door");
  });

  it("counts the front door and the door to the garage", () => {
    const h = withInnerDoors();
    const s = summarize(
      h,
      statesOf(h, {
        "front-door": { kind: "contact", open: true },
        "garage-door-contact": { kind: "contact", open: true },
      }),
    );
    expect(s.level).toBe("attention");
    expect(s.openDoors.map((d) => d.id)).toEqual(["front-door", "garage-door-contact"]);
  });

  it("counts an inner door Ben marked as important", () => {
    const h = withInnerDoors({ beforeLeaving: true });
    const s = summarize(h, statesOf(h, { "bedroom-door": { kind: "contact", open: true } }));
    expect(s.openDoors.map((d) => d.id)).toEqual(["bedroom-door"]);
  });

  it("counts a door contact whose door is not known", () => {
    const h = demoHouse();
    const loose: Device = { id: "loose", roomId: "hallway", kind: "door", name: "Door" };
    expect(countsBeforeLeaving(h, loose)).toBe(true);
  });
});
