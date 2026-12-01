import { addOpeningToWall, addRoom, houseToGlb, HOUSE_SCHEMA, type House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { importRoomPlan, inspectRoomPlan } from "./index.ts";

const name = (n: number) => ({ en: `Room ${n}`, de: `Raum ${n}` });

/** Two rooms side by side with a door between them and a window outside. */
function plan(): House {
  const empty: House = {
    schema: HOUSE_SCHEMA,
    building: { name: "Test", floors: [{ id: "g", level: 0, name: "Ground floor" }] },
    apartment: { rooms: [], walls: [] },
    household: { devices: [] },
  };
  let house = addRoom(
    empty,
    "g",
    { x: 0, y: 0, width: 4, depth: 3 },
    { name: name(1), use: "kitchen" },
    name,
  ).house;
  house = addRoom(
    house,
    "g",
    { x: 4, y: 0, width: 3, depth: 3 },
    { name: name(2), use: "living" },
    name,
  ).house;
  const shared = house.apartment.walls?.find((w) => w.start.x === 4 && w.end.x === 4);
  const north = house.apartment.walls?.find((w) => w.start.y === 0 && w.end.y === 0);
  if (!shared || !north) throw new Error("No walls");
  house = addOpeningToWall(house, shared.id, "door").house;
  return addOpeningToWall(house, north.id, "window").house;
}

describe("floor plan export as GLB (#157)", () => {
  it("names the parts the way scans do", () => {
    const structure = inspectRoomPlan(houseToGlb(plan(), "g"));
    expect(structure.counts).toMatchObject({ wall: 7, door: 1, window: 1, floor: 2 });
    expect(structure.sections).toEqual(expect.arrayContaining(["kitchen", "livingRoom"]));
  });

  it("is read again by the scan import", () => {
    const result = importRoomPlan(houseToGlb(plan(), "g"));
    expect(result.rooms.length).toBeGreaterThan(0);
    expect(result.width).toBeCloseTo(7, 0);
    expect(result.depth).toBeCloseTo(3, 0);
  });
});
