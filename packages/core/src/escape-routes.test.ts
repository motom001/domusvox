import { describe, expect, it } from "vitest";
import type { Furniture, House, Opening, Room } from "./model.ts";
import { escapeRoutes } from "./escape-routes.ts";
import { planHints } from "./plan-rules.ts";

const room = (
  id: string,
  floorId: string,
  x: number,
  y: number,
  width: number,
  depth: number,
  use: NonNullable<Room["use"]>,
): Room => ({ id, floorId, name: id, use, area: { x, y, width, depth } });
const opening = (
  id: string,
  floorId: string,
  kind: Opening["kind"],
  roomIds: string[],
  [sx, sy, ex, ey]: [number, number, number, number],
  extra: Partial<Opening> = {},
): Opening => ({
  id,
  floorId,
  kind,
  roomIds,
  start: { x: sx, y: sy },
  end: { x: ex, y: ey },
  ...extra,
});
const cupboard = (id: string, roomId: string, x: number, w: number, d: number): Furniture => ({
  id,
  roomId,
  category: "wardrobe",
  footprint: [
    { x, y: 0 },
    { x: x + w, y: 0 },
    { x: x + w, y: d },
    { x, y: d },
  ],
  height: 2,
});

/** Hallway and living room downstairs; landing, bedroom and children's room upstairs. */
function twoFloors(
  extra: { openings?: Opening[]; furniture?: Furniture[]; kidWindow?: number } = {},
): House {
  return {
    schema: "domusvox.house/0.1",
    building: {
      name: "Test",
      floors: [
        { id: "g", name: "Ground", level: 0 },
        { id: "u", name: "Upper", level: 1 },
      ],
    },
    apartment: {
      rooms: [
        room("hall", "g", 0, 0, 4, 1.5, "hallway"),
        room("living", "g", 0, 1.5, 4, 3, "living"),
        room("landing", "u", 0, 0, 4, 1.5, "hallway"),
        room("bed", "u", 0, 1.5, 4, 3, "bedroom"),
        room("kid", "u", 4, 0, 3, 4.5, "children"),
      ],
      openings: [
        opening("front", "g", "door", ["hall"], [0, 0.3, 0, 1.2]),
        opening("hall-living", "g", "door", ["hall", "living"], [1, 1.5, 1.9, 1.5]),
        opening("landing-bed", "u", "door", ["landing", "bed"], [1, 1.5, 1.9, 1.5]),
        opening("landing-kid", "u", "door", ["landing", "kid"], [4, 0.3, 4, 1.2]),
        opening("bed-window", "u", "window", ["bed"], [1, 4.5, 2.2, 4.5]),
        opening("kid-window", "u", "window", ["kid"], [5, 4.5, 5 + (extra.kidWindow ?? 0.6), 4.5]),
        ...(extra.openings ?? []),
      ],
      furniture: extra.furniture ?? [],
    },
    household: { devices: [] },
  } as unknown as House;
}

describe("escape routes (#759)", () => {
  it("leads from each bedroom to the stairs and on from there to the front door", () => {
    const routes = escapeRoutes(twoFloors());
    expect(routes.map((r) => [r.id, r.floorId, r.to])).toEqual([
      ["bed", "u", "stairs"],
      ["kid", "u", "stairs"],
      ["stairs-g", "g", "outside"],
    ]);
    expect(routes[0]?.points).toEqual([
      { x: 2, y: 3 },
      { x: 1.45, y: 1.5 },
      { x: 2, y: 0.75 },
    ]);
    // Out through the front door and a little beyond, away from the hallway.
    expect(routes[2]?.points).toEqual([
      { x: 2, y: 0.75 },
      { x: 0, y: 0.75 },
      { x: -0.6, y: 0.75 },
    ]);
    expect(routes[2]?.length).toBe(2.6);
  });

  it("marks where cupboards narrow the way", () => {
    const routes = escapeRoutes(twoFloors({ furniture: [cupboard("c1", "landing", 2, 1, 0.9)] }));
    const narrow = routes.find((r) => r.id === "bed")?.narrow;
    expect(narrow).toMatchObject({ roomId: "landing", width: 0.6 });
    expect(narrow?.across[0].y).toBeCloseTo(0.9);
    expect(narrow?.across[1].y).toBeCloseTo(1.5);
  });

  it("leads from every lounge room at a workplace", () => {
    const one = (house: House) => ({
      ...house,
      building: { ...house.building, floors: house.building.floors.filter((f) => f.id === "g") },
    });
    expect(escapeRoutes(one(twoFloors())).map((r) => r.id)).toEqual([]);
    const routes = escapeRoutes(one(twoFloors()), { workplace: true });
    expect(routes.map((r) => [r.id, r.to])).toEqual([["living", "outside"]]);
    expect(routes[0]?.points.at(-2)).toEqual({ x: 0, y: 0.75 });
  });

  it("finds no way where there is no door", () => {
    const house = twoFloors();
    const doorless = {
      ...house,
      apartment: {
        ...house.apartment,
        openings: (house.apartment.openings ?? []).filter((o) => o.id !== "landing-kid"),
      },
    };
    expect(escapeRoutes(doorless).map((r) => r.id)).toEqual(["bed", "stairs-g"]);
  });
});

describe("rescue window (#759)", () => {
  const missing = (house: House) =>
    planHints(house)
      .filter((h) => h.code === "rescue-window-missing")
      .map((h) => h.ids[0]);

  it("asks for a window the fire brigade can reach upstairs", () => {
    expect(missing(twoFloors())).toEqual(["kid"]);
    expect(missing(twoFloors({ kidWindow: 1 }))).toEqual([]);
  });

  it("counts a known sill or height against a window", () => {
    const house = twoFloors({ kidWindow: 1 });
    const high = {
      ...house,
      apartment: {
        ...house.apartment,
        openings: (house.apartment.openings ?? []).map((o) =>
          o.id === "kid-window"
            ? { ...o, sillHeight: 1.4 }
            : o.id === "bed-window"
              ? { ...o, height: 1 }
              : o,
        ),
      },
    };
    expect(missing(high)).toEqual(["bed", "kid"]);
  });
});

describe("workplace profile (#759)", () => {
  const narrowDoor = twoFloors({
    openings: [opening("hall-wc", "g", "door", ["hall", "living"], [2.5, 1.5, 3.25, 1.5])],
  });
  const doors = (profiles: Parameters<typeof planHints>[1]) =>
    planHints(narrowDoor, profiles)
      .filter((h) => h.code === "door-narrow")
      .map((h) => [h.ids[0], h.profile, h.limit]);

  it("asks for 80 cm doors, and 90 cm with barrier-free on as well", () => {
    expect(doors({})).toEqual([]);
    expect(doors({ profiles: ["workplace"] })).toEqual([["hall-wc", "workplace", 0.8]]);
    expect(doors({ profiles: ["workplace", "barrier-free"] })).toEqual([
      ["hall-wc", "barrier-free", 0.9],
    ]);
  });

  it("asks for 90 cm of free way in hallways", () => {
    const house = twoFloors({ furniture: [cupboard("c1", "landing", 2, 1, 0.65)] });
    const passage = (profiles: Parameters<typeof planHints>[1]) =>
      planHints(house, profiles).filter((h) => h.code === "hallway-passage");
    expect(passage({})).toEqual([]);
    expect(passage({ profiles: ["workplace"] })).toMatchObject([
      { level: "profile", profile: "workplace", value: 0.85, limit: 0.9 },
    ]);
  });
});
