import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { connectionsAt, connectionsOf } from "./connections.ts";
import { schemaProblems } from "./ifcx.ts";
import { houseToIfcx, ifcxPath } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import type { House } from "./model.ts";
import {
  linksOf,
  networkDevicePosition,
  networkOf,
  networkProblems,
  newNetworkId,
  otherEnd,
  pruneNetwork,
  putNetworkDevice,
  putNetworkLink,
  radiosOn,
  removeNetworkDevice,
  removeNetworkLink,
  type NetworkDevice,
  DECT_MAX_HANDSETS,
  isWifiBand,
  maxHandsetsOf,
  networkIfc,
  placedDeviceId,
  placedNetworkDevices,
  storedNetworkOf,
} from "./network.ts";
import { HouseValidationError, parseHouse } from "./validate.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

const accessPoint: NetworkDevice = {
  id: "hallway-ap",
  name: { en: "Access point hallway", de: "Accesspoint Flur" },
  role: "access_point",
  roomId: "hallway",
  attachedTo: "hallway-storage",
  height: 2.4,
  radios: [
    { band: 2.4, channel: 1, width: 20, txPower: 20 },
    { band: 5, channel: 100, width: 80, txPower: 23 },
  ],
  source: { integration: "omada", externalId: "ap-1" },
};

const withAccessPoint = () =>
  putNetworkLink(putNetworkDevice(house(), accessPoint), {
    id: "switch-to-ap",
    from: { deviceId: "laundry-switch", port: "3" },
    to: { deviceId: "hallway-ap" },
    medium: "cable",
    speed: 1000,
    poe: true,
  });

const invalid = (h: unknown) => {
  try {
    parseHouse(h);
    return [];
  } catch (error) {
    if (error instanceof HouseValidationError) return error.problems;
    throw error;
  }
};

