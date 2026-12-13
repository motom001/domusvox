import {
  DRAIN_FIXTURES,
  HOUSE_SCHEMA,
  drainHeight,
  parseHouse,
  placedNetworkDevices,
  type House,
} from "@domusvox/core";
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PLOT_PREFIX, applyOpenPlan, categoryFor, houseToOpenPlan } from "./convert.ts";
import {
  ELEMENTS_IN_OPENPLAN3D,
  catalogIdForElement,
  categoryForElement,
  elementForCatalogId,
  elementForHostId,
  hostIdForElement,
} from "./elements.ts";
import { readOpenPlanFile, readZip } from "./zip.ts";

// Made-up plans in the shapes openPlan3D saves: a 4 × 3 room and a 2 × 3 room
// side by side, around the scanner (so partly below zero), a door between them,
// a passage and a window.
const newName = (n: number) => ({ en: `Room ${String(n)}`, de: `Raum ${String(n)}` });
const empty: House = {
  schema: HOUSE_SCHEMA,
  building: { name: "Test", floors: [{ id: "eg", level: 0, name: { en: "Ground floor" } }] },
  apartment: { rooms: [], walls: [], openings: [] },
  household: { devices: [] },
};

/** Walls in metres: [id, x1, y1, x2, y2]. */
const WALLS = [
  ["n1", -2, -1, 2, -1],
  ["e1", 2, -1, 2, 2],
  ["s1", 2, 2, -2, 2],
  ["w1", -2, 2, -2, -1],
  ["n2", 2, -1, 4, -1],
  ["e2", 4, -1, 4, 2],
  ["s2", 4, 2, 2, 2],
] as const;

/** openPlan3D's web project (its JSON export): centimetres, floors. */
function webProject() {
  const cm = (m: number) => m * 100;
  return {
    id: "p",
    name: "Made up",
    activeFloorId: "f",
    floors: [
      {
        id: "f",
        name: "Erdgeschoss",
        level: 0,
        walls: WALLS.map(([id, x1, y1, x2, y2]) => ({
          id,
          start: { x: cm(x1), y: cm(y1) },
          end: { x: cm(x2), y: cm(y2) },
          thickness: 12,
          height: 250,
          startHeight: 250,
          endHeight: 250,
          color: "#444444",
        })),
        rooms: [
          { id: "r1", name: "Wohnzimmer", walls: ["n1", "e1", "s1", "w1"], area: 12 },
          { id: "r2", name: "Room 2", walls: ["n2", "e2", "s2", "e1"], area: 6 },
          { id: "r3", name: "Küche", walls: ["n2", "e2", "s2", "e1"], area: 6 },
        ],
        doors: [
          {
            id: "d1",
            wallId: "e1",
            position: 0.5,
            width: 90,
            height: 200,
            type: "single",
            swingDirection: "right",
            flipSide: false,
            leafStyle: "glazed",
          },
          {
            id: "d2",
            wallId: "s1",
            position: 0.25,
            width: 80,
            height: 200,
            type: "opening",
            swingDirection: "left",
            flipSide: false,
          },
        ],
        windows: [
          {
            id: "w",
            wallId: "n1",
            position: 0.5,
            width: 120,
            height: 140,
            sillHeight: 80,
            type: "standard",
          },
        ],
        furniture: [
          {
            id: "bed",
            catalogId: "bed_queen",
            position: { x: 0, y: 0.5 * 100 },
            rotation: 90,
            scale: { x: 1, y: 1, z: 1 },
            width: 160,
            depth: 200,
            height: 50,
          },
          {
            id: "cold",
            catalogId: "fridge",
            position: { x: 300, y: 0 },
            rotation: 0,
            scale: { x: 1, y: 1, z: 1 },
            width: 60,
            depth: 60,
            height: 180,
          },
        ],
        stairs: [],
        columns: [],
      },
    ],
    interchange: { version: 1, blocks: {}, attributes: {} },
  };
}

