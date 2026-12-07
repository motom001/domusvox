import { describe, expect, it } from "vitest";
import { HOUSE_SCHEMA, type House } from "./model.ts";
import type { RoomMould } from "./mould.ts";
import {
  flatOfRoom,
  noteDay,
  SHARED_CONTENTS,
  summaryProblems,
  wallFacing,
  weeklySummary,
} from "./mould-week.ts";

const house: House = {
  schema: HOUSE_SCHEMA,
  building: { name: "Test", floors: [{ id: "g", name: "G", level: 0 }] },
  apartment: {
    rooms: [
      { id: "bed", floorId: "g", name: "Bed", area: { x: 0, y: 0, width: 4, depth: 4 } },
      { id: "other-flat", floorId: "g", name: "Other", area: { x: 4, y: 0, width: 4, depth: 4 } },
    ],
    furniture: [
      {
        id: "wardrobe",
        roomId: "bed",
        category: "storage",
        footprint: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 0.6 },
        ],
        height: 2,
      },
    ],
  },
  household: { devices: [] },
};

/** North wall of a room at the top of the plan (y = 0). */
const north = { start: { x: 0, y: 0 }, end: { x: 4, y: 0 } };
const west = { start: { x: 0, y: 4 }, end: { x: 0, y: 0 } };

const result = (roomId: string, level: "risk" | "watch", side = north, behind = true): RoomMould =>
  ({
    roomId,
    spots: [
      {
        roomId,
        level,
        cover: behind ? "direct" : "free",
        surfaceCelsius: 9,
        surfaceHumidity: 92,
        side,
        ...(behind ? { furniture: house.apartment.furniture?.[0] } : {}),
      },
    ],
    basis: {} as RoomMould["basis"],
  }) as RoomMould;

describe("weekly mould summary (#486)", () => {
  it("shares per flat, never the shared parts", () => {
    expect(flatOfRoom(house, "bed")?.roomIds).toEqual(["bed", "other-flat"]);
    const zoned: House = {
      ...house,
      zones: [
        { id: "flat-1", name: "Flat 1", kind: "flat", roomIds: ["bed"] },
        { id: "stairs", name: "Stairs", kind: "shared", roomIds: ["other-flat"] },
      ],
    };
    expect(flatOfRoom(zoned, "bed")).toEqual({ id: "flat-1", roomIds: ["bed"] });
    expect(flatOfRoom(zoned, "other-flat")).toBeUndefined();
  });

  it("finds the side an outside wall faces", () => {
    expect(wallFacing(house, "bed", north)).toBe("N");
    expect(wallFacing(house, "bed", west)).toBe("W");
    expect(wallFacing(house, "bed", { start: { x: 4, y: 4 }, end: { x: 0, y: 4 } })).toBe("S");
  });

  it("counts days of risk per room and wall, nothing else", () => {
    let days = noteDay(house, [], [result("bed", "watch")], "2026-12-01");
    days = noteDay(house, days, [result("bed", "risk")], "2026-12-01");
    days = noteDay(house, days, [result("bed", "risk")], "2026-12-01");
    days = noteDay(house, days, [result("bed", "risk", west, false)], "2026-12-03");
    days = noteDay(house, days, [result("bed", "risk")], "2026-12-03");
    days = noteDay(house, days, [result("bed", "watch")], "2026-12-05");
    days = noteDay(house, days, [result("other-flat", "risk")], "2026-12-05");
    const summary = weeklySummary(days, ["bed"], "2026-12-07");
    expect(summary).toEqual([
      { room: "bed", wall: "N", riskDays: 2, days: 7 },
      { room: "bed", wall: "W", riskDays: 1, days: 7 },
    ]);
    for (const line of summary) {
      expect(Object.keys(line).sort()).toEqual([...SHARED_CONTENTS].sort());
    }
    expect(JSON.stringify(summary)).not.toMatch(/wardrobe|92|watch/);
    expect(summaryProblems(summary, ["bed"])).toEqual([]);
  });

  it("keeps no watch days and forgets days older than a week", () => {
    let days = noteDay(house, [], [result("bed", "watch")], "2026-11-20");
    expect(days).toEqual([]);
    days = noteDay(house, [], [result("bed", "risk")], "2026-11-20");
    days = noteDay(house, days, [], "2026-11-26");
    expect(days).toHaveLength(1);
    days = noteDay(house, days, [], "2026-11-27");
    expect(days).toEqual([]);
  });

  it("sends nothing for a quiet week", () => {
    const days = noteDay(house, [], [result("bed", "watch")], "2026-12-06");
    expect(weeklySummary(days, ["bed"], "2026-12-07")).toEqual([]);
  });

  it("refuses anything beyond the positive list", () => {
    const leaky = [
      { room: "bed", wall: "N", riskDays: 2, days: 7, humidity: 74 },
      { room: "other-flat", wall: "S", riskDays: 9, days: 7 },
      { room: "bed", wall: "wardrobe", riskDays: 0, days: 7 },
    ];
    expect(summaryProblems(leaky, ["bed"])).toEqual([
      "line 0 holds humidity, which is not shared",
      "line 1 names a room outside the flat",
      "line 1.riskDays must be 1 to 7 days",
      "line 2 names no compass side",
      "line 2.riskDays must be 1 to 7 days",
    ]);
  });
});