describe("the home network (#468)", () => {
  it("is in the demo house: a router and a switch in the laundry", () => {
    const n = networkOf(house());
    expect(n.devices.map((d) => d.role)).toEqual(["router", "switch"]);
    expect(linksOf(house(), "laundry-switch").map((l) => l.id)).toEqual(["router-to-switch"]);
    expect(invalid(house())).toEqual([]);
  });

  it("is empty for a house without one", () => {
    const rest = Object.fromEntries(Object.entries(house()).filter(([k]) => k !== "network"));
    expect(networkOf(rest as unknown as House)).toEqual({ devices: [], links: [] });
  });

  it("adds, replaces and removes devices; removing one takes its links along", () => {
    const h = withAccessPoint();
    expect(networkOf(h).devices.map((d) => d.id)).toEqual([
      "laundry-router",
      "laundry-switch",
      "hallway-ap",
    ]);
    const renamed = putNetworkDevice(h, { ...accessPoint, name: "AP" });
    expect(networkOf(renamed).devices[2]?.name).toBe("AP");
    const gone = removeNetworkDevice(h, "hallway-ap");
    expect(networkOf(gone).links.map((l) => l.id)).toEqual(["router-to-switch"]);
    expect(networkOf(removeNetworkLink(h, "switch-to-ap")).links).toHaveLength(1);
  });

  it("knows the other end of a link and which devices send on a band", () => {
    const h = withAccessPoint();
    const link = linksOf(h, "hallway-ap")[0];
    expect(link && otherEnd(link, "hallway-ap")).toEqual({ deviceId: "laundry-switch", port: "3" });
    expect(radiosOn(h, 2.4).map((r) => [r.device.id, r.radio.channel])).toEqual([
      ["laundry-router", 6],
      ["hallway-ap", 1],
    ]);
    expect(radiosOn(h, 6)).toEqual([]);
  });

  it("finds a device on the plan: its own position, else the middle of its piece", () => {
    const h = withAccessPoint();
    const router = networkOf(h).devices[0];
    expect(router && networkDevicePosition(h, router)).toEqual({ x: 9.4, y: 7.3 });
    const piece = h.apartment.furniture?.find((f) => f.id === "hallway-storage");
    const middle = piece && {
      x: piece.footprint.reduce((s, p) => s + p.x, 0) / piece.footprint.length,
      y: piece.footprint.reduce((s, p) => s + p.y, 0) / piece.footprint.length,
    };
    expect(networkDevicePosition(h, accessPoint)).toEqual(middle);
    expect(networkDevicePosition(h, { ...accessPoint, attachedTo: "gone" })).toBeUndefined();
  });

  it("makes new ids that are not taken", () => {
    let i = 0;
    const steps = [0, 0, 0.5];
    const id = newNetworkId(
      putNetworkDevice(house(), { ...accessPoint, id: "net-000000" }),
      "net",
      () => steps[i++] ?? 0.5,
    );
    expect(id).not.toBe("net-000000");
    expect(id).toMatch(/^net-[0-9a-z]{6}$/);
  });

  it("drops room and plan links to parts that are gone", () => {
    const h = putNetworkDevice(house(), { ...accessPoint, roomId: "gone", attachedTo: "gone" });
    const pruned = networkOf(pruneNetwork(h)).devices.find((d) => d.id === "hallway-ap");
    expect(pruned?.roomId).toBeUndefined();
    expect(pruned?.attachedTo).toBeUndefined();
    expect(pruneNetwork(house())).toEqual(house());
  });

  it("shows its links as connections of the trade network (#464)", () => {
    const h = withAccessPoint();
    expect(connectionsOf(h, "network")).toEqual([
      {
        id: "router-to-switch",
        trade: "network",
        kind: "connectsTo",
        from: { id: "laundry-router", port: "LAN 1" },
        to: { id: "laundry-switch", port: "1" },
        source: { layer: "network", id: "router-to-switch" },
      },
      {
        id: "switch-to-ap",
        trade: "network",
        kind: "connectsTo",
        from: { id: "laundry-switch", port: "3" },
        to: { id: "hallway-ap" },
        source: { layer: "network", id: "switch-to-ap" },
      },
    ]);
    expect(connectionsAt(h, "hallway-ap").map((c) => c.id)).toEqual(["switch-to-ap"]);
  });

  it("names what is wrong", () => {
    const parts = new Set<unknown>(["kitchen"]);
    expect(networkProblems([], parts)).toEqual(["network must be an object"]);
    expect(networkProblems({ devices: [] }, parts)).toEqual(["network.links must be a list"]);
    const problems = networkProblems(
      {
        devices: [
          { id: "kitchen", name: "", role: "modem" },
          {
            id: "ap",
            name: "AP",
            role: "access_point",
            position: { x: 1 },
            height: -1,
            radios: [
              { band: 2.4, channel: 15 },
              { band: 2.4 },
              { band: 3 },
              { band: 5, width: 30, txPower: 99 },
            ],
            source: { integration: "omada" },
          },
        ],
        links: [
          { id: "l1", from: { deviceId: "ap" }, to: { deviceId: "ap", port: "" }, medium: "wifi" },
          {
            id: "l2",
            from: { deviceId: "nope" },
            to: { deviceId: "ap" },
            medium: "cable",
            speed: 0,
            poe: "yes",
          },
        ],
      },
      parts,
    );
    expect(problems).toEqual([
      'network.devices[0].id "kitchen" is used twice',
      "network.devices[0].name is missing",
      "network.devices[0].role must be one of router, switch, access_point, repeater, nas, dect_base, phone, fax, socket, other",
      "network.devices[1].position needs x and y",
      "network.devices[1].height must be metres above the floor",
      "network.devices[1].source needs integration and externalId",
      "network.devices[1].radios[0].channel must be 1 to 14",
      "network.devices[1].radios[1] repeats the 2.4 GHz band",
      "network.devices[1].radios[2].band must be one of 2.4, 5, 6 GHz or dect",
      "network.devices[1].radios[3].width must be one of 20, 40, 80, 160, 320 MHz",
      "network.devices[1].radios[3].txPower must be dBm between -40 and 40",
      "network.links[0].to.port must be text",
      "network.links[0] must connect two different devices",
      "network.links[0].medium must be one of cable, mesh, powerline, dect, phone_line",
      "network.links[1].from.deviceId is unknown",
      "network.links[1].speed must be a positive number of Mbit/s",
      "network.links[1].poe must be true or false",
    ]);
  });

  it("is checked with the house, and its ids must not clash with other parts", () => {
    const h = putNetworkDevice(house(), { ...accessPoint, id: "hallway-board" });
    expect(invalid(h)).toContain('network.devices[2].id "hallway-board" is used twice');
    expect(invalid(withAccessPoint())).toEqual([]);
  });
});

