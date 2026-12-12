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
    expect(planHints(house([hall, room("up", "og", 0, 0, 4, 1.5)], [front]))).toEqual([]);
    const oriel = { ...room("oriel", "og", 10, 0, 3, 2), overhang: true };
    expect(planHints(house([hall, oriel], [front]))).toEqual([]);
    expect(planHints(house([room("up", "og", 0, 0, 4, 1.5)]))).toEqual([]);
  });
});

describe("plan check", () => {
  it("lists errors first and filters by floor", () => {
    const h = house([hall, store, room("balcony", "og", 10, 0, 3, 2)], [front]);
    const all = planChecks(h);
    expect(all.map((c) => c.code)).toEqual(["room-unreachable", "room-unsupported"]);
    expect(planChecks(h, { floorId: "og" }).map((c) => c.code)).toEqual(["room-unsupported"]);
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
    expect(checkResult(elsewhere).open).toEqual([]);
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
