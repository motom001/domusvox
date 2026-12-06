import { localize, wallsFromRooms, type House } from "@domusvox/core";
import { createDemoHouse } from "@domusvox/demo-house";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyOpenPlan } from "./convert.ts";
import {
  describeFloorChange,
  floorToLaserlog,
  takeFromLaserlog,
  type RoundTrip,
  laserlogLink,
  planInHouse,
  readRoundTrip,
  roundTripFromLink,
  RoundTripError,
} from "./laserlog.ts";
import { sortedJson } from "./link.ts";

const home = { id: "h-test", name: "Test home" };
const returnTo = "http://nas.local:8080/plan-editor.html";
const newName = (n: number) => ({ en: `Room ${String(n)}` });

/** The demo house turned by 20°, as a house drawn after the map stands at its street's angle. */
function turned(house: House, angle: number): House {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const p = (q: { x: number; y: number }) => ({
    x: 10 + q.x * c - q.y * s,
    y: 10 + q.x * s + q.y * c,
  });
  return {
    ...house,
    apartment: {
      ...house.apartment,
      walls: (house.apartment.walls ?? []).map((w) => ({ ...w, start: p(w.start), end: p(w.end) })),
      openings: (house.apartment.openings ?? []).map((o) => ({
        ...o,
        start: p(o.start),
        end: p(o.end),
      })),
    },
  };
}

describe("a floor for laserlog (#296)", () => {
  const demo = createDemoHouse();
  const floor = demo.building.floors.find((f) => f.level === 0)!;
  const house = wallsFromRooms(demo, floor.id);

  it("carries only that floor, its room ids and the way back, and no furniture", () => {
    const trip = floorToLaserlog(house, floor.id, { home, returnTo });
    expect(trip.domusvoxRoundTrip).toBe(1);
    expect(trip.floor).toEqual({ level: 0, name: localize(floor.name, "en") });
    expect(trip.returnTo).toBe(returnTo);
    const onFloor = house.apartment.rooms.filter((r) => r.floorId === floor.id);
    expect(trip.rooms.map((r) => r.id)).toEqual(onFloor.map((r) => r.id));
    expect(trip.rooms.map((r) => r.section)).toEqual(onFloor.map((_, i) => i));
    expect(trip.rooms[0]?.outline?.length).toBeGreaterThanOrEqual(3);
    expect(trip.plan.sections?.map((s) => s.displayName)).toEqual(
      onFloor.map((r) => localize(r.name, "en")),
    );
    const all = [
      ...(trip.plan.walls ?? []),
      ...(trip.plan.doors ?? []),
      ...(trip.plan.windows ?? []),
    ];
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((s) => (s.story ?? 0) === 0)).toBe(true);
    expect(trip.plan.objects).toEqual([]);
  });

  it("holds no address and no position", () => {
    const text = sortedJson(floorToLaserlog(house, floor.id, { home, returnTo }));
    expect(text).not.toMatch(/"(address|street|lat|lon|latitude|longitude|location|site|parcel)"/);
  });

  it("lays a turned house along the axes and turns it back on the way home", () => {
    const angle = (20 * Math.PI) / 180;
    const tilted = turned(house, angle);
    const trip = floorToLaserlog(tilted, floor.id, { home, returnTo });
    expect(trip.turn?.angle).toBeCloseTo(-angle, 3);
    for (const w of trip.plan.walls ?? []) {
      const [dx = 0, , dz = 0] = w.transform;
      expect(Math.min(Math.abs(dx), Math.abs(dz))).toBeLessThan(1e-3);
    }
    const back = applyOpenPlan(tilted, planInHouse(trip), { newName, keepPlace: true }).house;
    const ends = (h: House) =>
      (h.apartment.walls ?? [])
        .filter((w) => w.floorId === floor.id)
        .flatMap((w) => [w.start, w.end])
        .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .sort();
    expect(new Set(ends(back))).toEqual(new Set(ends(tilted)));
  });

  it("goes as a link to laserlog and comes back the same", async () => {
    const trip = floorToLaserlog(house, floor.id, { home, returnTo });
    const link = await laserlogLink(trip);
    expect(link.startsWith("https://app.laserlog.de/#/domusvox/v1/")).toBe(true);
    const back = link.replace(
      "https://app.laserlog.de/#/domusvox/v1/",
      `${returnTo}#/laserlog/v1/`,
    );
    expect(await roundTripFromLink(back)).toEqual(JSON.parse(sortedJson(trip)));
    expect(await roundTripFromLink(returnTo)).toBeUndefined();
  });

  it("refuses what is not a floor, or a newer one, calmly", () => {
    expect(() => readRoundTrip({ walls: [] })).toThrow(RoundTripError);
    const trip = floorToLaserlog(house, floor.id, { home, returnTo });
    expect(() => readRoundTrip({ ...trip, domusvoxRoundTrip: 2 })).toThrow(/newer/);
    expect(readRoundTrip(trip)).toBe(trip);
  });
});