describe("the home network as an IFCX layer (#468)", () => {
  const layers = houseToIfcx(withAccessPoint(), { id: "demo" });
  const data = layers.network.data;
  const at = (kind: string, id: string) =>
    data.find((n) => n.path === ifcxPath(kind, id) && n.attributes);

  it("uses IfcCommunicationsAppliance with predefined types and keeps to the schemas", () => {
    expect(schemaProblems([layers.network])).toEqual([]);
    expect(at("network-device", "laundry-router")?.attributes?.["bsi::ifc::class"]).toMatchObject({
      code: "IfcCommunicationsAppliance",
    });
    expect(at("network-device", "laundry-router")?.attributes?.["domusvox::network"]).toMatchObject(
      { part: "device", predefinedType: "ROUTER" },
    );
    expect(at("network-device", "hallway-ap")?.attributes?.["domusvox::network"]).toMatchObject({
      predefinedType: "NETWORKAPPLIANCE",
    });
  });

  it("hangs devices in their room and names both ends of a link after Brick", () => {
    const laundry = data.find((n) => n.path === ifcxPath("space", "laundry"));
    expect(laundry?.children).toEqual({
      Network_laundry_router: ifcxPath("network-device", "laundry-router"),
      Network_laundry_switch: ifcxPath("network-device", "laundry-switch"),
    });
    const link = at("network-link", "switch-to-ap");
    expect(link?.attributes?.["bsi::ifc::class"]).toMatchObject({ code: "IfcCableSegment" });
    expect(link?.attributes?.["domusvox::connectsTo"]).toEqual([
      ifcxPath("network-device", "laundry-switch"),
      ifcxPath("network-device", "hallway-ap"),
    ]);
  });

  it("comes back the same from the layers", () => {
    const h = withAccessPoint();
    const l = houseToIfcx(h, { id: "demo" });
    const back = ifcxToHouse([l.built, l.furnishing, l.smartHome, l.network]);
    const byId = <T extends { id: string }>(items: readonly T[] = []) =>
      [...items].sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(back.network?.devices)).toEqual(byId(networkOf(h).devices));
    expect(back.network?.links).toEqual(networkOf(h).links);
    expect(ifcxToHouse([l.built, l.network], h).network).toEqual(h.network);
    expect(ifcxToHouse([l.built], h).network).toEqual(h.network);
  });
});

describe("phones (#531)", () => {
  it("knows sockets by plug type and DECT radios", () => {
    expect(networkIfc({ role: "socket", connector: "tae_nfn" })).toEqual({
      code: "IfcOutlet",
      type: "TELEPHONEOUTLET",
    });
    expect(networkIfc({ role: "socket", connector: "rj45" }).type).toBe("DATAOUTLET");
    expect(networkIfc({ role: "phone" }).code).toBe("IfcAudioVisualAppliance");
    expect(isWifiBand("dect")).toBe(false);
    expect(
      maxHandsetsOf({
        id: "b",
        name: { en: "Base" },
        role: "dect_base",
        radios: [{ band: "dect" }],
      }),
    ).toBe(DECT_MAX_HANDSETS);
  });
});

describe("pieces placed in the plan (#609)", () => {
  const withPiece = (element: string, variant?: string, name?: string): House => {
    const h = house();
    const room = h.apartment.rooms[0]!;
    const piece = {
      id: "op-ap-1",
      roomId: room.id,
      category: "storage",
      footprint: [
        { x: 1, y: 1 },
        { x: 1.2, y: 1 },
        { x: 1.2, y: 1.2 },
        { x: 1, y: 1.2 },
      ],
      height: 0.05,
      element,
      ...(variant ? { variant } : {}),
      ...(name ? { name } : {}),
    };
    return {
      ...h,
      apartment: { ...h.apartment, furniture: [...(h.apartment.furniture ?? []), piece] },
    };
  };

  it("counts a placed access point as a device that sends on 2.4 and 5 GHz", () => {
    const h = withPiece("building_services:wifi_access_point");
    const device = networkOf(h).devices.find((d) => d.attachedTo === "op-ap-1");
    expect(device).toMatchObject({
      id: placedDeviceId("op-ap-1"),
      role: "access_point",
      radios: [{ band: 2.4 }, { band: 5 }],
    });
    expect(radiosOn(h, 5).map((r) => r.device.id)).toContain("placed-op-ap-1");
    expect(storedNetworkOf(h).devices.some((d) => d.attachedTo === "op-ap-1")).toBe(false);
  });

  it("takes the person's name and a phone socket's plug from its variant", () => {
    const h = withPiece("electrical:phone_socket", "rj11", "Phone hallway");
    expect(placedNetworkDevices(h)).toEqual([
      expect.objectContaining({ name: "Phone hallway", role: "socket", connector: "rj11" }),
    ]);
  });

  it("leaves out pieces that are no network element or that a kept device is attached to", () => {
    expect(placedNetworkDevices(withPiece("basis:sofa"))).toEqual([]);
    const h = putNetworkDevice(withPiece("building_services:dect_base"), {
      id: "base",
      name: "Base",
      role: "dect_base",
      attachedTo: "op-ap-1",
    });
    expect(placedNetworkDevices(h)).toEqual([]);
    expect(networkOf(h).devices.filter((d) => d.attachedTo === "op-ap-1")).toHaveLength(1);
  });

  it("keeps a placed device once it is changed, without copying the others", () => {
    const h = withPiece("building_services:wifi_access_point");
    const placed = networkOf(h).devices.find((d) => d.id === "placed-op-ap-1")!;
    const kept = putNetworkDevice(h, { ...placed, radios: [{ band: 5, channel: 36 }] });
    expect(storedNetworkOf(kept).devices.map((d) => d.id)).toEqual([
      ...storedNetworkOf(h).devices.map((d) => d.id),
      "placed-op-ap-1",
    ]);
    expect(networkOf(kept).devices.filter((d) => d.attachedTo === "op-ap-1")).toHaveLength(1);
  });
});
