import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import manifestSchema from "../schema/package-manifest.schema.json" with { type: "json" };
import elementsSchema from "../schema/package-elements.schema.json" with { type: "json" };
import basisElements from "./fixtures/basis/elements.json" with { type: "json" };
import basisManifest from "./fixtures/basis/manifest.json" with { type: "json" };
import homeElements from "./fixtures/furniture_home/elements.json" with { type: "json" };
import homeManifest from "./fixtures/furniture_home/manifest.json" with { type: "json" };
import {
  CONTENT_LICENCES,
  ELEMENT_CATEGORIES,
  PACKAGE_KINDS,
  PACKAGE_LICENCES,
  PLACEMENT_RULES,
  SCAN_CATEGORIES,
  PackageValidationError,
  clampSize,
  elementLooks,
  modelScale,
  MOVING_AXES,
  MOVING_MOTIONS,
  partPoses,
  PART_SIGNALS,
  shownSignals,
  elementsForScanCategory,
  findElement,
  fitsWith,
  packageProblems,
  parseElementPackage,
  parseElementRef,
  parseElementTypes,
  parsePackageManifest,
  placementBehaviour,
  satisfiesVersion,
  symbolProblems,
  type ElementType,
} from "./package.ts";
import { parseHouse } from "./validate.ts";
import { HOUSE_SCHEMA } from "./model.ts";

const ajv = new Ajv2020({ allErrors: true });
const validManifest = ajv.compile(manifestSchema);
const validElements = ajv.compile(elementsSchema);

/** symbols/door.svg from the basis package. */
const DOOR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="3">
  <title>Door</title>
  <line x1="0" y1="100" x2="0" y2="0"/>
  <path d="M0 0 A100 100 0 0 1 100 100" stroke-dasharray="6 4" stroke-width="2"/>
  <line x1="0" y1="100" x2="100" y2="100"/>
