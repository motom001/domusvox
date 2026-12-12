import { describe, expect, it } from "vitest";
import type { House, Opening, Room } from "./model.ts";
import {
  acceptFinding,
  addSmokeAlarm,
  checkResult,
  planChecks,
  reopenFinding,
} from "./plan-check.ts";
import { parseHouse } from "./validate.ts";
import { planHints } from "./plan-rules.ts";

const room = (
  id: string,
  floorId: string,
  x: number,
  y: number,
  w: number,
  d: number,
  use?: Room["use"],
): Room => ({
  id,
  floorId,
  name: id,
  area: { x, y, width: w, depth: d },
  ...(use && { use }),
});
const door = (
  id: string,
  roomIds: string[],
  sx: number,
  sy: number,
  ex: number,
  ey: number,
): Opening => ({
  id,
  floorId: "eg",
  kind: "door",
  roomIds,
  start: { x: sx, y: sy },
  end: { x: ex, y: ey },
});
const house = (rooms: Room[], openings: Opening[] = []): House =>
  ({
    schema: "domusvox.house/0.1",
    building: {
      name: "Test",
      floors: [
        { id: "eg", name: "EG", level: 0 },
        { id: "og", name: "OG", level: 1 },
      ],
    },
    apartment: { rooms, openings },
    household: { devices: [] },
  }) as unknown as House;

// A hallway with the front door, and a room nobody can reach.
const hall = room("hall", "eg", 0, 0, 4, 1.5, "hallway");
const store = room("store", "eg", 0, 1.5, 4, 3);
const front = door("front", ["hall"], 0, 0.3, 0, 1.2);

describe("room without support", () => {
  it("finds a room upstairs with nothing below", () => {
    const hints = planHints(house([hall, room("balcony", "og", 10, 0, 3, 2)], [front]));
    expect(hints.filter((h) => h.code === "room-unsupported").map((h) => h.ids)).toEqual([
      ["balcony"],
    ]);
  });

  it("says nothing over rooms, for a built-out room or when nothing is drawn below", () => {
    // No stair is drawn here; the way out of the floor has its own test (#788).
    const support = (h: House) => planHints(h).filter((x) => x.code !== "floor-no-way-out");
    expect(support(house([hall, room("up", "og", 0, 0, 4, 1.5)], [front]))).toEqual([]);
    const oriel = { ...room("oriel", "og", 10, 0, 3, 2), overhang: true };
    expect(support(house([hall, oriel], [front]))).toEqual([]);
    expect(support(house([room("up", "og", 0, 0, 4, 1.5)]))).toEqual([]);
  });
});

describe("plan check", () => {
  it("lists errors first and filters by floor", () => {
    const h = house([hall, store, room("balcony", "og", 10, 0, 3, 2)], [front]);
    const all = planChecks(h);
    expect(all.map((c) => c.code)).toEqual([
      "room-unreachable",
      "room-unsupported",
      "floor-no-way-out",
    ]);
    expect(planChecks(h, { floorId: "og" }).map((c) => c.code)).toEqual([
      "room-unsupported",
      "floor-no-way-out",
    ]);
  });

  it("keeps an accepted finding quiet until its place changes", () => {
    const h = house([hall, store], [front]);
    const [check] = checkResult(h).open;
    expect(check?.code).toBe("room-unreachable");
    if (!check) return;
    const accepted = acceptFinding(h, check, "2026-12-12");
    expect(checkResult(accepted).open).toEqual([]);
    expect(checkResult(accepted).accepted.map((c) => c.key)).toEqual([check.key]);

    // The store room grows: the finding comes back.
    const moved = {
      ...accepted,
      apartment: { ...accepted.apartment, rooms: [hall, room("store", "eg", 0, 1.5, 4, 3.5)] },
    };
    expect(checkResult(moved).open.map((c) => c.key)).toEqual([check.key]);
    // A change elsewhere does not.
    const elsewhere = {
      ...accepted,
      apartment: { ...accepted.apartment, rooms: [hall, store, room("up", "og", 0, 0, 4, 1.5)] },
    };
    // (The new floor has no stair yet, which is its own finding.)
    expect(checkResult(elsewhere).open.map((c) => c.code)).toEqual(["floor-no-way-out"]);
  });

  it("opens an accepted finding again on request", () => {
    const h = house([hall, store], [front]);
    const [check] = checkResult(h).open;
    if (!check) throw new Error("no finding");
    const again = reopenFinding(acceptFinding(h, check, "2026-12-12"), check.key);
    expect(again.acceptedFindings).toBeUndefined();
    expect(checkResult(again).open).toHaveLength(1);
  });
});

