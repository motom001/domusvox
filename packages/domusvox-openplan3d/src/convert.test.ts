import { addOpeningToWall, addRoom, HOUSE_SCHEMA, parseHouse, type House } from "@domusvox/core";
import { createDemoHouse } from "@domusvox/demo-house";
import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  openingStory,
  applyOpenPlan,
  editorRoof,
  houseToOpenPlan,
  withRoomWalls,
  OpenPlanError,
  isPlainRectangle,
  parcelOutline,
  parcelRings,
  PLOT_PREFIX,
  readOpenPlan,
  roofFromProject,
  uuidFor,
  withPlot as plotInProject,
} from "./convert.ts";
import { openPlanFileName, openPlanLink, planFromLink, trimChar } from "./link.ts";

const newName = (n: number) => ({ en: `Room ${String(n)}`, de: `Raum ${String(n)}` });

/** Kitchen 4 × 3 and bath 2.5 × 3 side by side, a door between, a window in the kitchen. */
function small(): House {
  const empty: House = {
    schema: HOUSE_SCHEMA,
    building: {
      name: "Test",
      floors: [{ id: "eg", level: 0, name: { en: "Ground floor", de: "Erdgeschoss" } }],
    },
    apartment: { rooms: [], walls: [], openings: [] },
    household: { devices: [] },
  };
  const kitchen = addRoom(
    empty,
    "eg",
    { x: 0, y: 0, width: 4, depth: 3 },
    { name: { en: "Kitchen", de: "Küche" }, use: "kitchen" },
    newName,
  );
  const bath = addRoom(
    kitchen.house,
    "eg",
    { x: 4, y: 0, width: 2.5, depth: 3 },
    { name: { en: "Bath", de: "Bad" }, use: "bathroom" },
    newName,
  );
  let house = bath.house;
  const shared = house.apartment.walls?.find((w) => w.start.x === 4 && w.end.x === 4);
  const north = house.apartment.walls?.find(
    (w) => w.start.y === 0 && w.end.y === 0 && Math.max(w.start.x, w.end.x) <= 4,
  );
  house = addOpeningToWall(house, shared?.id ?? "", "door").house;
  house = addOpeningToWall(house, north?.id ?? "", "window").house;
  return house;
}

describe("to openPlan3D", () => {
  it("writes walls, doors, windows and rooms in the handoff format", () => {
    const plan = houseToOpenPlan(small(), { language: "de" });
    expect(plan).toMatchObject({ openplanPrepared: true, openplanHandoffVersion: 1, version: 2 });
    expect(plan.walls).toHaveLength(7);
    expect(plan.doors).toHaveLength(1);
    expect(plan.windows).toHaveLength(1);
    expect(plan.stories).toEqual([{ index: 0, name: "Erdgeschoss" }]);
    expect(plan.sections?.map((s) => [s.label, s.displayName]).sort()).toEqual([
      ["bathroom", "Bad"],
      ["kitchen", "Küche"],
    ]);
    const door = plan.doors?.[0];
    expect(plan.walls?.some((w) => w.identifier === door?.parentIdentifier)).toBe(true);
    // The kitchen's north wall runs east from 0 to 4 m (or back): its middle is at 2, 0.
    const wall = plan.walls?.find((w) => w.transform[14] === 0 && w.transform[12] === 2);
    expect(wall?.dimensions[0]).toBe(4);
    expect(wall?.transform[13]).toBe(1.25);
  });

  it("names the same part the same way each time, as a UUID", () => {
    expect(uuidFor("wall:w1")).toBe(uuidFor("wall:w1"));
    expect(uuidFor("wall:w1")).not.toBe(uuidFor("wall:w2"));
    expect(uuidFor("wall:w1")).toMatch(
      /^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-8[0-9A-F]{3}-[0-9A-F]{12}$/,
    );
  });

  it("carries no address or position of the house", () => {
    const text = JSON.stringify(houseToOpenPlan(createDemoHouse()));
    expect(text).not.toMatch(/lat|lon|address|street|device/i);
  });

  it("makes a link that holds the plan after the #, compressed", async () => {
    const plan = houseToOpenPlan(small());
    const link = await openPlanLink(plan, "https://plans.example/");
    expect(link.startsWith("https://plans.example/#/import/v1/")).toBe(true);
    const payload = link.split("#/import/v1/")[1] ?? "";
    const inflated = inflateRawSync(Buffer.from(payload, "base64url")).toString("utf8");
    expect(JSON.parse(inflated)).toEqual(JSON.parse(JSON.stringify(plan)));
    expect(await planFromLink(link)).toEqual(JSON.parse(JSON.stringify(plan)));
    expect(openPlanFileName("Haus am Hang")).toBe("Haus-am-Hang-openplan3d.json");
    // Long runs of slashes or dashes are trimmed quickly, without a regular expression.
    const long = "/".repeat(100_000);
    expect(trimChar(`${long}a${long}`, "/")).toBe("a");
    expect(trimChar(`${long}a${long}`, "/", false)).toBe(`${long}a`);
  });
});

