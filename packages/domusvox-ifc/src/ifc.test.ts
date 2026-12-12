import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readIfc } from "./ifc.ts";
import { parseStep, StepError } from "./step.ts";

/* eslint-disable security/detect-non-literal-fs-filename -- fixed test files */
const FLAT = readFileSync(new URL("./fixtures/made-up-flat.ifc", import.meta.url), "utf8");
const MAGICPLAN = readFileSync(
  new URL("./fixtures/made-up-magicplan.ifc", import.meta.url),
  "utf8",
);
/* eslint-enable security/detect-non-literal-fs-filename */
const bytes = (text: string) => new TextEncoder().encode(text);

describe("readIfc", () => {
  it("takes over the storey, spaces, walls, doors and windows", () => {
    const result = readIfc(bytes(FLAT), "made-up-flat.ifc");
    if (!result.ok) throw new Error(result.error);
    const { house } = result;

    expect(house.building.name).toBe("Made-up flat");
    expect(house.building.floors).toEqual([{ id: "ground", name: "Ground floor", level: 0 }]);
    expect(result.floors).toEqual([
      { name: "Ground floor", rooms: 2, walls: 5, doors: 1, windows: 1, devices: 0 },
    ]);

    // The long name of a space wins over its number; north is up on the plan.
    const kitchen = house.apartment.rooms.find((r) => r.name === "Kitchen");
    expect(kitchen).toMatchObject({
      use: "kitchen",
      area: { x: 0, y: 0, width: 3, depth: 5 },
      provenance: { origin: "plan" },
    });

    const walls = house.apartment.walls ?? [];
    const inner = walls.find((w) => w.thickness === 0.115);
    expect(inner).toMatchObject({ start: { x: 3, y: 5 }, end: { x: 3, y: 0 }, height: 2.6 });
    expect(inner?.roomIds).toHaveLength(2);
    // The south wall (y 0 in the model) lies at the bottom of the plan.
    expect(walls.find((w) => w.start.y === 5 && w.end.y === 5)?.thickness).toBe(0.24);

    const openings = house.apartment.openings ?? [];
    // The door fills an opening of the inner wall: 885 mm wide, 2 m up from the south.
    expect(openings.find((o) => o.kind === "door")).toMatchObject({
      wallId: inner?.id,
      start: { x: 3, y: 3 },
      end: { x: 3, y: 2.115 },
      height: 2.01,
    });
    // The window has no link to its wall; the nearest wall takes it.
    expect(openings.find((o) => o.kind === "window")).toMatchObject({
      start: { x: 5, y: 5 },
      end: { x: 6.2, y: 5 },
      height: 1.3,
      sillHeight: 0.9,
    });

    expect(result.leftOut).toEqual([{ kind: "furniture", count: 1, names: ["Table"] }]);
  });

  it("reads lengths in the model's unit", () => {
    const inMetres = FLAT.replace(".MILLI.", "$");
    const result = readIfc(bytes(inMetres), "x.ifc");
    if (!result.ok) throw new Error(result.error);
    const south = result.house.apartment.walls?.find((w) => w.start.y === w.end.y);
    expect(Math.abs((south?.end.x ?? 0) - (south?.start.x ?? 0))).toBe(8000);
  });

  it("marks a model from magicplan as a scan", () => {
    const result = readIfc(bytes(MAGICPLAN), "Scan.ifc");
    if (!result.ok) throw new Error(result.error);
    expect(result.house.apartment.walls?.[0]?.provenance).toEqual({ origin: "scan" });
  });

  it("explains what it cannot read", () => {
    expect(readIfc(bytes("hello"), "x.ifc")).toEqual({ ok: false, error: "not-ifc" });
    expect(readIfc(bytes("ISO-10303-21;\nDATA;\n#1=IFCWALL('x;\n"), "x.ifc")).toEqual({
      ok: false,
      error: "broken",
    });
    const header = FLAT.slice(0, FLAT.indexOf("DATA;") + 5);
    expect(readIfc(bytes(`${header}\nENDSEC;\nEND-ISO-10303-21;\n`), "x.ifc")).toEqual({
      ok: false,
      error: "empty",
    });
  });
});

describe("parseStep", () => {
  it("reads values, typed values, complex entities and string escapes", () => {
    const m = parseStep(
      [
        "ISO-10303-21;",
        "DATA;",
        "#1=IFCSPACE('a',$,'K\\X2\\00FC\\X0\\che',*,.T.,(1.5,-2.E-1),IFCLABEL('It''s'));",
        "/* a comment */",
        "#2=(IFCA(1)IFCB(#1));",
        "ENDSEC;",
      ].join("\n"),
    );
    expect(m.get(1)?.args).toEqual([
      "a",
      null,
      "Küche",
      null,
      { enum: "T" },
      [1.5, -0.2],
      { type: "IFCLABEL", value: "It's" },
    ]);
    expect(m.get(2)?.type).toBe("IFCA+IFCB");
  });

  it("refuses text that is no STEP file", () => {
    expect(() => parseStep("hello")).toThrow(StepError);
  });
});
