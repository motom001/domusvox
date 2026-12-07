import { describe, expect, it } from "vitest";
import demo from "../../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import type { House } from "@domusvox/core";
import { createTranslator } from "../i18n/index.ts";
import { heatTargets, isEmitter, roomsHeat } from "./texts.ts";

const house = demo as unknown as House;

describe("heating texts (#478)", () => {
  it("knows radiators, towel radiators and infrared panels by their element", () => {
    expect(isEmitter("building_services:panel_radiator")).toBe(true);
    expect(isEmitter("building_services:towel_radiator")).toBe(true);
    expect(isEmitter("building_services:infrared_panel")).toBe(true);
    expect(isEmitter("sofa")).toBe(false);
  });

  it("offers surfaces and radiators as what a loop heats, in plan words", () => {
    const labels = heatTargets(house, "de", createTranslator("de")).map((x) => x.label);
    expect(labels).toContain("Fußbodenheizung · Küche");
    expect(labels).toContain("Heizkörper 1 · Badezimmer");
  });

  it("says in one line per room how it gets warm", () => {
    const rooms = roomsHeat(house, "de", createTranslator("de"));
    expect(rooms.find((r) => r.roomId === "living-room")?.lines).toEqual([
      "Fußbodenheizung (Verteiler Erdgeschoss, Schleifen 1, 2)",
      "Kaminofen",
    ]);
    expect(rooms.find((r) => r.roomId === "kitchen")?.lines).toEqual([
      "Fußbodenheizung (Verteiler Erdgeschoss, Schleife 3)",
    ]);
    expect(rooms.find((r) => r.roomId === "bedroom")?.lines).toEqual([
      "Heizkörper 1 (Heizkörper Obergeschoss)",
    ]);
    expect(rooms.find((r) => r.roomId === "landing")?.lines).toEqual([]);
  });
});
