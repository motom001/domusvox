import { describe, expect, it } from "vitest";
import type { House } from "./model.ts";
import { routeChecks, wallWay } from "./route-plan.ts";

/** Two rooms side by side, 4 × 3 m each, a door between them and a window in the first. */
const house = {
  schema: "domusvox.house/0.1",
  building: { name: "Test", floors: [{ id: "f", name: "Floor", level: 0 }] },
  apartment: {
    rooms: [
      { id: "a", name: "A", floorId: "f", area: { x: 0, y: 0, width: 4, depth: 3 } },
      { id: "b", name: "B", floorId: "f", area: { x: 4, y: 0, width: 4, depth: 3 } },
    ],
    walls: [],
    openings: [
      {
        id: "door",
        kind: "door",
        floorId: "f",
        roomIds: ["a", "b"],
        start: { x: 4, y: 2 },
        end: { x: 4, y: 2.9 },
        height: 2.0,
      },
      {
        id: "window",
        kind: "window",
        floorId: "f",
        roomIds: ["a"],
        start: { x: 1, y: 0 },
        end: { x: 3, y: 0 },
        sillHeight: 0.9,
        height: 1.3,
      },
    ],
    furniture: [],
  },
  household: { devices: [] },
} as unknown as House;

describe("lines along the walls (#786)", () => {
  it("goes round a window at its height, the other way round the room", () => {
    const noDoor = {
      ...house,
      apartment: {
        ...house.apartment,
        openings: (house.apartment.openings ?? []).filter((o) => o.kind === "window"),
      },
    };
    const way = wallWay(
      noDoor,
      "f",
      { roomId: "a", point: { x: 0, y: 0.5 } },
      { roomId: "a", point: { x: 3.5, y: 0 } },
      1.2,
    );
    expect(way).toEqual([
      { x: 0, y: 0.5 },
      { x: 0, y: 3 },
      { x: 4, y: 3 },
      { x: 4, y: 0 },
      { x: 3.5, y: 0 },
    ]);
    // With the door in the way too, there is none.
    expect(
      wallWay(
        house,
        "f",
        { roomId: "a", point: { x: 0, y: 0.5 } },
        { roomId: "a", point: { x: 3.5, y: 0 } },
        1.2,
      ),
    ).toBeUndefined();
  });

  it("runs straight over the window in the upper zone, and through the wall into the next room", () => {
    const way = wallWay(
      house,
      "f",
      { roomId: "a", point: { x: 0, y: 0.5 } },
      { roomId: "b", point: { x: 8, y: 1 } },
      2.3,
    );
    expect(way?.[1]).toEqual({ x: 0, y: 0 });
    expect(way?.at(-1)).toEqual({ x: 8, y: 1 });
    expect(
      routeChecks({
        ...house,
        routes: [
          {
            id: "r",
            kind: "electrical",
            floorId: "f",
            points: way ?? [],
            height: 2.3,
            run: "wall",
          },
        ],
      }),
    ).toEqual([]);
  });

  it("in the floor passes only under doors", () => {
    const way = wallWay(
      house,
      "f",
      { roomId: "a", point: { x: 0, y: 2.5 } },
      { roomId: "b", point: { x: 8, y: 2.5 } },
      -0.05,
    );
    expect(way).toContainEqual({ x: 4, y: 2.45 });
  });

  it("finds a line across a door or window, and one straight through a room", () => {
    const line = (id: string, points: { x: number; y: number }[], height: number) => ({
      id,
      kind: "electrical" as const,
      floorId: "f",
      points,
      height,
      run: "wall" as const,
    });
    const found = routeChecks({
      ...house,
      routes: [
        line(
          "over-window",
          [
            { x: 0, y: 0 },
            { x: 4, y: 0 },
          ],
          1.5,
        ),
        line(
          "over-door",
          [
            { x: 4, y: 0 },
            { x: 4, y: 3 },
          ],
          1,
        ),
        line(
          "across",
          [
            { x: 0, y: 0 },
            { x: 2, y: 2 },
          ],
          2.3,
        ),
        {
          ...line(
            "in-floor",
            [
              { x: 0, y: 0 },
              { x: 2, y: 2 },
            ],
            -0.05,
          ),
          run: "floor" as const,
        },
      ],
    });
    expect(found).toEqual([
      { code: "route-over-opening", routeId: "over-window", floorId: "f", openingId: "window" },
      { code: "route-over-opening", routeId: "over-door", floorId: "f", openingId: "door" },
      { code: "route-off-wall", routeId: "across", floorId: "f" },
    ]);
  });
});
