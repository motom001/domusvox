import { applyNetworkReading, networkOf, type House } from "@domusvox/core";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { describe, expect, it } from "vitest";
import { fetchOmadaSite, OmadaError } from "./client.ts";
import { omadaRadios, readingFromOmada, type OmadaDevice, type OmadaRadios } from "./omada.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

const DEVICES: OmadaDevice[] = [
  { mac: "AA-BB-CC-00-00-01", name: "ER605", type: "gateway", clientNum: 0 },
  {
    mac: "AA-BB-CC-00-00-02",
    name: "Switch Keller",
    type: "switch",
    uplinkDeviceMac: "AA-BB-CC-00-00-01",
    uplinkDevicePort: 2,
  },
  {
    mac: "AA-BB-CC-00-00-03",
    name: "EAP650 Flur",
    type: "ap",
    uplinkDeviceMac: "AA-BB-CC-00-00-02",
    uplinkDevicePort: 5,
    clientNum: 7,
  },
  {
    mac: "AA-BB-CC-00-00-04",
    name: "EAP615 Garten",
    type: "ap",
    uplinkDeviceMac: "AA-BB-CC-00-00-03",
    wirelessUplinked: true,
  },
];
const RADIOS: Record<string, OmadaRadios> = {
  "AA-BB-CC-00-00-03": {
    wp2g: { actualChannel: "11  / 2462MHz", bandWidth: "20MHz", txPower: 17 },
    wp5g: { actualChannel: "36 / 5180MHz", bandWidth: "80MHz", txPower: 23 },
  },
};

describe("Omada devices (#525)", () => {
  const reading = readingFromOmada(DEVICES, RADIOS);

  it("maps gateway, switch and access points with their radios", () => {
    expect(reading.devices.map((d) => d.role)).toEqual([
      "router",
      "switch",
      "access_point",
      "access_point",
    ]);
    expect(reading.devices[2]?.radios).toEqual([
      { band: 2.4, channel: 11, width: 20, txPower: 17 },
      { band: 5, channel: 36, width: 80, txPower: 23 },
    ]);
    expect(omadaRadios({ wp5g: { actualChannel: "Auto", bandWidth: "20/40/80MHz" } })).toEqual([
      { band: 5, width: 80 },
    ]);
  });

  it("links each device to its uplink with the port there, by cable or mesh", () => {
    expect(reading.links).toEqual([
      {
        from: { externalId: "AABBCC000001", port: "2" },
        to: { externalId: "AABBCC000002" },
        medium: "cable",
      },
      {
        from: { externalId: "AABBCC000002", port: "5" },
        to: { externalId: "AABBCC000003" },
        medium: "cable",
      },
      { from: { externalId: "AABBCC000003" }, to: { externalId: "AABBCC000004" }, medium: "mesh" },
    ]);
    expect(reading.clients).toEqual({ AABBCC000003: 7 });
  });

  it("merges into the house like any other system", () => {
    const result = applyNetworkReading(house(), reading);
    expect(result.added).toHaveLength(4);
    expect(
      networkOf(result.house).devices.find((d) => d.id === "omada-aabbcc000003"),
    ).toMatchObject({
      source: { integration: "omada", externalId: "AABBCC000003" },
    });
  });
});

describe("Omada Open API", () => {
  const controller = (secret: string): typeof fetch => {
    const answer = (input: string | URL | Request, init?: RequestInit): Response => {
      const url = new URL(input instanceof Request ? input.url : input);
      const ok = (result: unknown) => Response.json({ errorCode: 0, msg: "ok", result });
      if (url.pathname === "/openapi/authorize/token") {
        const body = JSON.parse(init?.body as string) as { client_secret: string };
        return body.client_secret === secret && secret === "s3cret"
          ? ok({ accessToken: "AT-1", expiresIn: 7200 })
          : Response.json({ errorCode: -44106, msg: "The client id or client secret is invalid." });
      }
      if (new Headers(init?.headers).get("authorization") !== "AccessToken=AT-1") {
        return new Response("", { status: 401 });
      }
      if (url.pathname === "/openapi/v1/cid/sites")
        return ok({ data: [{ siteId: "s1", name: "Home" }] });
      if (url.pathname === "/openapi/v1/cid/sites/s1/devices") return ok({ data: DEVICES });
      if (url.pathname === "/openapi/v1/cid/sites/s1/aps/AA-BB-CC-00-00-03/radios") {
        return ok(RADIOS["AA-BB-CC-00-00-03"]);
      }
      return Response.json({ errorCode: -1600, msg: "Unsupported request path." });
    };
    return (input: string | URL | Request, init?: RequestInit) =>
      Promise.resolve(answer(input, init));
  };
  const access = {
    url: "https://omada.local:8043/",
    omadacId: "cid",
    clientId: "c",
    clientSecret: "s3cret",
  };

  it("logs in, finds the site and reads devices and radios", async () => {
    const site = await fetchOmadaSite(access, controller("s3cret"));
    expect(site.devices).toHaveLength(4);
    // The garden access point has no radios to tell: it is skipped, not fatal.
    expect(Object.keys(site.radios)).toEqual(["AA-BB-CC-00-00-03"]);
  });

  it("says when the secret is wrong or the site unknown", async () => {
    await expect(fetchOmadaSite(access, controller("other"))).rejects.toMatchObject({
      reason: "login",
    });
    await expect(
      fetchOmadaSite({ ...access, site: "Office" }, controller("s3cret")),
    ).rejects.toBeInstanceOf(OmadaError);
  });
});
