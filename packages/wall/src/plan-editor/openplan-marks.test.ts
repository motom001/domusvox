import { describe, expect, it } from "vitest";
import { checkPlausibility, HOUSE_SCHEMA, type House } from "@domusvox/core";
import { createTranslator } from "../i18n/index.ts";
import { createDemoHouse } from "@domusvox/demo-house";
import { reachOverlay } from "./reach-overlay.ts";
import { escapeMarks, hintMarks, onFloor, planMarks, withoutOldOutlines } from "./OpenPlan3D.tsx";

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

describe("escape routes layer (#759)", () => {
  const t = createTranslator("en");

  it("leads from the demo house's bedrooms to the stairs and on through the front door", () => {
    const all = escapeMarks(createDemoHouse(), undefined, false, t, "en");
    const marks = all.filter((m) => m.tone === "escape");
    expect(marks.every((m) => !m.closed)).toBe(true);
    // The hallway downstairs has no smoke alarm: that stretch is red, named once (#770).
    const red = all.filter((m) => m.tone === "problem");
    expect(red.length).toBeGreaterThan(0);
    expect(red.filter((m) => m.label).map((m) => [m.label, m.level])).toEqual([
      ["No smoke alarm", 0],
    ]);
    expect(marks.map((m) => [m.id, m.level])).toEqual([
      ["escape-bedroom", 1],
      ["escape-childrens-room", 1],
      ["escape-stairs-ground-floor", 0],
    ]);
  });

  it("marks in red where furniture narrows the way", () => {
    const house = createDemoHouse();
    const hall = house.apartment.rooms.find((r) => r.id === "landing");
    expect(hall).toBeDefined();
    if (!hall) return;
    const { x, y, width, depth } = hall.area;
    const horizontal = width >= depth;
    // A cupboard along the landing that leaves 0.5 m.
    const deep = (horizontal ? depth : width) - 0.5;
    const footprint = horizontal
      ? [
          { x: x + 0.1, y },
          { x: x + width - 0.1, y },
          { x: x + width - 0.1, y: y + deep },
          { x: x + 0.1, y: y + deep },
        ]
      : [
          { x, y: y + 0.1 },
          { x: x + deep, y: y + 0.1 },
          { x: x + deep, y: y + depth - 0.1 },
          { x, y: y + depth - 0.1 },
        ];
    const narrowed = {
      ...house,
      apartment: {
        ...house.apartment,
        furniture: [
          ...(house.apartment.furniture ?? []),
          { id: "cupboard", roomId: "landing", category: "wardrobe", footprint, height: 2 },
        ],
      },
    };
    const red = escapeMarks(narrowed, undefined, false, t, "en").filter(
      (m) => m.tone === "problem" && m.id.startsWith("escape-narrow"),
    );
    expect(red).toMatchObject([{ id: "escape-narrow-landing", level: 1, label: "only 0.50 m" }]);
  });
});

describe("calm hints while drawing (openPlan3D #201)", () => {
  const t = createTranslator("en");

  it("puts a dot with one line why on every open finding, none on a sound house", () => {
    const house = createDemoHouse();
    expect(hintMarks(house, undefined, t)).toEqual([]);
    const without = {
      ...house,
      apartment: {
        ...house.apartment,
        furniture: (house.apartment.furniture ?? []).filter((f) => f.category !== "smokeAlarm"),
      },
    };
    const hints = hintMarks(without, undefined, t);
    expect(hints.length).toBeGreaterThan(0);
    for (const hint of hints) {
      expect(hint).toMatchObject({ tone: "hint", severity: "unusual", label: "No smoke alarm" });
      // One point only, so an editor without hints drops it.
      expect(hint.points).toHaveLength(1);
    }
  });
});

describe("reach of help (#769, #770, #771)", () => {
  const words = {
    room: (s: number | undefined) => (s === undefined ? "none" : `${String(Math.round(s))} s`),
  };

  it("paints nothing while the house has none of the kind", () => {
    expect(reachOverlay(createDemoHouse(), "extinguisher", undefined, words).grids).toEqual([]);
  });

  it("rings a fire extinguisher in the hallway, lighter further away", () => {
    const house = createDemoHouse();
    const hall = house.apartment.rooms.find((r) => r.id === "hallway");
    if (!hall) throw new Error("no hallway");
    const { x, y } = hall.area;
    const withOne = {
      ...house,
      apartment: {
        ...house.apartment,
        furniture: [
          ...(house.apartment.furniture ?? []),
          {
            id: "extinguisher",
            roomId: "hallway",
            category: "other",
            element: "safety:fire_extinguisher",
            footprint: [
              { x: x + 0.1, y: y + 0.1 },
              { x: x + 0.3, y: y + 0.1 },
              { x: x + 0.3, y: y + 0.3 },
              { x: x + 0.1, y: y + 0.3 },
            ],
            height: 0.6,
          },
        ],
      },
    };
    const overlay = reachOverlay(withOne, "extinguisher", undefined, words);
    const ground = overlay.grids.find((g) => g.floor === 0);
    expect(ground?.cells.some((c) => c === "#1b7a3a73")).toBe(true);
    // No stairs in the demo house: upstairs cannot be reached, so it is all "farther".
    const upper = overlay.grids.find((g) => g.floor === 1);
    expect(new Set(upper?.cells.filter((c) => c !== null))).toEqual(new Set(["#c6282838"]));
    expect(overlay.labels.some((l) => l.floor === 0 && /^\d+ s$/.test(l.text))).toBe(true);
  });
});
