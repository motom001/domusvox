import { HOUSE_SCHEMA, type House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { OPENPLAN3D_SIZES } from "./catalog-sizes.ts";
import { applyOpenPlan, houseToOpenPlan } from "./convert.ts";

const empty: House = {
  schema: HOUSE_SCHEMA,
  building: { name: { en: "Made up" }, floors: [] },
  apartment: { rooms: [], walls: [], openings: [] },
  household: { devices: [] },
};

/** A made-up openPlan3D project: one big room with every piece of its catalogue in it. */
function everyPiece(ids: readonly string[]) {
  const corners = [
    [0, 0],
    [3000, 0],
    [3000, 3000],
    [0, 3000],
  ] as const;
  return {
    id: "made-up",
    name: "Made up",
    floors: [
      {
        id: "f",
        name: "EG",
        level: 0,
        walls: corners.map(([x, y], i) => {
          const [ex, ey] = corners[(i + 1) % 4] ?? corners[0];
          return {
            id: `w${String(i)}`,
            start: { x, y },
            end: { x: ex, y: ey },
            thickness: 20,
            height: 260,
          };
        }),
        rooms: [{ id: "r", name: "Raum", walls: ["w0", "w1", "w2", "w3"] }],
        doors: [],
        windows: [],
        stairs: [],
        furniture: ids.map((catalogId, i) => ({
          id: `p${String(i)}`,
          catalogId,
          position: { x: 100 + (i % 20) * 140, y: 100 + Math.floor(i / 20) * 200 },
          rotation: 0,
        })),
      },
    ],
  };
}

describe("openPlan3D's catalogue through DomusVox and back (#796)", () => {
  it("brings every piece back as itself, nothing guessed and nothing unknown", () => {
    const ids = Object.keys(OPENPLAN3D_SIZES);
    const house = applyOpenPlan(empty, everyPiece(ids), {
      newName: (n) => ({ en: `Room ${String(n)}` }),
      language: "de",
    }).house;
    const back = (houseToOpenPlan(house, { language: "de" }).objects ?? []).map(
      (o) => Object.keys(o.category)[0],
    );
    expect(back.sort()).toEqual([...ids].sort());
  });
});
