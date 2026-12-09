import { describe, expect, it } from "vitest";
import {
  furnitureInRoom,
  HOUSE_SCHEMA,
  HouseValidationError,
  parseHouse,
  type House,
} from "./index.ts";

const houseProblems = (input: unknown): string[] => {
  try {
    parseHouse(input);
    return [];
  } catch (error) {
    return error instanceof HouseValidationError ? [...error.problems] : [String(error)];
  }
};

const house = (extra: Record<string, unknown> = {}): House =>
  ({
    schema: HOUSE_SCHEMA,
    building: { name: "Test", floors: [{ id: "ground", name: "Ground", level: 0 }] },
    apartment: {
      rooms: [
        {
          id: "living",
          floorId: "ground",
          name: "Living room",
          use: "living",
          area: { x: 0, y: 0, width: 5, depth: 4 },
        },
      ],
      furniture: [
        {
          id: "sofa-1",
          roomId: "living",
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
      ...extra,
    },
    household: { devices: [] },
  }) as unknown as House;

describe("room use and furniture (#115)", () => {
  it("accepts a room use and furniture as blocks", () => {
    expect(houseProblems(house())).toEqual([]);
    expect(furnitureInRoom(house(), "living").map((f) => f.category)).toEqual(["sofa"]);
  });

  it("names wrong uses and broken furniture", () => {
    const broken = house({
      rooms: [
        {
          id: "living",
          floorId: "ground",
          name: "Living room",
          use: "ballroom",
          area: { x: 0, y: 0, width: 5, depth: 4 },
        },
      ],
      furniture: [{ id: "x", roomId: "nowhere", category: "Big Sofa", footprint: [], height: 0 }],
    });
    const problems = houseProblems(broken).join("\n");
    expect(problems).toContain("use must be one of");
    expect(problems).toContain("roomId must name an existing room");
    expect(problems).toContain("category must be a word");
    expect(problems).toContain("footprint needs at least three points");
    expect(problems).toContain("height must be a number > 0");
  });
});

describe("chosen variant and colours of a piece (#203)", () => {
  const piece = (extra: Record<string, unknown>) => {
    const h = house() as unknown as { apartment: { furniture: Record<string, unknown>[] } };
    Object.assign(h.apartment.furniture[0]!, { element: "furniture_home:wardrobe", ...extra });
    return h;
  };

  it("keeps a variant and colour keys", () => {
    const h = piece({ variant: "mirror_top", colours: { body: "white", front: "oak" } });
    expect(houseProblems(h)).toEqual([]);
    expect(parseHouse(h).apartment.furniture?.[0]).toMatchObject({
      variant: "mirror_top",
      colours: { front: "oak" },
    });
  });

  it("names a broken variant and colours", () => {
    const problems = houseProblems(
      piece({ variant: "Mirror!", colours: { front: "#ff0000" } }),
    ).join("\n");
    expect(problems).toContain("variant must be a variant key");
    expect(problems).toContain("colours must map colour slots");
  });

  it("keeps optional parts switched on or off (#237) and names broken ones", () => {
    const h = piece({ parts: { backrest: false } });
    expect(houseProblems(h)).toEqual([]);
    expect(parseHouse(h).apartment.furniture?.[0]?.parts).toEqual({ backrest: false });
    const problems = houseProblems(piece({ parts: { backrest: "off" } })).join("\n");
    expect(problems).toContain("parts must map optional parts to on or off");
  });
});
