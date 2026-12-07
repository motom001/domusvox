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