/** openPlan3D's plan (plan.json in its project ZIP): metres, levels. */
function planFile() {
  return {
    walls: WALLS.map(([id, x1, y1, x2, y2]) => ({
      id,
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      height: 2.5,
      thickness: 0.12,
      level: 0,
    })),
    openings: [
      {
        id: "d1",
        wallID: "e1",
        position: 0.5,
        width: 0.9,
        height: 2,
        kind: "door",
        style: "single",
        hingeLeft: true,
        opensInward: true,
      },
      {
        id: "w",
        wallID: "n1",
        position: 0.5,
        width: 1.2,
        height: 1.4,
        kind: "window",
        sillHeight: 0.8,
      },
    ],
    furniture: [
      {
        id: "cold",
        category: "fridge",
        center: { x: 3, y: 0 },
        angle: 0,
        width: 0.6,
        depth: 0.6,
        height: 1.8,
        level: 0,
      },
    ],
    rooms: [
      {
        id: "r1",
        name: "Wohnzimmer",
        boundaryWallIDs: ["n1", "e1", "s1", "w1"],
        center: { x: 0, y: 0.5 },
        level: 0,
      },
      {
        id: "r2",
        name: "unidentified",
        boundaryWallIDs: ["n2", "e2", "s2", "e1"],
        center: { x: 3, y: 0.5 },
        level: 0,
      },
    ],
    notes: [],
    levels: [{ id: "l0", index: 0, name: "Erdgeschoss", slabThickness: 0.05 }],
  };
}

/** A ZIP archive of `files`, the first stored, the rest DEFLATE-compressed. */
function zip(files: Record<string, string>): Uint8Array {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  Object.entries(files).forEach(([name, text], i) => {
    const raw = Buffer.from(text);
    const data = i === 0 ? raw : deflateRawSync(raw);
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(i === 0 ? 0 : 8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(n.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(i === 0 ? 0 : 8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(n.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, n, data);
    central.push(entry, n);
    offset += 30 + n.length + data.length;
  });
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, dir, end]));
}

describe("openPlan3D's own files", () => {
  it("reads its web project: centimetres to metres, moved to start at 0,0", () => {
    const result = applyOpenPlan(empty, webProject(), { newName });
    expect(result).toMatchObject({ walls: 7, openings: 3, rooms: 2, furniture: 2 });
    const walls = result.house.apartment.walls ?? [];
    expect(Math.min(...walls.flatMap((w) => [w.start.x, w.end.x]))).toBe(0.5);
    expect(Math.min(...walls.flatMap((w) => [w.start.y, w.end.y]))).toBe(0.5);
    expect(walls[0]).toMatchObject({ thickness: 0.12, height: 2.5 });
    expect(() => parseHouse(JSON.parse(JSON.stringify(result.house)))).not.toThrow();
  });

  it("keeps doors with their hinge and swing, passages and window sills", () => {
    const openings = applyOpenPlan(empty, webProject(), { newName }).house.apartment.openings ?? [];
    const door = openings.find((o) => o.kind === "door");
    expect(door).toMatchObject({ hinge: "start", swing: "right", height: 2 });
    expect(
      Math.hypot(
        (door?.end.x ?? 0) - (door?.start.x ?? 0),
        (door?.end.y ?? 0) - (door?.start.y ?? 0),
      ),
    ).toBeCloseTo(0.9);
    // The door sits in the middle of the wall at x = 2 (moved over by 2.5).
    expect(door?.start.x).toBeCloseTo(4.5);
    expect(((door?.start.y ?? 0) + (door?.end.y ?? 0)) / 2).toBeCloseTo(2);
    expect(openings.find((o) => o.kind === "window")).toMatchObject({
      sillHeight: 0.8,
      height: 1.4,
    });
    expect(openings.filter((o) => o.kind === "opening")).toHaveLength(1);
  });

  it("names rooms by their walls, ignores placeholder names and finds the use", () => {
    const rooms = applyOpenPlan(empty, webProject(), { newName }).house.apartment.rooms;
    const big = rooms.find((r) => r.area.width > 3.5);
    const small = rooms.find((r) => r.area.width < 2.5);
    expect(big).toMatchObject({ name: "Wohnzimmer", use: "living" });
    // "Room 2" says nothing; "Küche" around the same walls names it.
    expect(small).toMatchObject({ name: "Küche", use: "kitchen" });
  });

  it("does not name a room of the house after a further building of the plot", () => {
    const project = webProject();
    const floor = project.floors[0];
    if (!floor) throw new Error("no floor");
    // openPlan3D drew a room around the house and the garage's walls (our PLOT_PREFIX walls).
    const withPlot = {
      ...project,
      floors: [
        {
          ...floor,
          rooms: [
            ...floor.rooms,
            { id: "r4", name: "Garage", walls: ["n1", `${PLOT_PREFIX}garage-1`], area: 40 },
          ],
        },
      ],
    };
    const rooms = applyOpenPlan(empty, withPlot, { newName }).house.apartment.rooms;
    expect(rooms.map((r) => r.name)).not.toContain("Garage");
    expect(rooms.find((r) => r.area.width > 3.5)).toMatchObject({ name: "Wohnzimmer" });
  });

  it("brings furniture with a category DomusVox knows", () => {
    const furniture =
      applyOpenPlan(empty, webProject(), { newName }).house.apartment.furniture ?? [];
    expect(furniture.map((f) => f.category).sort()).toEqual(["bed", "refrigerator"]);
    const bed = furniture.find((f) => f.category === "bed");
    // Turned by 90°: 1.6 wide across x becomes 1.6 along y.
    const xs = bed?.footprint.map((p) => p.x) ?? [];
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2);
    expect(categoryFor("sink_b")).toBe("sink");
    expect(categoryFor("security_camera")).toBe("camera");
    expect(categoryFor("_odd")).toBe("storage");
  });

  it("reads its plan file in metres, the same as the web project", () => {
    const result = applyOpenPlan(empty, planFile(), { newName });
    expect(result).toMatchObject({ walls: 7, openings: 2, rooms: 2, furniture: 1 });
    const rooms = result.house.apartment.rooms;
    expect(rooms.find((r) => r.area.width > 3.5)).toMatchObject({
      name: "Wohnzimmer",
      use: "living",
    });
    expect(rooms.find((r) => r.area.width < 2.5)?.name).toEqual({ en: "Room 2", de: "Raum 2" });
    const door = result.house.apartment.openings?.find((o) => o.kind === "door");
    expect(door).toMatchObject({ hinge: "start", swing: "right" });
  });

  it("opens the project ZIP, preferring the web project, and plain JSON files", async () => {
    const both = zip({
      "manifest.json": JSON.stringify({ format: "openplan3d-project", version: 1 }),
      "plan.json": JSON.stringify(planFile()),
      "web.json": JSON.stringify(webProject()),
    });
    expect(await readOpenPlanFile(both)).toMatchObject({ name: "Made up" });
    const planOnly = zip({ "x/plan.json": JSON.stringify(planFile()) });
    expect(await readOpenPlanFile(planOnly)).toMatchObject({ levels: [{ index: 0 }] });
    expect(await readOpenPlanFile(new TextEncoder().encode('{"walls":[]}'))).toEqual({ walls: [] });
    await expect(readOpenPlanFile(zip({ "a.txt": "x" }))).rejects.toThrow(/no openPlan3D plan/);
    expect((await readZip(both, ["nothing.json"])).size).toBe(0);
  });
});

