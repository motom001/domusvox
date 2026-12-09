import { describe, expect, it } from "vitest";
import type { House } from "@domusvox/core";
import { feedKindOf, feedParts } from "./parts.ts";

const house = {
  schema: "domusvox.house/0.1",
  building: { name: "T", floors: [{ id: "g", level: 0, name: "G" }] },
  apartment: {
    rooms: [
      {
        id: "kitchen",
        floorId: "g",
        name: { en: "Kitchen", de: "Küche" },
        area: { x: 0, y: 0, width: 3, depth: 3 },
      },
    ],
    furniture: [
      {
        id: "s1",
        roomId: "kitchen",
        category: "socket",
        element: "electrical:socket",
        footprint: [],
        height: 0,
      },
      {
        id: "s2",
        roomId: "kitchen",
        category: "socket",
        element: "electrical:socket",
        footprint: [],
        height: 0,
      },
      {
        id: "net",
        roomId: "kitchen",
        category: "x",
        element: "electrical:network_socket",
        footprint: [],
        height: 0,
      },
      {
        id: "sw",
        roomId: "kitchen",
        category: "x",
        element: "electrical:light_switch",
        footprint: [],
        height: 0,
      },
      {
        id: "lamp",
        roomId: "kitchen",
        category: "x",
        element: "electrical:pendant_light",
        footprint: [],
        height: 0,
      },
      { id: "oven", roomId: "kitchen", category: "oven", footprint: [], height: 0.9 },
      { id: "sofa", roomId: "kitchen", category: "sofa", footprint: [], height: 0.9 },
    ],
  },
  household: {
    devices: [
      { id: "hue", roomId: "kitchen", kind: "light", name: "Pendant", attachedTo: "lamp" },
      { id: "strip", roomId: "kitchen", kind: "light", name: "Strip" },
      { id: "blind", roomId: "kitchen", kind: "shutter", name: "Blind" },
      { id: "window", roomId: "kitchen", kind: "window", name: "Window" },
    ],
  },
} as unknown as House;

describe("what a circuit can feed (#440)", () => {
  it("tells sockets, switches, lights and appliances apart", () => {
    expect(feedKindOf("electrical:socket")).toBe("socket");
    expect(feedKindOf("electrical:network_socket")).toBeUndefined();
    expect(feedKindOf("electrical:light_switch")).toBe("switch");
    expect(feedKindOf("building_services:network_switch")).toBe("appliance");
    expect(feedKindOf("basis:ceiling_lamp")).toBe("light");
    expect(feedKindOf("washerDryer")).toBe("appliance");
    expect(feedKindOf("sofa")).toBeUndefined();
  });

  it("lists the room and its parts, a lamp in a fitting once", () => {
    const parts = feedParts(house, "de");
    expect(parts.map((p) => `${p.kind}:${p.id}:${String(p.number)}`)).toEqual([
      "room:kitchen:0",
      "socket:s1:1",
      "socket:s2:2",
      "switch:sw:1",
      "light:lamp:1",
      "appliance:oven:1",
      "light:strip:2",
      "appliance:blind:2",
    ]);
    expect(parts[0]?.roomName).toBe("Küche");
  });
});

describe("feedParts follows the plan (rooms changed by walls)", () => {
  const square = (x: number, y: number, s: number) => [
    { x, y },
    { x: x + s, y },
    { x: x + s, y: y + s },
    { x, y: y + s },
  ];
  const wall = (id: string, roomIds: string[]) => ({
    id,
    floorId: "g",
    roomIds,
    start: { x: 0, y: 0 },
    end: { x: 1, y: 0 },
  });
  const changed = {
    schema: "domusvox.house/0.1",
    building: { name: "T", floors: [{ id: "g", level: 0, name: "G" }] },
    apartment: {
      rooms: [
        { id: "hall", floorId: "g", name: "Hall", area: { x: 0, y: 0, width: 3, depth: 3 } },
        { id: "office", floorId: "g", name: "Office", area: { x: 3, y: 0, width: 3, depth: 3 } },
        // A shaft found once, no room since: no wall names it.
        { id: "shaft", floorId: "g", name: "Shaft", area: { x: 5, y: 0, width: 1, depth: 1 } },
      ],
      walls: [wall("w1", ["hall", "office"]), wall("w2", ["office"])],
      furniture: [
        // Drawn while the hall reached further; it stands in the office now.
        {
          id: "printer",
          roomId: "hall",
          category: "x",
          element: "appliances:printer",
          footprint: square(4, 1, 0.4),
          height: 0.4,
        },
        // Saved in the shaft, stands in the office (outside the shaft).
        {
          id: "speaker",
          roomId: "shaft",
          category: "x",
          element: "appliances:smart_speaker",
          footprint: square(3.5, 2, 0.2),
          height: 0.2,
        },
      ],
    },
    household: { devices: [] },
  } as unknown as House;

  it("lists a piece in the room it stands in and leaves out an empty old room", () => {
    const parts = feedParts(changed, "en");
    expect(parts.find((p) => p.id === "printer")?.roomId).toBe("office");
    expect(parts.find((p) => p.id === "speaker")?.roomId).toBe("office");
    expect(parts.some((p) => p.id === "shaft")).toBe(false);
    expect(parts.some((p) => p.id === "hall")).toBe(true);
  });
});
