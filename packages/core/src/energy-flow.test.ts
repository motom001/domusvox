import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import {
  electricalOf,
  electricalProblems,
  pruneElectrical,
  putModule,
  putSource,
  removeModule,
  removeSource,
} from "./electrical.ts";
import {
  linePlan,
  liveFlow,
  simulateDay,
  simulationSetup,
  solarPeak,
  stepAt,
  usualUse,
} from "./energy-flow.ts";
import { houseToIfcx } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import type { DeviceState } from "./integration.ts";
import type { Device, House } from "./model.ts";
import { parseHouse } from "./validate.ts";

/** The demo house without its own grid, solar system and battery. */
const house = (): House => {
  const h = JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;
  return (electricalOf(h).sources ?? []).reduce((x, s) => removeSource(x, s.id), h);
};

const meter = (id: string): Device => ({ id, roomId: "hallway", kind: "power", name: id });

/** The demo house with a grid meter, an 8 kWp roof on its own breaker and a 10 kWh battery. */
function solarHouse(): House {
  let h = house();
  h = {
    ...h,
    household: {
      ...h.household,
      devices: [...h.household.devices, meter("p-grid"), meter("p-solar"), meter("p-battery")],
    },
  };
  h = putSource(h, { id: "grid", kind: "grid", connectedTo: "main-switch", measuredBy: "p-grid" });
  h = putSource(h, { id: "roof", kind: "solar", peakPower: 8000, measuredBy: "p-solar" });
  h = putSource(h, {
    id: "battery",
    kind: "battery",
    capacity: 10_000,
    maxPower: 4000,
    measuredBy: "p-battery",
  });
  return h;
}

const states = (entries: Record<string, DeviceState>) => new Map(Object.entries(entries));
const power = (watts: number, percent?: number): DeviceState => ({
  kind: "power",
  watts,
  ...(percent !== undefined && { percent }),
});

describe("power sources in the fuse box (#658)", () => {
  it("pass the checks, and are checked", () => {
    expect(() => parseHouse(solarHouse())).not.toThrow();
    const parts = new Set(["hallway"]);
    expect(
      electricalProblems(
        {
          ...electricalOf(solarHouse()),
          sources: [{ id: "x", kind: "wind", connectedTo: "nope", peakPower: -1 }],
        },
        parts,
      ),
    ).toEqual([
      "electrical.sources[0].kind must be one of grid, solar, battery",
      "electrical.sources[0].connectedTo is unknown",
      "electrical.sources[0].peakPower must be a positive number",
    ]);
  });

  it("lose their module when it is taken off, and their device when it is gone", () => {
    const h = removeModule(solarHouse(), "main-switch");
    expect(electricalOf(h).sources?.find((s) => s.id === "grid")?.connectedTo).toBeUndefined();
    const gone = pruneElectrical({ ...h, household: { ...h.household, devices: [] } });
    expect(electricalOf(gone).sources?.every((s) => s.measuredBy === undefined)).toBe(true);
    const none = ["grid", "roof", "battery"].reduce(removeSource, solarHouse());
    expect(electricalOf(none).sources).toBeUndefined();
  });

  it("come back from IFCX", () => {
    const h = solarHouse();
    const back = ifcxToHouse(Object.values(houseToIfcx(h)), h);
    expect(electricalOf(back).sources).toEqual(electricalOf(h).sources);
    const fresh = ifcxToHouse(Object.values(houseToIfcx(h)));
    expect(
      electricalOf(fresh)
        .sources?.map((s) => s.id)
        .sort(),
    ).toEqual(["battery", "grid", "roof"]);
  });

  it("take the solar modules in the plan when no peak power was entered", () => {
    let h = putSource(house(), { id: "roof", kind: "solar" });
    const panel = (id: string, peakPower: number) => ({
      id,
      roomId: "living-room",
      category: "other" as const,
      footprint: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1.7 },
        { x: 0, y: 1.7 },
      ],
      height: 0.04,
      solar: { peakPower },
    });
    h = { ...h, apartment: { ...h.apartment, furniture: [panel("a", 400), panel("b", 410)] } };
    const roof = electricalOf(h).sources?.[0];
    if (!roof) throw new Error("no source");
    expect(solarPeak(h, roof)).toBe(810);
    expect(solarPeak(h, { ...roof, peakPower: 5000 })).toBe(5000);
  });
});

describe("the flow right now (#658)", () => {
  it("is unknown while no device measures", () => {
    expect(liveFlow(solarHouse(), states({}))).toBeUndefined();
    expect(liveFlow(house(), states({ "p-grid": power(500) }))).toBeUndefined();
  });

  it("feeds into the grid at noon and works out what the house uses", () => {
    const flow = liveFlow(
      solarHouse(),
      states({ "p-grid": power(-2100), "p-solar": power(6000), "p-battery": power(-3000, 62) }),
    );
    expect(flow).toEqual({ grid: -2100, solar: 6000, battery: -3000, home: 900, charge: 62 });
  });

  it("turns a device round that counts the other way", () => {
    let h = solarHouse();
    const battery = electricalOf(h).sources?.find((s) => s.id === "battery");
    if (!battery) throw new Error("no battery");
    h = putSource(h, { ...battery, reversed: true });
    const flow = liveFlow(
      h,
      states({ "p-grid": power(0), "p-solar": power(0), "p-battery": power(-1500) }),
    );
    expect(flow?.battery).toBe(1500);
    expect(flow?.home).toBe(1500);
  });

  it("does not guess the house's use when a value is missing", () => {
    const flow = liveFlow(solarHouse(), states({ "p-grid": power(300), "p-solar": power(1200) }));
    expect(flow).toEqual({ grid: 300, solar: 1200 });
  });
});