describe("back from openPlan3D", () => {
  it("brings the same plan back: walls, doors with their swing, rooms with names", () => {
    const house = small();
    const result = applyOpenPlan(house, JSON.parse(JSON.stringify(houseToOpenPlan(house))), {
      newName,
    });
    expect(result.walls).toBe(7);
    expect(result.openings).toBe(2);
    const rooms = result.house.apartment.rooms;
    expect(rooms.map((r) => r.use).sort()).toEqual(["bathroom", "kitchen"]);
    expect(rooms.find((r) => r.use === "kitchen")?.name).toEqual({ en: "Kitchen", de: "Küche" });
    // The kitchen keeps its id, so its devices stay with it.
    const before = house.apartment.rooms.find((r) => r.use === "kitchen")?.id;
    expect(rooms.find((r) => r.use === "kitchen")?.id).toBe(before);
    const door = result.house.apartment.openings?.find((o) => o.kind === "door");
    const original = house.apartment.openings?.find((o) => o.kind === "door");
    expect(door?.hinge ?? "start").toBe(original?.hinge ?? "start");
    expect(door?.swing ?? "left").toBe(original?.swing ?? "left");
    const window = result.house.apartment.openings?.find((o) => o.kind === "window");
    expect(window?.sillHeight).toBe(0.9);
    expect(() => parseHouse(JSON.parse(JSON.stringify(result.house)))).not.toThrow();
  });

  it("keeps a plan of ours where it is, though a wall reaches left of 0", () => {
    const plan = houseToOpenPlan(small());
    // Every wall 10 cm further left, as when one is drawn just outside the outline of the house.
    const left = (list: typeof plan.walls) =>
      list?.map((s) => ({ ...s, transform: s.transform.map((v, i) => (i === 12 ? v - 0.1 : v)) }));
    const moved = {
      ...plan,
      walls: left(plan.walls),
      doors: left(plan.doors),
      windows: left(plan.windows),
    };
    const lowest = (h: House) =>
      Math.min(...(h.apartment.walls ?? []).map((w) => Math.min(w.start.x, w.end.x)));
    const kept = applyOpenPlan(small(), moved, { newName, keepPlace: true }).house;
    expect(lowest(kept)).toBeCloseTo(-0.1, 3);
    // A scan from elsewhere still moves next to 0,0.
    expect(lowest(applyOpenPlan(small(), moved, { newName }).house)).toBeCloseTo(0.5, 3);
  });

  it("takes rooms drawn there with their names, and furniture in them", () => {
    const house = small();
    const plan = houseToOpenPlan(house);
    const edited = {
      ...plan,
      sections: plan.sections?.map((s) =>
        s.label === "bathroom" ? { ...s, displayName: "Duschbad" } : s,
      ),
      objects: [
        {
          identifier: "SOFA",
          category: { sofa: {} },
          dimensions: [2, 0.8, 0.9],
          transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0.4, 1.5, 1],
          story: 0,
        },
      ],
    };
    const result = applyOpenPlan(house, edited, { newName, language: "de" });
    expect(result.house.apartment.rooms.find((r) => r.use === "bathroom")?.name).toBe("Duschbad");
    expect(result.furniture).toBe(1);
    expect(result.house.apartment.furniture?.[0]).toMatchObject({ category: "sofa", height: 0.8 });
  });

  describe("furniture when a floor comes back without it (#295)", () => {
    const square = (x: number, y: number) => [
      { x, y },
      { x: x + 0.5, y },
      { x: x + 0.5, y: y + 0.5 },
      { x, y: y + 0.5 },
    ];
    const furnished = (): House => {
      const house = small();
      const roomOf = (use: string) => house.apartment.rooms.find((r) => r.use === use)?.id ?? "";
      return {
        ...house,
        apartment: {
          ...house.apartment,
          furniture: [
            {
              id: "table",
              roomId: roomOf("kitchen"),
              category: "table",
              footprint: square(1, 1),
              height: 0.75,
            },
            {
              id: "shelf",
              roomId: roomOf("bathroom"),
              category: "storage",
              footprint: square(5, 1),
              height: 1.8,
            },
            {
              id: "lost",
              roomId: roomOf("kitchen"),
              category: "chair",
              footprint: square(30, 30),
              height: 0.9,
            },
          ],
        },
      };
    };

    it("keeps each piece in its room with keepFurniture, and names what no longer fits", () => {
      const house = furnished();
      const plan = { ...houseToOpenPlan(house), objects: [] };
      const result = applyOpenPlan(house, plan, { newName, keepPlace: true, keepFurniture: true });
      const rooms = new Map(result.house.apartment.rooms.map((r) => [r.id, r.use]));
      const kept = result.house.apartment.furniture ?? [];
      expect(kept.map((f) => [f.id, rooms.get(f.roomId)])).toEqual([
        ["table", "kitchen"],
        ["shelf", "bathroom"],
      ]);
      expect(result.unplaced.map((f) => f.id)).toEqual(["lost"]);
      expect(result.furniture).toBe(0);
    });

    it("keeps it too when the plan has no objects at all, as laserlog's files", () => {
      const house = furnished();
      const plan: Record<string, unknown> = { ...houseToOpenPlan(house) };
      delete plan.objects;
      const result = applyOpenPlan(house, plan, { newName, keepPlace: true });
      expect((result.house.apartment.furniture ?? []).map((f) => f.id)).toEqual(["table", "shelf"]);
    });

    it("still takes openPlan3D's furniture as it is, also when it has none left", () => {
      const house = furnished();
      const plan = { ...houseToOpenPlan(house), objects: [] };
      const result = applyOpenPlan(house, plan, { newName, keepPlace: true });
      expect(result.house.apartment.furniture ?? []).toEqual([]);
      expect(result.unplaced).toEqual([]);
    });
  });

  it("takes the room type set in openPlan3D, and the type a name says", () => {
    const house = small();
    const plan = houseToOpenPlan(house);
    const kitchenLabel = (label: string, displayName?: string) => ({
      ...plan,
      sections: (plan.sections ?? []).map((s) =>
        s.label === "kitchen" ? { ...s, label, ...(displayName ? { displayName } : {}) } : s,
      ),
    });
    const useOf = (edited: typeof plan) =>
      applyOpenPlan(house, edited, { newName, language: "de" }).house.apartment.rooms.find(
        (r) => r.use !== "bathroom",
      )?.use;
    expect(useOf(kitchenLabel("laundryRoom"))).toBe("laundry");
    expect(useOf(kitchenLabel("pantry"))).toBe("storage");
    expect(useOf(kitchenLabel("closet"))).toBe("storage");
    expect(useOf(kitchenLabel("entryway"))).toBe("hallway");
    // A room type openPlan3D leaves open: the name decides. A "Waschküche" is no kitchen.
    expect(useOf(kitchenLabel("room", "Waschküche"))).toBe("laundry");
    expect(useOf(kitchenLabel("room", "Abstellkammer"))).toBe("storage");
    // And on the way there, the use goes as its room type.
    const laundry = {
      ...house,
      apartment: {
        ...house.apartment,
        rooms: house.apartment.rooms.map((r) =>
          r.use === "kitchen" ? { ...r, use: "laundry" as const } : r,
        ),
      },
    };
    expect(
      houseToOpenPlan(laundry)
        .sections?.map((s) => s.label)
        .sort(),
    ).toEqual(["bathroom", "laundryRoom"]);
  });

  it("refuses what is not a plan, or a newer format", () => {
    expect(() => applyOpenPlan(small(), { hello: 1 }, { newName })).toThrow(OpenPlanError);
    expect(() =>
      applyOpenPlan(small(), { walls: [], openplanHandoffVersion: 2 }, { newName }),
    ).toThrow(/newer/);
  });

  it("reads a demo house there and back without breaking it", () => {
    const house = createDemoHouse();
    const result = applyOpenPlan(house, JSON.parse(JSON.stringify(houseToOpenPlan(house))), {
      newName,
    });
    expect(() => parseHouse(JSON.parse(JSON.stringify(result.house)))).not.toThrow();
    // The demo house has rooms but no walls: walls are drawn along the rooms, so its
    // openings go along and their sensors stay on them.
    const kitchen = result.house.household.devices.find((d) => d.id === "kitchen-window");
    expect(kitchen).toMatchObject({ position: { x: 8, y: 0 } });
    expect(result.house.apartment.openings?.map((o) => o.id)).toContain(kitchen?.attachedTo);
  });

  it("draws walls along the rooms of a house that has none", () => {
    const house = createDemoHouse();
    expect(house.apartment.walls ?? []).toHaveLength(0);
    const walled = withRoomWalls(house);
    const walls = walled.apartment.walls ?? [];
    expect(walls.length).toBeGreaterThan(4);
    // A side two rooms share becomes one wall that belongs to both.
    expect(walls.some((w) => w.roomIds.length > 1)).toBe(true);
    // Openings that lie on a drawn wall now sit in it.
    const opening = walled.apartment.openings?.find((o) => o.id === "kitchen-window-opening");
    expect(walls.map((w) => w.id)).toContain(opening?.wallId);
    // A house that already has walls is left alone.
    expect(withRoomWalls(walled)).toEqual(walled);
    // And the openPlan3D project now has walls.
    expect(houseToOpenPlan(house).walls?.length).toBeGreaterThan(4);
  });

  it("keeps window and door sensors on their openings, which come back with new ids (#210)", () => {
    const plain = small();
    const window = plain.apartment.openings?.find((o) => o.kind === "window");
    const kitchen = plain.apartment.rooms.find((r) => r.use === "kitchen");
    const house: House = {
      ...plain,
      household: {
        devices: [
          {
            id: "kitchen-window",
            roomId: kitchen?.id ?? "",
            kind: "window",
            name: "Window",
            attachedTo: window?.id ?? "",
          },
        ],
      },
    };
    const result = applyOpenPlan(house, JSON.parse(JSON.stringify(houseToOpenPlan(house))), {
      newName,
    });
    const sensor = result.house.household.devices[0];
    const back = result.house.apartment.openings?.find((o) => o.id === sensor?.attachedTo);
    expect(back?.kind).toBe("window");
    expect(back?.id).not.toBe(window?.id);
    expect(() => parseHouse(JSON.parse(JSON.stringify(result.house)))).not.toThrow();
  });
});

