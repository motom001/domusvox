import { describe, expect, it } from "vitest";
import { keptNotes, movedNotes, withNotes } from "./kept-notes.ts";

// Measurements and notes drawn in openPlan3D stay when the house changes outside the editor.
const kept = {
  floors: [
    {
      id: "f0",
      level: 0,
      measurements: [{ id: "m1", x1: 0, y1: 0, x2: 300, y2: 0 }],
      annotations: [
        { id: "a1", x1: 0, y1: 100, x2: 0, y2: 400, offset: 40 },
        { id: "outline-1", x1: 0, y1: 0, x2: 1, y2: 1, offset: 0 },
      ],
      textAnnotations: [{ id: "t1", x: 50, y: 50, text: "Heizung tauschen" }],
    },
    { id: "f1", level: 1, measurements: [], annotations: [], textAnnotations: [] },
  ],
};

describe("notes kept through a new plan", () => {
  it("reads the notes of each floor, without the old parcel lines", () => {
    const notes = keptNotes(kept);
    expect(notes).toHaveLength(1);
    expect(notes[0]?.level).toBe(0);
    expect(notes[0]?.annotations.map((a) => a.id)).toEqual(["a1"]);
  });

  it("puts them back on the floor of the same level, each once", () => {
    const fresh = {
      floors: [
        { id: "new0", level: 0, walls: [], measurements: [], annotations: [], textAnnotations: [] },
        { id: "new1", level: 1, walls: [] },
      ],
    };
    const once = withNotes(fresh, keptNotes(kept));
    const twice = withNotes(once, keptNotes(kept)) as typeof kept;
    const ground = twice.floors[0]!;
    expect(ground.measurements.map((m) => m.id)).toEqual(["m1"]);
    expect(ground.annotations.map((a) => a.id)).toEqual(["a1"]);
    expect(ground.textAnnotations.map((t) => t.text)).toEqual(["Heizung tauschen"]);
    expect(twice.floors[1]).toEqual(fresh.floors[1]);
  });

  it("moves them along when the plan is laid straight at another angle", () => {
    const notes = keptNotes(kept);
    expect(movedNotes(notes, undefined, undefined)).toEqual(notes);
    // A quarter turn about the origin: (300, 0) cm goes to (0, 300) cm.
    const [moved] = movedNotes(notes, undefined, { angle: Math.PI / 2, pivot: { x: 0, y: 0 } });
    expect(moved?.measurements[0]).toMatchObject({ x1: 0, y1: 0, x2: 0, y2: 300 });
    expect(moved?.textAnnotations[0]).toMatchObject({ x: -50, y: 50 });
  });
});
