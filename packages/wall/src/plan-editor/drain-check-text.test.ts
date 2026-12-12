import { describe, expect, it } from "vitest";
import { HOUSE_SCHEMA, checkResult, type House } from "@domusvox/core";
import { createTranslator } from "../i18n/index.ts";
import { checkPlace, checkText } from "./PlanCheck.tsx";

/** Made up: a bath with a basin 5.5 m from the waste water stack, which comes out at 53 cm. */
const house = {
  schema: HOUSE_SCHEMA,
  building: { name: "Test", floors: [{ id: "eg", name: "Erdgeschoss", level: 0 }] },
  apartment: {
    rooms: [{ id: "bath", floorId: "eg", name: "Bad", area: { x: 0, y: 0, width: 7, depth: 3 } }],
    furniture: [
      {
        id: "basin",
        roomId: "bath",
        category: "sink",
        footprint: [
          { x: 5.3, y: 0.1 },
          { x: 5.9, y: 0.1 },
          { x: 5.9, y: 0.55 },
          { x: 5.3, y: 0.55 },
        ],
        height: 0.85,
      },
    ],
  },
  household: { devices: [] },
  risers: [
    {
      id: "stack",
      kind: "water",
      medium: "waste",
      position: { x: 0.1, y: 0.1 },
      fromFloorId: "eg",
      toFloorId: "eg",
      outlets: { eg: 0.53 },
    },
  ],
} as unknown as House;

describe("drain findings in the plan check (#753)", () => {
  it("name the device, its room, the way and the fall in German", () => {
    const [fall] = checkResult(house).open.filter((c) => c.code === "drain-fall-low");
    expect(fall).toBeDefined();
    const text = checkText(createTranslator("de"), "de", house, fall!);
    expect(text).toContain("Erdgeschoss: Waschbecken in „Bad“: 5,7 m entlang der Wände (geschätzt");
    expect(text).toContain("0,3 % Gefälle");
    expect(text).toContain("mindestens 1,0 %");
    expect(checkPlace(house, fall!)).toHaveLength(4);
  });
});
