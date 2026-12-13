import { describe, expect, it } from "vitest";
import type { House } from "./model.ts";
import { planLine, routeChecks, wallWay } from "./route-plan.ts";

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
      { code: "route-off-wall", routeId: "across", floorId: "f", at: { x: 1, y: 1 } },
    ]);
  });
});

describe("lines where a wall, a ceiling or a floor holds them", () => {
  /** A room with a balcony in front, only a parapet round the balcony. */
  const withBalcony = {
    ...house,
    apartment: {
      ...house.apartment,
      rooms: [
        { id: "a", name: "Living", floorId: "f", area: { x: 0, y: 0, width: 4, depth: 3 } },
        {
          id: "balcony",
          name: { de: "Balkon" },
          floorId: "f",
          area: { x: 0, y: 3, width: 4, depth: 1.5 },
        },
      ],
      openings: [
        {
          id: "out",
          kind: "door",
          floorId: "f",
          roomIds: ["a", "balcony"],
          start: { x: 1.5, y: 3 },
          end: { x: 2.4, y: 3 },
          height: 2.0,
        },
      ],
    },
  } as unknown as House;
  const line = (
    id: string,
    points: { x: number; y: number }[],
    height: number,
    run: "wall" | "ceiling" | "floor",
  ) => ({ id, kind: "electrical" as const, floorId: "f", points, height, run });
  const along = [
    { x: 0, y: 3 },
    { x: 0, y: 4.5 },
    { x: 2, y: 4.5 },
  ];

  it("finds a line above a balcony's parapet, and none along it", () => {
    const found = routeChecks({
      ...withBalcony,
      routes: [line("high", along, 2.3, "wall"), line("low", along, 0.8, "wall")],
    });
    expect(found.map((f) => [f.code, f.routeId])).toEqual([["route-off-wall", "high"]]);
  });

  it("finds a line higher than the wall it runs along", () => {
    const walled = {
      ...house,
      apartment: {
        ...house.apartment,
        walls: [
          {
            id: "w",
            floorId: "f",
            roomIds: ["a"],
            start: { x: 0, y: 3 },
            end: { x: 4, y: 3 },
            height: 1,
          },
        ],
      },
    } as unknown as House;
    const on = [
      { x: 0, y: 3 },
      { x: 4, y: 3 },
    ];
    expect(
      routeChecks({
        ...walled,
        routes: [line("high", on, 2.3, "wall"), line("low", on, 0.8, "wall")],
      }).map((f) => f.routeId),
    ).toEqual(["high"]);
  });

  it("finds a line in the ceiling over the balcony, or in the floor outside every room", () => {
    const found = routeChecks({
      ...withBalcony,
      routes: [
        line(
          "ceiling-in",
          [
            { x: 0.5, y: 0.5 },
            { x: 3.5, y: 2.5 },
          ],
          2.5,
          "ceiling",
        ),
        line(
          "ceiling-out",
          [
            { x: 0.5, y: 0.5 },
            { x: 3.5, y: 4 },
          ],
          2.5,
          "ceiling",
        ),
        line(
          "floor-in",
          [
            { x: 0.5, y: 0.5 },
            { x: 3.5, y: 4 },
          ],
          -0.05,
          "floor",
        ),
        line(
          "floor-out",
          [
            { x: 0.5, y: 0.5 },
            { x: 6, y: 0.5 },
          ],
          -0.05,
          "floor",
        ),
      ],
    });
    expect(found.map((f) => [f.code, f.routeId])).toEqual([
      ["route-no-ceiling", "ceiling-out"],
      ["route-no-floor", "floor-out"],
    ]);
  });

  it("lays a line to the balcony in the upper zone to a corner, then down under the parapet", () => {
    const routes = planLine(withBalcony, {
      id: "l",
      kind: "electrical",
      from: { floorId: "f", roomId: "a", point: { x: 4, y: 1 } },
      to: { floorId: "f", roomId: "balcony", point: { x: 4, y: 4 } },
    });
    expect(routes.map((r) => [r.id, r.height])).toEqual([
      ["l", 2.3],
      ["l-down", 0.8],
    ]);
    expect(routeChecks({ ...withBalcony, routes })).toEqual([]);
  });
});
