import { describe, expect, it } from "vitest";
import { checkPlausibility, HOUSE_SCHEMA, type House } from "@domusvox/core";
import { createTranslator } from "../i18n/index.ts";
import { onFloor, planMarks, withoutOldOutlines } from "./OpenPlan3D.tsx";

/** Made up: a 10 x 8 m house, the upper floor's bedroom 0.8 m beyond its east side. */
const house: House = {
  schema: HOUSE_SCHEMA,
  building: {
    name: "Test",
    floors: [
      { id: "ground", name: "Ground floor", level: 0 },
      { id: "upper", name: "Upper floor", level: 1 },
    ],
    site: {
      outline: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 8 },
        { x: 0, y: 8 },
      ],
      sources: [],
    },
  },
  apartment: {
    rooms: [
      { id: "bed", floorId: "upper", name: "Bedroom", area: { x: 6, y: 0, width: 4.8, depth: 4 } },
    ],
  },
  household: { devices: [] },
};

describe("marks over openPlan3D", () => {
  const t = createTranslator("en");
  it("draws the house on every floor and the room that sticks out, where it is", () => {
    const findings = checkPlausibility(house);
    expect(findings.find((f) => f.code === "room-outside")).toMatchObject({
      facing: "E",
      rooms: 0.8,
    });
    const marks = planMarks(house, findings, undefined, t, "en");
    expect(marks.filter((m) => m.tone === "frame").map((m) => [m.id, m.level])).toEqual([
      ["house-0", 0],
      ["house-1", 1],
    ]);
    const problem = marks.find((m) => m.tone === "problem");
    expect(problem).toMatchObject({ id: "room-bed", level: 1, closed: true });
    expect(problem?.points).toContainEqual([10.8, 4]);
    expect(problem?.label).toContain("0.8 m");
  });

  it("draws the house on floors outside a flat too, so a floor moved by mistake finds its place", () => {
    const flat: House = { ...house, apartment: { ...house.apartment, floorIds: ["upper"] } };
    const frames = planMarks(flat, [], undefined, t, "en").filter((m) => m.tone === "frame");
    expect(frames.map((m) => m.level)).toEqual([0, 1]);
  });

  it("turns the marks like the plan", () => {
    const turn = { angle: Math.PI / 2, pivot: { x: 0, y: 0 } };
    const frame = planMarks(house, [], turn, t, "en")[0];
    expect(frame?.points[1]?.[0]).toBeCloseTo(0, 6);
    expect(frame?.points[1]?.[1]).toBeCloseTo(10, 6);
  });

  it("drops the parcel lines an earlier visit drew into openPlan3D's project", () => {
    const project = {
      floors: [
        {
          annotations: [{ id: "outline-1-1" }, { id: "mine" }],
          textAnnotations: [{ id: "outline-1-label" }],
        },
      ],
    };
    expect(withoutOldOutlines(project)).toEqual({
      floors: [{ annotations: [{ id: "mine" }], textAnnotations: [] }],
    });
  });
});

describe("opening openPlan3D on the home's floor (#298)", () => {
  it("makes the floor of that level the active one", () => {
    const project = {
      activeFloorId: "g",
      floors: [
        { id: "g", level: 0 },
        { id: "f", level: 1 },
      ],
    };
    expect(onFloor(project, 1)).toEqual({ ...project, activeFloorId: "f" });
    expect(onFloor(project, 4)).toBe(project);
    expect(onFloor(null, 1)).toBeNull();
  });
});
