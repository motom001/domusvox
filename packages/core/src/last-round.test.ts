import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { houseState } from "./assistant.ts";
import type { DeviceState } from "./integration.ts";
import { frontDoorOf, lastRound } from "./last-round.ts";
import type { Device, House } from "./model.ts";
import { summarize, unseenOpenings } from "./status.ts";
import { parseHouse } from "./validate.ts";

const demoHouse = (): House => parseHouse(demo);

const withDevices = (house: House, devices: readonly Device[]): House => ({
  ...house,
  household: { ...house.household, devices },
});

const allQuiet = (house: House) =>
  new Map<string, DeviceState>(
    house.household.devices.flatMap((d): [string, DeviceState][] => {
      if (d.kind === "light") return [[d.id, { kind: "light", on: false }]];
      if (d.kind === "window" || d.kind === "door" || d.kind === "gate")
        return [[d.id, { kind: "contact", open: false }]];
      return [];
    }),
  );

describe("windows and doors nothing reports on (#845)", () => {
  it("finds the two windows of the demo house without a contact, not the doors between rooms", () => {
    expect(unseenOpenings(demoHouse()).map((o) => o.id)).toEqual([
      "guest-wc-window-opening",
      "study-window-opening",
    ]);
  });

  it("counts a contact without a window for one window of its room", () => {
    const house = demoHouse();
    const loose = withDevices(
      house,
      house.household.devices.map((d) =>
        d.id === "kitchen-window" ? { id: d.id, roomId: d.roomId, kind: d.kind, name: d.name } : d,
      ),
    );
    expect(unseenOpenings(loose).map((o) => o.id)).not.toContain("kitchen-window-opening");
  });

  it("leaves out the windows of a garage, the house is closed behind them", () => {
    const house = demoHouse();
    const garage: House = {
      ...house,
      apartment: {
        ...house.apartment,
        rooms: house.apartment.rooms.map((r) =>
          r.id === "laundry" ? { ...r, name: { en: "Garage", de: "Garage" } } : r,
        ),
      },
      household: { ...house.household, devices: [] },
    };
    expect(unseenOpenings(garage).map((o) => o.id)).not.toContain("laundry-window-opening");
  });

  it("never lets the assistant say everything is closed", () => {
    const house = demoHouse();
    const quiet = withDevices(
      house,
      house.household.devices.filter((d) => ["window", "door", "light"].includes(d.kind)),
    );
    const state = houseState(quiet, allQuiet(quiet), "en");
    expect(state.allClosedAndOff).toBe(false);
    expect(state.cannotSee).toEqual([
      { kind: "window", room: "Guest toilet" },
      { kind: "window", room: "Study" },
    ]);
  });

  it("knows when nothing reports at all", () => {
    expect(summarize(withDevices(demoHouse(), []), new Map()).watching).toBe(false);
    expect(summarize(demoHouse(), new Map()).watching).toBe(true);
  });
});

describe("the last round (#845)", () => {
  it("starts at the front door and does not send anyone back to it", () => {
    const house = demoHouse();
    expect(frontDoorOf(house)?.id).toBe("front-door-opening");
    const all = withDevices(house, []);
    expect(lastRound(all).stops.map((s) => s.room.id)).not.toContain("hallway");
  });

  it("visits every room once, floor by floor, and tells how long it takes", () => {
    const round = lastRound(withDevices(demoHouse(), []));
    const rooms = round.stops.map((s) => s.room.id);
    expect(new Set(rooms)).toEqual(
      new Set([
        "living-room",
        "kitchen",
        "guest-wc",
        "laundry",
        "bedroom",
        "childrens-room",
        "bathroom",
        "study",
      ]),
    );
    expect(rooms).toHaveLength(8);
    // The stairs are climbed once: the rooms upstairs follow each other.
    const up = round.stops.map((s) => s.room.floorId !== round.stops[0]?.room.floorId);
    expect(up.filter((x, i) => i > 0 && x !== up[i - 1]).length).toBeLessThanOrEqual(2);
    expect(round.stops.find((s) => s.room.id === "living-room")?.openings).toHaveLength(2);
    expect(round.seconds).toBeGreaterThan(30);
    expect(round.seconds).toBeLessThan(300);
  });

  it("keeps a room without a drawn way, but then names no time", () => {
    const house = withDevices(demoHouse(), []);
    const noStairs: House = { ...house, building: { ...house.building, stairs: [] } };
    const round = lastRound(noStairs);
    expect(round.stops).toHaveLength(8);
    expect(round.seconds).toBeUndefined();
  });

  it("is empty when everything reports", () => {
    const house = demoHouse();
    const contacts = ["guest-wc", "study"].map((roomId): Device => ({
      id: `${roomId}-contact`,
      roomId,
      kind: "window",
      name: { en: "Window", de: "Fenster" },
      attachedTo: `${roomId}-window-opening`,
    }));
    const all = withDevices(house, [...house.household.devices, ...contacts]);
    expect(lastRound(all).stops).toEqual([]);
  });
});
