import { describe, expect, it } from "vitest";
import mesh from "./fixtures/mesh.json" with { type: "json" };
import { DECT_BASE_ID, withDect } from "./dect.ts";
import { readingFromMesh } from "./mesh.ts";
import { fetchDectEntries, type DectEntry } from "./tr064.ts";

const entries: DectEntry[] = [
  { id: "1", active: true, name: "Kitchen", model: "FRITZ!Fon C6" },
  { id: "2", active: false, name: "Bedroom", model: "Gigaset C430" },
  { id: "3", active: true, name: "", model: "FRITZ!DECT Repeater 100" },
];

describe("DECT from the FRITZ!Box (#531)", () => {
  it("hangs handsets and repeaters on the mesh master", () => {
    const reading = withDect(readingFromMesh(mesh), entries);
    const router = reading.devices.find((d) => d.role === "router");
    expect(router?.radios?.some((r) => r.band === "dect")).toBe(true);
    const phones = reading.devices.filter((d) => d.role === "phone").map((d) => d.name);
    expect(phones).toEqual(["Kitchen", "Bedroom"]);
    const repeater = reading.devices.find((d) => d.externalId === "dect-3");
    expect(repeater).toMatchObject({
      role: "repeater",
      name: "FRITZ!DECT Repeater 100",
      radios: [{ band: "dect" }],
    });
    const dect = reading.links.filter((l) => l.medium === "dect");
    expect(dect).toHaveLength(3);
    expect(dect.every((l) => l.from.externalId === router?.externalId)).toBe(true);
  });

  it("makes the FRITZ!Box a DECT base when only DECT is read", () => {
    const reading = withDect(undefined, entries.slice(0, 1));
    expect(reading.integration).toBe("fritzbox");
    expect(reading.devices[0]).toEqual({
      externalId: DECT_BASE_ID,
      name: "FRITZ!Box",
      role: "dect_base",
      radios: [{ band: "dect" }],
    });
    expect(reading.links).toEqual([
      { from: { externalId: DECT_BASE_ID }, to: { externalId: "dect-1" }, medium: "dect" },
    ]);
  });

  it("asks the box for its DECT list over TR-064", async () => {
    const calls: string[] = [];
    const fake = (input: string | URL | Request, init?: RequestInit): Response => {
      const action = new Headers(init?.headers).get("soapaction") ?? "";
      calls.push(`${String(input instanceof Request ? input.url : input)} ${action}`);
      if (action.endsWith('#GetNumberOfDectEntries"'))
        return new Response("<NewNumberOfEntries>2</NewNumberOfEntries>");
      const index = /<NewIndex>(\d+)<\/NewIndex>/u.exec(
        (init?.body as string | undefined) ?? "",
      )?.[1];
      return new Response(
        `<NewID>${String(Number(index) + 1)}</NewID><NewActive>1</NewActive>` +
          `<NewName>Phone &amp; fax</NewName><NewModel>C6</NewModel>`,
      );
    };
    const list = await fetchDectEntries(
      { url: "http://fritz.box:49000", user: "", password: "x" },
      (input: string | URL | Request, init?: RequestInit) => Promise.resolve(fake(input, init)),
    );
    expect(list).toEqual([
      { id: "1", active: true, name: "Phone & fax", model: "C6" },
      { id: "2", active: true, name: "Phone & fax", model: "C6" },
    ]);
    expect(calls[0]).toContain("/upnp/control/x_dect");
  });

  it("answers no DECT devices when the box does not know the service", async () => {
    const none = (() =>
      Promise.resolve(new Response("", { status: 500 }))) as unknown as typeof fetch;
    expect(
      await fetchDectEntries({ url: "http://fritz.box:49000", user: "", password: "x" }, none),
    ).toEqual([]);
  });
});
