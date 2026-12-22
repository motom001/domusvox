import { createDemoHouse } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import { startHash, startPlace } from "./start.ts";

describe("a tablet's start (#415)", () => {
  const house = createDemoHouse();
  const room = house.apartment.rooms[0]!;

  it("finds the floor of the start room", () => {
    expect(startPlace({ room: room.id }, house)).toEqual({
      floor: room.floorId,
      room: room.id,
      view: "plan",
    });
  });

  it("leaves out rooms and floors the house does not have", () => {
    expect(startPlace({ room: "gone", floor: "gone", view: "list" }, house)).toEqual({
      view: "list",
    });
  });

  it("has no start without anything chosen", () => {
    expect(startPlace({}, house)).toBeUndefined();
    expect(startPlace(undefined, house)).toBeUndefined();
  });

  it("opens at a glance on the wall unless another view is chosen (#850)", () => {
    expect(startPlace({ floor: room.floorId }, house, "glance")?.view).toBe("glance");
    expect(startPlace({ view: "plan" }, house, "glance")?.view).toBe("plan");
    expect(startPlace({ view: "glance" }, house)?.view).toBe("glance");
    expect(startHash({ floor: "eg", view: "glance" })).toBe("#glance/eg");
  });

  it("writes the address the plan keeps", () => {
    expect(startHash({ floor: "eg", view: "plan" })).toBe("#plan/eg");
    expect(startHash({ floor: "eg", view: "list" })).toBe("#list");
    expect(startHash({ view: "plan" })).toBe("#plan");
  });
});
