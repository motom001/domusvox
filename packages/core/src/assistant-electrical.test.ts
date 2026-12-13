import { describe, expect, it } from "vitest";
import {
  assistantChecks,
  describeFuseBox,
  electricalInRoom,
  newFindings,
  wallPlaceOf,
} from "./assistant-electrical.ts";
import { HOUSE_SCHEMA, type Furniture, type House } from "./model.ts";
import { addRoom } from "./plan-edit.ts";

const socket = (id: string, x: number): Furniture => ({
  id,
  roomId: "",
  category: "socket",
  element: "electrical:socket",
  footprint: [
    { x, y: 0.05 },
    { x: x + 0.08, y: 0.05 },
    { x: x + 0.08, y: 0.1 },
    { x, y: 0.1 },
  ],
  height: 0.08,
  elevation: 0.3,
});

/** A bathroom 3 × 2.5 with two sockets on the north wall and a breaker without RCD. */
function bathroom(): House {
  const empty: House = {
    schema: HOUSE_SCHEMA,
    building: { name: "Test", floors: [{ id: "eg", level: 0, name: { en: "Ground floor" } }] },
    apartment: { rooms: [], walls: [], openings: [] },
    household: { devices: [] },
  };
  const { house } = addRoom(
    empty,
    "eg",
    { x: 0, y: 0, width: 3, depth: 2.5 },
    { name: { en: "Bathroom", de: "Bad" }, use: "bathroom" },
    () => ({ en: "Room" }),
  );
  const roomId = house.apartment.rooms[0]?.id ?? "";
  return {
    ...house,
    apartment: {
      ...house.apartment,
      furniture: [
        { ...socket("s-right", 2.2), roomId },
        { ...socket("s-left", 0.5), roomId },
      ],
    },
    electrical: {
      boards: [
        {
          id: "board",
          name: { en: "Hallway board" },
          rows: [{ modules: 12 }],
          labels: { scheme: "continuous" },
        },
      ],
      modules: [
        {
          id: "breaker",
          boardId: "board",
          row: 0,
          slot: 0,
          width: 1,
          kind: "mcb",
          ratedCurrent: 16,
          characteristic: "B",
          serial: "meter-123",
        },
      ],
      circuits: [
        {
          id: "circuit-bath",
          name: { en: "Bathroom sockets" },
          protectedBy: "breaker",
          cable: { cores: 3, crossSection: 1.5 },
          feeds: ["s-left"],
        },
      ],
    },
  };
}

describe("the electrical installation for an AI (#497)", () => {
  it("counts sockets along the wall from the left and names their circuit", () => {
    const house = bathroom();
    const room = house.apartment.rooms[0];
    if (!room) throw new Error("no room");
    const parts = electricalInRoom(house, room, () => "Socket", { circuits: true });
    expect(parts.map((p) => p.name)).toHaveLength(2);
    const left = parts.find((p) => p.id === "s-left");
    const right = parts.find((p) => p.id === "s-right");
    expect(left?.wall).toBe(right?.wall);
    expect(left?.circuits).toEqual([
      { id: "circuit-bath", name: "Bathroom sockets", breaker: "F1" },
    ]);
    expect(right?.circuits).toEqual([]);
    expect(left?.aboveFloorMetres).toBe(0.3);
    // Seen from inside, the north wall's left end is in the west.
    expect(left?.name).toBe("Socket 1");
    expect(right?.name).toBe("Socket 2");
    expect(left?.fromLeftMetres).toBeLessThan(right?.fromLeftMetres ?? 0);
  });

  it("leaves out circuits unless the fuse box is shared", () => {
    const house = bathroom();
    const room = house.apartment.rooms[0];
    if (!room) throw new Error("no room");
    const parts = electricalInRoom(house, room, () => "Socket");
    expect(parts.every((p) => !("circuits" in p))).toBe(true);
  });

  it("finds no wall for a piece in the middle of the room", () => {
    const house = bathroom();
    const room = house.apartment.rooms[0];
    if (!room) throw new Error("no room");
    const middle = { ...socket("m", 1.5), footprint: [{ x: 1.5, y: 1.2 }] };
    expect(wallPlaceOf(house, room, middle)).toBeUndefined();
  });

  it("describes the fuse box without serial numbers and lists what no circuit feeds", () => {
    const box = describeFuseBox(bathroom(), "en");
    expect(box.circuits[0]).toMatchObject({
      name: "Bathroom sockets",
      breaker: "F1",
      cable: "3 × 1.5 mm²",
      feeds: [{ id: "s-left", room: "Bathroom" }],
    });
    expect(box.circuits[0]).not.toHaveProperty("rcd");
    expect(box.notFedYet.map((p) => p.id)).toEqual(["s-right"]);
    expect(JSON.stringify(box)).not.toContain("meter-123");
  });

  it("reports the same findings as the Workbench, plan and fuse box", () => {
    const house = bathroom();
    const electrical = assistantChecks(house, { topics: ["electrical"] });
    expect(electrical.map((f) => f.rule)).toContain("rcdBathroom");
    expect(electrical.find((f) => f.rule === "rcdBathroom")?.values.circuit).toBe(
      "Bathroom sockets",
    );
    expect(assistantChecks(house, { topics: ["plan"] }).every((f) => f.topic === "plan")).toBe(
      true,
    );
  });

  it("tells which findings a change brings in", () => {
    const before = bathroom();
    const fine: House = {
      ...before,
      electrical: {
        ...(before.electrical ?? { boards: [], modules: [], circuits: [] }),
        modules: [
          {
            id: "rcd",
            boardId: "board",
            row: 0,
            slot: 1,
            width: 2,
            kind: "rcd",
            ratedCurrent: 40,
            residualCurrent: 30,
            rcdType: "A",
          },
          ...(before.electrical?.modules ?? []).map((m) => ({ ...m, fedBy: "rcd" })),
        ],
      },
    };
    const added = newFindings(assistantChecks(fine), assistantChecks(before));
    expect(added.map((f) => f.rule)).toContain("rcdBathroom");
    expect(newFindings(assistantChecks(before), assistantChecks(fine))).not.toContainEqual(
      expect.objectContaining({ rule: "rcdBathroom" }),
    );
  });
});
