import { readFileSync } from "node:fs";
import { parseHouse, type House } from "@domusvox/core";
import { createDemoHouse } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import {
  addScan,
  addScannedRoom,
  fitScanToRoom,
  furnitureCategory,
  importRoomPlan,
  placeScanRoom,
  rescanRoom,
} from "./index.ts";

// A fictional L-shaped room, 5 m x 4.5 m (fixtures/generate.py).
const scan = importRoomPlan(
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed test file
  new Uint8Array(readFileSync(new URL("../fixtures/l-room-usdc.usdz", import.meta.url))),
).rooms[0]!;

describe("placeScanRoom", () => {
  it("turns a quarter clockwise and moves to the given corner", () => {
    const placed = placeScanRoom(scan, { at: { x: 10, y: 2 }, quarterTurns: 1 });
    const xs = placed.outline.map((p) => p.x);
    const ys = placed.outline.map((p) => p.y);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([
      10, 14.5, 2, 7,
    ]);
  });
});

describe("addScannedRoom", () => {
  it("adds the room with outline, walls and openings, and the house stays valid", () => {
    const house = addScannedRoom(createDemoHouse(), scan, {
      floorId: "ground-floor",
      roomId: "studio",
      name: { en: "Studio", de: "Atelier" },
      at: { x: 0, y: 20 },
    });
    const room = house.apartment.rooms.find((r) => r.id === "studio")!;
    expect(room.area).toEqual({ x: 0, y: 20, width: 5, depth: 4.5 });
    expect(room.outline).toHaveLength(6);
    expect(house.apartment.walls).toHaveLength(6);
    expect(house.apartment.openings?.find((o) => o.id === "studio-door-0")).toMatchObject({
      kind: "door",
      wallId: "studio-wall-4",
      roomIds: ["studio"],
    });
    expect(() => parseHouse(JSON.parse(JSON.stringify(house)))).not.toThrow();
  });

  it("refuses an id that is already used", () => {
    expect(() =>
      addScannedRoom(createDemoHouse(), scan, {
        floorId: "ground-floor",
        roomId: "kitchen",
        name: "K",
      }),
    ).toThrow(/already exists/);
  });
});

describe("rescanRoom", () => {
  const before: House = addScannedRoom(createDemoHouse(), scan, {
    floorId: "ground-floor",
    roomId: "studio",
    name: "Studio",
    at: { x: 0, y: 20 },
  });

  it("fits a turned rescan onto the old room by itself", () => {
    const turned = placeScanRoom(scan, { at: { x: 0, y: 0 }, quarterTurns: 3 });
    const fit = fitScanToRoom(turned, before.apartment.rooms.at(-1)!.outline!);
    expect(fit).toEqual({ at: { x: 0, y: 20 }, quarterTurns: 1 });
  });

  it("replaces only that room, keeps id, name and devices, and reports the changes", () => {
    const withDevice: House = {
      ...before,
      household: {
        devices: [
          ...before.household.devices,
          { id: "studio-lamp", roomId: "studio", kind: "light", name: "Lamp" },
        ],
      },
    };
    const fewerWindows = { ...scan, openings: scan.openings.filter((o) => o.id !== "window-0") };
    const turned = placeScanRoom(fewerWindows, { at: { x: 0, y: 0 }, quarterTurns: 2 });
    const { house, changes } = rescanRoom(withDevice, "studio", turned);
    const room = house.apartment.rooms.find((r) => r.id === "studio")!;
    expect(room.name).toBe("Studio");
    expect(room.area).toEqual({ x: 0, y: 20, width: 5, depth: 4.5 });
    expect(house.household.devices.some((d) => d.id === "studio-lamp")).toBe(true);
    expect(house.apartment.walls).toHaveLength(6);
    expect(house.apartment.rooms).toHaveLength(before.apartment.rooms.length);
    expect(changes).toEqual({
      areaBefore: 19.5,
      areaAfter: 19.5,
      doors: 0,
      windows: -1,
      openings: 0,
      fit: 0,
      // The same furniture, in the same places.
      furniture: { before: 2, after: 2, moved: [] },
    });
    expect(() => parseHouse(JSON.parse(JSON.stringify(house)))).not.toThrow();
  });

  it("can rescan a room that had only a rectangle", () => {
    const { house, changes } = rescanRoom(createDemoHouse(), "kitchen", scan);
    expect(house.apartment.rooms.find((r) => r.id === "kitchen")!.outline).toHaveLength(6);
    expect(changes.areaBefore).toBe(20);
    // The demo kitchen has one window; the scan has two.
    expect(changes.windows).toBe(1);
  });
});