describe("openPlan3D pieces that are elements of our packages", () => {
  it("names a socket a socket and keeps which element it is", () => {
    expect(categoryFor("sym_outlet")).toBe("socket");
    expect(categoryFor("sym_switch")).toBe("lightSwitch");
    expect(elementForCatalogId("sym_outlet")).toBe("electrical:socket");
    expect(elementForCatalogId("chandelier")).toBe("electrical:chandelier");
    expect(elementForCatalogId("sym_gas_line")).toBe("building_services:gas_valve");
    expect(elementForCatalogId("bookshelf")).toBeUndefined();
    expect(elementForCatalogId("toString")).toBeUndefined();
  });

  it("does not offer elements again that openPlan3D draws itself", () => {
    expect(ELEMENTS_IN_OPENPLAN3D.has("electrical:socket")).toBe(true);
    expect(ELEMENTS_IN_OPENPLAN3D.has("building_services:hot_water_tank")).toBe(true);
    expect(ELEMENTS_IN_OPENPLAN3D.has("electrical:chandelier_7")).toBe(false);
    expect(ELEMENTS_IN_OPENPLAN3D.has("furniture_home:wardrobe")).toBe(false);
  });
});

describe("tilt and solar data through openPlan3D (#262)", () => {
  /** The web project with the fridge tilted and solar data kept beside it, as openPlan3D saves it. */
  function tilted() {
    const project = webProject();
    const floor = project.floors[0]!;
    return {
      ...project,
      floors: [
        {
          ...floor,
          furniture: floor.furniture.map((f) => (f.id === "cold" ? { ...f, tilt: 30 } : f)),
        },
      ],
      interchange: {
        version: 1,
        blocks: {},
        attributes: { cold: { domusvoxSolar: { peakPower: 430, mounting: "stand", extra: 1 } } },
      },
    };
  }

  it("reads the tilt and the solar data back into the piece", () => {
    const furniture = applyOpenPlan(empty, tilted(), { newName }).house.apartment.furniture ?? [];
    const pieces = furniture.filter((f) => f.tilt !== undefined);
    expect(pieces).toHaveLength(1);
    expect(pieces[0]).toMatchObject({ tilt: 30, solar: { peakPower: 430, mounting: "stand" } });
    expect(furniture.filter((f) => f.solar)).toHaveLength(1);
  });

  it("sends them to openPlan3D with the object", () => {
    const house = applyOpenPlan(empty, tilted(), { newName }).house;
    const objects = houseToOpenPlan(house).objects ?? [];
    const sent = objects.filter((o) => o.tilt !== undefined);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      tilt: 30,
      attributes: { domusvoxSolar: { peakPower: 430, mounting: "stand" } },
    });
    expect(objects.filter((o) => o.attributes)).toHaveLength(1);
  });
});

