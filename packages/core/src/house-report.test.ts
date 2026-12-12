import { describe, expect, it } from "vitest";
import type { Furniture, House, Room } from "./model.ts";
import { houseReport, socketsWanted } from "./house-report.ts";
import { planHints } from "./plan-rules.ts";

const room = (
  id: string,
  floorId: string,
  x: number,
  w: number,
  d: number,
  use: NonNullable<Room["use"]>,
): Room => ({
  id,
  floorId,
  name: id,
  use,
  area: { x, y: 0, width: w, depth: d },
});
const socket = (id: string, roomId: string): Furniture => ({
  id,
  roomId,
  category: "socket",
  footprint: [
    { x: 0, y: 0 },
    { x: 0.1, y: 0 },
    { x: 0.1, y: 0.05 },
  ],
  height: 0.08,
});
const house = (rooms: Room[], furniture: Furniture[] = []): House =>
  ({
    schema: "domusvox.house/0.1",
    building: {
      name: "Test",
      floors: [
        { id: "cellar", name: "Cellar", level: -1 },
        { id: "eg", name: "EG", level: 0 },
      ],
    },
    apartment: {
      rooms,
      furniture,
      openings: [
        {
          id: "w",
          floorId: "eg",
          kind: "window",
          roomIds: ["living"],
          start: { x: 0, y: 0 },
          end: { x: 1, y: 0 },
          height: 1,
        },
      ],
      routes: undefined,
    },
    household: { devices: [] },
    routes: [
      {
        id: "r",
        floorId: "eg",
        kind: "electrical",
        points: [
          { x: 0, y: 0 },
          { x: 3, y: 0 },
          { x: 3, y: 4 },
        ],
      },
    ],
  }) as unknown as House;

describe("house in numbers (#755)", () => {
  const living = room("living", "eg", 0, 5, 4, "living");
  const cellar = room("store", "cellar", 0, 3, 2, "storage");

  it("adds up areas, wall areas and lines", () => {
    const report = houseReport(house([living, cellar], [socket("s1", "living")]));
    expect(report.area).toBe(26);
    // The cellar is no living floor.
    expect(report.livingArea).toBe(20);
    const r = report.floors[0]?.rooms[0];
    // 18 m around × 2.5 m, less a window of 1 m × 1 m.
    expect(r).toMatchObject({
      roomId: "living",
      area: 20,
      wallArea: 44,
      sockets: 1,
      socketsWanted: 4,
    });
    expect(report.lines).toEqual({ electrical: 7 });
    expect(report.outlets.sockets).toBe(1);
  });

  it("knows the RAL-RG 678 minimum by use and size", () => {
    expect(socketsWanted("living", 25)).toBe(5);
    expect(socketsWanted("bedroom", 10)).toBe(3);
    expect(socketsWanted("other", 10)).toBeUndefined();
  });

  it("hints at few sockets only in the profile and once sockets are drawn", () => {
    const few = (h: House, on: boolean) =>
      planHints(h, { profiles: on ? ["outlets"] : [] }).filter((x) => x.code === "sockets-few");
    expect(few(house([living], [socket("s1", "living")]), false)).toEqual([]);
    expect(few(house([living]), true)).toEqual([]);
    expect(few(house([living], [socket("s1", "living")]), true)).toEqual([
      expect.objectContaining({ ids: ["living"], value: 1, limit: 4, profile: "outlets" }),
    ]);
  });
});
