import { describe, expect, it } from "vitest";
import type { House } from "@domusvox/core";
import { houseToOpenPlan } from "./convert.ts";
import { turnPlan } from "./rotate.ts";
import { stairsFromProject, stairsToHandoff, withStairs } from "./stairs.ts";

const house = {
  schema: "domusvox.house/0.1",
  building: {
    name: "Test",
    floors: [
      { id: "ground", name: "Ground floor", level: 0 },
      { id: "upper", name: "Upper floor", level: 1 },
    ],
  },
  apartment: { rooms: [] },
  household: { devices: [] },
} as unknown as House;

const stair = (extra: Record<string, unknown>) => ({
  id: "S1",
  position: { x: 200, y: 100 },
  rotation: 0,
  width: 100,
  depth: 300,
  riserCount: 14,
  direction: "up",
  stairType: "straight",
  ...extra,
});

describe("stairs from openPlan3D (#772)", () => {
  it("keeps the walking line of each stair, in metres, foot below and head above", () => {
    const project = {
      floors: [
        { level: 0, stairs: [stair({})] },
        {
          level: 1,
          stairs: [
            stair({
              id: "down one",
              position: { x: 500, y: 200 },
              rotation: 90,
              direction: "down",
            }),
            stair({ id: "loft", direction: "up" }),
          ],
        },
      ],
    };
    expect(stairsFromProject(project, house, undefined)).toEqual([
      {
        id: "stair-s1",
        floorId: "ground",
        toFloorId: "upper",
        foot: { x: 2, y: 2.5 },
        head: { x: 2, y: -0.5 },
        run: 3,
        width: 1,
      },
      {
        id: "stair-down-one",
        floorId: "ground",
        toFloorId: "upper",
        foot: { x: 6.5, y: 2 },
        head: { x: 3.5, y: 2 },
        run: 3,
        width: 1,
      },
    ]);
  });

  it("walks the turns of an L and the round of a spiral", () => {
    const of = (extra: Record<string, unknown>) =>
      stairsFromProject({ floors: [{ level: 0, stairs: [stair(extra)] }] }, house, undefined)[0];
    expect(of({ stairType: "l-shaped" })?.run).toBe(3.5);
    expect(of({ stairType: "l-shaped", flipped: true })?.head.x).toBe(0);
    expect(of({ stairType: "spiral" })).toMatchObject({ run: 3.5, foot: { x: 2, y: 1 } });
  });

  it("keeps how a turning stair lies, and hands it back to openPlan3D as drawn", () => {
    const u = stair({ stairType: "u-shaped", width: 220, rotation: 90, flipped: true });
    const [taken] = stairsFromProject({ floors: [{ level: 0, stairs: [u] }] }, house, undefined);
    expect(taken?.layout).toEqual({
      shape: "u-shaped",
      center: { x: 2, y: 1 },
      rotation: 90,
      depth: 3,
      flipped: true,
    });
    const back = stairsToHandoff(withStairs(house, taken ? [taken] : []));
    expect(back).toEqual([
      {
        identifier: "stair-s1",
        story: 0,
        center: [2, 0, 1],
        rotation: 90,
        width: 2.2,
        depth: 3,
        stairType: "u-shaped",
        direction: "up",
        flipped: true,
      },
    ]);
  });

  it("puts the stairs into the house and takes them out again", () => {
    const stairs = stairsFromProject(
      { floors: [{ level: 0, stairs: [stair({})] }] },
      house,
      undefined,
    );
    const withOne = withStairs(house, stairs);
    expect(withOne.building.stairs).toHaveLength(1);
    expect(withStairs(withOne, []).building).not.toHaveProperty("stairs");
    expect(withStairs(house, [])).toBe(house);
  });
});

describe("stairs into openPlan3D's handoff file", () => {
  const withStair = withStairs(house, [
    {
      id: "stair-hall",
      floorId: "ground",
      toFloorId: "upper",
      foot: { x: 2, y: 7.5 },
      head: { x: 5, y: 7.5 },
      run: 3,
      width: 1,
    },
  ]);

  it("go up from the floor of their foot, centred on the walking line", () => {
    expect(stairsToHandoff(withStair)).toEqual([
      {
        identifier: "stair-hall",
        story: 0,
        center: [3.5, 0, 7.5],
        rotation: 90,
        width: 1,
        depth: 3,
        stairType: "straight",
        direction: "up",
      },
    ]);
  });

  it("come back as the same walking line", () => {
    // The handed-over stair as openPlan3D keeps it: cm, centre and turn as sent.
    const project = {
      floors: [
        {
          level: 0,
          stairs: [
            stair({
              id: "stair-hall",
              position: { x: 350, y: 750 },
              rotation: 90,
            }),
          ],
        },
        { level: 1, stairs: [] },
      ],
    };
    expect(stairsFromProject(project, withStair, undefined)).toEqual(withStair.building.stairs);
  });

  it("are in the handoff of a house that has them, and turn with the plan", () => {
    const plan = houseToOpenPlan(withStair);
    expect(plan.stairs).toHaveLength(1);
    const turned = turnPlan(plan, { angle: Math.PI / 2, pivot: { x: 0, y: 0 } });
    expect(turned.stairs).toMatchObject([{ center: [-7.5, 0, 3.5], rotation: 180 }]);
    expect(houseToOpenPlan(house).stairs).toBeUndefined();
  });
});
