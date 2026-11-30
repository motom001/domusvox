import { createDemoHouse, initialDemoStates } from "@domusvox/demo-house";
import { HOUSE_SCHEMA, houseFromSetup, type House } from "@domusvox/core";
import { describeFacades } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { buildHouseScene, KNEE_WALL, STOREY_HEIGHT, visibleUpTo, wallsAlong } from "./scene.ts";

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
    const livingWalls = scene.walls.filter((w) => w.id.startsWith("living-room:"));
    expect(livingWalls).toHaveLength(4);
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
    expect(ground.map((w) => w.id)).toEqual(["w1", "o1"]);
    expect(ground[0]?.thickness).toBeCloseTo(0.2);
    expect(ground[1]).toMatchObject({ kind: "window", bottom: 0.9, height: 1.3 });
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
