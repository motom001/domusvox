import { describe, expect, it } from "vitest";
import type { House } from "@domusvox/core";
import demo from "../../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { electricalOf, fits, putModule } from "@domusvox/core";
import {
  belongsTo,
  boardFigures,
  copyBeside,
  kindGroup,
  litBy,
  placeIn,
  roomsSupplied,
} from "./group.ts";

const house = demo as unknown as House;
const board = house.electrical?.boards[0];

describe("what belongs together in the fuse box (#654)", () => {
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

describe("copying a part with its values", () => {
  const original = electricalOf(house).modules.find((m) => m.id === "breaker-kitchen");

  it("puts the copy beside the original, or on the first free place, without what is the device's own", () => {
    if (!board || !original) throw new Error("demo house changed");
    const own = {
      ...original,
      label: "F9",
      serial: "X",
      notes: [{ date: "2026-01-01", text: "x" }],
      bus: {
        system: "knx" as const,
        address: "1.1.1",
        channels: [{ function: "switch" as const, name: "A", groupAddress: "1/1/1" }],
      },
    };
    const start = putModule(house, own);
    const copy = copyBeside(start, board, own, "copy-1");
    if (!copy) throw new Error("no room");
    expect(copy).toMatchObject({
      kind: own.kind,
      ratedCurrent: own.ratedCurrent,
      fedBy: own.fedBy,
      bus: { system: "knx", channels: [{ function: "switch", name: "A" }] },
    });
    expect(copy).not.toHaveProperty("label");
    expect(copy).not.toHaveProperty("serial");
    expect(copy).not.toHaveProperty("notes");
    expect(copy.bus).not.toHaveProperty("address");
    const besideFree = fits(start, board.id, {
      row: own.row,
      slot: own.slot + own.width,
      width: own.width,
    });
    if (besideFree) expect([copy.row, copy.slot]).toEqual([own.row, own.slot + own.width]);
    expect(fits(start, board.id, copy)).toBe(true);
  });
});
