/* A temporary folder made by the test itself. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DeviceHub, type Source, type SourceStatus } from "./server.ts";
import { SourceSettings, type SourceKind } from "./settings.ts";

/** A system that connects only with the key "good". */
function kind(): SourceKind & { made: Record<string, string>[] } {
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
                ? { connected: true, devices: [] }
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

    const answer = await settings.save("homey", { address: "10.0.0.2", apiKey: "good" });
    expect(answer).toMatchObject({ connected: true });
    const setup = settings.setups()[0];
    expect(setup).toMatchObject({ set: true, values: { address: "10.0.0.2" } });
    expect(JSON.stringify(setup)).not.toContain("good");
    const file = join(dir, "homey.json");
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
      address: "10.0.0.2",
      apiKey: "good",
    });
    expect((await stat(file)).mode & 0o077).toBe(0);

    // After a restart it connects again by itself.
    const again = new SourceSettings(new DeviceHub(), { kinds: [kind()], dir });
    await again.load();
    expect(again.setups()[0]?.set).toBe(true);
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

  it("leaves systems from the environment alone", () => {
    const settings = new SourceSettings(new DeviceHub(), { kinds: [kind()], locked: ["homey"] });
    expect(settings.setups()[0]).toMatchObject({ set: true, locked: true, kept: "memory" });
  });
});
