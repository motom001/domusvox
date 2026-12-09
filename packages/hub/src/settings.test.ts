/* A temporary folder made by the test itself. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DeviceHub, type Source, type SourceStatus } from "./server.ts";
import { SourceSettings, type SourceKind } from "./settings.ts";

/** A system that connects only with the key "good". */
function kind(
  location?: SourceStatus["location"],
): SourceKind & { made: Record<string, string>[] } {
  const made: Record<string, string>[] = [];
  return {
    id: "homey",
    name: "Homey",
    fields: ["address", "apiKey"],
    secret: ["apiKey"],
    made,
    create(values) {
      made.push({ ...values });
      let status: SourceStatus = { connected: false, devices: [] };
      const listeners = new Set<(s: SourceStatus) => void>();
      const source: Source = {
        id: "homey",
        name: "Homey",
        status: () => status,
        subscribe: (l) => {
          listeners.add(l);
          return () => listeners.delete(l);
        },
        start() {
          setTimeout(() => {
            status =
              values.apiKey === "good"
                ? { connected: true, devices: [], ...(location ? { location } : {}) }
                : { connected: false, problem: "unauthorized", devices: [] };
            for (const l of listeners) l(status);
          }, 5);
        },
        stop: () => undefined,
        execute: () => Promise.resolve(),
      };
      return source;
    },
  };
}

