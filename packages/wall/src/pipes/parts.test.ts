import { describe, expect, it } from "vitest";
import demo from "../../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import type { House } from "@domusvox/core";
import { createTranslator } from "../i18n/index.ts";
import { endLabel, pipeEnds, roleText } from "./parts.ts";

const house = demo as unknown as House;

describe("ends of water and gas pipes (#557)", () => {
  it("lists the fittings first, then the pieces water reaches, with their room", () => {
    const ends = pipeEnds(house, "water", "de", createTranslator("de"));
    expect(ends[0]).toEqual({ id: "water-entry", label: "Hausanschluss", group: "fitting" });
    const pieces = ends.filter((e) => e.group === "piece").map((e) => e.id);
    expect(pieces).toContain("guest-wc-sink");
    expect(pieces).toContain("laundry-washer-dryer");
    expect(pieces).not.toContain("living-room-sofa");
    expect(ends.find((e) => e.id === "laundry-washer-dryer")?.label).toBe(
      "Waschmaschine · Waschküche",
    );
  });

  it("names a gas cock as such and an end that is gone plainly", () => {
    const t = createTranslator("de");
    expect(roleText("shutoff", "gas", t)).toBe("Gashahn");
    expect(roleText("shutoff", "water", t)).toBe("Absperrventil");
    expect(endLabel([], "sink-9", t)).toBe("sink-9 (nicht mehr im Grundriss)");
  });
});