describe("the drain height and kind of a sink through openPlan3D (#753)", () => {
  /** The web project with a bathroom sink whose drain was set to 60 cm, and a washing machine. */
  function withSink() {
    const project = webProject();
    const floor = project.floors[0]!;
    const piece = (id: string, catalogId: string, extra: object = {}) => ({
      id,
      catalogId,
      position: { x: 20, y: 30 },
      rotation: 0,
      scale: { x: 1, y: 1, z: 1 },
      width: 60,
      depth: 45,
      height: 85,
      ...extra,
    });
    return {
      ...project,
      floors: [
        {
          ...floor,
          furniture: [
            ...floor.furniture,
            piece("s1", "sink_b", { drainHeight: 60 }),
            piece("m1", "washer", { drainHeight: 500 }),
          ],
        },
      ],
    };
  }

  it("reads the drain height in metres and knows sink and washing machine", () => {
    const furniture = applyOpenPlan(empty, withSink(), { newName }).house.apartment.furniture ?? [];
    const sink = furniture.find((f) => f.id === "op-s1");
    const washer = furniture.find((f) => f.id === "op-m1");
    expect(sink).toMatchObject({ category: "sink", drainHeight: 0.6 });
    expect(drainHeight(sink!)).toBe(0.6);
    // Out of range is left out; the usual height of a washing machine applies.
    expect(washer?.drainHeight).toBeUndefined();
    expect(drainHeight(washer!)).toBe(DRAIN_FIXTURES.washer.height);
  });

  it("sends it back to openPlan3D with the object, in metres", () => {
    const house = applyOpenPlan(empty, withSink(), { newName }).house;
    const objects = houseToOpenPlan(house).objects ?? [];
    expect(objects.filter((o) => o.drainHeight !== undefined).map((o) => o.drainHeight)).toEqual([
      0.6,
    ]);
  });
});