describe("addScan", () => {
  const flat = importRoomPlan(
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed test file
    new Uint8Array(readFileSync(new URL("../fixtures/flat-multi-room.usdz", import.meta.url))),
  );

  it("adds a whole flat with named rooms, shared walls and doors once", () => {
    const house = addScan(createDemoHouse(), flat, { floorId: "upper-floor", at: { x: 0, y: 10 } });
    const added = house.apartment.rooms.slice(-5);
    expect(added.map((r) => r.name)).toEqual(
      expect.arrayContaining([
        { en: "Bedroom", de: "Schlafzimmer" },
        { en: "Kitchen", de: "Küche" },
        { en: "Room 1", de: "Raum 1" },
      ]),
    );
    const named = (en: string) => added.find((r) => (r.name as { en: string }).en === en)!;
    const bedroom = named("Bedroom");
    expect(bedroom.area).toEqual({ x: 0, y: 10, width: 3, depth: 3.5 });
    const between = house.apartment.walls?.find((w) => w.id === "wall-5");
    expect(between?.roomIds.slice().sort()).toEqual([named("Bathroom").id, bedroom.id].sort());
    const door = house.apartment.openings?.find((o) => o.id === "door-0");
    expect(door?.roomIds.slice().sort()).toEqual([bedroom.id, named("Living room").id].sort());
    expect(new Set(house.apartment.walls?.map((w) => w.id)).size).toBe(
      house.apartment.walls?.length,
    );
    expect(() => parseHouse(JSON.parse(JSON.stringify(house)))).not.toThrow();
  });

  it("keeps ids unique when a room id is already taken", () => {
    const once = addScan(createDemoHouse(), flat, { floorId: "upper-floor" });
    const twice = addScan(once, flat, { floorId: "upper-floor" });
    expect(twice.apartment.rooms.some((r) => r.id === "kitchen-2")).toBe(true);
    expect(() => parseHouse(JSON.parse(JSON.stringify(twice)))).not.toThrow();
  });
});

describe("furniture and room use from the scan (#115)", () => {
  it("takes the scanned furniture into the house as blocks", () => {
    const house = addScannedRoom(createDemoHouse(), scan, {
      floorId: "ground-floor",
      roomId: "studio",
      name: "Studio",
    });
    const blocks = (house.apartment.furniture ?? []).filter((f) => f.roomId === "studio");
    expect(blocks).toHaveLength(scan.objects.length);
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(block.roomId).toBe("studio");
      expect(block.category).toMatch(/^[a-z][A-Za-z0-9]*$/);
      expect(block.id.startsWith("studio-")).toBe(true);
    }
    expect(() => parseHouse(JSON.parse(JSON.stringify(house)))).not.toThrow();
  });

  it("replaces a room's furniture when it is scanned again", () => {
    const once = addScannedRoom(createDemoHouse(), scan, {
      floorId: "ground-floor",
      roomId: "studio",
      name: "Studio",
    });
    const { house } = rescanRoom(once, "studio", scan);
    const before = (once.apartment.furniture ?? []).length;
    expect(house.apartment.furniture).toHaveLength(before);
    expect(house.apartment.furniture?.filter((f) => f.roomId === "studio")).toHaveLength(
      scan.objects.length,
    );
  });

  it("writes categories in lower camel case", () => {
    expect(furnitureCategory("Sofa")).toBe("sofa");
    expect(furnitureCategory("WasherDryer")).toBe("washerDryer");
    expect(furnitureCategory("washer_dryer")).toBe("washerDryer");
    expect(furnitureCategory("3D thing")).toBe("object3dThing");
  });
});
