import { createDemoHouse, initialDemoStates } from "@domusvox/demo-house";
import { HOUSE_SCHEMA, houseFromSetup, type House } from "@domusvox/core";
import { describeFacades } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import {
  buildHouseScene,
  coveringOf,
  furnitureGroup,
  cutOpenings,
  sunnyRooms,
  windowBearing,
  KNEE_WALL,
  partOf,
  STOREY_HEIGHT,
  visibleUpTo,
  wallsAlong,
} from "./scene.ts";

describe("3D preview scene (F23)", () => {
  const house = createDemoHouse();
  const scene = buildHouseScene(house, initialDemoStates(house));

  it("stacks the floors of the demo house from the bottom up", () => {
    expect(scene.floors.map((f) => [f.id, f.elevation])).toEqual([
      ["ground-floor", 0],
      ["upper-floor", STOREY_HEIGHT],
    ]);
    expect(scene.bounds).toMatchObject({ minX: 0, maxX: 10, minZ: 0, maxZ: 8, minY: 0 });
    expect(scene.hasShell).toBe(false);
  });

  it("gives every room a floor, a label with its area and four walls", () => {
    expect(scene.labels).toHaveLength(house.apartment.rooms.length);
    expect(scene.labels.find((l) => l.roomId === "living-room")?.area).toBe(30);
    // Four walls, cut into pieces around the window and the terrace door.
    const livingWalls = new Set(
      scene.walls
        .filter((w) => w.id.startsWith("living-room:wall-"))
        .map((w) => w.id.split(":").slice(0, 2).join(":")),
    );
    expect(livingWalls.size).toBe(4);
    expect(scene.areas.find((a) => a.roomId === "bedroom")?.top).toBeCloseTo(STOREY_HEIGHT + 0.02);
  });

  it("shows lights that are on and windows that are open", () => {
    expect(scene.areas.find((a) => a.roomId === "living-room")?.lit).toBe(true);
    expect(scene.areas.find((a) => a.roomId === "bedroom")?.lit).toBe(false);
    expect(scene.markers.find((m) => m.deviceId === "kitchen-window")?.state).toBe("open");
    expect(scene.markers.find((m) => m.deviceId === "bedroom-shutter")?.state).toBe("down");
  });

  it("hides the floors above the chosen one", () => {
    const ground = visibleUpTo(scene, scene.walls, 0);
    expect(ground.length).toBeGreaterThan(0);
    expect(ground.every((w) => w.floorId === "ground-floor")).toBe(true);
    expect(visibleUpTo(scene, scene.walls, null)).toHaveLength(scene.walls.length);
  });

  it("moves walls inwards by half their thickness, whatever way the outline runs", () => {
    const square = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 4 },
      { x: 0, y: 4 },
    ];
    const clockwise = wallsAlong(square, 0.2);
    const counter = wallsAlong([...square].reverse(), 0.2);
    for (const walls of [clockwise, counter]) {
      for (const [a, b] of walls) {
        for (const p of [a, b]) {
          expect(p.x).toBeGreaterThanOrEqual(-0.0001);
          expect(p.y).toBeGreaterThanOrEqual(-0.0001);
          expect(p.x).toBeLessThanOrEqual(4.0001);
          expect(p.y).toBeLessThanOrEqual(4.0001);
        }
      }
    }
    expect(clockwise[0]).toEqual([
      { x: 0, y: 0.1 },
      { x: 4, y: 0.1 },
    ]);
  });

  it("draws a house from the setup assistant as its outline on every floor", () => {
    const fromSetup: House = {
      schema: HOUSE_SCHEMA,
      building: {
        name: "Example",
        floors: [
          { id: "basement-1", name: "Basement", level: -1 },
          { id: "ground", name: "Ground floor", level: 0 },
          { id: "floor-1", name: "1st floor", level: 1 },
        ],
        site: {
          outline: [
            { x: 0, y: 0 },
            { x: 12, y: 0 },
            { x: 12, y: 9 },
            { x: 0, y: 9 },
          ],
          sources: [],
        },
      },
      apartment: { rooms: [] },
      household: { devices: [] },
    };
    const setupScene = buildHouseScene(fromSetup, new Map());
    expect(setupScene.hasShell).toBe(true);
    expect(setupScene.areas).toHaveLength(3);
    expect(setupScene.walls.filter((w) => w.kind === "shell")).toHaveLength(12);
    expect(setupScene.bounds.minY).toBe(-STOREY_HEIGHT);
    expect(setupScene.labels).toEqual([]);
  });

  it("uses measured walls and places doors and windows in them", () => {
    const scanned: House = {
      ...house,
      apartment: {
        rooms: house.apartment.rooms,
        walls: [
          {
            id: "w1",
            floorId: "ground-floor",
            roomIds: ["kitchen"],
            start: { x: 6, y: 0 },
            end: { x: 10, y: 0 },
            thickness: 0,
          },
        ],
        openings: [
          {
            id: "o1",
            floorId: "ground-floor",
            kind: "window",
            wallId: "w1",
            roomIds: ["kitchen"],
            start: { x: 7, y: 0 },
            end: { x: 8, y: 0 },
          },
        ],
      },
    };
    const withScan = buildHouseScene(scanned, new Map());
    const ground = withScan.walls.filter((w) => w.floorId === "ground-floor");
    // The wall is cut around the window: beside, below, above, beside.
    expect(ground.map((w) => w.id)).toEqual(["w1:0", "w1:1", "w1:2", "w1:3", "o1"]);
    expect(ground[0]?.thickness).toBeCloseTo(0.2);
    expect(ground[1]).toMatchObject({ bottom: 0, height: 0.9 });
    expect(ground[2]?.bottom).toBeCloseTo(2.2);
    expect(ground[4]).toMatchObject({ kind: "window", bottom: 0.9, height: 1.3 });
  });
});

