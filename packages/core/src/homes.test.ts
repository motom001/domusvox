import { describe, expect, it } from "vitest";
import {
  activeHome,
  addHome,
  adoptHome,
  cleanName,
  EMPTY_INDEX,
  finishRemovals,
  MemoryVersionStore,
  newHomeId,
  openHome,
  parseHomeIndex,
  removeHome,
  renameHome,
  undoRemove,
  uniqueName,
} from "./homes.ts";

const T0 = "2026-12-01T10:00:00.000Z";
const later = (seconds: number) => new Date(Date.parse(T0) + seconds * 1000).toISOString();

describe("homes", () => {
  it("takes over a home from the server under its own id, open (#52)", () => {
    const { index } = addHome(EMPTY_INDEX, "Haus 48", T0);
    const adopted = adoptHome(index, { id: "zuhause", name: "Haus 48" }, later(1));
    expect(adopted.homes.map((h) => [h.id, h.name])).toEqual([
      ["haus-48", "Haus 48"],
      ["zuhause", "Haus 48 2"],
    ]);
    expect(adopted.active).toBe("zuhause");
    expect(adoptHome(adopted, { id: "zuhause", name: "x" }, later(2))).toEqual(adopted);
    expect(adoptHome(index, { id: "Not an id!", name: "x" }, later(2))).toBe(index);
    // Deleted here a moment ago: taken over, and not deleted when deletions become final.
    const removed = removeHome(adopted, "zuhause", later(3));
    const back = adoptHome(removed, { id: "zuhause", name: "Zuhause" }, later(4));
    expect(finishRemovals(back).gone).toEqual([]);
    expect(back.active).toBe("zuhause");
  });

  it("adds homes with unique names and readable ids, the new one open", () => {
    let { index, home } = addHome(EMPTY_INDEX, "Haus 48", T0);
    expect(home).toMatchObject({ id: "haus-48", name: "Haus 48" });
    ({ index, home } = addHome(index, "haus 48", T0, () => 0.5));
    expect(home.name).toBe("haus 48 2");
    expect(home.id).toBe("haus-48-2");
    expect(index.active).toBe(home.id);
    expect(newHomeId(index, "Bürokomplex Straße")).toBe("burokomplex-strasse");
    expect(newHomeId(index, "!!!", () => 0)).toBe("home-000000");
  });

  it("cleans names and keeps them unique on rename", () => {
    expect(cleanName("  Haus\n 48\t ")).toBe("Haus 48");
    let { index } = addHome(EMPTY_INDEX, "Home", T0);
    const office = addHome(index, "Office", T0);
    index = renameHome(office.index, office.home.id, "home");
    expect(index.homes.map((h) => h.name)).toEqual(["Home", "home 2"]);
    expect(renameHome(index, office.home.id, "   ")).toBe(index);
    expect(uniqueName(index, "Home", index.homes[0]?.id)).toBe("Home");
  });

  it("deletes with undo, opens another home, and only then lets the data go", () => {
    const a = addHome(EMPTY_INDEX, "A", T0);
    const b = addHome(a.index, "B", later(10));
    let index = removeHome(b.index, b.home.id, later(20));
    expect(index.homes.map((h) => h.id)).toEqual(["a"]);
    expect(index.active).toBe("a");
    index = undoRemove(index, "b");
    expect(index.homes.map((h) => h.id)).toEqual(["a", "b"]);
    expect(index.active).toBe("b");
    index = removeHome(index, "b", later(30));
    const done = finishRemovals(index);
    expect(done.gone).toEqual(["b"]);
    expect(done.index.removed).toBeUndefined();
    // A removed id is not handed out again before the deletion is final.
    expect(newHomeId(index, "B", () => 0)).toBe("b-000000");
  });

  it("reads a stored index forgivingly", () => {
    expect(parseHomeIndex("nonsense")).toEqual(EMPTY_INDEX);
    const index = parseHomeIndex({
      homes: [
        { id: "a", name: "A", createdAt: T0 },
        { id: "a", name: "Twice" },
        { id: "../evil", name: "X" },
      ],
      active: "missing",
    });
    expect(index.homes).toEqual([{ id: "a", name: "A", createdAt: T0, changedAt: T0 }]);
    expect(index.active).toBe("a");
    expect(activeHome(openHome(index, "missing"))?.id).toBe("a");
  });
});

describe("versions", () => {
  it("keeps one version per burst from the same source and skips unchanged saves", async () => {
    const store = new MemoryVersionStore<{ walls: number }>();
    expect(await store.save("a", { walls: 1 }, { source: "setup", at: T0 })).toBe(1);
    expect(await store.save("a", { walls: 1 }, { source: "editor", at: later(5) })).toBe(1);
    expect(await store.save("a", { walls: 2 }, { source: "openplan3d", at: later(10) })).toBe(2);
    expect(await store.save("a", { walls: 3 }, { source: "openplan3d", at: later(40) })).toBe(2);
    expect(await store.save("a", { walls: 4 }, { source: "openplan3d", at: later(200) })).toBe(3);
    const list = await store.list("a");
    expect(list.map((v) => [v.version, v.source])).toEqual([
      [3, "openplan3d"],
      [2, "openplan3d"],
      [1, "setup"],
    ]);
    expect(await store.load("a", 2)).toEqual({ walls: 3 });
  });

  it("going back adds the old state as the newest version, nothing in between is lost", async () => {
    const store = new MemoryVersionStore<number>();
    await store.save("a", 1, { source: "editor", at: T0 });
    await store.save("a", 2, { source: "editor", at: later(120) });
    const old = await store.load("a", 1);
    expect(await store.save("a", old ?? 0, { source: "restore", at: later(130) })).toBe(3);
    expect((await store.list("a")).map((v) => v.version)).toEqual([3, 2, 1]);
  });

  it("keeps only the newest versions and forgets a deleted home", async () => {
    const store = new MemoryVersionStore<number>({ keep: 3, mergeWithinMs: 0 });
    for (let i = 1; i <= 5; i++) await store.save("a", i, { source: "editor", at: later(i) });
    expect((await store.list("a")).map((v) => v.version)).toEqual([5, 4, 3]);
    await store.removeHome("a");
    expect(await store.list("a")).toEqual([]);
  });
});
