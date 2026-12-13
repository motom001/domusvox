import type { House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { risersFromProject, withProjectRisers } from "./risers.ts";
import { routesFromProject, withProjectRoutes } from "./routes.ts";
import type { PlanTurn } from "./rotate.ts";

const house: House = {
  schema: "domusvox.house/0.1",
  building: {
    name: "Test",
    floors: [
      { id: "eg", name: "EG", level: 0 },
      { id: "og", name: "OG", level: 1 },
    ],
  },
  apartment: { rooms: [] },
  household: { devices: [] },
};

const line = {
  id: "line-1",
  kind: "electrical",
  points: [
    { x: 100, y: 100 },
    { x: 400, y: 100 },
    { x: 400, y: 250 },
  ],
  height: 230,
  run: "wall",
  diameter: 1.2,
  junctions: [1, 7],
  connection: "circuit-kitchen>kitchen",
  suggested: true,
  note: " ",
};

const project = (extra: Record<string, unknown> = {}) => ({
  buildings: [{ id: "house" }, { id: "shed" }],
  site: { id: "site" },
  floors: [
    { id: "f0", level: 0, buildingId: "house", walls: [], serviceLines: [line] },
    { id: "f1", level: 1, buildingId: "house", walls: [] },
    {
      id: "shed-0",
      level: 0,
      buildingId: "shed",
      walls: [],
      serviceLines: [{ ...line, id: "shed-line" }],
    },
    { id: "plot", level: 0, buildingId: "site", walls: [], serviceLines: [{ ...line, id: "p" }] },
  ],
  ...extra,
});

describe("service lines between openPlan3D and the house (#555)", () => {
  it("become routes in metres on the house's floors, only the house's own", () => {
    expect(routesFromProject(project(), house, undefined)).toEqual([
      {
        id: "line-1",
        kind: "electrical",
        floorId: "eg",
        points: [
          { x: 1, y: 1 },
          { x: 4, y: 1 },
          { x: 4, y: 2.5 },
        ],
        height: 2.3,
        run: "wall",
        diameter: 0.012,
        junctions: [1],
        connection: "circuit-kitchen>kitchen",
        suggested: true,
      },
    ]);
  });

  it("leave out broken lines and floors the house does not have", () => {
    const broken = project();
    broken.floors[0] = {
      ...broken.floors[0],
      serviceLines: [
        { ...line, kind: "steam" },
        { ...line, id: "one-point", points: [{ x: 0, y: 0 }] },
      ],
    } as (typeof broken.floors)[0];
    broken.floors.push({
      id: "f5",
      level: 5,
      buildingId: "house",
      walls: [],
      serviceLines: [line],
    });
    expect(routesFromProject(broken, house, undefined)).toEqual([]);
  });

  it("are turned back from the plan laid straight, and there again", () => {
    const turn: PlanTurn = { angle: Math.PI / 2, pivot: { x: 0, y: 0 } };
    const [route] = routesFromProject(project(), house, turn);
    // Turned back by −90°: (1, 1) → (1, −1).
    expect(route?.points[0]).toEqual({ x: 1, y: -1 });
    const again = withProjectRoutes(project(), { ...house, routes: route ? [route] : [] }, turn);
    const floors = (again as ReturnType<typeof project>).floors;
    expect(floors[0]?.serviceLines?.[0]).toMatchObject({
      id: "line-1",
      points: line.points,
      height: 230,
      diameter: 1.2,
      junctions: [1],
    });
  });

  it("go back into the editor per floor, and leave the shed and the plot alone", () => {
    const routes = routesFromProject(project(), house, undefined);
    const moved = routes.map((r) => ({ ...r, floorId: "og" }));
    const back = withProjectRoutes(project(), { ...house, routes: moved }, undefined) as ReturnType<
      typeof project
    >;
    expect(back.floors[0]?.serviceLines).toEqual([]);
    expect(back.floors[1]?.serviceLines?.map((l) => l.id)).toEqual(["line-1"]);
    expect(back.floors[2]?.serviceLines?.map((l) => l.id)).toEqual(["shed-line"]);
    expect(back.floors[3]?.serviceLines?.map((l) => l.id)).toEqual(["p"]);
  });
});

describe("risers and water media between openPlan3D and the house (#753)", () => {
  const riser = {
    id: "stack",
    kind: "water",
    medium: "waste",
    position: { x: 50, y: 20 },
    toFloorId: "f1",
    diameter: 11,
    outlets: { f0: 28, nowhere: 5 },
  };
  const withRiser = () => {
    const p = project();
    return {
      ...p,
      floors: p.floors.map((f) =>
        f.id === "f0"
          ? { ...f, risers: [riser], serviceLines: [{ ...line, kind: "water", medium: "waste" }] }
          : f,
      ),
    };
  };

  it("keep the medium of a water line and the risers in metres on the house's floors", () => {
    expect(routesFromProject(withRiser(), house, undefined)[0]).toMatchObject({ medium: "waste" });
    expect(risersFromProject(withRiser(), house, undefined)).toEqual([
      {
        id: "stack",
        kind: "water",
        medium: "waste",
        position: { x: 0.5, y: 0.2 },
        fromFloorId: "eg",
        toFloorId: "og",
        diameter: 0.11,
        outlets: { eg: 0.28 },
      },
    ]);
  });

  it("come back into the editor on their lowest floor", () => {
    const kept = { ...house, risers: risersFromProject(withRiser(), house, undefined) };
    const back = withProjectRisers(project(), kept, undefined) as {
      floors: { risers?: unknown }[];
    };
    expect(back.floors[0]?.risers).toEqual([{ ...riser, outlets: { f0: 28 } }]);
    expect(back.floors[1]?.risers).toBeUndefined();
  });
});

describe("gutters and downpipes between openPlan3D and the house (#754, fork #343)", () => {
  const gutter = {
    id: "gutter-south",
    kind: "water",
    medium: "rain",
    run: "eave",
    points: [
      { x: 0, y: 0 },
      { x: 800, y: 0 },
    ],
    height: 280,
    diameter: 12.5,
    fall: "end",
    profile: "box",
  };
  it("keep the rain medium, the eave, the fall and the profile on the way there and back", () => {
    const withGutter = { floors: [{ id: "f0", level: 0, walls: [], serviceLines: [gutter] }] };
    const routes = routesFromProject(withGutter, house, undefined);
    expect(routes[0]).toMatchObject({ medium: "rain", run: "eave", fall: "end", profile: "box" });
    const back = withProjectRoutes(
      withGutter,
      { ...house, routes },
      undefined,
    ) as typeof withGutter;
    expect(back.floors[0]?.serviceLines).toEqual([gutter]);
  });

  it("drop a fall or profile it does not know", () => {
    const odd = {
      floors: [
        {
          id: "f0",
          level: 0,
          walls: [],
          serviceLines: [{ ...gutter, fall: "up", profile: "round" }],
        },
      ],
    };
    const [route] = routesFromProject(odd, house, undefined);
    expect(route).not.toHaveProperty("fall");
    expect(route).not.toHaveProperty("profile");
  });
});
