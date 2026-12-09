import { createDemoHouse } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import { editorFurnitureIds, withHouseNames } from "./index.ts";

describe("openPlan3D's project with the house's names on top (#195)", () => {
  const house = createDemoHouse();
  const room = house.apartment.rooms[0]!;
  const level = house.building.floors.find((f) => f.id === room.floorId)?.level ?? 0;
  const middle = {
    x: (room.area.x + room.area.width / 2) * 100,
    y: (room.area.y + room.area.depth / 2) * 100,
  };
  const piece = house.apartment.furniture?.[0];

  function project() {
    return {
      floors: [
        {
          id: "f0",
          level,
          rooms: [
            { id: "r1", name: "Room 1", walls: ["w1"] },
            { id: "r2", name: "Atelier", walls: ["w2"] },
          ],
          furniture: [
            { id: editorFurnitureIds(house).get(piece!.id), catalogId: "sofa", name: "Old" },
            { id: "lamp", catalogId: "floor_lamp" },
          ],
          walls: [{ id: "w1" }],
          customModels: [{ keep: true }],
        },
      ],
      customModels: [{ id: "m1" }],
    };
  }

  it("names a room as the house does, found by the point inside it", () => {
    const named = withHouseNames(
      project(),
      house,
      [{ id: "r1", floorId: "f0", inside: middle }],
      undefined,
      "de",
    ) as ReturnType<typeof project>;
    expect(named.floors[0]!.rooms[0]!.name).toBe(
      typeof room.name === "string" ? room.name : (room.name.de ?? room.name.en),
    );
    // A room it was told nothing about keeps its name; walls and models stay as they were.
    expect(named.floors[0]!.rooms[1]!.name).toBe("Atelier");
    expect(named.floors[0]!.walls).toEqual([{ id: "w1" }]);
    expect(named.customModels).toEqual([{ id: "m1" }]);
  });

  it("finds the room in the house's frame when the plan was laid straight", () => {
    const turn = { angle: Math.PI / 2, pivot: { x: 0, y: 0 } };
    // The point as openPlan3D has it: the house's point turned a quarter.
    const turned = { x: -middle.y, y: middle.x };
    const named = withHouseNames(
      project(),
      house,
      [{ id: "r1", floorId: "f0", inside: turned }],
      turn,
      "en",
    ) as ReturnType<typeof project>;
    expect(named.floors[0]!.rooms[0]!.name).not.toBe("Room 1");
  });

  it("names pieces as the house does and leaves the project alone when all is the same", () => {
    const withName = {
      ...house,
      apartment: {
        ...house.apartment,
        furniture: (house.apartment.furniture ?? []).map((f) =>
          f.id === piece!.id ? { ...f, name: "Sofa am Fenster" } : f,
        ),
      },
    };
    const named = withHouseNames(project(), withName, [], undefined, "de") as ReturnType<
      typeof project
    >;
    expect(named.floors[0]!.furniture[0]!.name).toBe("Sofa am Fenster");
    expect(named.floors[0]!.furniture[1]).toEqual({ id: "lamp", catalogId: "floor_lamp" });
    expect(withHouseNames(named, withName, [], undefined, "de")).toBe(named);
    expect(withHouseNames("nothing", house, [], undefined, "de")).toBe("nothing");
  });
});