describe("package furniture placed inside openPlan3D (#200)", () => {
  /** The web project with a wardrobe placed from DomusVox's objects, with mirror fronts. */
  function withWardrobe(hostId: unknown) {
    const project = webProject();
    const floor = project.floors[0]!;
    const wardrobe = {
      id: "w1",
      catalogId: "custom-model",
      customModelId: "m1",
      hostId,
      position: { x: 20, y: 30 },
      rotation: 0,
      scale: { x: 1, y: 1, z: 1 },
      width: 100,
      depth: 58,
      height: 236,
    };
    return { ...project, floors: [{ ...floor, furniture: [...floor.furniture, wardrobe] }] };
  }
  const wardrobeOf = (hostId: unknown) =>
    applyOpenPlan(empty, withWardrobe(hostId), { newName }).house.apartment.furniture?.find(
      (f) => f.id === "op-w1",
    );

  it("knows which package element and variant a placed piece is", () => {
    expect(wardrobeOf("furniture_home:wardrobe_sliding:mirror")).toMatchObject({
      element: "furniture_home:wardrobe_sliding",
      variant: "mirror",
      category: "wardrobeSliding",
    });
    const plain = wardrobeOf("furniture_home:sideboard");
    expect(plain).toMatchObject({ element: "furniture_home:sideboard", category: "sideboard" });
    expect(plain?.variant).toBeUndefined();
  });

  it("keeps the look, parts and colours chosen in openPlan3D (#203, #237)", () => {
    const project = withWardrobe("furniture_home:wardrobe");
    const floor = project.floors[0]!;
    const changed = {
      ...project,
      customModels: [
        { id: "m1", variant: { group: "furniture_home:wardrobe", key: "mirror_top", name: "x" } },
      ],
      floors: [
        {
          ...floor,
          furniture: floor.furniture.map((f) =>
            f.id === "w1"
              ? {
                  ...f,
                  parts: { backrest: false, "Bad Node": true },
                  slotColors: { front: "#c8a57a", body: "url(x)" },
                }
              : f,
          ),
        },
      ],
    };
    const piece = applyOpenPlan(empty, changed, {
      newName,
      colourKey: (element, slot, colour) =>
        element === "furniture_home:wardrobe" && slot === "front" && colour === "#c8a57a"
          ? "oak"
          : undefined,
    }).house.apartment.furniture?.find((f) => f.id === "op-w1");
    expect(piece).toMatchObject({
      element: "furniture_home:wardrobe",
      variant: "mirror_top",
      parts: { backrest: false },
      colours: { front: "oak" },
    });
    // Without the packages' colours, no colour is kept, the rest is.
    const plain = applyOpenPlan(empty, changed, { newName }).house.apartment.furniture?.find(
      (f) => f.id === "op-w1",
    );
    expect(plain?.colours).toBeUndefined();
    expect(plain?.variant).toBe("mirror_top");
  });

  it("leaves a piece without a usable host id an unknown piece", () => {
    for (const id of [undefined, 42, "sideboard", "a:b:c:d", "a:b c"]) {
      const piece = wardrobeOf(id);
      expect(piece?.element).toBeUndefined();
      expect(piece?.category).toBe("customModel");
    }
  });

  it("names elements as the objects DomusVox offers do, and reads them back", () => {
    expect(hostIdForElement("furniture_home:wardrobe")).toBe("furniture_home:wardrobe");
    expect(hostIdForElement("furniture_home:wardrobe", "mirror")).toBe(
      "furniture_home:wardrobe:mirror",
    );
    expect(elementForHostId("furniture_kenney.colours:chair:red")).toEqual({
      element: "furniture_kenney.colours:chair",
      variant: "red",
    });
    expect(categoryForElement("basis:washer_dryer")).toBe("washerDryer");
    expect(categoryForElement("basis:3d")).toBe("storage");
    // A wall-hung toilet is a toilet to water, drain and the checks.
    expect(categoryForElement("building_services:wall_hung_toilet")).toBe("toilet");
  });
});

describe("a fuse box drawn and named in openPlan3D (#456)", () => {
  /** The web project with a named fuse box symbol beside the bed. */
  function withBox() {
    const project = webProject();
    const floor = project.floors[0]!;
    const box = {
      id: "k7p2m9qa",
      catalogId: "sym_panel",
      position: { x: 20, y: 30 },
      rotation: 0,
      scale: { x: 1, y: 1, z: 1 },
      width: 40,
      depth: 15,
      height: 0,
      name: "  Verteiler Keller ",
    };
    return { ...project, floors: [{ ...floor, furniture: [...floor.furniture, box] }] };
  }

  it("is the fuse box element and keeps its name", () => {
    const furniture = applyOpenPlan(empty, withBox(), { newName }).house.apartment.furniture ?? [];
    const box = furniture.find((f) => f.element === "building_services:fuse_box");
    expect(box).toMatchObject({ category: "fuseBox", name: "Verteiler Keller", id: "op-k7p2m9qa" });
  });

  it("keeps every piece's id over a round trip, so links to it hold", () => {
    const once = applyOpenPlan(empty, withBox(), { newName }).house;
    const ids = (once.apartment.furniture ?? []).map((f) => f.id).sort();
    expect(ids).toEqual(["op-bed", "op-cold", "op-k7p2m9qa"]);
    // Handed to openPlan3D as a plan and back: the same ids, and the name.
    const twice = applyOpenPlan(once, houseToOpenPlan(once), { newName }).house;
    expect((twice.apartment.furniture ?? []).map((f) => f.id).sort()).toEqual(ids);
    expect(twice.apartment.furniture?.find((f) => f.id === "op-k7p2m9qa")?.name).toBe(
      "Verteiler Keller",
    );
    expect(parseHouse(JSON.parse(JSON.stringify(twice)))).toBeTruthy();
  });
});

