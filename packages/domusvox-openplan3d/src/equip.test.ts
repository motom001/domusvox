/**
 * A plan taken over from a floor plan template gets a fuse box with its
 * circuits and a home network (equipHouse): a flat one router, a house an
 * access point on every floor besides.
 */
import {
  HOUSE_SCHEMA,
  electricalChecks,
  electricalOf,
  equipHouse,
  isWholeHouse,
  localize,
  networkHints,
  parseHouse,
  networkOf,
  type House,
} from "@domusvox/core";
import { describe, expect, it } from "vitest";
import flat from "../fixtures/template-two-room-balcony.json" with { type: "json" };
import familyHouse from "../fixtures/template-family-house.json" with { type: "json" };
import { applyOpenPlan } from "./convert.ts";

const empty: House = {
  schema: HOUSE_SCHEMA,
  building: { name: "Template", floors: [] },
  apartment: { rooms: [], walls: [], openings: [] },
  household: { devices: [] },
};

const takeOver = (project: unknown): House =>
  applyOpenPlan(empty, project, { newName: (n) => ({ en: `Room ${String(n)}` }), language: "de" })
    .house;

const roomName = (house: House, id: string | undefined) =>
  localize(house.apartment.rooms.find((r) => r.id === id)?.name ?? "", "de");

describe.each([
  {
    name: "the two-room flat",
    project: flat,
    whole: false,
    ground: ["Bad", "Balkon", "Flur", "Küche", "Schlafzimmer", "Wohnzimmer"],
  },
  {
    name: "the family house",
    project: familyHouse,
    whole: true,
    ground: [
      "Abstellraum",
      "Diele",
      "Gäste-WC",
      "Hauswirtschaftsraum",
      "Küche",
      "Wohn- und Esszimmer",
    ],
  },
])("$name, taken over from its template", ({ project, whole, ground }) => {
  const plain = takeOver(project);
  const house = equipHouse(plain);
  const furniture = house.apartment.furniture ?? [];
  const e = electricalOf(house);

  it("names every room as the template does, without a point inside from the editor", () => {
    const floor = plain.building.floors.find((f) => f.level === 0);
    const names = plain.apartment.rooms
      .filter((r) => r.floorId === floor?.id)
      .map((r) => localize(r.name, "de"))
      .sort();
    expect(names).toEqual(ground);
  });

  it("gives every piece its size from openPlan3D's catalogue, not a 50 cm box", () => {
    const side = (f: (typeof furniture)[number]) => {
      const [a, b, c] = f.footprint;
      return a && b && c
        ? [Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - b.x, c.y - b.y)].sort()
        : [];
    };
    // A socket is a flat plate on its wall: 8 cm wide, 2 cm deep, as openPlan3D sizes it.
    const socket = furniture.find((f) => f.element === "electrical:socket");
    expect(socket && side(socket).map((n) => Math.round(n * 100))).toEqual([2, 8]);
    const stove = furniture.find((f) => f.element === "basis:stove");
    expect(stove && side(stove).map((n) => Math.round(n * 100))).toEqual([60, 60]);
  });

  it("is told apart as a flat or a house", () => {
    expect(isWholeHouse(plain)).toBe(whole);
  });

  it("gets one fuse box, in the utility room or the hall of the entrance floor", () => {
    expect(e.boards).toHaveLength(1);
    const box = furniture.filter((f) => f.element === "building_services:fuse_box");
    expect(box).toHaveLength(1);
    expect(roomName(house, box[0]?.roomId)).toBe(whole ? "Hauswirtschaftsraum" : "Flur");
    const floor = house.building.floors.find(
      (f) => f.id === house.apartment.rooms.find((r) => r.id === box[0]?.roomId)?.floorId,
    );
    expect(floor?.level).toBe(0);
  });

  it("feeds every socket and light from a circuit, behind at least two RCDs", () => {
    const fed = new Set(e.circuits.flatMap((c) => c.feeds));
    const electric = furniture.filter((f) =>
      [
        "electrical:socket",
        "basis:ceiling_lamp",
        "electrical:light_switch",
        "basis:stove",
      ].includes(f.element ?? ""),
    );
    expect(electric.length).toBeGreaterThan(10);
    expect(electric.filter((f) => !fed.has(f.id))).toEqual([]);
    expect(e.modules.filter((m) => m.kind === "rcd").length).toBeGreaterThanOrEqual(2);
  });

  it("passes the electrical checks without errors or warnings", () => {
    const findings = electricalChecks(house).findings.filter((f) => f.severity !== "hint");
    expect(findings).toEqual([]);
  });

  it("gets one router, and in a house an access point on every floor", () => {
    const devices = networkOf(house).devices;
    expect(devices.filter((d) => d.role === "router")).toHaveLength(1);
    const points = furniture.filter((f) => f.element === "building_services:wifi_access_point");
    const floors = new Set(house.apartment.rooms.map((r) => r.floorId));
    if (whole) {
      const covered = new Set(
        points.map((p) => house.apartment.rooms.find((r) => r.id === p.roomId)?.floorId),
      );
      expect([...floors].filter((f) => !covered.has(f))).toEqual([]);
    } else expect(points).toEqual([]);
    // Each access point hangs on a cable from the router.
    expect(networkHints(house).filter((h) => h.kind === "not_linked")).toEqual([]);
  });

  it("is a valid house model", () => {
    expect(() => parseHouse(JSON.parse(JSON.stringify(house)))).not.toThrow();
  });

  it("changes nothing the second time", () => {
    expect(equipHouse(house)).toEqual(house);
  });
});
