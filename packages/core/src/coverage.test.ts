import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import {
  BAND_FACTOR,
  coverageGrid,
  coverageLevel,
  coverageScene,
  defaultTxPower,
  roomCoverage,
  signalAt,
  signalFrom,
  transmittersOf,
  wallMaterialOf,
  type Transmitter,
} from "./coverage.ts";
import type { House, Wall } from "./model.ts";
import { putNetworkDevice } from "./network.ts";
import { parseHouse } from "./validate.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

const levels = (h: House, floorId: string, extra: Transmitter[] = [], band: 2.4 | 5 = 5) => {
  const scene = coverageScene(h, floorId, band);
  return Object.fromEntries(
    roomCoverage(scene, h, [...transmittersOf(h, band), ...extra]).map((r) => [r.roomId, r.level]),
  );
};

const wall = (roomIds: string[], thickness?: number): Wall => ({
  id: "w",
  floorId: "ground-floor",
  roomIds,
  start: { x: 0, y: 0 },
  end: { x: 1, y: 0 },
  ...(thickness !== undefined && { thickness }),
});

describe("Wi-Fi coverage (#469)", () => {
  it("names levels from the signal", () => {
    expect([-50, -62, -65, -75, -90].map((d) => coverageLevel(d))).toEqual([
      "good",
      "good",
      "enough",
      "weak",
      "none",
    ]);
  });

  it("guesses a wall's material from thickness and position unless it is given", () => {
    expect(wallMaterialOf(wall(["a"]))).toBe("brick");
    expect(wallMaterialOf(wall(["a"], 0.1))).toBe("wood");
    expect(wallMaterialOf(wall(["a", "b"], 0.1))).toBe("drywall");
    expect(wallMaterialOf(wall(["a", "b"], 0.12))).toBe("brick");
    expect(wallMaterialOf(wall(["a", "b"], 0.175))).toBe("sand_lime");
    expect(wallMaterialOf({ ...wall(["a", "b"], 0.1), material: "concrete" })).toBe("concrete");
  });

  it("takes the radios of the demo router as transmitters, on their band", () => {
    expect(transmittersOf(house(), 5)).toEqual([
      { id: "laundry-router", floorId: "ground-floor", position: { x: 9.4, y: 7.3 }, txPower: 20 },
    ]);
    expect(transmittersOf(house(), 6)).toEqual([]);
  });

  it("loses signal with distance and through walls; a door lets more through", () => {
    const h = house();
    const scene = coverageScene(h, "ground-floor", 5);
    const tx: Transmitter = {
      id: "t",
      floorId: "ground-floor",
      position: { x: 2.45, y: 6.5 },
      txPower: 20,
    };
    const near = signalFrom(scene, tx, { x: 2.45, y: 7.5 });
    const throughDoor = signalFrom(scene, tx, { x: 2.45, y: 3.5 });
    const throughWall = signalFrom(scene, tx, { x: 1.0, y: 3.5 });
    expect(near).toBeGreaterThan(throughDoor);
    expect(throughDoor).toBeGreaterThan(throughWall);
    expect(signalAt(scene, [], { x: 1, y: 1 })).toBe(-Infinity);
  });

  it("finds the far rooms weaker than the laundry, and a second access point helps", () => {
    const h = house();
    const before = levels(h, "ground-floor");
    expect(before.laundry).toBe("good");
    expect(["weak", "none"]).toContain(before["living-room"]);
    const trial: Transmitter = {
      id: "trial",
      floorId: "ground-floor",
      position: { x: 3.6, y: 7.2 },
      txPower: 20,
    };
    const after = levels(h, "ground-floor", [trial]);
    expect(["good", "enough"]).toContain(after["living-room"]);
  });

  it("reaches further at 2.4 GHz than at 5 GHz", () => {
    const h = house();
    const scene5 = coverageScene(h, "ground-floor", 5);
    const scene24 = coverageScene(h, "ground-floor", 2.4);
    const p = { x: 1, y: 1 };
    expect(signalAt(scene24, transmittersOf(h, 2.4), p)).toBeGreaterThan(
      signalAt(scene5, transmittersOf(h, 5), p),
    );
  });

  it("counts the slab to the floor above, less for a wooden one", () => {
    const h = house();
    const tx = transmittersOf(h, 5);
    const p = { x: 9, y: 7 };
    const up = signalAt(coverageScene(h, "upper-floor", 5), tx, p);
    const same = signalAt(coverageScene(h, "ground-floor", 5), tx, p);
    expect(same - up).toBeGreaterThan(18);
    const wooden: House = {
      ...h,
      building: {
        ...h.building,
        floors: h.building.floors.map((f) =>
          f.id === "upper-floor" ? { ...f, slabMaterial: "wood" } : f,
        ),
      },
    };
    expect(signalAt(coverageScene(wooden, "upper-floor", 5), tx, p)).toBeGreaterThan(up);
    expect(() => parseHouse(wooden)).not.toThrow();
  });

  it("fills a grid over the floor fast enough to recompute while dragging", () => {
    const h = putNetworkDevice(house(), {
      id: "ap",
      name: "AP",
      role: "access_point",
      roomId: "hallway",
      position: { x: 2, y: 6 },
      radios: [{ band: 5 }],
    });
    const scene = coverageScene(h, "ground-floor", 5);
    const tx = transmittersOf(h, 5);
    const started = Date.now();
    const grid = coverageGrid(scene, h, tx);
    const took = Date.now() - started;
    expect([grid.columns, grid.rows]).toEqual([100, 80]);
    expect(grid.values).toHaveLength(8000);
    expect(Number.isFinite(grid.values[0])).toBe(true);
    expect(took).toBeLessThan(1000);
  });
});

describe("DECT range (#531)", () => {
  it("has its own levels: a handset hears weaker signals than Wi-Fi needs", () => {
    expect(coverageLevel(-75, 5)).toBe("weak");
    expect(coverageLevel(-80, 5)).toBe("none");
    expect(coverageLevel(-80, "dect")).toBe("enough");
    expect(coverageLevel(-95, "dect")).toBe("none");
    expect(defaultTxPower("dect")).toBe(24);
    expect(BAND_FACTOR.dect).toBeLessThan(BAND_FACTOR[2.4]);
  });
});
