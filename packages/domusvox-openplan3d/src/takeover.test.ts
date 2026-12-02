import { HOUSE_SCHEMA, localize, type House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { applyOpenPlan, houseToOpenPlan, readOpenPlan, withEditorExtras } from "./convert.ts";
import { turnPlan } from "./rotate.ts";
const W = (id: string, x1: number, y1: number, x2: number, y2: number) => ({
  id,
  start: { x: x1, y: y1 },
  end: { x: x2, y: y2 },
  thickness: 15,
  height: 250,
});
const walls = [
  W("top", 0, 0, 420, 0),
  W("right", 420, 0, 420, 360),
  W("bot", 420, 360, 0, 360),
  W("left", 0, 0, 0, 470),
  W("low1", 0, 470, 230, 470),
  W("low2", 230, 470, 230, 360),
  W("mid", 0, 150, 420, 150),
  W("v1", 230, 0, 230, 150),
  W("v2", 230, 150, 230, 360),
  W("v3", 100, 150, 100, 360),
];
let n = 0;
const room = (name: string, ws: string[]) => ({
  id: `r${++n}`,
  name,
  walls: ws,
  floorTexture: "",
  area: 0,
});
const project = {
  id: "p",
  name: "x",
  floors: [
    {
      id: "f",
      name: "EG",
      level: 0,
      walls,
      doors: [],
      windows: [],
      rooms: [
        room("Dining Room", ["top", "v1", "mid", "left"]),
        room("Living Room", ["top", "right", "mid", "v1"]),
        room("Bathroom", ["mid", "v3", "bot", "left"]),
        room("Hallway", ["mid", "v2", "bot", "v3"]),
        room("Kitchen", ["mid", "right", "bot", "v2"]),
        room("Hallway", ["bot", "low2", "low1", "left"]),
      ],
      furniture: [
        {
          id: "t",
          catalogId: "dining_table",
          position: { x: 100, y: 70 },
          rotation: 0,
          scale: { x: 1, y: 1, z: 1 },
        },
      ],
    },
  ],
};
const house: House = {
  schema: HOUSE_SCHEMA,
  building: { name: "T", floors: [{ id: "eg", level: 0, name: { en: "G" } }] },
  apartment: {
    rooms: [
      {
        id: "room-1",
        floorId: "eg",
        name: { en: "Living Room" },
        outline: [
          { x: 0, y: 0 },
          { x: 9, y: 0 },
          { x: 9, y: 9 },
          { x: 0, y: 9 },
        ],
        area: { x: 0, y: 0, width: 9, depth: 9 },
      },
    ],
    walls: [],
    openings: [],
  },
  household: { devices: [] },
};
describe("a plan drawn in openPlan3D, laid straight and turned back", () => {
  // Long walls run past several rooms, as people draw them; an old room from before is in the house.
  for (const angle of [0, 0.3]) {
    it(`keeps every room with its name, drops the old one and sizes the furniture (turned ${String(angle)})`, () => {
      const extras = {
        rooms: (
          [
            ["r1", 115, 75],
            ["r2", 325, 75],
            ["r3", 50, 255],
            ["r4", 165, 255],
            ["r5", 325, 255],
            ["r6", 115, 415],
          ] as const
        ).map(([id, x, y]) => ({ id, inside: { x, y } })),
        furniture: [{ id: "t", width: 160, depth: 90, height: 75 }],
      };
      const plan = turnPlan(
        readOpenPlan(withEditorExtras(project, extras)),
        angle ? { angle, pivot: { x: 2, y: 2 } } : undefined,
      );
      const { house: next } = applyOpenPlan(house, plan, {
        newName: (n) => ({ en: `Room ${String(n)}` }),
        language: "en",
      });
      const names = next.apartment.rooms.map((r) => localize(r.name, "en")).sort();
      expect(names).toEqual([
        "Bathroom",
        "Dining Room",
        "Hallway",
        "Hallway",
        "Kitchen",
        "Living Room",
      ]);
      const [table] = next.apartment.furniture ?? [];
      const [a, b, c] = table?.footprint ?? [];
      expect(a && b && Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(1.6, 2);
      expect(b && c && Math.hypot(c.x - b.x, c.y - b.y)).toBeCloseTo(0.9, 2);
    });
  }
});

describe("walls locked in openPlan3D", () => {
  it("come back locked and go out locked again", () => {
    const locked = {
      ...project,
      floors: project.floors.map((f) => ({
        ...f,
        walls: f.walls.map((w) => (w.id === "top" ? { ...w, locked: true } : w)),
      })),
    };
    const { house: next } = applyOpenPlan(house, readOpenPlan(locked), {
      newName: (n) => ({ en: `Room ${String(n)}` }),
      language: "en",
    });
    const all = next.apartment.walls ?? [];
    const top = all.filter((w) => w.start.y === 0 && w.end.y === 0);
    expect(top.length).toBeGreaterThan(0);
    expect(top.every((w) => w.locked === true)).toBe(true);
    expect(all.filter((w) => w.locked).length).toBe(top.length);
    const out = houseToOpenPlan(next);
    expect(out.walls?.filter((w) => w.locked).length).toBe(top.length);
  });
});
