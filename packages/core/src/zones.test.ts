import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { schemaProblems } from "./ifcx.ts";
import { houseToIfcx } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import type { House } from "./model.ts";
import { HouseValidationError, parseHouse } from "./validate.ts";
import {
  WHOLE_HOUSE_ZONE,
  deviceInRooms,
  houseForRooms,
  newZoneId,
  putZone,
  roomsInZones,
  roomsWithoutZone,
  setRoomZone,
  zoneProblems,
  zonesOfRoom,
  type Zone,
} from "./zones.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

/** The demo house as two flats: downstairs and upstairs, with hallway and landing shared. */
const ZONES: Zone[] = [
  {
    id: "flat-1",
    name: { en: "Ground floor flat", de: "Wohnung EG" },
    kind: "flat",
    roomIds: ["living-room", "kitchen", "guest-wc"],
  },
  {
    id: "flat-2",
    name: { en: "Upper floor flat", de: "Wohnung OG" },
    kind: "flat",
    roomIds: ["bedroom", "childrens-room", "bathroom", "study"],
  },
  {
    id: "shared-1",
    name: { en: "Shared", de: "Gemeinschaft" },
    kind: "shared",
    roomIds: ["hallway", "landing", "laundry"],
  },
];
const withZones = (): House => ({ ...house(), zones: ZONES });

describe("zones", () => {
  it("are optional: a detached house is one zone and every room is in it", () => {
    const h = house();
    expect(roomsWithoutZone(h)).toEqual([]);
    expect(roomsInZones(h, [WHOLE_HOUSE_ZONE]).size).toBe(h.apartment.rooms.length);
    // An allow list: a zone the house does not have gives nothing.
    expect(roomsInZones(h, ["flat-1"]).size).toBe(0);
    expect(roomsInZones(h, []).size).toBe(0);
  });

  it("cover their rooms, and the whole-house zone covers all", () => {
    const h = withZones();
    expect([...roomsInZones(h, ["flat-1", "shared-1"])].sort()).toEqual(
      ["guest-wc", "hallway", "kitchen", "landing", "laundry", "living-room"].sort(),
    );
    expect(roomsInZones(h, ["unknown"]).size).toBe(0);
    expect(roomsInZones(h, [WHOLE_HOUSE_ZONE]).size).toBe(10);
  });

  it("tell which rooms are in no flat yet", () => {
    const h = putZone(withZones(), "flat-2", { ...ZONES[1]!, roomIds: ["bedroom"] });
    expect(roomsWithoutZone(h).map((r) => r.id)).toEqual(["childrens-room", "bathroom", "study"]);
  });

  it("move a room out of its flat when it goes into another one", () => {
    const h = setRoomZone(withZones(), "flat-2", "kitchen", true);
    expect(h.zones?.find((z) => z.id === "flat-1")?.roomIds).not.toContain("kitchen");
    expect(h.zones?.find((z) => z.id === "flat-2")?.roomIds).toContain("kitchen");
  });

  it("let a small extra zone overlap a flat", () => {
    const guest: Zone = { id: "other-1", name: "Guest", kind: "other", roomIds: [] };
    const h = setRoomZone(putZone(withZones(), "other-1", guest), "other-1", "study", true);
    expect(h.zones?.find((z) => z.id === "flat-2")?.roomIds).toContain("study");
    expect(zonesOfRoom(h, "study").map((z) => z.id)).toEqual(["flat-2", "other-1"]);
    expect(() => parseHouse(h)).not.toThrow();
  });

  it("find free ids and leave no empty list behind", () => {
    expect(newZoneId(withZones(), "flat")).toBe("flat-3");
    let h = withZones();
    for (const zone of ZONES) h = putZone(h, zone.id, undefined);
    expect("zones" in h).toBe(false);
  });
});

