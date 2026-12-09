import { describe, expect, it } from "vitest";
import type { House } from "@domusvox/core";
import demo from "../../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { belongsTo, boardFigures, kindGroup, litBy, placeIn, roomsSupplied } from "./group.ts";

const house = demo as unknown as House;
const board = house.electrical?.boards[0];

describe("what belongs together in the fuse box (#653)", () => {
  it("lights an RCD with its breakers, and a breaker with its RCD", () => {
    expect([...belongsTo(house, "rcd-1")].sort()).toEqual(
      ["breaker-cooker", "breaker-kitchen", "breaker-lights-ground", "rcd-1"].sort(),
    );
    expect([...belongsTo(house, "breaker-bathroom")].sort()).toEqual(
      ["breaker-bathroom", "rcd-2"].sort(),
    );
  });

  it("lights a family and names the rooms a part supplies", () => {
    expect(litBy(house, "hallway-board", { type: "group", group: "rcd" }).size).toBe(2);
    expect(roomsSupplied(house, "rcd-2", "de")).toContain("bathroom");
    expect(roomsSupplied(house, "rcd-2", "de")).not.toContain("kitchen");
    expect(kindGroup("blank")).toBeUndefined();
  });

  it("counts circuits, RCDs and places, and says where a part sits", () => {
    if (!board) throw new Error("no board");
    expect(boardFigures(house, board)).toMatchObject({ circuits: 5, rcds: 2, places: 36 });
    const breaker = house.electrical.modules.find((m) => m.id === "breaker-lights-ground");
    if (!breaker) throw new Error("no breaker");
    expect(placeIn(board, breaker)).toEqual({ field: 1, row: 2, slot: 9, fields: 1 });
  });
});
