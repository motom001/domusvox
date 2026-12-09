import { linePlan, type House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import demo from "../../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { durationOf, homeColour, sourceWatts, strokeOf, wireFlow } from "./flow-look.ts";
import { arrowOf, BOX_W, columnsFor, lineLayout } from "./line-layout.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

const plan = () => {
  const p = linePlan(house(), "hallway-board");
  if (!p) throw new Error("no plan");
  return p;
};

describe("the single-line diagram's layout (#658)", () => {
  it("puts the feed, chain and sources on top, the groups under the busbar", () => {
    const layout = lineLayout(plan(), 1200);
    const at = (key: string) => layout.boxes.find((b) => b.key === key);
    expect(at("feed")?.y).toBe(0);
    expect(at("main-switch")?.y).toBe(0);
    expect(at("source-solar-roof")?.y).toBe(0);
    expect(at("source-home-battery")?.x).toBeGreaterThan(at("source-solar-roof")?.x ?? 0);
    expect(at("rcd-1")?.y).toBeGreaterThan(layout.buses[0]?.y ?? 0);
    // The breakers stand under their RCD, indented.
    expect(at("breaker-kitchen")?.x).toBeGreaterThan(at("rcd-1")?.x ?? 0);
    expect(at("breaker-cooker")?.y).toBeGreaterThan(at("breaker-kitchen")?.y ?? 0);
    expect(layout.width).toBe(1200);
  });

  it("wraps the groups onto another busbar instead of growing sideways", () => {
    const narrow = lineLayout(plan(), 300);
    expect(columnsFor(300)).toBe(1);
    expect(narrow.buses).toHaveLength(2);
    expect(narrow.wires.some((w) => w.key === "bus-1")).toBe(true);
    const wide = lineLayout(plan(), 1200);
    expect(wide.buses).toHaveLength(1);
  });

  it("draws each source's line towards the busbar, with an arrow halfway", () => {
    const wire = lineLayout(plan(), 1200).wires.find((w) => w.flow === "source:solar-roof");
    if (!wire) throw new Error("no wire");
    const arrow = arrowOf(wire);
    expect(arrow?.dy).toBe(1);
    expect(arrow?.dx).toBe(0);
    expect(BOX_W).toBeGreaterThan(100);
  });
});

describe("how the power looks (#658)", () => {
  const h = house();

  it("colours by where the power comes from", () => {
    expect(homeColour({ grid: 1000, solar: 200, battery: 0, home: 1200 })).toBe("grid");
    expect(homeColour({ grid: -500, solar: 3000, battery: -1500, home: 1000 })).toBe("solar");
    expect(homeColour({ grid: 0, solar: 0, battery: 800, home: 800 })).toBe("battery");
    expect(homeColour({ grid: 0, solar: 0, battery: 0, home: 0 })).toBe("idle");
  });

  it("runs the grid line backwards when feeding in, and charges the battery from the sun", () => {
    const flow = { grid: -2000, solar: 5000, battery: -2000, home: 1000 };
    const per = sourceWatts(h, flow, new Map(), true);
    expect(per.get("solar-roof")).toBe(5000);
    expect(per.get("home-battery")).toBe(-2000);
    expect(wireFlow("grid", flow, per, h)).toEqual({ watts: -2000, colour: "solar" });
    expect(wireFlow("source:home-battery", flow, per, h)).toEqual({
      watts: -2000,
      colour: "solar",
    });
    expect(wireFlow("home", flow, per, h)).toMatchObject({ watts: 1000, unmeasured: true });
  });

  it("moves thicker and faster with more power", () => {
    expect(strokeOf(6000)).toBeGreaterThan(strokeOf(500));
    expect(durationOf(6000)).toBeLessThan(durationOf(500));
    expect(strokeOf(-6000)).toBe(strokeOf(6000));
  });
});
