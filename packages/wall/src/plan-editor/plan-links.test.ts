import { describe, expect, it } from "vitest";
import type { House } from "@domusvox/core";
import demo from "../../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { createTranslator } from "../i18n/index.ts";
import { planEquipment, planHref, shownPart } from "./plan-links.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

describe("equipment tied to the floor plan", () => {
  it("lists what stands for a drawn piece, with its page opened on it", () => {
    const h = house();
    const tied: House = {
      ...h,
      electrical: {
        ...h.electrical!,
        boards: h.electrical!.boards.map((b) => ({ ...b, attachedTo: "laundry-gas-boiler" })),
      },
    };
    const all = planEquipment(tied, "de", createTranslator("de"));
    expect(all).toContainEqual({
      partId: "laundry-gas-boiler",
      key: "fuse-box:hallway-board",
      label: "Sicherungskasten: Verteiler Flur",
      href: "./fuse-box.html?board=hallway-board",
    });
    expect(all.find((e) => e.key === "heating:heat-gas-boiler")).toMatchObject({
      partId: "laundry-gas-boiler",
      href: "./heating.html#equipment-heat-gas-boiler",
    });
    // Equipment without a drawn piece has nothing to jump to.
    expect(all.some((e) => e.key === "network:laundry-router")).toBe(false);
  });

  it("opens the floor plan editor on a piece, and reads it back", () => {
    expect(planHref("a b")).toBe("./plan-editor.html?show=a%20b");
    expect(shownPart("?show=a%20b")).toBe("a b");
    expect(shownPart("")).toBeUndefined();
  });
});