describe("a house for some rooms only", () => {
  it("keeps only those rooms with their walls, openings, furniture and devices", () => {
    const full = withZones();
    const rooms = roomsInZones(full, ["flat-1"]);
    const part = houseForRooms(full, rooms);
    expect(part.apartment.rooms.map((r) => r.id).sort()).toEqual(
      ["guest-wc", "kitchen", "living-room"].sort(),
    );
    expect(part.household.devices.every((d) => rooms.has(d.roomId))).toBe(true);
    expect(part.household.devices.length).toBeGreaterThan(0);
    expect((part.apartment.furniture ?? []).every((f) => rooms.has(f.roomId))).toBe(true);
    expect((part.apartment.walls ?? []).every((w) => w.roomIds.some((id) => rooms.has(id)))).toBe(
      true,
    );
    // Fuse box, network, heating and notes about the whole house belong to the whole house.
    expect(part.electrical).toBeUndefined();
    expect(part.network).toBeUndefined();
    expect(part.heating).toBeUndefined();
    expect(part.routes).toBeUndefined();
    expect(part.water).toBeUndefined();
    expect(part.gas).toBeUndefined();
    expect(part.memory?.some((m) => m.about === WHOLE_HOUSE_ZONE)).not.toBe(true);
    // Other flats are not even named.
    expect(part.zones?.map((z) => z.id)).toEqual(["flat-1"]);
    expect(() => parseHouse(part)).not.toThrow();
  });

  it("finds a device only in the rooms given", () => {
    const full = withZones();
    const upstairs = full.household.devices.find((d) => d.roomId === "bedroom")!;
    expect(deviceInRooms(full, upstairs.id, roomsInZones(full, ["flat-1"]))).toBeUndefined();
    expect(deviceInRooms(full, upstairs.id, roomsInZones(full, ["flat-2"]))?.id).toBe(upstairs.id);
    expect(deviceInRooms(full, "not-there", roomsInZones(full, ["flat-2"]))).toBeUndefined();
  });
});

describe("checking zones", () => {
  const rooms = new Set<unknown>(["a", "b"]);
  it("accepts good zones", () => {
    expect(
      zoneProblems(
        [{ id: "flat-1", name: "A", kind: "flat", roomIds: ["a"] }],
        rooms,
        new Set(),
        new Set(),
      ),
    ).toEqual([]);
  });

  it("names what is wrong", () => {
    const problems = zoneProblems(
      [
        { id: "house", name: "", kind: "castle", roomIds: ["x"] },
        { id: "flat-1", name: "A", kind: "flat", roomIds: ["a", "a"] },
        { id: "flat-2", name: "B", kind: "shared", roomIds: ["a"], outdoorIds: ["garden"] },
        { id: "a", name: "C", kind: "other", roomIds: [] },
      ],
      rooms,
      new Set(),
      new Set(["a"]),
    );
    expect(problems).toEqual([
      'zones[0].id "house" stands for the whole house',
      "zones[0].name is missing",
      "zones[0].kind must be one of flat, shared, other",
      "zones[0].roomIds[0] must name an existing room",
      "zones[1].roomIds[1] is listed twice",
      'zones[2].roomIds[0] "a" is already in zone "flat-1"',
      "zones[2].outdoorIds[0] must name an outside area of the site",
      'zones[3].id "a" is used more than once',
    ]);
  });

  it("are checked by parseHouse", () => {
    const h = { ...house(), zones: [{ id: "flat-1", name: "A", kind: "flat", roomIds: ["nope"] }] };
    expect(() => parseHouse(h)).toThrow(HouseValidationError);
  });
});

describe("zones in IFCX", () => {
  it("are IfcZone nodes that group their spaces and come back the same", () => {
    const h = withZones();
    const layers = houseToIfcx(h, { id: "demo" });
    expect(schemaProblems([layers.built])).toEqual([]);
    const text = JSON.stringify(layers.built);
    expect(text).toContain('"code":"IfcZone"');
    const back = ifcxToHouse([layers.built, layers.furnishing, layers.smartHome]);
    expect(back.zones).toEqual(ZONES);
  });

  it("follow a room another program moved to another zone", () => {
    const h = withZones();
    const moved = setRoomZone(h, "flat-2", "kitchen", true);
    const layers = houseToIfcx(moved, { id: "demo" });
    const back = ifcxToHouse([layers.built], h);
    expect(back.zones?.find((z) => z.id === "flat-2")?.roomIds).toContain("kitchen");
    expect(back.zones?.find((z) => z.id === "flat-1")?.roomIds).not.toContain("kitchen");
  });

  it("leave a house without zones without zones", () => {
    const layers = houseToIfcx(house(), { id: "demo" });
    expect("zones" in ifcxToHouse([layers.built])).toBe(false);
  });
});
