import { ClimateHistory, summarize, type DeviceState, type House } from "@domusvox/core";
import { createDemoHouse, initialDemoStates } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import {
  airStreams,
  driedRooms,
  heatsOutside,
  loadLowered,
  lowerHeating,
  openByHand,
  openToOutside,
  padValue,
  raiseHeating,
  roomLights,
  roomWarmth,
  saveLowered,
  spills,
  typed,
} from "./facts.ts";
import {
  betterTurned,
  frameOf,
  furniturePaths,
  houseBounds,
  outwards,
  wallLines,
  withoutOpenings,
} from "./shapes.ts";

const house = createDemoHouse();
const states = (changes: Record<string, DeviceState> = {}) =>
  new Map([...initialDemoStates(house), ...Object.entries(changes)]);
const length = (parts: readonly { a: { x: number; y: number }; b: { x: number; y: number } }[]) =>
  parts.reduce((sum, { a, b }) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0);
const opening = (id: string) => house.apartment.openings!.find((o) => o.id === id)!;

describe("the lines of the plan (#850)", () => {
  it("draws the outside of a plan without walls once round, less its doors and windows", () => {
    const { outer } = wallLines(house, "ground-floor");
    // 10 × 8 m around; windows 1.2, 1.2, 0.8 and 1.2 m, front door 1 m, terrace door 2 m.
    expect(length(outer)).toBeCloseTo(36 - 7.4, 5);
  });

  it("knows an inner wall by the rooms on both sides, even if a scan gave each room its own", () => {
    const scanned: House = {
      ...house,
      apartment: {
        ...house.apartment,
        openings: [],
        walls: [
          {
            id: "w",
            floorId: "ground-floor",
            roomIds: ["living-room"],
            start: { x: 6, y: 0 },
            end: { x: 6, y: 5 },
          },
        ],
      },
    };
    const { outer, inner } = wallLines(scanned, "ground-floor");
    expect(outer).toEqual([]);
    expect(length(inner)).toBeCloseTo(5, 5);
  });

  it("cuts a wall only where an opening lies along it", () => {
    const line = { a: { x: 0, y: 0 }, b: { x: 6, y: 0 } };
    const parts = withoutOpenings(line, [opening("living-room-window-opening")]);
    expect(length(parts)).toBeCloseTo(4.8, 5);
    expect(withoutOpenings(line, [opening("front-door-opening")])).toHaveLength(1);
  });

  it("finds the way out of a room", () => {
    const kitchen = house.apartment.rooms.find((r) => r.id === "kitchen");
    expect(outwards(opening("kitchen-window-opening"), kitchen).y).toBeCloseTo(-1);
  });

  it("turns a wide plan on an upright screen and keeps it on a wide one", () => {
    const bounds = houseBounds(house);
    expect(betterTurned(bounds, 800, 900)).toBe(false);
    expect(betterTurned({ ...bounds, width: 14 }, 390, 600)).toBe(true);
    expect(betterTurned(bounds, 1000, 800)).toBe(false);
    const { place, box } = frameOf(bounds, 0, true);
    expect(box.width).toBe(8);
    expect(place({ x: 0, y: 8 })).toEqual({ x: 0, y: 0 });
  });

  it("draws every piece of furniture, whatever its shape", () => {
    const { place } = frameOf(houseBounds(house), 0, false);
    for (const f of house.apartment.furniture ?? [])
      expect(furniturePaths(f, place)).not.toMatch(/NaN|undefined/u);
    const odd = { ...house.apartment.furniture![0]!, footprint: [{ x: 0, y: 0 }] };
    expect(furniturePaths(odd, place)).toBe("M0 0z");
  });
});

