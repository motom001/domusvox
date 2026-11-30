import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  dominantAngle,
  importRoomPlan,
  inspectRoomPlan,
  outlineFromWalls,
  RoomPlanImportError,
  type RawElement,
} from "./index.ts";

// Fictional scans made by fixtures/generate.py. Never add a real scan here.
const fixture = (name: string) =>
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed test file names
  new Uint8Array(readFileSync(new URL(`../fixtures/${name}`, import.meta.url)));

const L_OUTLINE = [
  { x: 0, y: 0 },
  { x: 5, y: 0 },
  { x: 5, y: 3 },
  { x: 3, y: 3 },
  { x: 3, y: 4.5 },
  { x: 0, y: 4.5 },
];

describe.each(["l-room-usda.usdz", "l-room-usdc.usdz"])("importRoomPlan(%s)", (file) => {
  const result = importRoomPlan(fixture(file));
  const room = result.rooms[0]!;

  it("finds one room with its L-shaped outline, turned straight and starting at 0/0", () => {
    expect(result.rooms).toHaveLength(1);
    expect(result.warnings).toEqual([]);
    expect(room.outlineClosed).toBe(true);
    expect(room.outline).toEqual(L_OUTLINE);
    expect(room.area).toBe(19.5);
    expect(room.height).toBe(2.5);
    expect({ width: result.width, depth: result.depth }).toEqual({ width: 5, depth: 4.5 });
  });

  it("reads the walls as segments", () => {
    expect(room.walls.map((w) => w.id)).toEqual([
      "wall-0",
      "wall-1",
      "wall-2",
      "wall-3",
      "wall-4",
      "wall-5",
    ]);
    expect(room.walls[0]).toMatchObject({
      start: { x: 0, y: 0 },
      end: { x: 5, y: 0 },
      height: 2.5,
    });
  });

  it("puts doors, windows and openings on their wall with unique ids", () => {
    const summary = room.openings.map((o) => [o.id, o.kind, o.wallId, o.width, o.sillHeight]);
    expect(summary).toEqual([
      ["window-0", "window", "wall-0", 1.2, 0.9],
      ["window-0-2", "window", "wall-1", 1, 0.9],
      ["door-0", "door", "wall-4", 0.9, 0],
      ["opening-0", "opening", "wall-5", 1, 0],
    ]);
    expect(room.openings[0]).toMatchObject({ start: { x: 1, y: 0 }, end: { x: 2.2, y: 0 } });
  });

  it("keeps furniture as footprints with their category", () => {
    expect(room.objects.map((o) => [o.id, o.category, o.height])).toEqual([
      ["sofa-0", "Sofa", 0.8],
      ["table-1", "Table", 0.75],
    ]);
    const xs = room.objects[0]!.footprint.map((p) => p.x);
    expect(Math.min(...xs)).toBe(0.5);
    expect(Math.max(...xs)).toBe(2.5);
  });
});

describe("importRoomPlan(kitchen-mesh-export.usdz)", () => {
  // Built after the structure of a real mesh export: groups that arrive as one mesh
  // ("Wall_0_grp", "Floor_grp", "Dishwasher_grp"), meshes in world coordinates and a
  // room label under Section_grp.
  const result = importRoomPlan(fixture("kitchen-mesh-export.usdz"));
  const room = result.rooms[0]!;

  it("reads walls that are single meshes and closes the outline", () => {
    expect(result.warnings).toEqual([]);
    expect(room.walls.map((w) => w.id)).toEqual(["wall-0", "wall-1", "wall-2", "wall-3"]);
    expect(room.outline).toEqual([
      { x: 0, y: 0 },
      { x: 3.2, y: 0 },
      { x: 3.2, y: 2.6 },
      { x: 0, y: 2.6 },
    ]);
    expect(room.walls.every((w) => w.thickness === 0.1 && w.height === 2.5)).toBe(true);
  });

  it("finds the door, the room label and every piece of furniture", () => {
    expect(room.label).toBe("kitchen");
    expect(room.openings.map((o) => [o.id, o.wallId, o.width])).toEqual([
      ["door-0", "wall-1", 0.8],
    ]);
    expect(room.objects.map((o) => o.id)).toEqual(["dishwasher", "storage-0", "storage-1"]);
  });

  it("counts groups once and lists the room label", () => {
    const structure = inspectRoomPlan(fixture("kitchen-mesh-export.usdz"));
    expect(structure.counts).toMatchObject({ wall: 4, door: 1, floor: 1, object: 3 });
    expect(structure.categories).toEqual({ Dishwasher: 1, Storage: 2 });
    expect(structure.sections).toEqual(["kitchen"]);
  });
});

