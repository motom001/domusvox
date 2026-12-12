import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { categoryOf, readSweetHome3d } from "./sweethome3d.ts";
import { parseXml, XmlError } from "./xml.ts";

/* eslint-disable security/detect-non-literal-fs-filename -- fixed test files */
const FIXTURES = {
  "two-rooms.sh3d": readFileSync(new URL("./fixtures/two-rooms.sh3d", import.meta.url)),
  "old-version.sh3d": readFileSync(new URL("./fixtures/old-version.sh3d", import.meta.url)),
};
/* eslint-enable security/detect-non-literal-fs-filename */
const fixture = (name: keyof typeof FIXTURES) => new Uint8Array(FIXTURES[name]);

describe("parseXml", () => {
  it("reads elements, attributes and entities and skips the rest", () => {
    const root = parseXml(
      `<?xml version='1.0'?><!DOCTYPE home [<!ELEMENT home ANY>]><!-- note -->
       <home a="1 &amp; 2" b='&#228;'><room><point x="1" y="2"/></room><label><text><![CDATA[x<y]]></text></label></home>`,
    );
    const home = root.children[0];
    expect(home?.name).toBe("home");
    expect(home?.attrs).toEqual({ a: "1 & 2", b: "ä" });
    expect(home?.children[0]?.children[0]?.attrs).toEqual({ x: "1", y: "2" });
  });

  it("refuses broken XML", () => {
    expect(() => parseXml("<home><room></home>")).toThrow(XmlError);
    expect(() => parseXml("<home a=1/>")).toThrow(XmlError);
    expect(() => parseXml("<home")).toThrow(XmlError);
  });

  it("stays fast on hostile input", () => {
    const start = Date.now();
    expect(() => parseXml(`<a ${"b".repeat(200_000)}`)).toThrow(XmlError);
    expect(() => parseXml("<!--".repeat(50_000))).toThrow(XmlError);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

describe("categoryOf", () => {
  it("knows a piece by its catalogue id or its name in several languages", () => {
    expect(categoryOf("eTeks#doubleBed", "Lit double")).toBe("bed");
    expect(categoryOf(undefined, "Kühlschrank")).toBe("refrigerator");
    expect(categoryOf(undefined, "Waschmaschine")).toBe("washerDryer");
    expect(categoryOf("eTeks#cornerSofa", "Ecksofa")).toBe("sofa");
    expect(categoryOf(undefined, "Pflanze")).toBe("other");
  });
});

describe("readSweetHome3d", () => {
  it("takes over floors, walls, rooms, doors, windows and furniture", async () => {
    const result = await readSweetHome3d(fixture("two-rooms.sh3d"), "two-rooms.sh3d");
    if (!result.ok) throw new Error(result.error);
    const { house } = result;

    expect(house.building.name).toBe("two-rooms");
    expect(house.building.floors.map((f) => [f.level, f.name, f.kind])).toEqual([
      [-1, "Cellar", "basement"],
      [0, "Ground floor", undefined],
    ]);
    expect(result.floors.find((f) => f.name === "Ground floor")).toEqual({
      name: "Ground floor",
      rooms: 2,
      walls: 5,
      doors: 2,
      windows: 1,
      devices: 0,
    });

    const rooms = house.apartment.rooms;
    const living = rooms.find((r) => r.name === "Living room");
    expect(living?.use).toBe("living");
    expect(living?.area).toEqual({ x: 0, y: 0, width: 4.5, depth: 5 });
    expect(rooms.find((r) => r.name === "Bedroom & study")?.area.width).toBe(3.5);
    // A room without a name gets one.
    expect(rooms.find((r) => r.floorId === "floor-minus-1" || r.name === "Room 1")?.name).toBe(
      "Room 1",
    );

    const walls = house.apartment.walls ?? [];
    const outer = walls.find((w) => w.start.x === 0 && w.start.y === 0 && w.end.x === 8);
    expect(outer?.thickness).toBe(0.2);
    expect(outer?.height).toBe(2.5);
    const inner = walls.find((w) => w.start.x === 4.5 && w.end.x === 4.5 && w.start.y === 0);
    expect(inner?.roomIds).toHaveLength(2);

    const openings = house.apartment.openings ?? [];
    const window = openings.find((o) => o.kind === "window");
    expect(window).toMatchObject({ sillHeight: 0.9, height: 1.2 });
    expect(window?.start.x).toBe(8);
    expect(Math.abs((window?.end.y ?? 0) - (window?.start.y ?? 0))).toBeCloseTo(1.2);
    const front = openings.find((o) => o.kind === "door" && o.start.y === 5);
    expect(Math.abs((front?.end.x ?? 0) - (front?.start.x ?? 0))).toBeCloseTo(1);

    const furniture = house.apartment.furniture ?? [];
    expect(furniture.map((f) => [f.name, f.category]).sort()).toEqual([
      ["Desk", "table"],
      ["Double bed", "bed"],
      ["Pflanze", "other"],
      ["Sofa", "sofa"],
    ]);
    const bed = furniture.find((f) => f.category === "bed");
    // Turned a quarter: 2 m deep along x, 1.6 m wide along y.
    const bx = (bed?.footprint ?? []).map((p) => p.x);
    const by = (bed?.footprint ?? []).map((p) => p.y);
    expect(Math.max(...bx) - Math.min(...bx)).toBeCloseTo(2);
    expect(Math.max(...by) - Math.min(...by)).toBeCloseTo(1.6);
    expect(bed?.roomId).toBe(rooms.find((r) => r.name === "Bedroom & study")?.id);
    expect(bed?.height).toBe(0.5);
  });

  it("lists what stays behind", async () => {
    const result = await readSweetHome3d(fixture("two-rooms.sh3d"), "two-rooms.sh3d");
    if (!result.ok) throw new Error(result.error);
    const left = Object.fromEntries(result.leftOut.map((l) => [l.kind, l]));
    expect(left.room).toMatchObject({ count: 1, names: ["Tiny"] });
    expect(left.opening).toMatchObject({ count: 1, names: ["Floating window"] });
    expect(left.furniture).toMatchObject({ count: 1, names: ["Lost chair"] });
    expect(left.light).toMatchObject({ count: 1, names: ["Ceiling light"] });
    expect(left.curve?.count).toBe(1);
    expect(left.drawing?.count).toBe(2);
    expect(left.background?.count).toBe(1);
  });

  it("never takes the file path Sweet Home 3D keeps in the home", async () => {
    const result = await readSweetHome3d(fixture("two-rooms.sh3d"));
    if (!result.ok) throw new Error(result.error);
    expect(JSON.stringify(result.house)).not.toContain("Users");
    expect(result.house.building.name).toBe("Sweet Home 3D");
  });

  it("says why a file cannot be read", async () => {
    expect(await readSweetHome3d(fixture("old-version.sh3d"))).toEqual({
      ok: false,
      error: "too-old",
    });
    expect(await readSweetHome3d(new TextEncoder().encode("no zip"))).toEqual({
      ok: false,
      error: "not-sh3d",
    });
  });
});