describe("a plan that brings only some floors", () => {
  /** The small flat on the ground floor, read back once so its parts carry the editor's ids, and an empty upper floor. */
  function twoFloors(): House {
    const once = applyOpenPlan(small(), JSON.parse(JSON.stringify(houseToOpenPlan(small()))), {
      newName,
    }).house;
    return {
      ...once,
      building: {
        ...once.building,
        floors: [...once.building.floors, { id: "og", level: 1, name: { en: "Upper floor" } }],
      },
    };
  }
  const upstairs = () => {
    const plan = JSON.parse(JSON.stringify(houseToOpenPlan(small()))) as Record<string, unknown>;
    for (const key of ["walls", "doors", "windows", "openings", "objects"]) {
      plan[key] = ((plan[key] ?? []) as Record<string, unknown>[]).map((s) => ({ ...s, story: 1 }));
    }
    return plan;
  };
  /** Every door and window hangs on a wall of its own story, and no two walls share an identifier. */
  function expectSound(house: House) {
    const plan = houseToOpenPlan(house);
    const walls = plan.walls ?? [];
    expect(new Set(walls.map((w) => w.identifier)).size).toBe(walls.length);
    for (const o of [...(plan.doors ?? []), ...(plan.windows ?? [])]) {
      expect(walls.find((w) => w.identifier === o.parentIdentifier)?.story).toBe(o.story);
    }
  }

  it("gives new walls and openings ids no kept floor uses", () => {
    const result = applyOpenPlan(twoFloors(), upstairs(), { newName });
    const walls = result.house.apartment.walls ?? [];
    const openings = result.house.apartment.openings ?? [];
    expect(new Set(walls.map((w) => w.id)).size).toBe(walls.length);
    expect(new Set(openings.map((o) => o.id)).size).toBe(openings.length);
    expect(openings.filter((o) => o.floorId === "og")).toHaveLength(2);
    expectSound(result.house);
  });

  it("still hands over a home saved with the same wall ids on two floors, each window on its own floor", () => {
    const house = twoFloors();
    const copy = <T extends { floorId: string }>(list: readonly T[] | undefined) =>
      (list ?? []).map((x) => ({ ...x, floorId: "og" }));
    const broken: House = {
      ...house,
      apartment: {
        ...house.apartment,
        walls: [...(house.apartment.walls ?? []), ...copy(house.apartment.walls)],
        openings: [...(house.apartment.openings ?? []), ...copy(house.apartment.openings)],
      },
    };
    expectSound(broken);
    const plan = houseToOpenPlan(broken);
    expect(plan.windows?.filter((w) => w.story === 1)).toHaveLength(1);
  });
});