describe("the simulated day (#658)", () => {
  const summer = new Date(2026, 5, 21);
  const winter = new Date(2026, 11, 21);

  it("uses what a usual household uses, about 3,500 kWh a year", () => {
    let wh = 0;
    for (let m = 0; m < 1440; m += 15) wh += usualUse(m / 60) / 4;
    expect(wh * 365).toBeGreaterThan(3000_000);
    expect(wh * 365).toBeLessThan(4000_000);
  });

  it("feeds in at noon in summer, charges first and discharges in the evening", () => {
    const steps = simulateDay(simulationSetup(solarHouse()), summer);
    const noon = stepAt(steps, 13 * 60);
    const evening = stepAt(steps, 21 * 60);
    const night = stepAt(steps, 3 * 60);
    // The battery charges before anything is fed in.
    const charging = steps.findIndex((s) => s.battery < 0);
    const feeding = steps.findIndex((s) => s.grid < 0);
    expect(charging).toBeGreaterThan(0);
    expect(charging).toBeLessThan(feeding);
    expect(noon?.solar).toBeGreaterThan(5000);
    expect(noon?.grid).toBeLessThan(0);
    expect(noon?.charge).toBe(100);
    expect(evening?.solar).toBe(0);
    expect(evening?.battery).toBeGreaterThan(0);
    expect(evening?.grid).toBe(0);
    expect(night?.solar).toBe(0);
    for (const s of steps) {
      expect(s.home).toBe(s.grid + s.solar + s.battery);
      expect(s.charge).toBeGreaterThanOrEqual(10);
    }
  });

  it("produces less in winter and draws from the grid without a battery", () => {
    const h = removeSource(solarHouse(), "battery");
    const setup = simulationSetup(h);
    expect(setup.capacity).toBe(0);
    const sum = (d: Date) => simulateDay(setup, d).reduce((a, s) => a + s.solar, 0);
    expect(sum(winter)).toBeLessThan(sum(summer) / 2);
    const night = stepAt(simulateDay(setup, winter), 2 * 60);
    expect(night?.grid).toBe(night?.home);
    expect(night?.charge).toBeUndefined();
  });
});

describe("the single-line diagram of a board (#658)", () => {
  it("brings the feed through the main switch, surge protection beside it, RCDs on the busbar", () => {
    const plan = linePlan(solarHouse(), "hallway-board");
    expect(plan?.grid?.id).toBe("grid");
    expect(plan?.chain.map((m) => m.id)).toEqual(["main-switch"]);
    expect(plan?.side.map((m) => m.id)).toEqual(["surge-protection"]);
    expect(plan?.groups.map((g) => g.module.id)).toEqual(["rcd-1", "rcd-2"]);
    expect(plan?.sources.map((s) => s.id)).toEqual(["roof", "battery"]);
    expect(linePlan(solarHouse(), "nope")).toBeUndefined();
  });

  it("draws the distribution block behind the main switch in the chain", () => {
    let h = putModule(solarHouse(), {
      id: "hlak",
      boardId: "hallway-board",
      row: 0,
      slot: 8,
      width: 4,
      kind: "distribution_block",
      poles: 3,
      crossSection: 25,
      outlets: 4,
      fedBy: "main-switch",
    });
    const e = electricalOf(h);
    h = {
      ...h,
      electrical: {
        ...e,
        modules: e.modules.map((m) => (m.kind === "rcd" ? { ...m, fedBy: "hlak" } : m)),
      },
    };
    const plan = linePlan(h, "hallway-board");
    expect(plan?.chain.map((m) => m.id)).toEqual(["main-switch", "hlak"]);
    expect(plan?.groups.map((g) => g.module.id)).toEqual(["rcd-1", "rcd-2"]);
  });

  it("puts what the main switch feeds on the busbar", () => {
    const h = solarHouse();
    const e = electricalOf(h);
    const fed = {
      ...h,
      electrical: {
        ...e,
        modules: e.modules.map((m) =>
          m.kind === "rcd" || m.kind === "surge" ? { ...m, fedBy: "main-switch" } : m,
        ),
      },
    };
    const plan = linePlan(fed, "hallway-board");
    expect(plan?.chain.map((m) => m.id)).toEqual(["main-switch"]);
    expect(plan?.side.map((m) => m.id)).toEqual(["surge-protection"]);
    expect(plan?.groups.map((g) => g.module.id)).toEqual(["rcd-1", "rcd-2"]);
  });
});
