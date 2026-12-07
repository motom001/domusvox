import { applyNetworkReading, type House } from "@domusvox/core";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { describe, expect, it } from "vitest";
import { fetchUnifiDevices } from "./client.ts";
import { readingFromUnifi, type UnifiDevice } from "./unifi.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

const DEVICES: UnifiDevice[] = [
  { id: "d-udr", name: "Dream Router", model: "UDR", features: { switching: {}, accessPoint: {} } },
  {
    id: "d-sw",
    name: "Switch Lite 8",
    model: "USL8LP",
    features: ["switching"],
    uplink: { deviceId: "d-udr" },
  },
  {
    id: "d-ap",
    name: "U7 Pro Flur",
    model: "U7PRO",
    features: { accessPoint: {} },
    uplink: { deviceId: "d-sw" },
    interfaces: {
      radios: [
        { frequencyGHz: 2.4, channel: 1, channelWidthMHz: 20, wlanStandard: "802.11be" },
        { frequencyGHz: 5, channel: 44, channelWidthMHz: 80 },
        { frequencyGHz: 6, channel: 37, channelWidthMHz: 160 },
      ],
    },
  },
];

describe("UniFi devices (#525)", () => {
  const reading = readingFromUnifi(DEVICES);

  it("maps console, switch and access point with radios", () => {
    expect(reading.devices.map((d) => [d.externalId, d.role])).toEqual([
      ["d-udr", "router"],
      ["d-sw", "switch"],
      ["d-ap", "access_point"],
    ]);
    expect(reading.devices[2]?.radios).toEqual([
      { band: 2.4, channel: 1, width: 20 },
      { band: 5, channel: 44, width: 80 },
      { band: 6, channel: 37, width: 160 },
    ]);
  });

  it("links each device to its uplink", () => {
    expect(reading.links.map((l) => [l.from.externalId, l.to.externalId])).toEqual([
      ["d-udr", "d-sw"],
      ["d-sw", "d-ap"],
    ]);
    expect(applyNetworkReading(house(), reading).added).toEqual([
      "unifi-d-udr",
      "unifi-d-sw",
      "unifi-d-ap",
    ]);
  });
});

describe("UniFi Network integration API", () => {
  const console_ = (key: string): typeof fetch => {
    const answer = (input: string | URL | Request, init?: RequestInit): Response => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (new Headers(init?.headers).get("x-api-key") !== key || key !== "k") {
        return new Response("", { status: 401 });
      }
      const path = url.pathname.replace("/proxy/network/integration/v1", "");
      if (path === "/sites")
        return Response.json({ data: [{ id: "s1", name: "Default" }], totalCount: 1 });
      if (path === "/sites/s1/devices") {
        return Response.json({ data: DEVICES.map((d) => ({ id: d.id })), totalCount: 3 });
      }
      const device = DEVICES.find((d) => path === `/sites/s1/devices/${d.id}`);
      return device ? Response.json(device) : new Response("", { status: 404 });
    };
    return (input: string | URL | Request, init?: RequestInit) =>
      Promise.resolve(answer(input, init));
  };

  it("reads every device's details with the API key", async () => {
    const devices = await fetchUnifiDevices(
      { url: "https://192.168.1.1", apiKey: "k" },
      console_("k"),
    );
    expect(devices.map((d) => d.id)).toEqual(["d-udr", "d-sw", "d-ap"]);
  });

  it("says when the key is refused", async () => {
    await expect(
      fetchUnifiDevices({ url: "https://192.168.1.1", apiKey: "x" }, console_("k")),
    ).rejects.toMatchObject({ reason: "login" });
  });
});
