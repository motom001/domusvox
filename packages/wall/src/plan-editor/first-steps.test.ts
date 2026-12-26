import type { House, Opening, Room, Wall } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { currentStep } from "./first-steps.ts";

const wall = (id: string, locked?: boolean): Wall => ({
  id,
  floorId: "ground",
  roomIds: [],
  start: { x: 0, y: 0 },
  end: { x: 4, y: 0 },
  ...(locked === undefined ? {} : { locked }),
});
const room = { id: "r", floorId: "ground", name: "Room" } as unknown as Room;
const opening = (kind: Opening["kind"]): Opening => ({
  id: kind,
  floorId: "ground",
  kind,
  roomIds: [],
  start: { x: 1, y: 0 },
  end: { x: 2, y: 0 },
});
const house = (apartment: Partial<House["apartment"]>): House => ({
  schema: "domusvox.house/0.1",
  building: { name: "Test", floors: [{ id: "ground", level: 0, name: "Ground floor" }] },
  apartment: { rooms: [], ...apartment },
  household: { devices: [] },
});

describe("the first steps (#855)", () => {
  it("start with the walls, also when the outline already makes one room", () => {
    expect(currentStep(house({}))).toBe("walls");
    expect(currentStep(house({ rooms: [room], walls: [wall("a", true)] }))).toBe("walls");
  });

  it("wait for the walls to close into a room", () => {
    expect(currentStep(house({ walls: [wall("a", true), wall("b")] }))).toBe("walls");
  });

  it("go on to doors and windows, and want both", () => {
    const drawn = { rooms: [room], walls: [wall("a", true), wall("b")] };
    expect(currentStep(house(drawn))).toBe("openings");
    expect(currentStep(house({ ...drawn, openings: [opening("door")] }))).toBe("openings");
  });

  it("end on the tablet, and go back when the walls are taken out again", () => {
    const openings = [opening("door"), opening("window")];
    expect(currentStep(house({ rooms: [room], walls: [wall("b")], openings }))).toBe("tablet");
    expect(currentStep(house({ openings }))).toBe("walls");
  });
});
