import { describe, expect, it } from "vitest";
import { detectPlanFile, PLAN_SOURCES, zipEntryNames } from "./plan-import.ts";

declare const TextEncoder: new () => { encode(input: string): Uint8Array };
const text = (s: string) => new TextEncoder().encode(s);

/** A ZIP with the given files stored (not compressed), enough for reading names. */
function zip(files: Record<string, string>): Uint8Array {
  const parts: number[] = [];
  const central: number[] = [];
  const u16 = (out: number[], v: number) => out.push(v & 0xff, (v >> 8) & 0xff);
  const u32 = (out: number[], v: number) => {
    u16(out, v & 0xffff);
    u16(out, (v >>> 16) & 0xffff);
  };
  const names = Object.keys(files);
  for (const name of names) {
    const nameBytes = text(name);
    const data = text(files[name] ?? "");
    const offset = parts.length;
    u32(parts, 0x04034b50);
    u16(parts, 20);
    u16(parts, 0);
    u16(parts, 0);
    u32(parts, 0);
    u32(parts, 0);
    u32(parts, data.length);
    u32(parts, data.length);
    u16(parts, nameBytes.length);
    u16(parts, 0);
    parts.push(...nameBytes, ...data);
    u32(central, 0x02014b50);
    u16(central, 20);
    u16(central, 20);
    u16(central, 0);
    u16(central, 0);
    u32(central, 0);
    u32(central, 0);
    u32(central, data.length);
    u32(central, data.length);
    u16(central, nameBytes.length);
    u16(central, 0);
    u16(central, 0);
    u16(central, 0);
    u16(central, 0);
    u32(central, 0);
    u32(central, offset);
    central.push(...nameBytes);
  }
  const start = parts.length;
  const end: number[] = [];
  u32(end, 0x06054b50);
  u16(end, 0);
  u16(end, 0);
  u16(end, names.length);
  u16(end, names.length);
  u32(end, central.length);
  u32(end, start);
  u16(end, 0);
  return new Uint8Array([...parts, ...central, ...end]);
}

describe("zipEntryNames", () => {
  it("lists the names without unpacking", () => {
    expect(zipEntryNames(zip({ Home: "x", "Home.xml": "<home/>", "model/1": "" }))).toEqual([
      "Home",
      "Home.xml",
      "model/1",
    ]);
  });

  it("is empty for anything that is no ZIP or a broken one", () => {
    expect(zipEntryNames(text("hello"))).toEqual([]);
    expect(zipEntryNames(zip({ a: "b" }).subarray(0, 20))).toEqual([]);
  });
});

describe("detectPlanFile", () => {
  it("knows a Sweet Home 3D home by its Home.xml", () => {
    expect(detectPlanFile(zip({ Home: "", "Home.xml": "<home/>" }), "flat.sh3d")).toEqual({
      format: "sh3d",
      source: "sweethome3d",
    });
  });

  it("knows an old Sweet Home 3D home without Home.xml only by its name", () => {
    expect(detectPlanFile(zip({ Home: "" }), "flat.sh3d")?.format).toBe("sh3d");
    expect(detectPlanFile(zip({ Home: "" }), "flat.zip")).toBeUndefined();
  });

  it("knows a Floorplanner export ZIP and a bare FML file", () => {
    expect(detectPlanFile(zip({ "project.fml": "{}", "1.jpg": "" }))?.format).toBe("fml");
    const fml = { id: 1, floors: [{ name: "Ground", designs: [{ walls: [] }] }] };
    expect(detectPlanFile(text(JSON.stringify(fml)))).toEqual({
      format: "fml",
      source: "floorplanner",
    });
  });

  it("knows FML wrapped as a project and in its older XML form", () => {
    const wrapped = { project: { floors: [{ designs: [] }] } };
    expect(detectPlanFile(text(JSON.stringify(wrapped)))?.format).toBe("fml");
    expect(detectPlanFile(text("<?xml version='1.0'?><project/>"), "flat.fml")?.format).toBe("fml");
    expect(detectPlanFile(text("<?xml version='1.0'?><project/>"), "flat.xml")).toBeUndefined();
  });

  it("knows 3D Floorplan and openPlan3D files", () => {
    const fp3d = { schemaVersion: 1, building: { floors: [] } };
    expect(detectPlanFile(text(JSON.stringify(fp3d)))?.format).toBe("floorplan3d");
    expect(detectPlanFile(text(JSON.stringify({ walls: [], doors: [] })))?.format).toBe(
      "openplan3d",
    );
    expect(detectPlanFile(text(JSON.stringify({ floors: [{ walls: [] }] })))?.format).toBe(
      "openplan3d",
    );
    expect(detectPlanFile(zip({ "web.json": "{}" }))?.format).toBe("openplan3d");
  });

  it("knows scans, 3D models, CAD and BIM files", () => {
    expect(detectPlanFile(zip({ "Room.usdc": "" }), "room.usdz")?.format).toBe("usdz");
    expect(detectPlanFile(text("glTF\u0002\u0000\u0000\u0000"))?.format).toBe("gltf");
    expect(detectPlanFile(zip({ "scene.gltf": "{}", "scene.bin": "" }))?.format).toBe("gltf");
    expect(detectPlanFile(text("ISO-10303-21;\nHEADER;\n"))).toEqual({ format: "ifc" });
    expect(detectPlanFile(text("  0\nSECTION\n  2\nHEADER\n"))?.format).toBe("dxf");
    expect(detectPlanFile(text("AC1032\u0000\u0000"))?.format).toBe("dwg");
    expect(detectPlanFile(zip({ "plan.dxf": "" }))?.format).toBe("dxf");
  });

  it("names magicplan as the maker where the file says so", () => {
    const ifc =
      "ISO-10303-21;\nHEADER;\nFILE_NAME('a.ifc','2026-12-12',(''),(''),'magicplan','','');\n";
    expect(detectPlanFile(text(ifc))).toEqual({ format: "ifc", source: "magicplan" });
  });

  it("knows pictures and printed plans", () => {
    expect(detectPlanFile(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))?.format).toBe("image");
    expect(detectPlanFile(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.format).toBe("image");
    expect(detectPlanFile(text("%PDF-1.7\n"))?.format).toBe("pdf");
    expect(detectPlanFile(text('<svg xmlns="http://www.w3.org/2000/svg"/>'))?.format).toBe("image");
  });

  it("goes by the content, not by the name", () => {
    expect(detectPlanFile(text("%PDF-1.7\n"), "plan.json")?.format).toBe("pdf");
  });

  it("says nothing about what it does not know", () => {
    expect(detectPlanFile(new Uint8Array())).toBeUndefined();
    expect(detectPlanFile(text("just some words"))).toBeUndefined();
    expect(detectPlanFile(text("{ broken"))).toBeUndefined();
    expect(detectPlanFile(text(JSON.stringify({ hello: 1 })))).toBeUndefined();
    expect(detectPlanFile(zip({ "notes.txt": "" }))).toBeUndefined();
  });
});

describe("PLAN_SOURCES", () => {
  it("lists every way to start once", () => {
    const ids = PLAN_SOURCES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
