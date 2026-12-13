import { describe, expect, it } from "vitest";
import type { Furniture, House, Opening, Room } from "./model.ts";
import { escapeRoutes, unguardedLegs } from "./escape-routes.ts";
import { reachField, reachRing, reachSources } from "./reach.ts";
import { planHints } from "./plan-rules.ts";
import { houseToIfcx } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import { parseHouse } from "./validate.ts";
import { STAIR_SPEED, WALK_SPEED, walkingTime } from "./walking.ts";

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

/** The same house with a straight stair along the hallway, up to the landing. */
const withStair = (house: House): House => ({
  ...house,
  building: {
    ...house.building,
    stairs: [
      {
        id: "st",
        floorId: "g",
        toFloorId: "u",
        foot: { x: 1, y: 0.75 },
        head: { x: 3.6, y: 0.75 },
        run: 2.6,
        width: 1,
      },
    ],
  },
});

describe("walking across floors (#772)", () => {
  it("walks from the bedroom down the stair into the living room", () => {
    const house = withStair(twoFloors());
    const d = (a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    const level =
      d([2, 3], [1.45, 1.5]) +
      d([1.45, 1.5], [3.6, 0.75]) +
      d([1, 0.75], [1.45, 1.5]) +
      d([1.45, 1.5], [2, 3]);
    const time = walkingTime(
      house,
      { floorId: "u", point: { x: 2, y: 3 } },
      { floorId: "g", point: { x: 2, y: 3 } },
    );
    expect(time).toBeCloseTo(level / WALK_SPEED + 2.6 / STAIR_SPEED, 6);
  });

  it("walks straight across one room, and finds no way without a stair", () => {
    const house = twoFloors();
    expect(
      walkingTime(
        house,
        { floorId: "g", point: { x: 0.5, y: 2 } },
        { floorId: "g", point: { x: 3.5, y: 2 } },
      ),
    ).toBeCloseTo(3 / WALK_SPEED, 6);
    expect(
      walkingTime(
        house,
        { floorId: "u", point: { x: 2, y: 3 } },
        { floorId: "g", point: { x: 2, y: 3 } },
      ),
    ).toBeUndefined();
  });

  it("leads the escape routes down the stair and on through the front door", () => {
    const routes = escapeRoutes(withStair(twoFloors()));
    expect(routes.map((r) => [r.id, r.floorId, r.to])).toEqual([
      ["bed", "u", "stairs"],
      ["stairs-st", "g", "outside"],
      ["kid", "u", "stairs"],
    ]);
    expect(routes[0]?.points.at(-1)).toEqual({ x: 3.6, y: 0.75 });
    expect(routes[1]?.points).toEqual([
      { x: 1, y: 0.75 },
      { x: 0, y: 0.75 },
      { x: -0.6, y: 0.75 },
    ]);
  });

  it("counts a second stair down as the second way, so no rescue window is asked for", () => {
    const one = withStair(twoFloors());
    const stair = one.building.stairs?.[0];
    if (!stair) throw new Error("no stair");
    const two = {
      ...one,
      building: {
        ...one.building,
        stairs: [stair, { ...stair, id: "st2", foot: { x: 3, y: 2 }, head: { x: 6, y: 1 } }],
      },
    };
    const missing = (h: House) =>
      planHints(h).filter((x) => x.code === "rescue-window-missing").length;
    expect(missing(one)).toBe(1);
    expect(missing(two)).toBe(0);
  });

  it("reaches an upper room where the stair arrives, without a hallway", () => {
    const house = withStair(twoFloors());
    const noHall = {
      ...house,
      apartment: {
        ...house.apartment,
        // The landing is no hallway; a hallway elsewhere upstairs leads nowhere.
        rooms: [
          ...house.apartment.rooms.map((r) =>
            r.id === "landing" ? { ...r, use: "other" as const } : r,
          ),
          {
            id: "nook",
            floorId: "u",
            name: "Nook",
            use: "hallway" as const,
            area: { x: 8, y: 0, width: 1, depth: 1 },
          },
        ],
      },
    };
    const unreachable = (h: House) =>
      planHints(h)
        .filter((x) => x.code === "room-unreachable")
        .map((x) => x.ids[0]);
    expect(unreachable(noHall)).toEqual([]);
    const building = { ...noHall.building, stairs: [] };
    expect(unreachable({ ...noHall, building })).toEqual(["landing", "bed", "kid"]);
  });

  it("keeps stairs through a save and refuses broken ones", () => {
    const house = withStair(twoFloors());
    expect(parseHouse(house).building.stairs).toHaveLength(1);
    const back = ifcxToHouse([houseToIfcx(house, { id: "test" }).built]);
    expect(back.building.stairs).toEqual(house.building.stairs);
    const broken = {
      ...house,
      building: {
        ...house.building,
        stairs: [
          { id: "st", floorId: "g", toFloorId: "g", foot: { x: 0, y: 0 }, head: {}, run: 0 },
        ],
      },
    };
    expect(() => parseHouse(broken)).toThrow(/toFloorId|head|run/);
  });
});

describe("reach of help, walking (#769, #770, #771)", () => {
  const extinguisher = (roomId: string, x: number, y: number): Furniture => ({
    id: `ext-${roomId}`,
    roomId,
    category: "other",
    element: "safety:fire_extinguisher",
    footprint: [
      { x, y },
      { x: x + 0.2, y },
      { x: x + 0.2, y: y + 0.2 },
      { x, y: y + 0.2 },
    ],
    height: 0.6,
  });

  it("times the walk to the nearest extinguisher, over the stair, and sorts it into rings", () => {
    const house = withStair(twoFloors({ furniture: [extinguisher("hall", 1.9, 0.65)] }));
    const sources = reachSources(house, "extinguisher");
    expect(sources).toHaveLength(1);
    expect(sources[0]?.point.x).toBeCloseTo(2, 9);
    expect(sources[0]?.point.y).toBeCloseTo(0.75, 9);
    const at = reachField(house, sources);
    // In the same room: straight across.
    expect(at({ floorId: "g", point: { x: 3.2, y: 0.75 } })).toBeCloseTo(1, 6);
    // Upstairs in the bedroom: down the stair and along the hall.
    const bed = at({ floorId: "u", point: { x: 2, y: 3 } });
    expect(bed).toBeGreaterThan(2.6 / 0.6);
    expect(reachRing(bed)).toBe(0);
    expect(reachRing(55)).toBe(2);
    expect(reachRing(120)).toBeUndefined();
    // Without the stair there is no way up.
    expect(
      reachField(
        twoFloors({ furniture: [extinguisher("hall", 1.9, 0.65)] }),
        sources,
      )({
        floorId: "u",
        point: { x: 2, y: 3 },
      }),
    ).toBeUndefined();
  });

  it("finds the stretches of an escape route without a smoke alarm", () => {
    const alarm = (roomId: string): Furniture => ({
      id: `alarm-${roomId}`,
      roomId,
      category: "smokeAlarm",
      footprint: [
        { x: 0.1, y: 0.1 },
        { x: 0.2, y: 0.1 },
        { x: 0.2, y: 0.2 },
      ],
      height: 0.05,
    });
    const house = withStair(twoFloors({ furniture: [alarm("bed"), alarm("landing")] }));
    const routes = escapeRoutes(house);
    const upstairs = routes.find((r) => r.id === "bed");
    const down = routes.find((r) => r.id === "stairs-st");
    if (!upstairs || !down) throw new Error("no routes");
    expect(unguardedLegs(house, upstairs)).toEqual([]);
    // The hallway downstairs has none: the last stretch before the front door.
    expect(unguardedLegs(house, down).map((l) => l.roomId)).toEqual(["hall"]);
  });
});

describe("escape route through an L-shaped hall", () => {
  // The hall wraps round the bedroom: along its top and down its left side.
  const hallOutline = [
    { x: 0, y: 0 },
    { x: 5, y: 0 },
    { x: 5, y: 1.2 },
    { x: 1.2, y: 1.2 },
    { x: 1.2, y: 5 },
    { x: 0, y: 5 },
  ];
  const house: House = {
    schema: "domusvox.house/0.1",
    building: { name: "Test", floors: [{ id: "g", name: "Ground", level: 0 }] },
    apartment: {
      rooms: [
        { ...room("hall", "g", 0, 0, 5, 5, "hallway"), outline: hallOutline },
        room("bed", "g", 1.2, 1.2, 3.8, 3.8, "bedroom"),
      ],
      openings: [
        opening("bed-door", "g", "door", ["hall", "bed"], [3, 1.2, 3.9, 1.2]),
        opening("front", "g", "door", ["hall"], [0.2, 5, 1, 5]),
      ],
    },
    household: { devices: [] },
  };

  it("bends round the inner corner instead of cutting through the bedroom", () => {
    const [route] = escapeRoutes(house);
    expect(route?.points).toHaveLength(5);
    const bend = route?.points[2];
    expect(bend && bend.x < 1.2 && bend.y < 1.2).toBe(true);
    // Every leg after the bedroom door runs in the hall, not through the bedroom.
    const legs = unguardedLegs(house, route!, new Set(["bed"]));
    expect(legs.map((l) => l.roomId)).toEqual(["hall", "hall"]);
  });
});