let dir: string | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe("SourceSettings", () => {
  it("sets a system up, keeps it in the data folder and never gives the key back", async () => {
    dir = await mkdtemp(join(tmpdir(), "domusvox-"));
    const hub = new DeviceHub();
    const settings = new SourceSettings(hub, { kinds: [kind()], dir });
    await settings.load();
    expect(settings.setups()[0]).toMatchObject({ set: false, locked: false, kept: "disk" });

    const answer = await settings.save("homey", { address: "10.0.0.2", apiKey: "good" }, "home-a");
    expect(answer).toMatchObject({ connected: true });
    const setup = settings.setups("home-a")[0];
    expect(setup).toMatchObject({ set: true, values: { address: "10.0.0.2" } });
    expect(JSON.stringify(setup)).not.toContain("good");
    const file = join(dir, "homes", "home-a", "homey.json");
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
      address: "10.0.0.2",
      apiKey: "good",
    });
    expect((await stat(file)).mode & 0o077).toBe(0);

    // After a restart it connects again by itself.
    const again = new SourceSettings(new DeviceHub(), { kinds: [kind()], dir });
    await again.load();
    expect(again.setups("home-a")[0]?.set).toBe(true);
    hub.stop();
  });

  it("tells the Workbench where a connected system says the house is, the views not (#366)", async () => {
    const hub = new DeviceHub();
    const settings = new SourceSettings(hub, { kinds: [kind({ lat: 51.0466, lon: 13.7424 })] });
    await settings.load();
    await settings.save("homey", { address: "10.0.0.2", apiKey: "good" }, "home-a");
    expect(settings.setups("home-a")[0]?.location).toEqual({ lat: 51.0466, lon: 13.7424 });
    expect(JSON.stringify(hub.status("home-a"))).not.toContain("51.0466");
    hub.stop();
  });

  it("keeps each home's systems apart (#47)", async () => {
    dir = await mkdtemp(join(tmpdir(), "domusvox-"));
    const hub = new DeviceHub();
    const settings = new SourceSettings(hub, { kinds: [kind()], dir, answerMs: 50 });
    await settings.load();
    await settings.save("homey", { address: "10.0.0.2", apiKey: "good" }, "home-a");
    // Another home starts without it, and says where it is.
    expect(settings.setups("home-b")[0]).toMatchObject({ set: false, elsewhere: ["home-a"] });
    expect(hub.status("home-b").sources).toEqual([]);
    expect(hub.status("home-a").sources).toHaveLength(1);

    // It can have one of its own …
    await settings.save("homey", { address: "10.0.0.9", apiKey: "good" }, "home-b");
    expect(settings.setups("home-b")[0]).toMatchObject({ values: { address: "10.0.0.9" } });
    expect(settings.setups("home-a")[0]).toMatchObject({ values: { address: "10.0.0.2" } });
    expect(hub.status().sources).toHaveLength(2);
    // … and removing it leaves the other home's alone.
    await settings.remove("homey", "home-b");
    expect(settings.setups("home-a")[0]?.set).toBe(true);

    // Taking it over moves it, file included.
    await settings.move("homey", "home-a", "home-b");
    expect(settings.setups("home-a")[0]).toMatchObject({ set: false, elsewhere: ["home-b"] });
    expect(hub.status("home-a").sources).toEqual([]);
    const again = new SourceSettings(new DeviceHub(), { kinds: [kind()], dir });
    await again.load();
    expect(again.setups("home-b")[0]).toMatchObject({ set: true, values: { address: "10.0.0.2" } });
    hub.stop();
  });

  it("gives a system from before homes to the home that holds its devices", async () => {
    dir = await mkdtemp(join(tmpdir(), "domusvox-"));
    await writeFile(join(dir, "homey.json"), JSON.stringify({ address: "a", apiKey: "good" }));
    const hub = new DeviceHub();
    const settings = new SourceSettings(hub, {
      kinds: [kind()],
      dir,
      guessHome: (id) => Promise.resolve(id === "homey" ? "own-house" : undefined),
    });
    await settings.load();
    expect(settings.setups("own-house")[0]?.set).toBe(true);
    expect(settings.setups("trial")[0]).toMatchObject({ set: false, elsewhere: ["own-house"] });
    expect(
      JSON.parse(await readFile(join(dir, "homes", "own-house", "homey.json"), "utf8")),
    ).toEqual({ address: "a", apiKey: "good" });
    await expect(stat(join(dir, "homey.json"))).rejects.toThrow();
    hub.stop();
  });

  it("lets the first home that asks take a system no home holds yet", async () => {
    dir = await mkdtemp(join(tmpdir(), "domusvox-"));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "homey.json"), JSON.stringify({ address: "a", apiKey: "good" }));
    const hub = new DeviceHub();
    const settings = new SourceSettings(hub, { kinds: [kind()], dir });
    await settings.load();
    // Before any home: it counts for every home.
    expect(hub.status("anything").sources).toHaveLength(1);
    await settings.claim("first");
    expect(hub.status("second").sources).toEqual([]);
    expect(settings.setups("first")[0]?.set).toBe(true);
    hub.stop();
  });

  it("keeps the key when only the address changes, and says when a key is wrong", async () => {
    const hub = new DeviceHub();
    const k = kind();
    const settings = new SourceSettings(hub, { kinds: [k] });
    expect(await settings.save("homey", { address: "a", apiKey: "bad" })).toMatchObject({
      problem: "unauthorized",
    });
    await settings.save("homey", { address: "b", apiKey: "" });
    expect(k.made.at(-1)).toEqual({ address: "b", apiKey: "bad" });
    await expect(settings.save("homey", { address: "", apiKey: "x" })).rejects.toThrow();
    await settings.remove("homey");
    expect(settings.setups()[0]?.set).toBe(false);
    expect(hub.status().sources).toEqual([]);
    hub.stop();
  });

  it("leaves systems from the environment alone, but lets them belong to a home", async () => {
    dir = await mkdtemp(join(tmpdir(), "domusvox-"));
    const fromEnv = kind().create({ address: "a", apiKey: "good" });
    const settings = new SourceSettings(new DeviceHub(), {
      kinds: [kind()],
      fromEnv: [fromEnv],
      dir,
    });
    await settings.load();
    expect(settings.setups()[0]).toMatchObject({ set: true, locked: true });
    await settings.claim("home-a");
    expect(settings.setups("home-a")[0]).toMatchObject({ set: true, locked: true });
    expect(settings.setups("home-b")[0]).toMatchObject({ set: false, elsewhere: ["home-a"] });
    // The home it belongs to is kept for the next start.
    expect(JSON.parse(await readFile(join(dir, "env-homes.json"), "utf8"))).toEqual({
      homey: "home-a",
    });
    const again = new SourceSettings(new DeviceHub(), {
      kinds: [kind()],
      fromEnv: [kind().create({ address: "a", apiKey: "good" })],
      dir,
    });
    await again.load();
    expect(again.setups("home-a")[0]?.set).toBe(true);
  });
});