describe("the plot in openPlan3D (#77, #187)", () => {
  /** The small house with a garage beside it and the parcel around both. */
  function withPlot(): House {
    const house = small();
    return {
      ...house,
      building: {
        ...house.building,
        site: {
          outline: [
            { x: 0, y: 0 },
            { x: 6.5, y: 0 },
            { x: 6.5, y: 3 },
            { x: 0, y: 3 },
          ],
          sources: [],
          plot: [
            {
              id: "garage",
              name: "Garage",
              outline: [
                { x: 8, y: -1 },
                { x: 11, y: -1 },
                { x: 11, y: 5 },
                { x: 8, y: 5 },
              ],
            },
          ],
          parcels: [
            [
              { x: -3, y: -4 },
              { x: 14, y: -4 },
              { x: 14, y: 10 },
              { x: -3, y: 10 },
              { x: -3, y: -4 },
            ],
          ],
        },
      },
    };
  }

  it("hands the buildings on the plot over as walls with a room, only when asked", () => {
    const house = withPlot();
    expect(houseToOpenPlan(house).walls?.some((w) => w.identifier.startsWith(PLOT_PREFIX))).toBe(
      false,
    );
    const plan = houseToOpenPlan(house, { plot: true });
    const garage = plan.walls?.filter((w) => w.identifier.startsWith(PLOT_PREFIX)) ?? [];
    expect(garage).toHaveLength(4);
    expect(garage[0]?.dimensions).toEqual([3, 2.5, 0.24]);
    expect(plan.sections?.find((s) => s.displayName === "Garage")?.center).toEqual([9.5, 0, 2]);
  });

  it("keeps the house as it is when the garage comes back, even left of and above it", () => {
    const house = withPlot();
    const back = applyOpenPlan(house, houseToOpenPlan(house, { plot: true }), { newName });
    const plain = applyOpenPlan(house, houseToOpenPlan(house), { newName });
    expect(back.house.apartment.walls).toEqual(plain.house.apartment.walls);
    expect(back.house.apartment.rooms.map((r) => r.name)).toEqual(
      plain.house.apartment.rooms.map((r) => r.name),
    );
    expect(back.house.building.site?.plot).toEqual(house.building.site?.plot);
  });

  it("gives the parcels as rings on the plan", () => {
    expect(parcelRings(withPlot())).toEqual([
      [
        [-3, -4],
        [14, -4],
        [14, 10],
        [-3, 10],
      ],
    ]);
    expect(parcelRings(small())).toEqual([]);
  });

  /** openPlan3D's own project after it read the plan: one floor, with the garage's walls on it. */
  function editorProject(house: House) {
    const plan = houseToOpenPlan(house, { plot: true });
    return {
      id: "p",
      name: "Small",
      activeFloorId: "f0",
      floors: [
        {
          id: "f0",
          name: "Ground floor",
          level: 0,
          walls: (plan.walls ?? []).map((w, i) => ({
            id: w.identifier,
            start: { x: i * 100, y: 0 },
            end: { x: i * 100 + 100, y: 0 },
            thickness: 20,
            height: 250,
            color: "#444444",
          })),
          rooms: [],
          doors: [],
          windows: [],
          furniture: [],
          stairs: [],
          columns: [],
          guides: [],
          measurements: [],
          annotations: [],
          textAnnotations: [],
          groups: [],
        },
      ],
    };
  }

  interface Project {
    buildings?: { id: string; name: string; locked?: boolean }[];
    floors: { id: string; buildingId?: string; walls: { id: string; start: unknown }[] }[];
    activeBuildingId?: string;
    site?: { id: string; boundary: unknown[]; terrain?: unknown; location?: unknown };
  }

  it("hands the garage over as a building of its own beside the house (fork #203)", () => {
    const house = withPlot();
    const plan = houseToOpenPlan(house, { plot: true });
    const project = plotInProject(editorProject(house), house, plan, {
      boundary: parcelRings(house)[0],
    }) as Project;
    expect(project.buildings?.map((b) => [b.name, b.locked ?? false])).toEqual([
      ["Test", false],
      ["Garage", true],
    ]);
    const [own, garage] = project.floors;
    expect(own?.buildingId).toBe(project.buildings?.[0]?.id);
    expect(own?.walls.some((w) => w.id.startsWith(PLOT_PREFIX))).toBe(false);
    expect(garage?.buildingId).toBe(`${PLOT_PREFIX}garage`);
    expect(garage?.walls.map((w) => w.start)).toEqual([
      { x: 800, y: -100 },
      { x: 1100, y: -100 },
      { x: 1100, y: 500 },
      { x: 800, y: 500 },
    ]);
    expect(project.activeBuildingId).toBe(project.buildings?.[0]?.id);
    expect(project.site?.boundary[1]).toEqual({ x: 1400, y: -400 });
  });

  it("joins the parcels a house stands on into one plot boundary", () => {
    // House parcel in front, garden behind; the garden is wider, so the house parcel's
    // back corners lie on the garden's front side.
    const house: [number, number][] = [
      [2, 0],
      [12, 0],
      [12, 20],
      [2, 20],
    ];
    const garden: [number, number][] = [
      [0, 20],
      [14, 20],
      [14, 40],
      [0, 40],
    ];
    const outline = parcelOutline([house, garden]) ?? [];
    expect(outline).toHaveLength(8);
    expect(outline).toEqual(
      expect.arrayContaining([
        [2, 0],
        [12, 0],
        [14, 40],
        [0, 40],
      ]),
    );
    // The shared side is gone: no corner in the middle of the plot.
    expect(outline.some(([x, y]) => y === 20 && x > 2 && x < 12)).toBe(false);
    // The same, drawn the other way round and with a corner 2 cm off.
    expect(
      parcelOutline([[...garden].reverse(), house.map(([x, y]) => [x + 0.02, y])]),
    ).toHaveLength(8);
    // Apart: the hull around both.
    expect(
      parcelOutline([
        house,
        [
          [30, 0],
          [40, 0],
          [40, 10],
        ],
      ]),
    ).toHaveLength(5);
    expect(parcelOutline([house])).toEqual(house);
    expect(parcelOutline([])).toBeUndefined();
  });

  it("puts the parcels over openPlan3D's own rectangle, but keeps a boundary someone drew", () => {
    const house = withPlot();
    const plan = houseToOpenPlan(house, { plot: true });
    const parcel = parcelRings(house)[0];
    const around = [
      { x: -500, y: -500 },
      { x: 2000, y: -500 },
      { x: 2000, y: 1500 },
      { x: -500, y: 1500 },
    ];
    expect(isPlainRectangle(around)).toBe(true);
    const drawn = [...around.slice(0, 3), { x: 0, y: 1500 }, { x: -500, y: 1000 }];
    expect(isPlainRectangle(drawn)).toBe(false);
    const withSite = (boundary: unknown[]) => ({
      ...editorProject(house),
      site: { id: "s", boundary },
    });
    const replaced = plotInProject(withSite(around), house, plan, { boundary: parcel }) as Project;
    expect(replaced.site?.boundary[1]).toEqual({ x: 1400, y: -400 });
    const kept = plotInProject(withSite(drawn), house, plan, { boundary: parcel }) as Project;
    expect(kept.site?.boundary).toEqual(drawn);
  });

  it("gives the same project again, keeps what the editor added and reads back only the house", () => {
    const house = withPlot();
    const plan = houseToOpenPlan(house, { plot: true });
    const once = plotInProject(editorProject(house), house, plan) as Project;
    expect(plotInProject(once, house, plan)).toEqual(once);
    const shed = { id: "shed", name: "Shed" };
    const drawn = {
      ...once,
      buildings: [...(once.buildings ?? []), shed],
      floors: [...once.floors, { ...once.floors[0], id: "s0", buildingId: "shed" }],
      site: { id: "s", boundary: [], terrain: { points: [] } },
    };
    const again = plotInProject(drawn, house, plan, {
      boundary: [
        [0, 0],
        [1, 0],
        [1, 1],
      ],
    }) as Project;
    expect(again.buildings?.map((b) => b.id)).toContain("shed");
    expect(again.site).toEqual({
      id: "s",
      boundary: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ],
      terrain: { points: [] },
    });
    const houseWalls = (plan.walls ?? []).filter((w) => !w.identifier.startsWith(PLOT_PREFIX));
    expect(readOpenPlan(again).walls).toHaveLength(houseWalls.length);
  });

  it("keeps a boundary drawn in the editor and a building unlocked there (fork #204)", () => {
    const house = withPlot();
    const plan = houseToOpenPlan(house, { plot: true });
    const parcel = parcelRings(house)[0];
    const once = plotInProject(editorProject(house), house, plan, { boundary: parcel }) as Project;
    const drawnBoundary = [
      { x: 0, y: 0 },
      { x: 900, y: 0 },
      { x: 900, y: 900 },
    ];
    const moved = {
      ...once,
      site: { ...once.site, boundary: drawnBoundary },
      buildings: once.buildings?.map((b) => (b.locked ? { ...b, locked: false } : b)),
      floors: once.floors.map((f) =>
        f.buildingId === `${PLOT_PREFIX}garage`
          ? { ...f, walls: f.walls.map((w) => ({ ...w, start: { x: 0, y: 0 } })) }
          : f,
      ),
    };
    const again = plotInProject(moved, house, plan, { boundary: parcel }) as Project;
    expect(again.site?.boundary).toEqual(drawnBoundary);
    expect(again.buildings?.find((b) => b.id === `${PLOT_PREFIX}garage`)?.locked).toBe(false);
    expect(
      again.floors.find((f) => f.buildingId === `${PLOT_PREFIX}garage`)?.walls[0]?.start,
    ).toEqual({ x: 0, y: 0 });
    expect(plotInProject(again, house, plan, { boundary: parcel })).toEqual(again);
  });

  it("tells the editor where the plot lies, to about a kilometre, for the sun (fork #205)", () => {
    const plain = withPlot();
    const house: House = {
      ...plain,
      building: {
        ...plain.building,
        site: { ...plain.building.site!, location: { lat: 51.05123, lon: 13.73789 } },
      },
    };
    const plan = houseToOpenPlan(house, { plot: true });
    const parcel = parcelRings(house)[0];
    const project = plotInProject(editorProject(house), house, plan, {
      boundary: parcel,
    }) as Project;
    expect(project.site?.location).toEqual({ lat: 51.05, lon: 13.74 });
    // Without a known place, nothing is made up.
    const none = plotInProject(editorProject(plain), plain, plan, { boundary: parcel }) as Project;
    expect(none.site?.location).toBeUndefined();
  });

  it("lays the aerial photo under the plot's own level and keeps the person's changes (#552)", () => {
    const house = withPlot();
    const plan = houseToOpenPlan(house, { plot: true });
    const aerial = {
      href: "data:image/jpeg;base64,/9j/",
      centre: [5, 3] as const,
      metresPerPixel: 0.2,
      rotation: 12,
      siteName: "Plot",
    };
    interface Background {
      dataUrl: string;
      position: unknown;
      scale: number;
      rotation: number;
    }
    const photoOf = (p: Project) =>
      (
        p.floors.find((f) => f.buildingId === p.site?.id) as
          { backgroundImage?: Background } | undefined
      )?.backgroundImage;
    const once = plotInProject(editorProject(house), house, plan, { aerial }) as Project;
    expect(photoOf(once)).toMatchObject({
      dataUrl: aerial.href,
      position: { x: 500, y: 300 },
      scale: 20,
      rotation: 12,
      locked: true,
    });
    // The plot's level reads nothing back into the house.
    expect(readOpenPlan(once).walls).toHaveLength(
      (plan.walls ?? []).filter((w) => !w.identifier.startsWith(PLOT_PREFIX)).length,
    );
    expect(plotInProject(once, house, plan, { aerial })).toEqual(once);
    // A picture the person put there or changed stays; a removed photo stays removed.
    const level = once.floors.find((f) => f.buildingId === once.site?.id) as Record<
      string,
      unknown
    >;
    const own = { dataUrl: "data:image/png;base64,AA==", position: { x: 0, y: 0 }, scale: 1 };
    const changed = {
      ...once,
      floors: once.floors.map((f) => (f === level ? { ...f, backgroundImage: own } : f)),
    };
    expect(photoOf(plotInProject(changed, house, plan, { aerial }) as Project)).toEqual(own);
    const removed = {
      ...once,
      floors: once.floors.map((f) => (f === level ? { ...f, backgroundImage: undefined } : f)),
    };
    expect(photoOf(plotInProject(removed, house, plan, { aerial }) as Project)).toBeUndefined();
  });

  it("leaves the plot's own floor alone and reads none of it back (fork #204)", () => {
    const house = withPlot();
    const plan = houseToOpenPlan(house, { plot: true });
    const once = plotInProject(editorProject(house), house, plan) as Project;
    const fence = { id: "fence", start: { x: 0, y: 0 }, end: { x: 500, y: 0 } };
    const drawn = {
      ...once,
      site: { id: "plot", boundary: [] },
      floors: [...once.floors, { ...once.floors[0], id: "g", buildingId: "plot", walls: [fence] }],
    };
    const again = plotInProject(drawn, house, plan) as Project;
    expect(again.floors.find((f) => f.id === "g")).toEqual(drawn.floors.at(-1));
    expect(plotInProject(again, house, plan)).toEqual(again);
    const houseWalls = (plan.walls ?? []).filter((w) => !w.identifier.startsWith(PLOT_PREFIX));
    expect(readOpenPlan(again).walls).toHaveLength(houseWalls.length);
    const alone = plotInProject(drawn, small(), houseToOpenPlan(small())) as Project;
    expect(alone.floors.find((f) => f.id === "g")?.buildingId).toBe("plot");
  });

  it("puts the roof on the house's top floor and reads the person's changes back (fork #230)", () => {
    const plain = withPlot();
    const house: House = {
      ...plain,
      building: {
        ...plain.building,
        site: { ...plain.building.site!, roof: "Satteldach", roofProvenance: { origin: "map" } },
      },
    };
    const roof = editorRoof(house);
    expect(roof).toEqual({
      shape: "gable",
      pitch: 40,
      overhang: 40,
      provenance: { origin: "map" },
    });
    expect(editorRoof(small())).toBeUndefined();
    const plan = houseToOpenPlan(house, { plot: true });
    const project = plotInProject(editorProject(house), house, plan, { roof }) as {
      floors: { buildingId?: string; roof?: unknown }[];
    };
    const roofed = project.floors.filter((f) => f.roof);
    expect(roofed).toHaveLength(1);
    expect(roofed[0]?.buildingId?.startsWith(PLOT_PREFIX)).toBe(false);
    // Opened again: the roof the person changed stays as it is.
    const changed = {
      ...project,
      floors: project.floors.map((f) => (f.roof ? { ...f, roof: { ...roof, pitch: 45 } } : f)),
    };
    const again = plotInProject(changed, house, plan, { roof }) as typeof project;
    expect(again.floors.find((f) => f.roof)?.roof).toMatchObject({ pitch: 45 });

    // Unchanged: the house stays as it was.
    expect(roofFromProject(house, project, roof)).toEqual(house);
    // A new pitch and shape: from a plan, in DomusVox's words.
    const back = roofFromProject(
      house,
      {
        ...changed,
        floors: changed.floors.map((f) =>
          f.roof ? { ...f, roof: { ...roof, shape: "halfHip", pitch: 45 } } : f,
        ),
      },
      roof,
    ).building.site;
    expect(back?.roof).toBe("half-hipped");
    expect(back?.roofPitch).toBe(45);
    expect(back?.roofOverhang).toBeUndefined();
    expect(back?.roofProvenance).toEqual({ origin: "plan" });
  });

  it("leaves a house without further buildings as one building", () => {
    const house = small();
    const project = plotInProject(editorProject(house), house, houseToOpenPlan(house)) as Project;
    expect(project.buildings).toBeUndefined();
    expect(project.floors[0]?.buildingId).toBeUndefined();
  });
});

