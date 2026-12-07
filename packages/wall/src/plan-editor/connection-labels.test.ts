import { describe, expect, it } from "vitest";
import { setSwitchLights, type House } from "@domusvox/core";
import demo from "../../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { createTranslator } from "../i18n/index.ts";
import { editorConnections } from "./connection-labels.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

describe("connections handed to the editor (#464)", () => {
  it("names a circuit by its breaker label and name, and the target in plan words", () => {
    const all = editorConnections(house(), "en", createTranslator("en"));
    const kitchen = all.find((c) => c.id === "circuit-kitchen>kitchen");
    expect(kitchen).toMatchObject({ kind: "electrical" });
    expect(kitchen?.label).toMatch(/^F\d+ Kitchen sockets → Kitchen \(whole room\)$/u);
  });

  it("speaks German and lists switch → light", () => {
    const h = setSwitchLights(house(), "hallway-light", ["kitchen-light"]);
    const de = editorConnections(h, "de", createTranslator("de"));
    expect(de.find((c) => c.id === "circuit-kitchen>kitchen")?.label).toContain("Küche Steckdosen");
    expect(de.some((c) => c.id === "hallway-light>kitchen-light")).toBe(true);
  });

  it("leaves out links inside the box", () => {
    const ids = editorConnections(house(), "en", createTranslator("en"))
      .filter((c) => c.kind === "electrical")
      .map((c) => c.id);
    expect(ids.every((id) => id.includes(">"))).toBe(true);
    expect(ids.some((id) => id.startsWith("rcd-"))).toBe(false);
  });

  it("names heating links by their parts: manifold and loop number to the heated room", () => {
    const de = editorConnections(house(), "de", createTranslator("de"));
    expect(de.find((c) => c.id === "manifold-ground-floor:3>surface-kitchen")).toEqual({
      id: "manifold-ground-floor:3>surface-kitchen",
      label: "Verteiler Erdgeschoss · 3 → Küche",
      kind: "heating",
    });
  });

  it("names network devices on both ends", () => {
    const link = editorConnections(house(), "en", createTranslator("en")).find(
      (c) => c.id === "router-to-switch",
    );
    expect(link?.kind).toBe("network");
    expect(link?.label).not.toContain("laundry-");
  });

  it("names water fittings and the part a pipe feeds (#557)", () => {
    const pipe = editorConnections(house(), "de", createTranslator("de")).find(
      (c) => c.id === "water-pipe-washer",
    );
    expect(pipe?.kind).toBe("water");
    expect(pipe?.label.startsWith("Ventil Erdgeschoss → ")).toBe(true);
  });
});