describe("roof in the 3D preview (#101)", () => {
  // 12 × 8 m, long sides north and south; two full floors, an attic and a top loft.
  const outline = [
    { x: 0, y: 0 },
    { x: 12, y: 0 },
    { x: 12, y: 8 },
    { x: 0, y: 8 },
  ];
  const facades = describeFacades(outline);
  const house = (roof: string, gables?: number[]) =>
    houseFromSetup({
      site: { outline, sources: [], facades, roof },
      levels: 4,
      floorKinds: ["full", "full", "attic", "top-loft"],
      ...(gables ? { gables } : {}),
      area: { kind: "house" },
    });

  it("puts the attic and the top loft inside a gabled roof along the house", () => {
    const scene = buildHouseScene(house("gabled"), new Map());
    const roof = scene.roof;
    expect(roof?.shape).toBe("gabled");
    const heights = roof?.triangles.flat().map((v) => v.y) ?? [];
    expect(Math.min(...heights)).toBeCloseTo(2 * STOREY_HEIGHT + KNEE_WALL);
    expect(Math.max(...heights)).toBeGreaterThan(4 * STOREY_HEIGHT - 0.5);
    // The ridge runs east-west, along the long sides: its points lie at y = 4.
    const top = Math.max(...heights);
    const ridge = roof?.triangles.flat().filter((v) => v.y === top) ?? [];
    expect(ridge.every((v) => Math.abs(v.z - 4) < 1e-9)).toBe(true);
    expect(scene.walls.find((w) => w.id === "floor-2:shell-0")?.height).toBe(KNEE_WALL);
  });

  it("keeps the top loft inside the roof and draws the roof faintly over scanned attic rooms", () => {
    const scene = buildHouseScene(house("gabled"), new Map());
    const loft = scene.areas.find((a) => a.id === "floor-3:slab");
    const zs = loft?.outline.map((p) => p.y) ?? [];
    // 8 m deep, but only the middle under the ridge at that height.
    expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(8);
    expect(scene.walls.some((w) => w.id.startsWith("floor-3:shell"))).toBe(false);
    expect(scene.roof?.subtle).toBe(false);
    const withRoom = house("gabled");
    const attic = {
      ...withRoom,
      apartment: {
        ...withRoom.apartment,
        rooms: [
          {
            id: "attic-room",
            floorId: "floor-2",
            name: "Attic room",
            area: { x: 1, y: -1, width: 4, depth: 3 },
          },
        ],
      },
    };
    expect(buildHouseScene(attic, new Map()).roof?.subtle).toBe(true);
  });

  it("turns the ridge when the gables face the long sides", () => {
    const north = facades.find((f) => f.facing === "N")?.index ?? 0;
    const south = facades.find((f) => f.facing === "S")?.index ?? 0;
    const roof = buildHouseScene(house("gabled", [north, south]), new Map()).roof;
    const heights = roof?.triangles.flat().map((v) => v.y) ?? [];
    const top = Math.max(...heights);
    const ridge = roof?.triangles.flat().filter((v) => v.y === top) ?? [];
    expect(ridge.every((v) => Math.abs(v.x - 6) < 1e-9)).toBe(true);
  });

  it("draws a flat roof flat, with full walls on every floor", () => {
    const scene = buildHouseScene(house("flat"), new Map());
    const heights = scene.roof?.triangles.flat().map((v) => v.y) ?? [];
    expect(new Set(heights).size).toBe(1);
    expect(scene.walls.find((w) => w.id === "floor-2:shell-0")?.height).toBe(STOREY_HEIGHT);
  });
});

describe("basement and ground (#107)", () => {
  const outline = [
    { x: 0, y: 0 },
    { x: 12, y: 0 },
    { x: 12, y: 8 },
    { x: 0, y: 8 },
  ];
  const house = (basementShare?: number) =>
    houseFromSetup({
      site: { outline, sources: [] },
      levels: 2,
      basement: true,
      ...(basementShare !== undefined ? { basementShare } : {}),
      area: { kind: "house" },
    });

  it("takes part of the outline along the long side", () => {
    const half = partOf(outline, 0.5);
    expect(Math.max(...half.map((p) => p.x))).toBeCloseTo(6);
    expect(Math.max(...half.map((p) => p.y))).toBeCloseTo(8);
  });

  it("draws a basement under half the house, or faintly when its size is unknown", () => {
    const half = buildHouseScene(house(0.5), new Map());
    const slab = half.areas.find((a) => a.id === "basement-1:slab");
    expect(Math.max(...(slab?.outline.map((p) => p.x) ?? []))).toBeCloseTo(6);
    expect(slab?.faint).toBeUndefined();
    const unknown = buildHouseScene(house(), new Map());
    expect(unknown.areas.find((a) => a.id === "basement-1:slab")?.faint).toBe(true);
    expect(unknown.ground?.hole).toHaveLength(4);
  });
});

