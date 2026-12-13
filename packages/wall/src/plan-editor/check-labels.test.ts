import { describe, expect, it } from "vitest";
import { HOUSE_SCHEMA, checkResult, type House, type PlanCheck } from "@domusvox/core";
import { createTranslator } from "../i18n/index.ts";
import { checkPlace, checkText, levelLabel } from "./PlanCheck.tsx";

/** Made up: a living room with a balcony in front, a cable above the balcony's parapet. */
const house = {
  schema: HOUSE_SCHEMA,
  building: {
    name: "Test",
    floors: [{ id: "eg", name: { en: "Ground floor", de: "Erdgeschoss" }, level: 0 }],
  },
  apartment: {
    rooms: [
      {
        id: "living",
        floorId: "eg",
        name: { en: "Living", de: "Wohnen" },
        use: "living",
        area: { x: 0, y: 0, width: 4, depth: 3 },
      },
      {
        id: "balcony",
        floorId: "eg",
        name: { en: "Balcony", de: "Balkon" },
        area: { x: 0, y: 3, width: 4, depth: 1.5 },
      },
    ],
    openings: [
      {
        id: "out",
        floorId: "eg",
        kind: "door",
        roomIds: ["living", "balcony"],
        start: { x: 1.5, y: 3 },
        end: { x: 2.4, y: 3 },
      },
    ],
  },
  household: { devices: [] },
  routes: [
    {
      id: "cable",
      kind: "electrical",
      floorId: "eg",
      run: "wall",
      height: 2.3,
      points: [
        { x: 0, y: 3 },
        { x: 0, y: 4.5 },
        { x: 2, y: 4.5 },
      ],
    },
  ],
} as unknown as House;

const raw = /\{\w+\}|\b(check|hint|report)\.[a-z]/;

describe("words of the plan check", () => {
  it("names every level and profile in English and German, never a raw key", () => {
    for (const language of ["en", "de"] as const) {
      const t = createTranslator(language);
      for (const level of ["error", "unusual", "profile"] as const) {
        const label = levelLabel(t, { level } as PlanCheck);
        expect(label).not.toMatch(raw);
      }
      for (const profile of ["barrier-free", "outlets", "workplace"] as const)
        expect(
          levelLabel(t, { level: "profile", hint: { profile } } as unknown as PlanCheck),
        ).not.toMatch(raw);
    }
  });

  it("finds the cable above the balcony's parapet and says so (#786)", () => {
    const check = checkResult(house).open.find((c) => c.code === "route-off-wall");
    expect(check?.level).toBe("error");
    expect(check?.ids).toEqual(["cable", "balcony"]);
    expect(checkPlace(house, check!)).toHaveLength(4);
    const de = checkText(createTranslator("de"), "de", house, check!);
    expect(de).toBe(
      "Erdgeschoss: Eine Leitung (Strom) in „Balkon“ läuft 2,30 m über dem Boden, wo keine so hohe Wand steht, etwa über der Brüstung eines Balkons, neben einem Kniestock oder quer durch den Raum. Leg sie an einer so hohen Wand entlang, unter der Oberkante der niedrigen Wand oder im Boden.",
    );
    const en = checkText(createTranslator("en"), "en", house, check!);
    expect(en).toMatch(/^Ground floor: A line \(Power\) in “Balcony” runs 2\.30 m above the floor/);
    expect(en).not.toMatch(raw);
  });
});
