import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  allows,
  MAX_WRONG_CODES,
  normalizeCode,
  PAIRING_MS,
  parseStart,
  TabletRegistry,
} from "./tablets.ts";

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe("TabletRegistry", () => {
  it("is open until the first tablet is paired", async () => {
    const registry = new TabletRegistry();
    expect(registry.isOpen()).toBe(true);
    const { code } = registry.createPairing("Hallway", "switch");
    const result = await registry.pair(code, { floor: "eg", room: "hallway" });
    expect(result.ok).toBe(true);
    expect(registry.isOpen()).toBe(false);
    expect(registry.list()).toMatchObject([
      { name: "Hallway", role: "switch", start: { floor: "eg", room: "hallway" } },
    ]);
  });

  it("knows a tablet by its key, and only by it", async () => {
    const registry = new TabletRegistry();
    const result = await registry.pair(registry.createPairing("Kitchen", "view").code);
    if (!result.ok) throw new Error("not paired");
    expect(result.key).toMatch(/^dvx_[\w-]{43}$/u);
    expect(registry.authenticate(result.key)?.name).toBe("Kitchen");
    expect(registry.authenticate(`${result.key}x`)).toBeUndefined();
    expect(registry.authenticate(undefined)).toBeUndefined();
    expect(JSON.stringify(registry.list())).not.toContain(result.key);
  });

  it("takes a code once, in any case and with dashes", async () => {
    const registry = new TabletRegistry();
    const { code } = registry.createPairing("Hallway", "switch");
    const typed = `${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`;
    expect((await registry.pair(typed)).ok).toBe(true);
    expect(await registry.pair(code)).toEqual({ ok: false, reason: "unknown" });
  });

  it("lets a code expire after ten minutes", async () => {
    let now = 1_000_000;
    const registry = new TabletRegistry({ now: () => now });
    const { code } = registry.createPairing("Hallway", "switch");
    now += PAIRING_MS + 1;
    expect(await registry.pair(code)).toEqual({ ok: false, reason: "expired" });
  });

  it("drops every open code after too many wrong ones", async () => {
    const registry = new TabletRegistry();
    const { code } = registry.createPairing("Hallway", "switch");
    for (let i = 0; i < MAX_WRONG_CODES; i++) await registry.pair("WRONG000");
    expect(await registry.pair(code)).toEqual({ ok: false, reason: "blocked" });
  });

  it("keeps one tablet that may set up", async () => {
    const registry = new TabletRegistry();
    const admin = await registry.pair(registry.createPairing("Laptop", "setup").code);
    const wall = await registry.pair(registry.createPairing("Hallway", "switch").code);
    if (!admin.ok || !wall.ok) throw new Error("not paired");
    await expect(registry.update(admin.tablet.id, { role: "view" })).rejects.toThrow("lastSetup");
    await expect(registry.remove(admin.tablet.id)).rejects.toThrow("lastSetup");
    await registry.update(wall.tablet.id, { role: "setup", name: "Hallway wall" });
    await registry.remove(admin.tablet.id);
    expect(registry.list()).toMatchObject([{ name: "Hallway wall", role: "setup" }]);
    expect(registry.authenticate(admin.key)).toBeUndefined();
  });

  it("keeps tablets in the data folder, with the key's hash only", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tablets-"));
    dirs.push(dir);
    const file = join(dir, "tablets", "tablets.json");
    const registry = new TabletRegistry({ file });
    expect(await registry.load()).toBe("disk");
    const result = await registry.pair(registry.createPairing("Hallway", "switch").code);
    if (!result.ok) throw new Error("not paired");
    // A file in a fresh temporary folder.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    const text = await readFile(file, "utf8");
    expect(text).not.toContain(result.key);
    const again = new TabletRegistry({ file });
    await again.load();
    expect(again.authenticate(result.key)?.name).toBe("Hallway");
  });
});

describe("roles and starts", () => {
  it("orders the roles", () => {
    expect(allows("setup", "switch")).toBe(true);
    expect(allows("switch", "switch")).toBe(true);
    expect(allows("view", "switch")).toBe(false);
    expect(allows(undefined, "view")).toBe(false);
  });

  it("reads a start and refuses anything else", () => {
    expect(parseStart({ home: "zuhause", floor: "eg", room: "flur", view: "3d" })).toEqual({
      home: "zuhause",
      floor: "eg",
      room: "flur",
      view: "3d",
    });
    expect(parseStart(undefined)).toEqual({});
    expect(parseStart({ room: "../x" })).toBeUndefined();
    expect(parseStart({ view: "map" })).toBeUndefined();
  });

  it("normalizes typed codes", () => {
    expect(normalizeCode(" ab cd-ef gh ")).toBe("ABCDEFGH");
  });
});