describe("wall and slab materials through openPlan3D (fork #238, #258)", () => {
  it("reads them from the web project and leaves unknown ones out", () => {
    const project = webProject();
    const floor = project.floors[0];
    if (!floor) throw new Error("no floor");
    const walls = floor.walls.map((w, i) => ({
      ...w,
      material: i === 0 ? "sand_lime" : i === 1 ? "cardboard" : undefined,
    }));
    const result = applyOpenPlan(
      empty,
      { ...project, floors: [{ ...floor, walls, slabMaterial: "wood" }] },
      { newName },
    );
    const read = result.house.apartment.walls ?? [];
    expect(read.filter((w) => w.material).map((w) => w.material)).toEqual(["sand_lime"]);
    expect(result.house.building.floors[0]?.slabMaterial).toBe("wood");
    expect(() => parseHouse(JSON.parse(JSON.stringify(result.house)))).not.toThrow();
  });

  it("hands them to openPlan3D and gets them back", () => {
    const house: House = {
      ...empty,
      building: {
        ...empty.building,
        floors: [{ id: "eg", level: 0, name: { en: "Ground floor" }, slabMaterial: "wood" }],
      },
      apartment: {
        ...empty.apartment,
        walls: [
          {
            id: "w",
            floorId: "eg",
            roomIds: [],
            start: { x: 0, y: 0 },
            end: { x: 4, y: 0 },
            thickness: 0.24,
            material: "brick",
          },
        ],
      },
    };
    const plan = houseToOpenPlan(house);
    expect(plan.walls?.[0]?.material).toBe("brick");
    expect(plan.stories?.[0]?.slabMaterial).toBe("wood");
    const back = applyOpenPlan(empty, plan, { newName, keepPlace: true }).house;
    expect(back.apartment.walls?.[0]?.material).toBe("brick");
    expect(back.building.floors[0]?.slabMaterial).toBe("wood");
  });
});

describe("heating, ventilation and network placed in openPlan3D", () => {
  /** The web project with a radiator, a wall fan and a network socket beside the bed. */
  function withServices() {
    const project = webProject();
    const floor = project.floors[0]!;
    const piece = (
      id: string,
      catalogId: string,
      width: number,
      depth: number,
      height: number,
    ) => ({
      id,
      catalogId,
      position: { x: 20, y: 30 },
      rotation: 0,
      scale: { x: 1, y: 1, z: 1 },
      width,
      depth,
      height,
    });
    const added = [
      piece("rad1", "radiator", 100, 12, 60),
      piece("fan1", "wall_fan", 20, 8, 20),
      piece("lan1", "network_socket", 8, 2, 8),
      piece("ap1", "wifi_access_point", 20, 20, 4),
    ];
    return { ...project, floors: [{ ...floor, furniture: [...floor.furniture, ...added] }] };
  }

  it("are the building service elements, so the workbench topics find them", () => {
    const house = applyOpenPlan(empty, withServices(), { newName }).house;
    const furniture = house.apartment.furniture ?? [];
    expect(furniture.find((f) => f.id === "op-rad1")?.element).toBe(
      "building_services:panel_radiator",
    );
    expect(furniture.find((f) => f.id === "op-fan1")?.element).toBe("building_services:wall_fan");
    expect(furniture.find((f) => f.id === "op-lan1")?.element).toBe("electrical:network_socket");
    // The network topic counts the socket and the access point as devices (#609).
    const roles = placedNetworkDevices(house)
      .map((d) => d.role)
      .sort();
    expect(roles).toEqual(["access_point", "socket"]);
  });

  it("come back as themselves when handed over as a plan", () => {
    const once = applyOpenPlan(empty, withServices(), { newName }).house;
    const plan = houseToOpenPlan(once);
    const categories = (plan.objects ?? []).map((o) => Object.keys(o.category)[0]);
    expect(categories).toEqual(
      expect.arrayContaining(["radiator", "wall_fan", "network_socket", "wifi_access_point"]),
    );
    const twice = applyOpenPlan(once, plan, { newName }).house;
    expect(twice.apartment.furniture?.find((f) => f.id === "op-rad1")?.element).toBe(
      "building_services:panel_radiator",
    );
  });

  it("leaves general furniture its own category", () => {
    expect(catalogIdForElement("basis:sofa")).toBeUndefined();
    expect(catalogIdForElement("electrical:pendant_light")).toBe("pendant_light");
    expect(catalogIdForElement("building_services:fuse_box")).toBe("sym_panel");
  });
});
