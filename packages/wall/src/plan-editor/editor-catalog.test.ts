import type { ElementType, PackageManifest } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import type { PackageRecord } from "../packages/archive.ts";
import {
  EDITOR_CATALOG_LIMIT,
  editorCatalog,
  elementDoors,
  packageColourKey,
} from "./editor-catalog.ts";

const texts = (en: string, de: string) => ({ en, de });
const glb = (n: number) => new Uint8Array([n, 1, 2, 3]);

function element(key: string, extra: Partial<ElementType> = {}): ElementType {
  return {
    key,
    category: "storage",
    names: texts(`${key} en`, `${key} de`),
    spoken: texts(key, key),
    size: { width: 1, depth: 0.585, height: 2.36 },
    placement: { rule: "at-wall" },
    model: `models/${key}.glb`,
    ...extra,
  };
}

function record(id: string, elements: ElementType[], files: Record<string, Uint8Array>) {
  return {
    id,
    version: "1.0.0",
    publisher: "domusvox",
    manifest: {
      name: texts("Home furniture", "Möbel fürs Zuhause"),
      licence: "CC0-1.0",
      source: "https://github.com/motom001/domusvox-registry",
    } as unknown as PackageManifest,
    elements,
    files,
    sha256: "",
    installed: "",
  } as PackageRecord;
}

const url = (bytes: Uint8Array) => `blob:https://home.test/${String(bytes[0])}`;
const hash = (bytes: Uint8Array) => Promise.resolve(String(bytes[0]).padStart(64, "0"));

describe("the packages' furniture inside openPlan3D (#200)", () => {
  it("offers each element with a model in the person's language, sized in centimetres", async () => {
    const wardrobe = element("wardrobe", {
      variants: [
        { key: "closed", names: texts("Closed", "Geschlossen"), model: "models/wardrobe.glb" },
        { key: "mirror", names: texts("Mirror", "Spiegel"), model: "models/wardrobe-mirror.glb" },
      ],
      colours: [
        {
          slot: "front",
          names: texts("Front", "Front"),
          options: [{ key: "oak", names: texts("Oak", "Eiche"), value: "#c8a165" }],
        },
      ],
    });
    const entries = await editorCatalog(
      [
        record("furniture_home", [wardrobe], {
          "models/wardrobe.glb": glb(1),
          "models/wardrobe-mirror.glb": glb(2),
        }),
      ],
      "de",
      url,
      hash,
    );
    expect(entries.map((e) => [e.id, e.name])).toEqual([
      ["furniture_home:wardrobe", "wardrobe de"],
    ]);
    expect(entries[0]).toMatchObject({
      category: "Möbel fürs Zuhause",
      width: 100,
      depth: 58.5,
      height: 236,
      model: "blob:https://home.test/1",
      license: "CC0-1.0",
      sourceUrl: "https://github.com/motom001/domusvox-registry",
      colors: [{ slot: "front", name: "Front", options: [{ name: "Eiche", color: "#c8a165" }] }],
      // Its looks go along with the element, the first being its own model (#203).
      variants: [
        { key: "closed", name: "Geschlossen", model: "blob:https://home.test/1" },
        { key: "mirror", name: "Spiegel", model: "blob:https://home.test/2" },
      ],
    });
    expect(entries[0]?.variants?.[1]?.sha256).toBe("2".padStart(64, "0"));
  });

  it("hands over the parts people switch on or off (#237)", async () => {
    const stool = element("bar_stool", {
      optional: [{ node: "backrest", names: texts("Backrest", "Rückenlehne"), on: false }],
    });
    const [entry] = await editorCatalog(
      [record("furniture_home", [stool], { "models/bar_stool.glb": glb(5) })],
      "de",
      url,
      hash,
    );
    expect(entry?.parts).toEqual([{ node: "backrest", name: "Rückenlehne", on: false }]);
    expect(entry?.variants).toBeUndefined();
  });

  it("leaves out what openPlan3D draws itself, parts of the building and pieces without a model", async () => {
    const entries = await editorCatalog(
      [
        record("basis", [element("sofa"), element("bookcase")], {
          "models/sofa.glb": glb(1),
          "models/bookcase.glb": glb(2),
        }),
        record(
          "elements",
          [
            element("door", { category: "door" }),
            element("niche", { placement: { rule: "in-wall" } }),
            element("box", { model: undefined } as unknown as Partial<ElementType>),
            element("missing"),
          ],
          { "models/door.glb": glb(3), "models/niche.glb": glb(4) },
        ),
      ],
      "en",
      url,
      hash,
    );
    expect(entries.map((e) => e.id)).toEqual(["basis:bookcase"]);
  });

  it("makes one address per model file and stops at openPlan3D's limit", async () => {
    const shared = glb(7);
    const many = Array.from({ length: EDITOR_CATALOG_LIMIT + 5 }, (_, i) =>
      element(`piece${String(i)}`, { model: "models/shared.glb" }),
    );
    let made = 0;
    const entries = await editorCatalog(
      [record("lots", many, { "models/shared.glb": shared })],
      "en",
      (bytes) => {
        made++;
        return url(bytes);
      },
      hash,
    );
    expect(entries).toHaveLength(EDITOR_CATALOG_LIMIT);
    expect(made).toBe(1);
  });

  it("finds the colour key of a colour openPlan3D shows (#203)", () => {
    const wardrobe = element("wardrobe", {
      colours: [
        {
          slot: "front",
          names: texts("Front", "Front"),
          options: [
            { key: "white", names: texts("White", "Weiß"), value: "#f2f1ed" },
            { key: "oak", names: texts("Oak", "Eiche"), value: "#C8A57A" },
          ],
        },
      ],
    });
    const key = packageColourKey([record("furniture_home", [wardrobe], {})]);
    expect(key("furniture_home:wardrobe", "front", "#c8a57a")).toBe("oak");
    expect(key("furniture_home:wardrobe", "body", "#c8a57a")).toBeUndefined();
    expect(key("furniture_home:wardrobe", "front", "#123456")).toBeUndefined();
  });
});

describe("the doors of a cupboard go to the plan with their swing", () => {
  const swing = (node: string, open: number) =>
    ({ node, names: texts(node, node), motion: "swing", axis: "y", open }) as const;
  const slide = (node: string, open: number) =>
    ({ node, names: texts(node, node), motion: "slide", axis: "x", open }) as const;

  it("names the hinge side of each door, left to right", () => {
    expect(elementDoors({ moving: [swing("door_2", 100), swing("door_1", -100)] })).toEqual({
      swing: ["left", "right"],
    });
  });

  it("counts sliding doors", () => {
    expect(
      elementDoors({ moving: [slide("panel_right", -0.56), slide("panel_left", 0.56)] }),
    ).toEqual({
      slide: 2,
    });
  });

  it("leaves out a stove's small door, drawers and pieces without doors", () => {
    expect(elementDoors({ moving: [swing("door", -100)] })).toBeUndefined();
    expect(
      elementDoors({
        moving: [
          { node: "drawer_1", names: texts("d", "d"), motion: "slide", axis: "z", open: 0.35 },
        ],
      }),
    ).toBeUndefined();
    expect(elementDoors({})).toBeUndefined();
  });

  it("hands them to openPlan3D with the piece", async () => {
    const cabinet = element("office_cabinet", {
      moving: [swing("door_1", -100), swing("door_2", 100)],
    });
    const [entry] = await editorCatalog(
      [record("furniture_home", [cabinet], { "models/office_cabinet.glb": glb(1) })],
      "de",
      url,
      hash,
    );
    expect(entry?.doors).toEqual({ swing: ["left", "right"] });
  });
});