describe("importRoomPlan(flat-multi-room.usdz)", () => {
  // A whole flat in one export: all walls in one frame, one floor, a label per room,
  // and a wall piece the scan missed between hallway and kitchen.
  const result = importRoomPlan(fixture("flat-multi-room.usdz"));
  const byId = Object.fromEntries(result.rooms.map((r) => [r.id, r]));

  it("splits the flat into its labelled rooms with straight outlines", () => {
    expect(result.warnings).toEqual([]);
    expect(Object.keys(byId).sort()).toEqual([
      "bathroom",
      "bedroom",
      "kitchen",
      "living-room",
      "unidentified",
    ]);
    expect(byId.bedroom!.outline).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 3.5 },
      { x: 3, y: 3.5 },
      { x: 3, y: 0 },
    ]);
    expect(byId["living-room"]).toMatchObject({ label: "livingRoom", area: 17.5 });
    expect(byId.bathroom!.area).toBe(7.5);
  });

  it("shares the gap in a wall fairly between the rooms on both sides", () => {
    const total = result.rooms.reduce((sum, r) => sum + r.area, 0);
    expect(total).toBeCloseTo(48, 0);
    expect(byId.kitchen!.area).toBeGreaterThan(7);
    expect(byId.unidentified!.area).toBeGreaterThan(5);
  });

  it("gives doors to both rooms and windows, walls and furniture to their room", () => {
    const ids = (list: readonly { id: string }[]) => list.map((x) => x.id).sort();
    expect(ids(byId.bedroom!.openings)).toEqual(["door-0", "window-0"]);
    expect(ids(byId["living-room"]!.openings)).toEqual(["door-0", "door-2", "window-1"]);
    expect(ids(byId.unidentified!.openings)).toEqual(["door-1", "door-2"]);
    expect(ids(byId.bathroom!.objects)).toEqual(["toilet-1"]);
    expect(ids(byId.bedroom!.walls)).toEqual(["wall-0", "wall-3", "wall-4", "wall-5"]);
  });
});

// Fictional glTF scans made by fixtures/generate_gltf.py (Polycam layout and loose names).
describe.each(["l-room.glb", "l-room-gltf.zip"])("importRoomPlan(%s)", (file) => {
  const result = importRoomPlan(fixture(file));
  const room = result.rooms[0]!;

  it("reads a glTF room scan like a RoomPlan one", () => {
    expect(result.rooms).toHaveLength(1);
    expect(result.warnings).toEqual([]);
    expect(room.outline).toEqual(L_OUTLINE);
    expect(room.area).toBe(19.5);
    expect(room.walls).toHaveLength(6);
    expect(room.openings.map((o) => `${o.kind} ${o.wallId}`).sort()).toEqual([
      "door wall-4",
      "opening wall-5",
      "window wall-0",
      "window wall-1",
    ]);
  });
});

describe("importRoomPlan(l-room.glb), Polycam layout", () => {
  const result = importRoomPlan(fixture("l-room.glb"));

  it("takes the room type from the floor name and the furniture from Objects", () => {
    expect(result.rooms[0]?.label).toBe("livingRoom");
    expect(result.rooms[0]?.objects.map((o) => o.category).sort()).toEqual(["Sofa", "Table"]);
  });

  it("lists what it found without measurements", () => {
    const structure = inspectRoomPlan(fixture("l-room.glb"));
    expect(structure.counts).toMatchObject({ wall: 6, door: 1, window: 2, opening: 1, floor: 1 });
    expect(structure.sections).toEqual(["livingRoom"]);
    expect(structure.lines.slice(0, 3)).toEqual([
      "Group Polycam",
      "  Group Floor_0",
      "    Group Walls",
    ]);
  });
});

describe("importRoomPlan(open-plan.glb)", () => {
  const result = importRoomPlan(fixture("open-plan.glb"));

  it("splits an open-plan flat along the floors the app drew, not halfway", () => {
    const labelled = (label: string) => result.rooms.find((r) => r.label === label);
    expect(result.rooms.map((r) => r.label).sort()).toEqual(["kitchen", "livingRoom"]);
    expect(labelled("livingRoom")?.area).toBeCloseTo(20, 0);
    expect(labelled("kitchen")?.area).toBeCloseTo(12, 0);
    expect(labelled("kitchen")?.objects.map((o) => o.category)).toEqual(["Refrigerator"]);
  });
});

