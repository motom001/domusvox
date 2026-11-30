import { readFileSync } from "node:fs";
import { createDemoHouse } from "@domusvox/demo-house";
import { roomsOnFloor, type House } from "@domusvox/core";
import { zipSync } from "three/examples/jsm/libs/fflate.module.js";
import { describe, expect, it } from "vitest";
import { transformFloor } from "./fit.ts";
import { addScan } from "./house.ts";
import { importRoomPlan } from "./index.ts";
import {
  compareWithReport,
  compassOffset,
  describeReport,
  parseScanReport,
  readScanReport,
} from "./report.ts";

// A fictional report in the layout of a floor plan export: one block per room and
// one for the whole scan, which also names an address and a position (made up here).
const CSV = [
  "Room,Key,Value",
  'Entire Roomplan,Address,"1 Example Road, Sampletown"',
  "Entire Roomplan,Latitude,12.3456",
  "Entire Roomplan,Longitude,65.4321",
  "Entire Roomplan,Altitude [mm],123000",
  "Entire Roomplan,Compass direction [deg],120.4",
  "Entire Roomplan,Compass direction uncertainty (1-sigma) [deg],6.5",
  "Entire Roomplan,Total livable floor area [m^2],34.9",
  "Living Room,Floor area [m^2],19.6",
  "Living Room,Ceiling height [mm],2500",
  "Kitchen,Floor area [m^2],13.4",
  "Kitchen,Window dimensions [mm],1200 x 1300",
  "Other 1,Floor area [m^2],1.9",
  "Settings,Units,metric",
].join("\n");

const scan = importRoomPlan(
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed test file
  new Uint8Array(readFileSync(new URL("../fixtures/open-plan.glb", import.meta.url))),
);

function flat(withOutline = true): { house: House; floorId: string } {
  const demo = createDemoHouse();
  const floor = demo.building.floors[0];
  if (!floor) throw new Error("no floor");
  const building = { ...demo.building, floors: [floor] };
  delete building.site;
  const empty: House = {
    ...demo,
    building: withOutline
      ? {
          ...building,
          site: {
            outline: [
              { x: 0, y: 0 },
              { x: 8.6, y: 0 },
              { x: 8.6, y: 4.6 },
              { x: 0, y: 4.6 },
            ],
            sources: [],
          },
        }
      : building,
    apartment: { rooms: [], walls: [], openings: [] },
    household: { devices: [] },
  };
  return {
    house: addScan(empty, scan, { floorId: floor.id, at: { x: 0.3, y: 0.3 } }),
    floorId: floor.id,
  };
}

describe("scan report", () => {
  it("reads the compass and the room areas and nothing else", () => {
    const report = parseScanReport(CSV);
    expect(report).toEqual({
      compass: { degrees: 120.4, uncertainty: 6.5 },
      rooms: [
        { name: "Living Room", label: "livingRoom", area: 19.6 },
        { name: "Kitchen", label: "kitchen", area: 13.4 },
        { name: "Other 1", area: 1.9 },
      ],
      total: 34.9,
    });
    const kept = JSON.stringify(report);
    for (const secret of ["Example", "12.3456", "65.4321", "123000"]) {
      expect(kept).not.toContain(secret);
    }
  });

  it("finds the report in the zip of a floor plan export", () => {
    const zip = zipSync({
      "plan.svg": new TextEncoder().encode("<svg/>"),
      "plan.csv": new TextEncoder().encode(CSV),
    });
    expect(readScanReport(zip).rooms).toHaveLength(3);
    expect(() => readScanReport(zipSync({ "plan.svg": new Uint8Array(1) }))).toThrow(/no CSV/);
    expect(() => parseScanReport("a,b,c\n")).toThrow(/no room areas/);
  });

  it("keeps how far a scanned room is turned from the scan's frame", () => {
    const { house, floorId } = flat();
    expect(roomsOnFloor(house, floorId).map((r) => r.scanTurn)).toEqual([scan.turn, scan.turn]);
    const turned = transformFloor(house, floorId, { angle: Math.PI / 2, offset: { x: 0, y: 0 } });
    expect(roomsOnFloor(turned, floorId)[0]?.scanTurn).toBeCloseTo((scan.turn + 90) % 360, 3);
    // Furniture turns with its room.
    const before = house.apartment.furniture?.[0]?.footprint[0];
    const after = turned.apartment.furniture?.[0]?.footprint[0];
    expect(before).toBeDefined();
    expect(after).toEqual({ x: -(before?.y ?? 0), y: before?.x ?? 0 });
  });

  it("lists rooms whose area differs and checks the compass against the outline", () => {
    const { house, floorId } = flat();
    // A compass a quarter turn off from the plan.
    const report = parseScanReport(CSV.replace("[deg],120.4", "[deg],30.4"));
    const comparison = compareWithReport(house, floorId, report, "de");
    // The fictional flat's kitchen has 11.9 m², the report says 13.4 m².
    expect(comparison.differences).toEqual([{ room: "Küche", plan: 11.9, report: 13.4 }]);
    expect(comparison.missing.map((m) => m.name)).toEqual(["Other 1"]);
    expect(comparison.compass).toEqual({
      state: "turned",
      off: compassOffset(scan.turn, 30.4).off,
    });
    expect(describeReport(comparison, "de")).toEqual([
      `Laut Kompass der Scan-App ist der Plan um etwa ${Math.abs(compassOffset(scan.turn, 30.4).off)}° gedreht.`,
      "Küche: 11,9 m² im Plan, 13,4 m² laut Scan-App.",
      "Die Scan-App nennt Other 1 (1,9 m²), das fehlt im Plan.",
      "Alle Räume: 31,9 m² im Plan, 34,9 m² Wohnfläche laut Scan-App. Der Plan misst bis zur Wandmitte.",
    ]);
  });

  it("trusts the compass only when it is sure and there is an outline", () => {
    // The compass gives the scan's x axis: a plan not turned from the scan whose
    // x axis points east (90°) has its north up.
    expect(compassOffset(0, 90)).toEqual({ state: "agrees", off: 0 });
    expect(compassOffset(30, 120)).toEqual({ state: "agrees", off: 0 });
    expect(compassOffset(30, 30)).toEqual({ state: "turned", off: 90 });
    expect(compassOffset(350, 100)).toEqual({ state: "agrees", off: -20 });
    expect(compassOffset(0, 270)).toEqual({ state: "turned", off: 180 });
    const unsure = parseScanReport(CSV.replace(",6.5", ",40"));
    const { house, floorId } = flat();
    expect(compareWithReport(house, floorId, unsure, "en").compass).toEqual({
      state: "unsure",
      uncertainty: 40,
    });
    const without = flat(false);
    expect(
      compareWithReport(without.house, without.floorId, parseScanReport(CSV), "en").compass,
    ).toEqual({ state: "no-outline" });
  });
});
