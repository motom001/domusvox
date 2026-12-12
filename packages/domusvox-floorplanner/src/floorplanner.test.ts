import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readFloorplanner } from "./floorplanner.ts";

/* eslint-disable security/detect-non-literal-fs-filename -- fixed test files */
const FIXTURES = {
  "made-up-flat.fml": readFileSync(new URL("./fixtures/made-up-flat.fml", import.meta.url)),
  "made-up-flat-export.zip": readFileSync(
    new URL("./fixtures/made-up-flat-export.zip", import.meta.url),
  ),
  "old-xml.fml": readFileSync(new URL("./fixtures/old-xml.fml", import.meta.url)),
};
/* eslint-enable security/detect-non-literal-fs-filename */
const fixture = (name: keyof typeof FIXTURES) => new Uint8Array(FIXTURES[name]);

describe("readFloorplanner", () => {
  it("takes over floors, walls, rooms, doors, windows and furniture", async () => {
    const result = await readFloorplanner(fixture("made-up-flat.fml"));
    if (!result.ok) throw new Error(result.error);
    const { house } = result;

    expect(house.building.name).toBe("Made-up flat");
    expect(house.building.floors.map((f) => [f.level, f.name, f.kind])).toEqual([
      [-1, "Cellar", "basement"],
      [0, "Ground floor", undefined],
    ]);
    expect(result.floors.find((f) => f.name === "Ground floor")).toEqual({
      name: "Ground floor",
      rooms: 2,
      walls: 6,
      doors: 2,
      windows: 1,
      devices: 0,
    });

    const rooms = house.apartment.rooms;
    // The custom name wins over the room type's name.
    const bedroom = rooms.find((r) => r.name === "Schlafzimmer");
    expect(bedroom?.use).toBe("bedroom");
    expect(rooms.find((r) => r.name === "Living room")?.area).toEqual({
      x: 0.1,
      y: 0.1,
      width: 3.85,
      depth: 3.8,
    });
    expect(rooms.find((r) => r.floorId !== bedroom?.floorId)?.name).toBe("Room 1");

    const walls = house.apartment.walls ?? [];
    const between = walls.find(
      (w) => w.floorId === bedroom?.floorId && w.start.x === 4 && w.end.x === 4,
    );
    expect(between).toMatchObject({ thickness: 0.1, height: 2.6 });
    expect(between?.roomIds).toHaveLength(2);

    const openings = house.apartment.openings ?? [];
    const window = openings.find((o) => o.kind === "window");
    expect(window).toMatchObject({ sillHeight: 0.9, height: 1.3, start: { x: 7, y: 1.4 } });
    expect(window?.end).toEqual({ x: 7, y: 2.6 });
    const front = openings.find((o) => o.kind === "door" && o.start.y === 4);
    // t = 0.75 along a wall from x 7 to x 0: centred at x 1.75, 1 m wide.
    expect(front?.start.x).toBeCloseTo(2.25);
    expect(front?.end.x).toBeCloseTo(1.25);

    const furniture = house.apartment.furniture ?? [];
    expect(furniture).toHaveLength(2);
    const bed = furniture.find((f) => f.roomId === bedroom?.id);
    // Turned a quarter: 2 m deep along x, 1.6 m wide along y.
    const bx = (bed?.footprint ?? []).map((p) => p.x);
    const by = (bed?.footprint ?? []).map((p) => p.y);
    expect(Math.max(...bx) - Math.min(...bx)).toBeCloseTo(2);
    expect(Math.max(...by) - Math.min(...by)).toBeCloseTo(1.6);
    expect(bed).toMatchObject({ category: "other", height: 0.5 });
  });

  it("lists what stays behind", async () => {
    const result = await readFloorplanner(fixture("made-up-flat.fml"));
    if (!result.ok) throw new Error(result.error);
    const left = Object.fromEntries(result.leftOut.map((l) => [l.kind, l]));
    expect(left.room).toMatchObject({ count: 1, names: ["Tiny"] });
    expect(left.furniture?.count).toBe(1);
    expect(left.light?.count).toBe(1);
    expect(left.curve?.count).toBe(1);
    expect(left.drawing?.count).toBe(2);
    expect(left.background?.count).toBe(1);
    expect(left.design).toMatchObject({ count: 1, names: ["Empty"] });
  });

  it("reads the ZIP from Quick Export the same way", async () => {
    const fromZip = await readFloorplanner(fixture("made-up-flat-export.zip"));
    const fromFile = await readFloorplanner(fixture("made-up-flat.fml"));
    expect(fromZip).toEqual(fromFile);
  });

  it("says why a file cannot be read", async () => {
    expect(await readFloorplanner(fixture("old-xml.fml"))).toEqual({
      ok: false,
      error: "fml-xml",
    });
    const text = (s: string) => new TextEncoder().encode(s);
    expect(await readFloorplanner(text("{ broken"))).toEqual({ ok: false, error: "not-fml" });
    expect(await readFloorplanner(text('{"floors":[]}'))).toEqual({ ok: false, error: "empty" });
  });
});
