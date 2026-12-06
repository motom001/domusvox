import { describe, expect, it } from "vitest";
import type { House, Opening, Room } from "./model.ts";
import { planHints } from "./plan-rules.ts";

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
});
