import { describe, expect, it } from "vitest";
import { HOUSE_SCHEMA, type House } from "./model.ts";
import type { RoomMould } from "./mould.ts";
import { noteDay, SHARED_CONTENTS, summaryProblems, weeklySummary } from "./mould-week.ts";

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

const result = (roomId: string, level: "risk" | "watch", behind = true): RoomMould =>
  ({
    roomId,
    spots: [
      {
        roomId,
        level,
        cover: behind ? "direct" : "free",
        surfaceCelsius: 9,
        surfaceHumidity: 92,
        side: { start: { x: 0, y: 0 }, end: { x: 4, y: 0 } },
        ...(behind ? { furniture: house.apartment.furniture?.[0] } : {}),
      },
    ],
    basis: {} as RoomMould["basis"],
  }) as RoomMould;

describe("weekly mould summary (#486)", () => {
  it("keeps the worst level of a day and counts days, nothing else", () => {
    let days = noteDay([], [result("bed", "watch")], "2026-12-01");
    days = noteDay(days, [result("bed", "risk")], "2026-12-01");
    days = noteDay(days, [result("bed", "watch")], "2026-12-01");
    days = noteDay(days, [result("bed", "risk")], "2026-12-03");
    days = noteDay(days, [result("bed", "watch")], "2026-12-05");
    days = noteDay(days, [result("other-flat", "risk")], "2026-12-05");
    days = noteDay(days, [result("bed", "risk")], "2026-11-20");
    const summary = weeklySummary(days, ["bed"], "2026-12-07");
    expect(summary).toEqual([
      { room: "bed", spot: "wardrobe", riskDays: 2, watchDays: 1, days: 7 },
    ]);
    for (const line of summary) {
      expect(Object.keys(line).sort()).toEqual([...SHARED_CONTENTS].sort());
    }
    expect(summaryProblems(house, summary, ["bed"])).toEqual([]);
  });

  it("refuses anything beyond the positive list", () => {
    const leaky = [
      { room: "bed", spot: "wardrobe", riskDays: 2, watchDays: 1, days: 7, humidity: 74 },
      { room: "other-flat", spot: "wall", riskDays: 9, watchDays: 0, days: 7 },
      { room: "bed", spot: "bathroom-humidity", riskDays: 1, watchDays: 0, days: 7 },
    ];
    expect(summaryProblems(house, leaky, ["bed"])).toEqual([
      "line 0 holds humidity, which is not shared",
      "line 1 names a room outside the flat",
      "line 1.riskDays must be whole days of a week",
      "line 2 names an unknown spot",
    ]);
  });
});
