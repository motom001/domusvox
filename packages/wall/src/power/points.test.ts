import { deadModules, parseHouse, type House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import demo from "../../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { countByKind, deadPoints, powerLines, powerPoints } from "./points.ts";
import { hasPower, loadPowerShown, savePowerShown } from "./use-power.ts";

const house = (): House => parseHouse(JSON.parse(JSON.stringify(demo)));

describe("the electrical layer on the floor plan", () => {
  it("shows the lights and appliances of a floor with the label of their breaker", () => {
    const h = house();
    const points = powerPoints(h, "ground-floor", "en");
    const kitchen = points.find((p) => p.id === "kitchen-light");
    expect(kitchen?.kind).toBe("light");
    expect(kitchen?.breakers).toEqual(["F6"]);
    expect(
      points.every(
        (p) => h.apartment.rooms.find((r) => r.id === p.roomId)?.floorId === "ground-floor",
      ),
    ).toBe(true);
    // The fridge hangs on the kitchen's own circuit.
    expect(points.find((p) => p.id === "kitchen-refrigerator")?.breakers).toEqual(["F4"]);
  });

  it("counts the points per kind for the legend, leaving out kinds without any", () => {
    const counts = countByKind(powerPoints(house(), "ground-floor", "en"));
    expect(counts.map(([k]) => k)).not.toContain("box");
    expect(counts.find(([k]) => k === "light")?.[1]).toBe(5);
  });

  it("strikes through what goes dark behind a switched-off RCD", () => {
    const h = house();
    const points = powerPoints(h, "ground-floor", "en");
    const dead = deadPoints(h, points, deadModules(h, new Set(["rcd-1"])));
    expect(dead.has("kitchen-light")).toBe(true);
    expect(dead.has("kitchen-refrigerator")).toBe(true);
    // The laundry light has no breaker entered: it is never counted.
    expect(dead.has("laundry-light")).toBe(false);
    expect(deadPoints(h, points, new Set()).size).toBe(0);
  });

  it("draws only the electrical lines of the floor", () => {
    const h = house();
    const routes = [
      {
        id: "a",
        kind: "electrical",
        floorId: "ground-floor",
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
        ],
        height: 0.3,
      },
      {
        id: "b",
        kind: "water",
        floorId: "ground-floor",
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
        ],
        height: 0.3,
      },
      {
        id: "c",
        kind: "electrical",
        floorId: "upper-floor",
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
        ],
        height: 0.3,
      },
    ] as const;
    expect(powerLines({ ...h, routes }, "ground-floor").map((r) => r.id)).toEqual(["a"]);
  });

  it("is offered only with a fuse box, and remembered on this device", () => {
    const h = house();
    expect(hasPower(h)).toBe(true);
    expect(hasPower({ ...h, electrical: { boards: [], modules: [], circuits: [] } })).toBe(false);
    const kept = new Map<string, string>();
    const storage = {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => {
        kept.set(k, v);
      },
    };
    expect(loadPowerShown(storage)).toBe(false);
    savePowerShown(storage, true);
    expect(loadPowerShown(storage)).toBe(true);
  });
});