describe("the floor openPlan3D opens on (#298)", () => {
  it("is the lowest of the home's floors with walls", () => {
    const house = createDemoHouse();
    const lowest = Math.min(...house.building.floors.map((f) => f.level));
    expect(openingStory(house)).toBe(lowest);
    expect(houseToOpenPlan(house).story).toBe(lowest);
    // A flat on the upper floor only: openPlan3D opens there.
    const upper = [...house.building.floors].sort((a, b) => b.level - a.level)[0];
    if (!upper) return;
    const flat: House = { ...house, apartment: { ...house.apartment, floorIds: [upper.id] } };
    expect(openingStory(flat)).toBe(upper.level);
  });
});

describe("a chimney drawn in openPlan3D", () => {
  /** A 4 m × 3 m room (cm) with a 50 cm chimney walled in at its north-east corner. */
  function project(opening: boolean) {
    const wall = (id: string, x1: number, y1: number, x2: number, y2: number) => ({
      id,
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness: 12,
      height: 250,
    });
    const walls = [
      wall("n1", 0, 0, 350, 0),
      wall("n2", 350, 0, 400, 0),
      wall("e1", 400, 0, 400, 50),
      wall("e2", 400, 50, 400, 300),
      wall("s", 400, 300, 0, 300),
      wall("w", 0, 300, 0, 0),
      wall("c1", 350, 0, 350, 50),
      wall("c2", 350, 50, 400, 50),
    ];
    return {
      id: "p",
      name: "Chimney",
      activeFloorId: "f0",
      floors: [
        {
          id: "f0",
          name: "Ground floor",
          level: 0,
          walls,
          rooms: [
            { id: "r1", name: "Living", walls: ["n1", "c1", "c2", "e2", "s", "w"], area: 11.75 },
            {
              id: "r2",
              name: "Chimney",
              walls: ["n2", "e1", "c2", "c1"],
              area: 0.25,
              ...(opening ? { floorOpening: true } : {}),
            },
          ],
          doors: [],
          windows: [],
          furniture: [],
          stairs: [],
          columns: [],
          guides: [],
          measurements: [],
          annotations: [],
          textAnnotations: [],
          groups: [],
        },
      ],
    };
  }

  it("is no room and does not hand its name to the room beside it", () => {
    for (const opening of [true, false]) {
      const { house } = applyOpenPlan(small(), project(opening), { newName, language: "en" });
      const names = house.apartment.rooms.map((r) =>
        typeof r.name === "string" ? r.name : r.name.en,
      );
      expect(names).toEqual(["Living"]);
    }
  });
});