describe("a floor back from laserlog (#297)", () => {
  // Made with laserlog from the demo house's ground floor (floorToLaserlog → roomsFromTrip →
  // floorForDomusVox), nothing measured yet: what laserlog sends back unchanged.
  const back = readRoundTrip(
    JSON.parse(
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixture next to the test
      readFileSync(new URL("../fixtures/laserlog-demo-ground-floor.json", import.meta.url), "utf8"),
    ),
  );
  // The fixture was made before the sample house got its inside doors (#346), so they are
  // left out here; outside doors and windows are the same.
  const full = createDemoHouse();
  const demo: House = {
    ...full,
    apartment: {
      ...full.apartment,
      openings: (full.apartment.openings ?? []).filter((o) => o.roomIds.length === 1),
    },
  };
  const floor = demo.building.floors.find((f) => f.level === 0)!;
  const house = wallsFromRooms(demo, floor.id);
  const furnished: House = {
    ...house,
    apartment: {
      ...house.apartment,
      furniture: [
        {
          id: "sofa",
          roomId: "living-room",
          category: "sofa",
          footprint: [
            { x: 1, y: 1 },
            { x: 3, y: 1 },
            { x: 3, y: 2 },
            { x: 1, y: 2 },
          ],
          height: 0.8,
        },
      ],
    },
  };

  it("keeps rooms, their ids, names and furniture, and says nothing changed", () => {
    const { house: next, change } = takeFromLaserlog(furnished, back, { newName, language: "de" });
    const ids = (h: House) =>
      h.apartment.rooms
        .filter((r) => r.floorId === floor.id)
        .map((r) => r.id)
        .sort();
    expect(ids(next)).toEqual(ids(furnished));
    expect(next.apartment.furniture).toEqual(furnished.apartment.furniture);
    expect(change.doors.before).toBe(change.doors.after);
    expect(change.windows.before).toBe(change.windows.after);
    expect(describeFloorChange(change, "de")).toEqual(["Keine sichtbaren Änderungen."]);
    // Other floors stay as they were.
    const upstairs = (h: House) => h.apartment.rooms.filter((r) => r.floorId !== floor.id);
    expect(upstairs(next)).toEqual(upstairs(furnished));
  });

  it("names a measured room, a new height and a window less in words", () => {
    const measured: RoundTrip = {
      ...back,
      plan: {
        ...back.plan,
        walls: (back.plan.walls ?? []).map((w) => ({
          ...w,
          dimensions: [w.dimensions[0] ?? 0, 2.48, w.dimensions[2] ?? 0.12],
        })),
        windows: (back.plan.windows ?? []).slice(1),
      },
    };
    const { change } = takeFromLaserlog(furnished, measured, { newName, language: "de" });
    const lines = describeFloorChange(change, "de");
    expect(lines).toContain("Raumhöhe: 2,50 → 2,48 m");
    expect(lines.some((l) => l.startsWith("Fenster: "))).toBe(true);
    expect(describeFloorChange(change, "en").some((l) => l.startsWith("Room height"))).toBe(true);
  });
});