describe("importRoomPlan(two-rooms.glb)", () => {
  const result = importRoomPlan(fixture("two-rooms.glb"));

  it("counts a door in the wall between two rooms for both rooms", () => {
    const doors = (label: string) =>
      result.rooms.find((r) => r.label === label)?.openings.filter((o) => o.kind === "door") ?? [];
    expect(result.rooms.map((r) => r.label).sort()).toEqual(["bedroom", "livingRoom"]);
    // door-20 is in the bedroom's outer wall, door-50 in the wall between the rooms.
    expect(doors("bedroom").map((o) => o.id)).toEqual(["door-20", "door-50"]);
    expect(doors("livingRoom").map((o) => o.id)).toEqual(["door-50"]);
  });
});

describe("importRoomPlan(german-names.glb)", () => {
  const result = importRoomPlan(fixture("german-names.glb"));

  it("reads walls, floors, windows and doors named in German, a lintel as a door", () => {
    expect(result.rooms).toHaveLength(2);
    expect(result.rooms.every((r) => r.outlineClosed)).toBe(true);
    expect(result.rooms.map((r) => r.area).sort((a, b) => a - b)).toEqual([
      expect.closeTo(12, 0) as number,
      expect.closeTo(20, 0) as number,
    ]);
    // The doorway under the lintel leads into both rooms, from the floor up to the lintel.
    const [first, second] = result.rooms;
    const shared = first?.openings.filter((o) => second?.openings.some((p) => p.id === o.id));
    expect(shared).toEqual([expect.objectContaining({ kind: "door", sillHeight: 0 })]);
    expect(shared?.[0]?.height).toBeCloseTo(2, 1);
    expect(result.rooms.flatMap((r) => r.openings.filter((o) => o.kind === "window"))).toHaveLength(
      2,
    );
  });
});

describe("importRoomPlan errors", () => {
  it("rejects files that are not USD", () => {
    const run = () => importRoomPlan(new TextEncoder().encode("hello"));
    expect(run).toThrow(RoomPlanImportError);
    expect(run).toThrow(expect.objectContaining({ code: "not-usd" }) as Error);
  });

  it("says when a glTF file uses mesh compression, and when glTF has no walls", () => {
    const gltf = (json: object) => new TextEncoder().encode(JSON.stringify(json));
    expect(() =>
      importRoomPlan(
        gltf({ asset: { version: "2.0" }, extensionsRequired: ["KHR_draco_mesh_compression"] }),
      ),
    ).toThrow(expect.objectContaining({ code: "compressed" }) as Error);
    expect(() =>
      importRoomPlan(gltf({ asset: { version: "2.0" }, nodes: [{ name: "Cube" }] })),
    ).toThrow(expect.objectContaining({ code: "no-room" }) as Error);
  });

  it("rejects USD files without walls", () => {
    expect(() => importRoomPlan(fixture("not-a-room.usdz"))).toThrow(
      expect.objectContaining({ code: "no-room" }) as Error,
    );
  });
});

describe("inspectRoomPlan", () => {
  it("lists the structure and counts without measurements", () => {
    const structure = inspectRoomPlan(fixture("l-room-usda.usdz"));
    expect(structure.counts).toEqual({
      wall: 6,
      door: 1,
      window: 2,
      opening: 1,
      floor: 0,
      object: 2,
    });
    expect(structure.categories).toEqual({ Sofa: 1, Table: 1 });
    expect(structure.lines).toContain("  Object3D Parametric_grp");
    expect(structure.lines.join("\n")).not.toMatch(/\d\.\d/);
  });
});

const wall = (x1: number, y1: number, x2: number, y2: number): RawElement => ({
  kind: "wall",
  name: "Wall0",
  start: { x: x1, y: y1 },
  end: { x: x2, y: y2 },
  thickness: 0,
  bottom: 0,
  top: 2.5,
});

describe("outlineFromWalls", () => {
  it("closes walls in any order and direction, with small gaps", () => {
    const { outline, closed } = outlineFromWalls([
      wall(0, 0, 4, 0),
      wall(0, 3, 0, 0.1),
      wall(4.05, 0, 4, 3),
      wall(4, 3, 0, 3),
    ]);
    expect(closed).toBe(true);
    expect(outline).toHaveLength(4);
  });

  it("estimates the outline when a wall is missing", () => {
    const { outline, closed } = outlineFromWalls([
      wall(0, 0, 4, 0),
      wall(4, 0, 4, 3),
      wall(4, 3, 0, 3),
    ]);
    expect(closed).toBe(false);
    expect(outline).toHaveLength(4);
  });
});

describe("dominantAngle", () => {
  it("finds the wall direction modulo 90 degrees", () => {
    const a = Math.PI / 6;
    const c = Math.cos(a);
    const s = Math.sin(a);
    expect(dominantAngle([wall(0, 0, 4 * c, 4 * s), wall(0, 0, -3 * s, 3 * c)])).toBeCloseTo(a);
  });
});
