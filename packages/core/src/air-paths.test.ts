import { describe, expect, it } from "vitest";
import { airPaths, exchangeMinutes, nextTried, openingsAir } from "./air-paths.ts";
import type { DeviceState } from "./integration.ts";
import { HOUSE_SCHEMA, type House } from "./model.ts";

// Two rooms side by side, 4 × 3 m each: bedroom on the left with a window to
// the north (y = 0), living room on the right with a window to the south, a
// door between them and a door from the living room to the hall.
const house = (): House => ({
  schema: HOUSE_SCHEMA,
  building: { name: "Test", floors: [{ id: "g", name: "Ground", level: 0 }] },
  apartment: {
    rooms: [
      { id: "bed", floorId: "g", name: "Bedroom", area: { x: 0, y: 0, width: 4, depth: 3 } },
      { id: "living", floorId: "g", name: "Living", area: { x: 4, y: 0, width: 4, depth: 3 } },
      { id: "hall", floorId: "g", name: "Hall", area: { x: 8, y: 0, width: 2, depth: 3 } },
    ],
    openings: [
      {
        id: "bed-window",
        floorId: "g",
        kind: "window",
        roomIds: ["bed"],
        start: { x: 1, y: 0 },
        end: { x: 2, y: 0 },
      },
      {
        id: "living-window",
        floorId: "g",
        kind: "window",
        roomIds: ["living"],
        start: { x: 5, y: 3 },
        end: { x: 6, y: 3 },
      },
      {
        id: "bed-door",
        floorId: "g",
        kind: "door",
        roomIds: ["bed", "living"],
        start: { x: 4, y: 1 },
        end: { x: 4, y: 2 },
      },
      {
        id: "hall-door",
        floorId: "g",
        kind: "door",
        roomIds: ["living", "hall"],
        start: { x: 8, y: 1 },
        end: { x: 8, y: 2 },
      },
    ],
  },
  household: {
    devices: [
      {
        id: "bed-contact",
        roomId: "bed",
        kind: "window",
        name: "Window",
        attachedTo: "bed-window",
      },
    ],
  },
});

const states = (entries: Record<string, DeviceState>) => new Map(Object.entries(entries));
const of = (rooms: ReturnType<typeof airPaths>, id: string) => rooms.find((r) => r.roomId === id);

describe("air paths (#484)", () => {
  it("knows where an opening's state comes from", () => {
    const air = openingsAir(
      house(),
      states({ "bed-contact": { kind: "contact", open: true, tilted: true } }),
      new Map([["hall-door", "open"]]),
    );
    const by = new Map(air.map((a) => [a.opening.id, a]));
    expect(by.get("bed-window")).toMatchObject({
      state: "tilted",
      source: "sensor",
      outside: true,
    });
    expect(by.get("hall-door")).toMatchObject({ state: "open", source: "tried", outside: false });
    expect(by.get("bed-door")).toMatchObject({ state: "closed", source: "unknown" });
  });

  it("airs a room through its own window, and no other room behind a closed door", () => {
    const rooms = airPaths(house(), states({ "bed-contact": { kind: "contact", open: true } }));
    expect(of(rooms, "bed")).toMatchObject({ status: "aired", mode: "open", direct: true });
    expect(of(rooms, "living")).toMatchObject({ status: "none", direct: false });
  });

  it("shares the air through open doors, without a window of its own", () => {
    const rooms = airPaths(
      house(),
      states({ "bed-contact": { kind: "contact", open: true, tilted: true } }),
      new Map([
        ["bed-door", "open"],
        ["hall-door", "open"],
      ]),
    );
    expect(of(rooms, "hall")).toMatchObject({ status: "aired", mode: "tilted", direct: false });
    expect(of(rooms, "hall")?.group).toEqual(["bed", "living", "hall"]);
  });

  it("sees cross ventilation with wide open windows on opposite sides", () => {
    const tried = new Map([
      ["bed-door", "open" as const],
      ["living-window", "open" as const],
    ]);
    const open = states({ "bed-contact": { kind: "contact", open: true } });
    expect(of(airPaths(house(), open, tried), "bed")).toMatchObject({
      status: "cross",
      mode: "cross",
    });
    // Tilted on one side is no cross ventilation.
    const tilted = states({ "bed-contact": { kind: "contact", open: true, tilted: true } });
    expect(of(airPaths(house(), tilted, tried), "bed")?.mode).toBe("open");
    // Closing the door between them splits them again.
    tried.set("bed-door", "closed" as never);
    expect(of(airPaths(house(), open, tried), "bed")?.status).toBe("aired");
  });

  it("turns air changes into minutes: tilted takes long, wide open a few minutes", () => {
    expect(exchangeMinutes("tilted")).toEqual([40, 200]);
    expect(exchangeMinutes("open")).toEqual([4, 7]);
    expect(exchangeMinutes("cross")).toEqual([2, 4]);
  });

  it("cycles a tried window closed → tilted → open, a door closed → open", () => {
    expect(nextTried("closed", "window")).toBe("tilted");
    expect(nextTried("tilted", "window")).toBe("open");
    expect(nextTried("open", "window")).toBe("closed");
    expect(nextTried("closed", "door")).toBe("open");
  });
});