describe("sun and openings (#113)", () => {
  const house = createDemoHouse();

  it("finds the rooms the sun shines into, unless the shutter is down (#113)", () => {
    const states = initialDemoStates(house);
    const living = house.apartment.rooms.find((r) => r.id === "living-room")!;
    const window = house.apartment.openings!.find((o) => o.id === "living-room-window-opening")!;
    expect(windowBearing(window, living)).toBeCloseTo(0); // looks north
    // Evening sun from the west: the terrace door is a door, the window looks north.
    const south = sunnyRooms(house, states, { azimuth: 180, altitude: 30 });
    expect(south).toEqual(expect.arrayContaining(["guest-wc", "laundry", "study"]));
    expect(south).not.toContain("living-room");
    // The bedroom shutter is down in the demo, so morning sun from the north-east stays out.
    const north = sunnyRooms(house, states, { azimuth: 20, altitude: 10 });
    expect(north).toContain("kitchen");
    expect(north).not.toContain("bedroom");
    expect(sunnyRooms(house, states, { azimuth: 180, altitude: -5 })).toEqual([]);
  });

  it("leaves walls without openings whole", () => {
    const wall = {
      id: "w",
      floorId: "f",
      kind: "wall" as const,
      start: { x: 0, y: 0 },
      end: { x: 4, y: 0 },
      bottom: 0,
      height: 2.5,
      thickness: 0.1,
    };
    const door = {
      ...wall,
      id: "d",
      kind: "door" as const,
      start: { x: 1, y: 0 },
      end: { x: 2, y: 0 },
      height: 2,
    };
    expect(cutOpenings([wall])).toEqual([wall]);
    const cut = cutOpenings([wall, door]);
    // Beside, (nothing below a door,) above, beside, and the door itself.
    expect(cut.map((w) => w.id)).toEqual(["w:0", "w:1", "w:2", "d"]);
  });
});

describe("dollhouse look (#115)", () => {
  const house = createDemoHouse();
  const scene = buildHouseScene(house, initialDemoStates(house));

  it("gives living rooms wood and wet rooms tiles", () => {
    expect(scene.areas.find((a) => a.roomId === "living-room")?.covering).toBe("wood");
    expect(scene.areas.find((a) => a.roomId === "bathroom")?.covering).toBe("tiles");
    expect(coveringOf(undefined)).toBe("plain");
  });

  it("puts the furniture on its floor as blocks, never through the ceiling", () => {
    expect(scene.furniture.length).toBe(house.apartment.furniture?.length);
    const bed = scene.furniture.find((f) => f.id === "bedroom-bed")!;
    expect(bed.group).toBe("soft");
    expect(bed.bottom).toBeCloseTo(STOREY_HEIGHT + 0.02);
    expect(furnitureGroup("washerDryer")).toBe("appliance");
    expect(furnitureGroup("piano")).toBe("other");
    expect(Math.max(...scene.furniture.map((f) => f.height))).toBeLessThan(2.5);
  });
});

describe("further buildings on the plot (#77)", () => {
  const square = (x: number, y: number, size: number) => [
    { x, y },
    { x: x + size, y },
    { x: x + size, y: y + size },
    { x, y: y + size },
  ];
  const house = houseFromSetup({
    site: {
      outline: square(0, 0, 10),
      sources: [],
      plot: [
        { id: "garage", name: "Garage", outline: square(20, 0, 6), levels: 2 },
        { id: "shed", name: "Garden house", outline: square(0, 20, 3) },
      ],
    },
    levels: 1,
    area: { kind: "house" },
  });
  const scene = buildHouseScene(house, new Map());

  it("stands them on the ground as blocks of their floors, one floor if unknown", () => {
    expect(scene.plot.map((b) => [b.name, b.levels, b.height])).toEqual([
      ["Garage", 2, 2 * STOREY_HEIGHT],
      ["Garden house", 1, STOREY_HEIGHT],
    ]);
  });

  it("keeps them in the picture and on the ground", () => {
    expect(scene.bounds.maxX).toBe(26);
    expect(scene.bounds.maxZ).toBe(23);
    expect(scene.bounds.maxY).toBeGreaterThanOrEqual(2 * STOREY_HEIGHT);
    const ground = scene.ground?.outline ?? [];
    expect(Math.max(...ground.map((p) => p.x))).toBeGreaterThan(26);
    expect(Math.max(...ground.map((p) => p.y))).toBeGreaterThan(23);
  });

  it("has none when the plot holds only the house", () => {
    expect(buildHouseScene(createDemoHouse(), new Map()).plot).toEqual([]);
  });
});