describe("smoke alarms (#758)", () => {
  const bed = room("bed", "eg", 0, 3.5, 4, 3, "bedroom");
  const kids = room("kids", "eg", 4, 0, 3, 3.5, "children");
  const doors = [
    front,
    door("d1", ["hall", "bed"], 1, 3.5, 2, 3.5),
    door("d2", ["hall", "kids"], 4, 0.3, 4, 1.2),
  ];
  const codes = (h: House) =>
    planChecks(h)
      .filter((c) => c.code === "smoke-alarm-missing")
      .map((c) => c.ids[0]);

  it("asks for one in bedrooms, children's rooms and the hallway out of them", () => {
    expect(codes(house([hall, bed, kids], doors)).sort()).toEqual(["bed", "hall", "kids"]);
  });

  it("says nothing for a hallway no bedroom opens onto", () => {
    expect(codes(house([hall, store], [front]))).toEqual([]);
  });

  it("is content with one drawn in the plan or an alarm device", () => {
    let h = house([hall, bed, kids], doors);
    h = addSmokeAlarm(addSmokeAlarm(h, "bed"), "hall");
    h = {
      ...h,
      household: { devices: [{ id: "a", roomId: "kids", kind: "alarm", name: "Alarm" }] },
    };
    expect(codes(h)).toEqual([]);
    expect(h.apartment.furniture?.map((f) => f.id)).toEqual([
      "smoke-alarm-bed",
      "smoke-alarm-hall",
    ]);
    expect(parseHouse(h)).toBeTruthy();
  });

  it("asks for one in every habitable room but the kitchen in Berlin and Brandenburg (#780)", () => {
    const living = room("living", "eg", 0, 3.5, 4, 3, "living");
    const kitchen = room("kitchen", "eg", 4, 0, 3, 3.5, "kitchen");
    const plain = house(
      [hall, living, kitchen],
      [
        front,
        door("d1", ["hall", "living"], 1, 3.5, 2, 3.5),
        door("d2", ["hall", "kitchen"], 4, 0.3, 4, 1.2),
      ],
    );
    const inState = (region: string): House => ({
      ...plain,
      building: {
        ...plain.building,
        site: {
          outline: [
            { x: 0, y: 0 },
            { x: 8, y: 0 },
            { x: 8, y: 8 },
          ],
          sources: [],
          region,
        },
      },
    });
    expect(codes(plain)).toEqual([]);
    expect(codes(inState("DE-SN"))).toEqual([]);
    expect(codes(inState("DE-BE")).sort()).toEqual(["hall", "living"]);
    expect(codes(inState("DE-BB")).sort()).toEqual(["hall", "living"]);
    expect(parseHouse(inState("DE-BE"))).toBeTruthy();
    expect(() => parseHouse(inState("Saxony"))).toThrow(/ISO 3166-2/);
  });
});

describe("a way out of every floor and windows above ground (#788)", () => {
  const landing = room("landing", "og", 0, 0, 4, 1.5, "hallway");
  const codes = (h: House, code: string) =>
    planHints(h)
      .filter((x) => x.code === code)
      .map((x) => x.ids[0] ?? x.floorId);
  const stair = {
    id: "stair",
    floorId: "eg",
    toFloorId: "og",
    foot: { x: 1, y: 0.7 },
    head: { x: 3, y: 0.7 },
    run: 3,
  };

  it("finds a floor no stair leads to, and none once the stair is drawn", () => {
    const h = house([hall, landing], [front]);
    expect(codes(h, "floor-no-way-out")).toEqual(["og"]);
    const withStair: House = { ...h, building: { ...h.building, stairs: [stair] } };
    expect(codes(withStair, "floor-no-way-out")).toEqual([]);
  });

  it("finds every floor of a house without a door out, but not a flat's entrance upstairs", () => {
    expect(codes(house([hall, landing]), "floor-no-way-out").sort()).toEqual(["eg", "og"]);
    const entrance: Opening = { ...door("entry", ["landing"], 0, 0.3, 0, 1.2), floorId: "og" };
    const flat = house([landing], [entrance]);
    const own: House = { ...flat, apartment: { ...flat.apartment, floorIds: ["og"] } };
    expect(codes(own, "floor-no-way-out")).toEqual([]);
  });

  it("finds a basement window below the ground, as deep as its lower edge", () => {
    const cellar = room("cellar", "kg", 0, 0, 4, 3);
    const window = (id: string, floorId: string, sillHeight: number): Opening => ({
      id,
      floorId,
      kind: "window",
      roomIds: [floorId === "kg" ? "cellar" : "hall"],
      start: { x: 1, y: 0 },
      end: { x: 2, y: 0 },
      height: 0.6,
      sillHeight,
    });
    const base = house([hall, cellar], [front, window("low", "kg", 1.7), window("up", "eg", 0.9)]);
    const h: House = {
      ...base,
      building: {
        ...base.building,
        floors: [{ id: "kg", name: "KG", level: -1 }, ...base.building.floors],
      },
    };
    // 2.5 m of wall and a 0.2 m slab: the cellar floor lies 2.7 m deep, the sill 1 m below the ground.
    expect(planHints(h).filter((x) => x.code === "window-below-ground")).toEqual([
      expect.objectContaining({ ids: ["low"], value: 1, level: "unusual" }),
    ]);
  });
});

describe("heating in every room (#788)", () => {
  const unheated = (h: House) =>
    planHints(h)
      .filter((x) => x.code === "room-unheated")
      .map((x) => x.ids[0]);

  it("says nothing while the house knows no heating, then names rooms without any", () => {
    const plain = house([hall, store], [front]);
    expect(unheated(plain)).toEqual([]);
    const heated = {
      ...plain,
      heating: {
        heatSources: [{ id: "boiler", name: "Boiler", kind: "gas_boiler" }],
        circuits: [],
        manifolds: [],
        surfaces: [{ id: "floor-hall", roomId: "hall", kind: "floor" }],
      },
    } as unknown as House;
    expect(unheated(heated)).toEqual(["store"]);
  });
});