</svg>`;

const basis = () =>
  parseElementPackage(
    JSON.parse(JSON.stringify(basisManifest)),
    JSON.parse(JSON.stringify(basisElements)),
  );

const problemsOf = (fn: () => unknown): readonly string[] => {
  try {
    fn();
  } catch (error) {
    if (error instanceof PackageValidationError) return error.problems;
    throw error;
  }
  return [];
};

describe("the basis package from domusvox-registry", () => {
  it("is valid for the JSON Schemas and for the core", () => {
    expect(validManifest(basisManifest), JSON.stringify(validManifest.errors)).toBe(true);
    expect(validElements(basisElements), JSON.stringify(validElements.errors)).toBe(true);
    const { manifest, elements } = basis();
    expect(manifest.id).toBe("basis");
    expect(manifest.kind).toBe("foundation");
    expect(elements).toHaveLength(25);
  });

  it("brings an element for every room scan category", () => {
    const pkg = basis();
    for (const category of SCAN_CATEGORIES) {
      expect(elementsForScanCategory(category, [pkg]).length, category).toBeGreaterThan(0);
    }
  });

  it("has a safe plan symbol", () => {
    const svg = DOOR_SVG;
    expect(symbolProblems(svg)).toEqual([]);
  });
});

describe("the JSON Schemas and the core use the same lists", () => {
  const defs = elementsSchema.$defs.element.properties;
  it("matches kinds, licences, categories, placement rules and scan categories", () => {
    expect(manifestSchema.properties.kind.enum).toEqual([...PACKAGE_KINDS]);
    expect(manifestSchema.properties.licence.enum).toEqual([...PACKAGE_LICENCES]);
    expect(defs.category.enum).toEqual([...ELEMENT_CATEGORIES]);
    expect(defs.placement.properties.rule.enum).toEqual([...PLACEMENT_RULES]);
    expect(defs.scanCategories.items.enum).toEqual([...SCAN_CATEGORIES]);
    expect(defs.licence.enum).toEqual([...CONTENT_LICENCES]);
    expect(defs.moving.items.properties.motion.enum).toEqual([...MOVING_MOTIONS]);
    expect(defs.moving.items.properties.axis.enum).toEqual([...MOVING_AXES]);
    expect(defs.signals.items.properties.signal.enum).toEqual([...PART_SIGNALS]);
  });
});

describe("parsePackageManifest", () => {
  it("ignores unknown fields", () => {
    const manifest = parsePackageManifest({ ...basisManifest, futureField: { a: 1 } });
    expect(manifest).not.toHaveProperty("futureField");
    expect(validManifest({ ...basisManifest, futureField: 1 })).toBe(true);
  });

  it("reads the topics a package brings (#494)", () => {
    const garden = {
      id: "garden",
      name: { en: "Garden", de: "Garten" },
      about: { en: "Plants, beds, watering, rain", de: "Pflanzen, Beete, Bewässerung, Regen" },
      trades: ["water"],
      lineKinds: ["water"],
      catalogCategories: ["landscaping", "pathsLawns", "gardenStructures"],
    };
    const manifest = parsePackageManifest({ ...basisManifest, topics: [garden] });
    expect(manifest.topics).toEqual([
      { ...garden, views: [], barControls: [], package: basisManifest.id },
    ]);
    expect(validManifest({ ...basisManifest, topics: [garden] })).toBe(true);
    expect(parsePackageManifest(basisManifest)).not.toHaveProperty("topics");
  });

  it("rejects a topic without German or with an unknown line kind", () => {
    const problems = problemsOf(() =>
      parsePackageManifest({
        ...basisManifest,
        topics: [
          { id: "garden", name: { en: "Garden" }, about: { en: "x", de: "x" } },
          {
            id: "pond",
            name: { en: "Pond", de: "Teich" },
            about: { en: "x", de: "x" },
            lineKinds: ["koi"],
          },
        ],
      }),
    );
    expect(problems).toEqual([
      'topics[0].name needs "en" and "de"',
      "topics[1].lineKinds[0] must be one of electrical, water, heating, gas, air, ventilation, conduit, network, phone, other",
    ]);
    expect(
      validManifest({
        ...basisManifest,
        topics: [{ id: "garden", name: { en: "Garden" }, about: { en: "x", de: "x" } }],
      }),
    ).toBe(false);
  });

  it("rejects another schema number", () => {
    expect(problemsOf(() => parsePackageManifest({ ...basisManifest, schema: 2 }))).toEqual([
      "schema must be 1; this package needs a newer DomusVox",
    ]);
    expect(validManifest({ ...basisManifest, schema: 2 })).toBe(false);
  });

  it("collects all problems at once", () => {
    const problems = problemsOf(() =>
      parsePackageManifest({
        ...basisManifest,
        id: "Basis",
        publisher: "example.org/",
        version: "1.0",
        licence: "GPL-3.0",
        network: ["example.org"],
        name: { en: "Basics" },
      }),
    );
    expect(problems).toHaveLength(6);
  });

  it("knows add-ons by the dot in their id", () => {
    const addon = { ...basisManifest, id: "basis.colours", extends: "basis" };
    expect(parsePackageManifest(addon).extends).toBe("basis");
    expect(problemsOf(() => parsePackageManifest({ ...addon, extends: null }))).toEqual([
      'extends must be "basis" for the add-on basis.colours',
    ]);
    expect(problemsOf(() => parsePackageManifest({ ...basisManifest, extends: "other" }))).toEqual([
      "extends is only for add-ons (an id with a dot)",
    ]);
  });

  it("refuses paths that leave the package", () => {
    expect(
      problemsOf(() =>
        parsePackageManifest({ ...basisManifest, content: { elements: "../x.json" } }),
      ),
    ).toHaveLength(1);
  });
});

describe("parseElementTypes", () => {
  const sofa = basisElements.elements.find((e) => e.key === "sofa")!;
  const withElement = (patch: Record<string, unknown>) => ({
    schema: 1,
    elements: [{ ...sofa, ...patch }],
  });

  it("ignores unknown fields and rejects another schema number", () => {
    const [element] = parseElementTypes(withElement({ glow: true }));
    expect(element).not.toHaveProperty("glow");
    expect(problemsOf(() => parseElementTypes({ schema: 2, elements: [] }))).toHaveLength(1);
  });

  it("reads a category it does not know yet as other, so newer packages still install", () => {
    const [element] = parseElementTypes(withElement({ category: "sauna" }));
    expect(element?.category).toBe("other");
    expect(problemsOf(() => parseElementTypes(withElement({ category: 7 })))).toHaveLength(1);
    expect(
      problemsOf(() => parseElementTypes(withElement({ category: "Not A Key" }))),
    ).toHaveLength(1);
    const [onTop] = parseElementTypes(
      withElement({ placement: { rule: "on", categories: ["table", "sauna"] } }),
    );
    expect(onTop?.placement.categories).toEqual(["table"]);
  });

  it("checks placement rules, sizes and keys", () => {
    expect(
      problemsOf(() => parseElementTypes(withElement({ placement: { rule: "floating" } }))),
    ).toHaveLength(1);
    expect(
      problemsOf(() => parseElementTypes(withElement({ placement: { rule: "under" } }))),
    ).toEqual(["elements[0].placement.categories must name what it stands under"]);
    expect(
      problemsOf(() => parseElementTypes(withElement({ size: { width: 2, depth: 0, height: 1 } }))),
    ).toHaveLength(1);
    expect(
      problemsOf(() =>
        parseElementTypes(
          withElement({ size: { width: 2, depth: 1, height: 1 }, resize: { width: [0.5, 1] } }),
        ),
      ),
    ).toEqual(["elements[0].resize.width must include the default size 2"]);
    expect(problemsOf(() => parseElementTypes({ schema: 1, elements: [sofa, sofa] }))).toEqual([
      'elements[1].key "sofa" is used more than once',
    ]);
  });
});

describe("renamed keys and missing packages", () => {
  it("follows replaces and names a missing package", () => {
    const pkg = parseElementPackage(
      { ...basisManifest, version: "2.0.0", replaces: { couch: "sofa" } },
      basisElements,
    );
    const found = findElement("basis:couch", [pkg]);
    expect(found.found && found.element.key).toBe("sofa");
    expect(findElement("furniture_kenney:sofa", [pkg])).toEqual({
      found: false,
      packageId: "furniture_kenney",
    });
    expect(findElement(undefined, [pkg])).toEqual({ found: false });
    expect(parseElementRef("basis:sofa")).toEqual({ packageId: "basis", key: "sofa" });
    expect(parseElementRef("sofa")).toBeUndefined();
  });

  it("refuses a rename to a key that does not exist", () => {
    expect(
      problemsOf(() =>
        parseElementPackage({ ...basisManifest, replaces: { couch: "settee" } }, basisElements),
      ),
    ).toHaveLength(1);
  });

  it("keeps a placed piece in the house with its element reference", () => {
    const roomId = "living";
    const withSofa = {
      schema: HOUSE_SCHEMA,
      building: { name: "Test", floors: [{ id: "ground", name: "Ground", level: 0 }] },
      household: { devices: [] },
      apartment: {
        rooms: [
          {
            id: roomId,
            floorId: "ground",
            name: "Living room",
            use: "living",
            area: { x: 0, y: 0, width: 5, depth: 4 },
          },
        ],
        furniture: [
          {
            id: "sofa-1",
            roomId,
            category: "sofa",
            element: "furniture_kenney:sofa_three",
            footprint: [
              { x: 0, y: 0 },
              { x: 2.2, y: 0 },
              { x: 2.2, y: 0.9 },
              { x: 0, y: 0.9 },
            ],
            height: 0.8,
          },
        ],
      },
    };
    const parsed = parseHouse(withSofa);
    expect(parsed.apartment.furniture?.[0]?.element).toBe("furniture_kenney:sofa_three");
    expect(() =>
      parseHouse({
        ...withSofa,
        apartment: {
          ...withSofa.apartment,
          furniture: [{ ...withSofa.apartment.furniture[0], element: "sofa" }],
        },
      }),
    ).toThrow(/package:key/);
  });
});

describe("placement rules as data", () => {
  const pkg = basis();
  const get = (key: string): ElementType => pkg.elements.find((e) => e.key === key)!;
  const chair: ElementType = {
    ...get("chair"),
    placement: { rule: "under", categories: ["table"] },
  };

  it("gives every rule a behaviour", () => {
    expect(placementBehaviour("in-wall").wall).toBe("inside");
    expect(placementBehaviour("at-wall").wall).toBe("back-to");
    expect(placementBehaviour("free").turnsFreely).toBe(true);
    expect(placementBehaviour("on").support).toBe("element");
    expect(placementBehaviour("ceiling").support).toBe("ceiling");
    for (const rule of PLACEMENT_RULES) expect(placementBehaviour(rule)).toBeDefined();
  });

  it("fits a chair under a table only when it is lower", () => {
    const table = get("table");
    expect(fitsWith(chair, table)).toBe(chair.size.height <= table.size.height);
    expect(fitsWith({ ...chair, size: { ...chair.size, height: 2 } }, table)).toBe(false);
    expect(fitsWith(chair, get("bed"))).toBe(false);
    expect(fitsWith(table, chair)).toBe(false);
  });

  it("keeps sizes inside the allowed range", () => {
    const door = get("door");
    expect(clampSize(door, { width: 3 }).width).toBe(door.resize!.width![1]);
    expect(clampSize(door, { depth: 0.5 }).depth).toBe(door.size.depth);
  });
});

describe("versions", () => {
  it.each([
    ["0.6.0", ">=0.4.0", true],
    ["0.3.9", ">=0.4.0", false],
    ["1.4.2", "^1.2.0", true],
    ["2.0.0", "^1.2.0", false],
    ["0.4.9", "^0.4.1", true],
    ["0.5.0", "^0.4.1", false],
    ["1.2.9", "~1.2.0", true],
    ["1.3.0", "~1.2.0", false],
    ["1.5.0", ">=1.0.0 <2.0.0", true],
    ["3.0.0", "^1.0.0 || ^3.0.0", true],
    ["0.6.0-next.3", ">=0.6.0", false],
    ["0.6.0-next.3", ">=0.5.0", true],
    ["1.0.0", "*", true],
  ])("%s in %s is %s", (version, range, expected) => {
    expect(satisfiesVersion(version, range)).toBe(expected);
  });

  it("says what stands between a package and installation", () => {
    const furniture = parsePackageManifest({
      ...basisManifest,
      id: "furniture_kenney",
      kind: "furniture",
      domusvox: ">=0.6.0",
      dependencies: { basis: ">=1.0.0" },
    });
    const installedBasis = parsePackageManifest(basisManifest);
    expect(packageProblems(furniture, "0.6.1", [installedBasis])).toEqual([]);
    expect(packageProblems(furniture, "0.5.0", [])).toEqual([
      "needs DomusVox >=0.6.0, this is 0.5.0",
      "needs the package basis >=1.0.0",
    ]);
    const foreign = { ...installedBasis, publisher: "org.example" };
    expect(packageProblems(installedBasis, "0.6.0", [foreign])).toHaveLength(1);
  });
});

describe("plan symbols", () => {
  it.each([
    ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "<script>"],
    ['<svg xmlns="http://www.w3.org/2000/svg"><rect onclick="x()"/></svg>', "onclick"],
    ['<svg xmlns="http://www.w3.org/2000/svg"><a href="https://x"><rect/></a></svg>', "<a>"],
    ['<svg xmlns="http://www.w3.org/2000/svg"><foreignObject/></svg>', "foreignObject"],
    ['<svg xmlns="http://www.w3.org/2000/svg"><text>Hi</text></svg>', "<text>"],
    ['<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(https://x/y)"/></svg>', "fill"],
    ['<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:red"/></svg>', "style"],
    ['<!DOCTYPE svg [<!ENTITY x "y">]><svg/>', "DOCTYPE"],
  ])("refuses %s", (svg, part) => {
    expect(symbolProblems(svg).join(" ")).toContain(part);
  });

  it("stays fast on hostile input", () => {
    const start = Date.now();
    symbolProblems("<svg " + "a".repeat(30000));
    symbolProblems("<" + " ".repeat(30000));
    symbolProblems(":".repeat(30000));
    expect(Date.now() - start).toBeLessThan(500);
  });

  it("skips comments and the XML declaration", () => {
    expect(
      symbolProblems('<?xml version="1.0"?><!-- a <script> --><svg><rect width="1"/></svg>'),
    ).toEqual([]);
  });
});

describe("3D models", () => {
  const sofa = basisElements.elements.find((e) => e.key === "sofa");
  it("reads the light and the detailed model and how they fit", () => {
    const [element] = parseElementTypes({
      schema: 1,
      elements: [
        {
          ...sofa,
          model: "models/sofa.glb",
          modelDetailed: "models/detailed/sofa.glb",
          modelFit: "uniform",
        },
      ],
    });
    expect(element).toMatchObject({
      model: "models/sofa.glb",
      modelDetailed: "models/detailed/sofa.glb",
      modelFit: "uniform",
    });
    expect(
      problemsOf(() =>
        parseElementTypes({ schema: 1, elements: [{ ...sofa, model: "https://x/sofa.glb" }] }),
      ),
    ).toHaveLength(1);
    expect(
      problemsOf(() =>
        parseElementTypes({ schema: 1, elements: [{ ...sofa, modelFit: "squash" }] }),
      ),
    ).toHaveLength(1);
  });

  it("scales a model to the placed size", () => {
    const model = { width: 1, depth: 0.5, height: 1 };
    const size = { width: 2, depth: 1, height: 1 };
    expect(modelScale({}, model, size)).toEqual({ x: 2, y: 1, z: 2 });
    expect(modelScale({ modelFit: "uniform" }, model, size)).toEqual({ x: 1, y: 1, z: 1 });
  });
});

describe("variants and colours (#203)", () => {
  it("reads furniture_home from domusvox-registry", () => {
    expect(validManifest(homeManifest), JSON.stringify(validManifest.errors)).toBe(true);
    expect(validElements(homeElements), JSON.stringify(validElements.errors)).toBe(true);
    const elements = parseElementTypes(homeElements);
    const wardrobe = elements.find((e) => e.key === "wardrobe")!;
    expect(wardrobe.variants?.map((v) => v.key)).toEqual([
      "closed",
      "mirror",
      "mirror_top",
      "glass",
      "glass_top",
    ]);
    expect(wardrobe.colours?.map((c) => c.slot)).toEqual(["body", "front"]);
  });

  it("gives the chosen look, and the defaults for unknown choices", () => {
    const wardrobe = parseElementTypes(homeElements).find((e) => e.key === "wardrobe")!;
    expect(elementLooks(wardrobe)).toMatchObject({
      model: "models/wardrobe-closed.glb",
      colours: { body: "#f2f1ed", front: "#f2f1ed" },
    });
    expect(
      elementLooks(wardrobe, { variant: "mirror_top", colours: { front: "oak", body: "nope" } }),
    ).toMatchObject({
      model: "models/wardrobe-mirror-top.glb",
      colours: { body: "#f2f1ed", front: "#c8a57a" },
    });
    expect(elementLooks(wardrobe, { variant: "gone" }).model).toBe("models/wardrobe-closed.glb");
  });

  it("refuses a first variant other than the model, repeated keys and bad colours", () => {
    const base = homeElements.elements.find((e) => e.key === "wardrobe")!;
    const broken = {
      schema: 1,
      elements: [
        {
          ...base,
          model: "models/other.glb",
          colours: [
            {
              slot: "front",
              names: { en: "F", de: "F" },
              options: [{ key: "x", names: { en: "X", de: "X" }, value: "red" }],
            },
          ],
        },
      ],
    };
    const problems = problemsOf(() => parseElementTypes(broken));
    expect(problems.join("\n")).toMatch(/variants\[0\] is the default/);
    expect(problems.join("\n")).toMatch(/must be a colour/);
  });
});

describe("moving parts (#213)", () => {
  const stove = () => parseElementTypes(homeElements).find((e) => e.key === "wood_stove")!;

  it("reads doors and drawers from furniture_home", () => {
    expect(stove().moving?.map((m) => [m.node, m.motion, m.axis, m.open])).toEqual([
      ["door", "swing", "y", -100],
      ["ash_drawer", "slide", "z", 0.25],
    ]);
    const sideboard = parseElementTypes(homeElements).find((e) => e.key === "sideboard")!;
    expect(sideboard.moving).toHaveLength(4);
  });

  it("poses the parts for closed, tilted and open, and by how far a gate is open", () => {
    const tiltTurn = [
      {
        node: "sash",
        names: { en: "Sash", de: "Flügel" },
        motion: "swing" as const,
        axis: "y" as const,
        open: 90,
      },
      {
        node: "sash",
        names: { en: "Sash", de: "Flügel" },
        motion: "tilt" as const,
        axis: "x" as const,
        open: -12,
      },
    ];
    const values = (state: Parameters<typeof partPoses>[1]) =>
      partPoses(tiltTurn, state).map((p) => p.value);
    expect(values({ kind: "contact", open: false })).toEqual([0, 0]);
    expect(values({ kind: "contact", open: true, tilted: true })).toEqual([0, -12]);
    expect(values({ kind: "contact", open: true })).toEqual([90, 0]);
    expect(values({ kind: "contact", open: true, position: 50 })).toEqual([45, 0]);
    expect(partPoses(undefined, { kind: "contact", open: true })).toEqual([]);
  });

  it("refuses unknown motions, zero moves, long slides and repeated motions", () => {
    const base = homeElements.elements.find((e) => e.key === "wood_stove")!;
    const part = { node: "door", names: { en: "D", de: "T" }, axis: "y" };
    const broken = {
      schema: 1,
      elements: [
        {
          ...base,
          moving: [
            { ...part, motion: "spin", open: 10 },
            { ...part, motion: "swing", open: 0 },
            { ...part, node: "drawer", motion: "slide", open: 7 },
            { ...part, motion: "swing", open: 90 },
            { ...part, motion: "swing", open: -90 },
          ],
        },
      ],
    };
    const text = problemsOf(() => parseElementTypes(broken)).join("\n");
    expect(text).toMatch(/needs a motion/);
    expect(text).toMatch(/other than 0, up to 180 degrees/);
    expect(text).toMatch(/up to 5 metres/);
    expect(text).toMatch(/each motion once/);
  });
});

describe("optional parts (#237)", () => {
  const base = () => homeElements.elements.find((e) => e.key === "wood_stove")!;
  const part = (node: string, on: unknown) => ({
    node,
    names: { en: "Backrest", de: "Rückenlehne" },
    on,
  });

  it("reads parts people switch on or off", () => {
    const [element] = parseElementTypes({
      schema: 1,
      elements: [{ ...base(), optional: [part("backrest", true), part("armrests", false)] }],
    });
    expect(element?.optional?.map((o) => [o.node, o.on])).toEqual([
      ["backrest", true],
      ["armrests", false],
    ]);
  });

  it("refuses a part without on, a repeated node and parts without a model", () => {
    const noModel = { ...base(), model: undefined };
    const broken = {
      schema: 1,
      elements: [
        { ...base(), optional: [part("backrest", "yes"), part("seat", true), part("seat", false)] },
        {
          ...noModel,
          key: "no_model",
          variants: undefined,
          moving: undefined,
          colours: undefined,
          optional: [part("backrest", true)],
        },
      ],
    };
    const text = problemsOf(() => parseElementTypes(broken)).join("\n");
    expect(text).toMatch(/on must be true or false/);
    expect(text).toMatch(/node of the model once/);
    expect(text).toMatch(/optional needs a model/);
  });

  it("hides the parts that are off, by default or by the piece's choice", () => {
    const [element] = parseElementTypes({
      schema: 1,
      elements: [{ ...base(), optional: [part("backrest", true), part("armrests", false)] }],
    });
    expect(elementLooks(element!).hidden).toEqual(["armrests"]);
    expect(elementLooks(element!, { parts: { backrest: false, armrests: true } }).hidden).toEqual([
      "backrest",
    ]);
    // a part the package no longer has changes nothing
    expect(elementLooks(element!, { parts: { gone: true } }).hidden).toEqual(["armrests"]);
  });
});

describe("signal parts (#585)", () => {
  const base = () => homeElements.elements.find((e) => e.key === "wood_stove")!;
  const part = (node: string, signal: unknown) => ({
    node,
    signal,
    names: { en: "Bell lights up", de: "Klingel leuchtet" },
  });

  it("reads the parts that light up, and shows them for the bell's state", () => {
    const [element] = parseElementTypes({
      schema: 1,
      elements: [
        { ...base(), signals: [part("bell_ring", "ringing"), part("intercom_talk", "talking")] },
      ],
    });
    expect(element?.signals?.map((s) => [s.node, s.signal])).toEqual([
      ["bell_ring", "ringing"],
      ["intercom_talk", "talking"],
    ]);
    const signals = element?.signals;
    expect(shownSignals(signals, { kind: "doorbell", ringing: false })).toEqual([]);
    expect(shownSignals(signals, { kind: "doorbell", ringing: true })).toEqual(["bell_ring"]);
    expect(shownSignals(signals, { kind: "doorbell", ringing: false, talking: true })).toEqual([
      "intercom_talk",
    ]);
    expect(shownSignals(signals, { kind: "light", on: true })).toEqual([]);
    expect(shownSignals(undefined, { kind: "doorbell", ringing: true })).toEqual([]);
  });

  it("refuses unknown signals, a repeated node and signals without a model", () => {
    const broken = {
      schema: 1,
      elements: [
        {
          ...base(),
          signals: [part("bell", "singing"), part("lamp", "ringing"), part("lamp", "talking")],
        },
        {
          ...base(),
          key: "no_model",
          model: undefined,
          variants: undefined,
          moving: undefined,
          colours: undefined,
          signals: [part("bell", "ringing")],
        },
      ],
    };
    const text = problemsOf(() => parseElementTypes(broken)).join("\n");
    expect(text).toMatch(/signal must be one of ringing, talking/);
    expect(text).toMatch(/node of the model once/);
    expect(text).toMatch(/signals needs a model/);
  });
});
