import { applyNetworkReading, linksOf, networkOf, type House } from "@domusvox/core";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { describe, expect, it } from "vitest";
import mesh from "./fixtures/mesh.json" with { type: "json" };
import { readingFromMesh, type MeshList } from "./mesh.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;
const list = mesh as MeshList;

describe("FRITZ!Box mesh list (#522)", () => {
  const reading = readingFromMesh(list);

  it("takes the mesh boxes with their role and radios", () => {
    expect(reading.devices.map((d) => [d.externalId, d.role])).toEqual([
      ["n-1", "router"],
      ["n-2", "access_point"],
      ["n-3", "repeater"],
    ]);
    expect(reading.devices[0]?.radios).toEqual([
      { band: 2.4, channel: 6 },
      { band: 5, channel: 36 },
    ]);
    // The repeater's uplink is no radio of its own.
    expect(reading.devices[2]?.radios?.map((r) => r.band)).toEqual([2.4, 5]);
  });

  it("links boxes by cable with ports and by Wi-Fi mesh, once each", () => {
    expect(reading.links).toEqual([
      {
        from: { externalId: "n-1", port: "LAN 1" },
        to: { externalId: "n-2", port: "LAN 1" },
        medium: "cable",
        speed: 1000,
      },
      { from: { externalId: "n-1" }, to: { externalId: "n-3" }, medium: "mesh", speed: 866 },
    ]);
  });

  it("only counts clients, connected ones, and keeps no name of them", () => {
    expect(reading.clients).toEqual({ "n-1": 1, "n-3": 2 });
    const text = JSON.stringify(reading);
    for (const name of ["Annas-iPhone", "Laptop-Ben", "Fernseher", "n-7", "n-8", "n-9"]) {
      expect(text).not.toContain(name);
    }
  });
});

describe("merging a reading into the house (core, #522)", () => {
  it("adds new boxes unplaced, locked to their source, and links them", () => {
    const result = applyNetworkReading(house(), readingFromMesh(list));
    expect(result.added).toEqual(["fritzbox-n-1", "fritzbox-n-2", "fritzbox-n-3"]);
    const box = networkOf(result.house).devices.find((d) => d.id === "fritzbox-n-1");
    expect(box).toMatchObject({
      role: "router",
      name: { en: "FRITZ!Box 7590 AX" },
      source: { integration: "fritzbox", externalId: "n-1" },
    });
    expect(box?.position).toBeUndefined();
    expect(linksOf(result.house, "fritzbox-n-1")).toHaveLength(2);
    expect(result.clients).toEqual({ "fritzbox-n-1": 1, "fritzbox-n-3": 2 });
    // The demo house's own router and switch stay as they were.
    expect(networkOf(result.house).links.some((l) => l.id === "router-to-switch")).toBe(true);
  });

  it("keeps where a box stands and changes nothing on a second, same reading", () => {
    const first = applyNetworkReading(house(), readingFromMesh(list)).house;
    const network = networkOf(first);
    const placed: House = {
      ...first,
      network: {
        ...network,
        devices: network.devices.map((d) =>
          d.id === "fritzbox-n-3" ? { ...d, position: { x: 3, y: 4 }, height: 0.3 } : d,
        ),
      },
    };
    const again = applyNetworkReading(placed, readingFromMesh(list));
    expect(again.house).toBe(placed);
    expect(again).toMatchObject({ added: [], changed: [], missing: [] });

    // The repeater changed its channel by itself and the cellar box is off.
    const changed: MeshList = {
      nodes: (list.nodes ?? [])
        .filter((n) => n.uid !== "n-2")
        .map((n) =>
          n.uid === "n-3"
            ? {
                ...n,
                node_interfaces: (n.node_interfaces ?? []).map((i) =>
                  i.uid === "ni-3-ap2" ? { ...i, current_channel: 1 } : i,
                ),
              }
            : n,
        ),
    };
    const later = applyNetworkReading(placed, readingFromMesh(changed));
    expect(later).toMatchObject({ changed: ["fritzbox-n-3"], missing: ["fritzbox-n-2"] });
    const repeater = networkOf(later.house).devices.find((d) => d.id === "fritzbox-n-3");
    expect(repeater).toMatchObject({ position: { x: 3, y: 4 }, height: 0.3 });
    expect(repeater?.radios?.[0]).toEqual({ band: 2.4, channel: 1 });
    expect(linksOf(later.house, "fritzbox-n-2")).toHaveLength(0);
  });
});
