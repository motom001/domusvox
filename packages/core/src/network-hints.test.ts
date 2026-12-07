import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import type { Furniture, House } from "./model.ts";
import { checkPlace, isSocket, networkHints, suggestPlace } from "./network-hints.ts";
import { networkOf, putNetworkDevice, removeNetworkLink } from "./network.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;
const ground = (h: House) => h.building.floors.find((f) => f.level === 0)?.id ?? "";
const roomOf = (h: House, use: string) => h.apartment.rooms.find((r) => r.use === use);

describe("network hints (#467 step 9)", () => {
  it("names rooms no box reaches and boxes that are not linked or placed", () => {
    const h = house();
    const hints = networkHints(h);
    // The demo router reaches the ground floor; upstairs is out of reach through the slab.
    const unreached = hints.filter((x) => x.kind === "no_coverage").map((x) => x.roomId);
    expect(unreached).not.toContain(roomOf(h, "kitchen")?.id);
    const lonely = removeNetworkLink(h, "router-to-switch");
    expect(networkHints(lonely)).toContainEqual({ kind: "not_linked", deviceId: "laundry-switch" });
    const unplaced = putNetworkDevice(h, {
      id: "ap-x",
      name: { en: "AP" },
      role: "access_point",
      radios: [{ band: 5, channel: 36 }],
    });
    expect(networkHints(unplaced)).toContainEqual({ kind: "not_placed", deviceId: "ap-x" });
  });

  it("warns when two boxes near each other share a channel", () => {
    const h = house();
    const router = networkOf(h).devices.find((d) => d.role === "router");
    const kitchen = roomOf(h, "kitchen");
    const next = putNetworkDevice(h, {
      id: "ap-kitchen",
      name: { en: "AP kitchen" },
      role: "access_point",
      roomId: kitchen?.id ?? "",
      position: { x: (kitchen?.area.x ?? 0) + 1, y: (kitchen?.area.y ?? 0) + 1 },
      radios: [
        { band: 2.4, channel: 4 },
        { band: 5, channel: 44 },
      ],
    });
    expect(networkHints(next)).toContainEqual({
      kind: "same_channel",
      band: 2.4,
      channel: router?.radios?.find((r) => r.band === 2.4)?.channel ?? 0,
      deviceIds: [router?.id ?? "", "ap-kitchen"],
    });
    expect(networkHints(next).some((x) => x.kind === "same_channel" && x.band === 5)).toBe(false);
  });
});

describe("checking a place for a tablet (#472)", () => {
  const withSocket = (h: House, x: number, y: number, roomId: string): House => {
    const socket: Furniture = {
      id: "socket-test",
      roomId,
      category: "other",
      element: "electrical:socket",
      footprint: [
        { x, y },
        { x: x + 0.08, y },
        { x: x + 0.08, y: y + 0.02 },
        { x, y: y + 0.02 },
      ],
      height: 0.1,
    };
    return {
      ...h,
      apartment: { ...h.apartment, furniture: [...(h.apartment.furniture ?? []), socket] },
    };
  };

  it("says how good Wi-Fi is and how far the next socket is", () => {
    const h = house();
    const living = roomOf(h, "living");
    if (!living) throw new Error("no living room");
    const corner = { x: living.area.x + 0.4, y: living.area.y + 0.4 };
    const next = withSocket(h, living.area.x + 2.2, living.area.y + 0.05, living.id);
    const check = checkPlace(next, ground(next), corner, { wifi: true, power: true });
    expect(check.roomId).toBe(living.id);
    expect(check.wifi).not.toBe("good");
    expect(check.socket).toBeGreaterThan(1.5);
    expect(check.fine).toBe(false);
    expect(isSocket({ element: "electrical:socket" })).toBe(true);
  });

  it("suggests a better place nearby, or nothing when the place is fine", () => {
    const h = house();
    const living = roomOf(h, "living");
    if (!living) throw new Error("no living room");
    const at = {
      x: living.area.x + living.area.width - 0.4,
      y: living.area.y + living.area.depth - 0.4,
    };
    const next = withSocket(h, at.x - 2.5, at.y, living.id);
    const suggestion = suggestPlace(next, ground(next), at, { wifi: false, power: true });
    expect(suggestion?.socket).toBeLessThanOrEqual(1.5);
    expect(suggestion?.moved).toBeLessThanOrEqual(1.5);
    expect(
      suggestPlace(next, ground(next), { x: at.x - 2, y: at.y }, { wifi: false, power: true }),
    ).toBeUndefined();
  });
});
