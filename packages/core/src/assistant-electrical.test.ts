import { describe, expect, it } from "vitest";
import {
  assistantChecks,
  describeFuseBox,
  electricalInRoom,
  newFindings,
  suggestCircuit,
  suggestPart,
  wallPlaceOf,
} from "./assistant-electrical.ts";
import { applySuggestion, suggestionChanges } from "./assistant.ts";
import { electricalOf, moduleLabel } from "./electrical.ts";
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

  it("puts an RCD into the box and a breaker behind it, on free places", () => {
    const rcd = suggestPart(bathroom(), {
      kind: "rcd",
      ratedAmperes: 40,
      residualMilliamperes: 30,
      rcdType: "A",
      poles: 4,
    });
    if (!rcd.ok) throw new Error(rcd.problem);
    expect(rcd.made.label).toBe("F2");
    const breaker = suggestPart(rcd.house, {
      kind: "mcb",
      ratedAmperes: 16,
      characteristic: "B",
      behind: "F2",
    });
    if (!breaker.ok) throw new Error(breaker.problem);
    const m = electricalOf(breaker.house).modules.find((x) => x.id === breaker.made.id);
    expect(m).toMatchObject({ kind: "mcb", ratedCurrent: 16, characteristic: "B", row: 0 });
    expect(m?.fedBy).toBe(rcd.made.id);
    const taken = electricalOf(breaker.house).modules.filter((x) => x.row === 0);
    const overlaps = taken.some((a) =>
      taken.some((b) => a !== b && a.slot < b.slot + b.width && b.slot < a.slot + a.width),
    );
    expect(overlaps).toBe(false);
  });

  it("moves an existing breaker behind an RCD", () => {
    const rcd = suggestPart(bathroom(), { kind: "rcd", residualMilliamperes: 30, rcdType: "A" });
    if (!rcd.ok) throw new Error(rcd.problem);
    const moved = suggestPart(rcd.house, { kind: "mcb", replaces: "F1", behind: rcd.made.id });
    if (!moved.ok) throw new Error(moved.problem);
    expect(electricalOf(moved.house).modules.find((m) => m.id === "breaker")).toMatchObject({
      fedBy: rcd.made.id,
      ratedCurrent: 16,
    });
    expect(
      assistantChecks(moved.house, { topics: ["electrical"] }).map((f) => f.rule),
    ).not.toContain("rcdBathroom");
  });

  it("asks back instead of guessing a part", () => {
    const answer = suggestPart(bathroom(), { kind: "mcb", behind: "F9" });
    expect(answer.ok).toBe(false);
    if (!answer.ok) expect(answer.choices?.[0]).toContain("F1");
    expect(suggestPart(bathroom(), { kind: "contactor" as never }).ok).toBe(false);
  });

  it("gives a house without a fuse box one", () => {
    const empty = { ...bathroom(), electrical: { boards: [], modules: [], circuits: [] } };
    const answer = suggestPart(empty, { kind: "mcb", ratedAmperes: 16 });
    if (!answer.ok) throw new Error(answer.problem);
    expect(electricalOf(answer.house).boards).toHaveLength(1);
    expect(answer.notes.join(" ")).toContain("no fuse box");
  });

  it("hangs sockets on a circuit and notes a socket that hangs elsewhere", () => {
    const house = bathroom();
    const added = suggestCircuit(house, {
      name: "Bathroom right",
      breaker: "F1",
      cores: 3,
      crossSection: 2.5,
      use: "sockets",
      feeds: ["s-right", "s-left"],
    });
    if (!added.ok) throw new Error(added.problem);
    const circuit = electricalOf(added.house).circuits.find((c) => c.id === added.made.id);
    expect(circuit).toMatchObject({
      name: { en: "Bathroom right" },
      protectedBy: "breaker",
      cable: { cores: 3, crossSection: 2.5 },
      feeds: ["s-right", "s-left"],
    });
    expect(added.notes.join(" ")).toContain("s-left already hangs on Bathroom sockets");
    const moved = suggestCircuit(added.house, {
      circuit: "Bathroom sockets",
      removeFeeds: ["s-left"],
      addFeeds: ["Bathroom"],
    });
    if (!moved.ok) throw new Error(moved.problem);
    expect(electricalOf(moved.house).circuits.find((c) => c.id === "circuit-bath")?.feeds).toEqual([
      house.apartment.rooms[0]?.id,
    ]);
  });

  it("refuses an unknown feed or a breaker that is not one", () => {
    const house = bathroom();
    expect(suggestCircuit(house, { name: "x", feeds: ["nothing"] }).ok).toBe(false);
    expect(suggestCircuit(house, { feeds: ["s-left"] }).ok).toBe(false);
    const rcd = suggestPart(house, { kind: "rcd", residualMilliamperes: 30 });
    if (!rcd.ok) throw new Error(rcd.problem);
    const wrong = suggestCircuit(rcd.house, { name: "x", breaker: rcd.made.label });
    expect(wrong.ok).toBe(false);
  });

  it("brings fuse box changes of a suggestion into the house as it is now", () => {
    const base = bathroom();
    const step = suggestPart(base, { kind: "mcb", ratedAmperes: 10, name: "Lights" });
    if (!step.ok) throw new Error(step.problem);
    const circuit = suggestCircuit(step.house, {
      name: "Lights",
      breaker: step.made.id,
      feeds: ["Bathroom"],
    });
    if (!circuit.ok) throw new Error(circuit.problem);
    const changes = suggestionChanges(base, circuit.house);
    expect(changes.electrical?.modules.put.map((m) => m.id)).toEqual([step.made.id]);
    expect(changes.electrical?.circuits.put.map((c) => c.id)).toEqual([circuit.made.id]);
    // Meanwhile the person renamed the bathroom circuit; that stays.
    const now = {
      ...base,
      electrical: {
        ...electricalOf(base),
        circuits: electricalOf(base).circuits.map((c) => ({ ...c, name: { en: "Bath" } })),
      },
    };
    const merged = applySuggestion(now, changes);
    const e = electricalOf(merged);
    expect(e.circuits.map((c) => localizeName(c.name))).toEqual(["Bath", "Lights"]);
    const lights = e.modules.find((m) => m.id === step.made.id);
    expect(lights && moduleLabel(merged, lights)).toBe("F2");
    expect(suggestionChanges(base, base).electrical).toBeUndefined();
  });
});

const localizeName = (n: string | Readonly<Record<string, string>>) =>
  typeof n === "string" ? n : (n.en ?? "");
