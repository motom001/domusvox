import { handsetsOf, networkOf, type House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import demo from "../../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import {
  LEVEL_RGBA,
  coveragePixels,
  coverageView,
  levelCounts,
  newDevice,
  placeDevice,
  roomAt,
  attachTo,
  attachedTo,
  setChannel,
  setConnector,
  toggleRadio,
} from "./model.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;
const ground = (h: House) => h.building.floors.find((f) => f.level === 0)?.id ?? "";

describe("network view (#467 steps 5 and 6)", () => {
  it("shows the coverage per room and colours the grid by level", () => {
    const h = house();
    const view = coverageView(h, ground(h), 5, undefined, 0.3);
    expect(view.transmitters).toBeGreaterThan(0);
    expect(view.rooms.length).toBeGreaterThan(0);
    expect(view.before).toBeUndefined();
    const pixels = coveragePixels(view.grid);
    expect(pixels.length).toBe(view.grid.columns * view.grid.rows * 4);
    const levels = levelCounts(view.rooms);
    expect(Object.values(levels).reduce((a, b) => a + b, 0)).toBe(view.rooms.length);
    expect(LEVEL_RGBA.none[3]).toBe(0);
  });

  it("compares before and after with a trial access point", () => {
    const h = house();
    const living = h.apartment.rooms.find((r) => r.use === "living");
    expect(living).toBeDefined();
    const at = {
      x: (living?.area.x ?? 0) + (living?.area.width ?? 0) / 2,
      y: (living?.area.y ?? 0) + (living?.area.depth ?? 0) / 2,
    };
    const view = coverageView(h, ground(h), 5, { floorId: ground(h), position: at }, 0.3);
    const before = new Map(view.before?.map((r) => [r.roomId, r.level]));
    const after = view.rooms.find((r) => r.roomId === living?.id)?.level;
    expect(before.get(living?.id ?? "")).not.toBe("good");
    expect(after).toBe("good");
  });

  it("places a new access point where the plan was tapped, in the room there", () => {
    const h = house();
    const floorId = ground(h);
    const room = h.apartment.rooms.find((r) => r.floorId === floorId);
    const p = { x: (room?.area.x ?? 0) + 0.5, y: (room?.area.y ?? 0) + 0.5 };
    expect(roomAt(h, floorId, p)).toBe(room?.id);
    const made = newDevice(h, "access_point", "Flur AP");
    const placed = placeDevice(made.house, made.id, floorId, p);
    const device = networkOf(placed).devices.find((d) => d.id === made.id);
    expect(device).toMatchObject({ roomId: room?.id, position: p, role: "access_point" });
    expect(device?.radios?.map((r) => r.band)).toEqual([2.4, 5]);
    // Outside every room nothing happens.
    expect(placeDevice(made.house, made.id, floorId, { x: -50, y: -50 })).toBe(made.house);
  });

  it("sets channels and radios by hand, not on boxes from a leading system", () => {
    const h = house();
    const made = newDevice(h, "access_point", "AP");
    let next = setChannel(made.house, made.id, 5, 100);
    next = toggleRadio(next, made.id, 2.4, false);
    const d = networkOf(next).devices.find((x) => x.id === made.id);
    expect(d?.radios).toEqual([{ band: 5, channel: 100, width: 80, txPower: 20 }]);
    expect(
      networkOf(setChannel(next, made.id, 5, undefined)).devices.find((x) => x.id === made.id)
        ?.radios?.[0],
    ).not.toHaveProperty("channel");
    const locked: House = {
      ...next,
      network: {
        ...networkOf(next),
        devices: networkOf(next).devices.map((x) =>
          x.id === made.id ? { ...x, source: { integration: "omada", externalId: "AA" } } : x,
        ),
      },
    };
    expect(setChannel(locked, made.id, 5, 44)).toBe(locked);
  });
});

describe("phones and DECT in the network view (#531)", () => {
  it("turns DECT on at the router and shows its range", () => {
    const h = house();
    const router = networkOf(h).devices.find((d) => d.role === "router")?.id ?? "";
    const withDect = toggleRadio(h, router, "dect", true);
    const radios = networkOf(withDect).devices.find((d) => d.id === router)?.radios ?? [];
    expect(radios.map((r) => r.band)).toEqual([2.4, 5, "dect"]);
    const view = coverageView(withDect, ground(h), "dect", undefined, 0.3);
    expect(view.transmitters).toBe(1);
    expect(view.rooms.some((r) => r.level === "good")).toBe(true);
  });

  it("hangs a handset on a base and a base on a phone socket", () => {
    let h = house();
    const base = newDevice(h, "dect_base", "Base");
    h = base.house;
    expect(networkOf(h).devices.find((d) => d.id === base.id)?.radios).toEqual([{ band: "dect" }]);
    const phone = newDevice(h, "phone", "Kitchen phone");
    h = attachTo(phone.house, phone.id, "dect", base.id);
    expect(handsetsOf(h, base.id).map((d) => d.id)).toEqual([phone.id]);
    expect(attachedTo(h, phone.id, "dect")).toBe(base.id);
    h = attachTo(h, phone.id, "dect", undefined);
    expect(handsetsOf(h, base.id)).toEqual([]);

    const socket = newDevice(h, "socket", "TAE hallway");
    h = setConnector(socket.house, socket.id, "tae_f");
    expect(networkOf(h).devices.find((d) => d.id === socket.id)?.connector).toBe("tae_f");
    h = attachTo(h, base.id, "line", socket.id);
    expect(networkOf(h).links.find((l) => l.to.deviceId === base.id)?.medium).toBe("phone_line");
    // An IP-DECT base on the network instead: the line becomes a cable.
    const router = networkOf(h).devices.find((d) => d.role === "router")?.id ?? "";
    h = attachTo(h, base.id, "line", router);
    const lines = networkOf(h).links.filter(
      (l) => l.to.deviceId === base.id && l.medium !== "dect",
    );
    expect(lines.map((l) => l.medium)).toEqual(["cable"]);
  });
});
