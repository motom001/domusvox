import { describe, expect, it } from "vitest";
import type { House, Opening, Room } from "./model.ts";
import { planHints as allHints } from "./plan-rules.ts";

// Smoke alarms and the way out of a floor have their own tests (plan-check.test.ts);
// these rooms carry no alarms, and upper floors here have no stair.
const planHints = (...args: Parameters<typeof allHints>) =>
  allHints(...args).filter(
    (h) =>
      h.code !== "smoke-alarm-missing" &&
      h.code !== "rescue-window-missing" &&
      h.code !== "floor-no-way-out",
  );

const room = (
  id: string,
  x: number,
  y: number,
  width: number,
  depth: number,
  use?: Room["use"],
): Room => ({
  id,
  floorId: "f",
  name: id,
  area: { x, y, width, depth },
  ...(use && { use }),
});
const door = (
  id: string,
  roomIds: string[],
  sx: number,
  sy: number,
  ex: number,
  ey: number,
): Opening => ({
  id,
  floorId: "f",
  kind: "door",
  roomIds,
  start: { x: sx, y: sy },
  end: { x: ex, y: ey },
});
const house = (rooms: Room[], openings: Opening[], level = 0): House =>
  ({
    schema: "https://domusvox.de/schema/house/v1",
    building: { name: "Test", floors: [{ id: "f", name: "F", level }] },
    apartment: { rooms, openings },
    household: { devices: [] },
  }) as unknown as House;

describe("plan rules", () => {
  const hall = room("hall", 0, 0, 4, 1.5, "hallway");
  const bed = room("bed", 0, 1.5, 4, 3, "bedroom");

  it("finds a door where walls meet", () => {
    const hints = planHints(
      house(
        [hall, bed],
        [door("front", ["hall"], 0, 0.2, 0, 1.0), door("d", ["hall", "bed"], 3.5, 1.5, 4.4, 1.5)],
      ),
    );
    expect(hints.filter((h) => h.code === "opening-at-wall-joint").map((h) => h.ids)).toEqual([
      ["d"],
    ]);
  });

  it("finds rooms nobody can reach", () => {
    const hints = planHints(house([hall, bed], [door("front", ["hall"], 0, 0.3, 0, 1.2)]));
    expect(hints).toEqual([
      { code: "room-unreachable", level: "error", floorId: "f", ids: ["bed"] },
    ]);
    const reached = planHints(
      house(
        [hall, bed],
        [door("front", ["hall"], 0, 0.3, 0, 1.2), door("d", ["hall", "bed"], 1, 1.5, 1.9, 1.5)],
      ),
    );
    expect(reached).toEqual([]);
  });

  it("starts from the hallway on upper floors", () => {
    expect(planHints(house([hall, bed], [], 1)).map((h) => h.ids)).toEqual([["bed"]]);
  });

  it("calls a narrow hallway unusual, and a 1.0 m one only for barrier-free", () => {
    const narrow = room("narrow", 0, 0, 4, 0.8, "hallway");
    expect(planHints(house([narrow], []))[0]).toMatchObject({
      code: "hallway-narrow",
      level: "unusual",
    });
    const metre = room("metre", 0, 0, 4, 1.0, "hallway");
    expect(planHints(house([metre], []))).toEqual([]);
    expect(planHints(house([metre], []), { profiles: ["barrier-free"] })[0]).toMatchObject({
      level: "profile",
      profile: "barrier-free",
      limit: 1.2,
    });
  });

  it("asks for 90 cm doors only in the barrier-free profile", () => {
    const rooms = [hall, bed];
    const openings = [
      door("front", ["hall"], 0, 0.3, 0, 1.2),
      door("d", ["hall", "bed"], 1, 1.5, 1.8, 1.5),
    ];
    expect(planHints(house(rooms, openings))).toEqual([]);
    expect(
      planHints(house(rooms, openings), { profiles: ["barrier-free"] }).map((h) => h.ids),
    ).toEqual([["d"]]);
  });

  describe("free passage through a hallway (#757)", () => {
    // A hallway 4 m long and 1.4 m wide, a door at each end.
    const long = room("long", 0, 0, 4, 1.4, "hallway");
    const ends = [door("a", ["long"], 0, 0.2, 0, 1.2), door("b", ["long", "bed"], 4, 0.2, 4, 1.2)];
    const cupboard = (id: string, x: number, depth: number) => ({
      id,
      roomId: "long",
      category: "storage",
      footprint: [
        { x, y: 0 },
        { x: x + 1, y: 0 },
        { x: x + 1, y: depth },
        { x, y: depth },
      ],
      height: 2,
    });
    const withFurniture = (items: unknown[], profiles: "barrier-free"[] = []) =>
      planHints(
        {
          ...house([long, bed], ends),
          apartment: { rooms: [long, bed], openings: ends, furniture: items },
        } as House,
        { profiles },
      ).filter((h) => h.code.startsWith("hallway"));

    it("finds three cupboards that leave 60 cm", () => {
      const hints = withFurniture([
        cupboard("c1", 0.5, 0.8),
        cupboard("c2", 1.5, 0.8),
        cupboard("c3", 2.5, 0.8),
      ]);
      expect(hints).toEqual([
        expect.objectContaining({
          code: "hallway-passage",
          level: "unusual",
          ids: ["long", "c1"],
          value: 0.6,
          limit: 0.8,
        }),
      ]);
    });

    it("lets 90 cm pass, but not for barrier-free", () => {
      expect(withFurniture([cupboard("c1", 1, 0.5)])).toEqual([]);
      expect(withFurniture([cupboard("c1", 1, 0.5)], ["barrier-free"])).toEqual([
        expect.objectContaining({
          code: "hallway-passage",
          level: "profile",
          value: 0.9,
          limit: 1.2,
        }),
      ]);
    });

    it("ignores a ceiling lamp and a socket: they leave the floor free", () => {
      const lamp = { ...cupboard("lamp", 1, 0.9), element: "basis:ceiling_lamp", height: 0.8 };
      const socket = { ...cupboard("socket", 1.5, 0.9), element: "electrical:socket", height: 0.8 };
      // Counted as furniture they would leave 50 cm; only the cupboard (90 cm left) counts.
      expect(withFurniture([lamp, socket, cupboard("c", 2.5, 0.5)])).toEqual([]);
    });

    it("ignores a rug and a cupboard at a dead end", () => {
      const rug = { ...cupboard("rug", 0.5, 1.4), height: 0.01 };
      expect(withFurniture([rug])).toEqual([]);
      const oneDoor = planHints({
        ...house([long], [ends[0]!]),
        apartment: {
          rooms: [long],
          openings: [ends[0]!],
          furniture: [cupboard("c", 3, 1.2)],
        },
      });
      expect(oneDoor.filter((h) => h.code === "hallway-passage")).toEqual([]);
    });
  });
});