describe("light, air and warmth (#850)", () => {
  it("counts the lights of a room", () => {
    expect(roomLights(house, states(), "living-room").on).toBe(1);
    expect(roomLights(house, states(), "kitchen").on).toBe(0);
  });

  it("lets light fall into dark rooms only, and not through a closed door", () => {
    const keys = spills(house, states(), "ground-floor").map((s) => `${s.key} ${s.to.id}`);
    expect(keys).toEqual(["living-room-kitchen-door kitchen", "hallway-guest-wc-door guest-wc"]);
    const door = {
      id: "wc-door",
      roomId: "hallway",
      kind: "door" as const,
      name: "Door",
      attachedTo: "hallway-guest-wc-door",
    };
    const seen: House = {
      ...house,
      household: { ...house.household, devices: [...house.household.devices, door] },
    };
    const closed = states({ "wc-door": { kind: "contact", open: false } });
    expect(spills(seen, closed, "ground-floor").map((s) => s.key)).toEqual([
      "living-room-kitchen-door",
    ]);
    // Air goes on only through a door known to be open.
    const from = opening("kitchen-window-opening");
    expect(airStreams(seen, closed, from)).toHaveLength(1);
  });

  it("shows windows only as open when a sensor says so", () => {
    expect(openToOutside(house, states()).map((o) => o.opening.id)).toEqual([
      "kitchen-window-opening",
    ]);
  });

  it("knows what a thermostat is set to and whether it heats out of the window", () => {
    expect(roomWarmth(house, states(), "bedroom")).toMatchObject({
      celsius: 17.5,
      target: 18,
      heating: true,
    });
    expect(heatsOutside(house, states())).toEqual([]);
    const open = states({ "bedroom-window": { kind: "contact", open: true } });
    expect(heatsOutside(house, open)).toEqual(["bedroom"]);
  });

  it("says when a humid room is dry again", () => {
    const history = new ClimateHistory();
    history.add(states(), 0);
    const dry = states({ "bathroom-humidity": { kind: "humidity", percent: 55 } });
    expect(driedRooms(house, states(), history, 60_000)).toEqual([]);
    expect(driedRooms(house, dry, history, 60_000)).toEqual(["bathroom"]);
    expect(driedRooms(house, dry, history, 4 * 3_600_000)).toEqual([]);
  });
});

describe("leaving and the heating (#850)", () => {
  it("lists what has to be closed by hand", () => {
    const ids = openByHand(house, summarize(house, states())).map((d) => d.id);
    expect(ids).toEqual(["kitchen-window"]);
  });

  it("only ever turns the heating down, and brings back what it was", () => {
    const { commands, before } = lowerHeating(house, states());
    expect(commands).toEqual([
      { deviceId: "bedroom-thermostat", action: "set_temperature", celsius: 17 },
    ]);
    expect(before).toEqual({ "bedroom-thermostat": 18 });
    const at = (target: number) => states({ "bedroom-thermostat": { kind: "thermostat", target } });
    expect(lowerHeating(house, at(16)).commands).toEqual([]);
    expect(raiseHeating(at(17), before)).toEqual([
      { deviceId: "bedroom-thermostat", action: "set_temperature", celsius: 18 },
    ]);
    // Someone set it by hand since: it stays.
    expect(raiseHeating(at(20), before)).toEqual([]);
  });

  it("remembers the way back on this tablet, and reads only numbers", () => {
    const kept = new Map<string, string>();
    const storage = {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    };
    saveLowered("demo", { a: 21 }, storage);
    expect(loadLowered("demo", storage)).toEqual({ a: 21 });
    saveLowered("demo", {}, storage);
    expect(kept.size).toBe(0);
    kept.set("domusvox.glance.lowered.demo", '{"a":"hot","b":20}');
    expect(loadLowered("demo", storage)).toEqual({ b: 20 });
    kept.set("domusvox.glance.lowered.demo", "broken");
    expect(loadLowered("demo", storage)).toEqual({});
  });

  it("takes two digits between 5 and 28", () => {
    expect(typed(typed("", "2"), "1")).toBe("21");
    expect(typed("21", "9")).toBe("9");
    expect(typed("0", "7")).toBe("7");
    expect([padValue(""), padValue("4"), padValue("5"), padValue("28"), padValue("29")]).toEqual([
      undefined,
      undefined,
      5,
      28,
      undefined,
    ]);
  });
});
