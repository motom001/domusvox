/**
 * The behaviour every LayerStore must show. Run by the memory store's test
 * and by the SQLite store in the hub, so both behave the same.
 */
import { expect, it } from "vitest";
import { ifcxLayer } from "./ifcx.ts";
import { MAIN_BRANCH, type LayerStore } from "./layer-store.ts";

const file = (id: string, height: number) =>
  ifcxLayer(id, [{ path: "wall", attributes: { height } }], { timestamp: "t" });

export function layerStoreContract(make: () => LayerStore | Promise<LayerStore>): void {
  it("starts main with the first version and keeps a chain", async () => {
    const store = await make();
    const first = await store.commit(MAIN_BRANCH, {
      origin: "setup",
      at: "2026-12-06T10:00:00Z",
      layers: [{ name: "built", file: file("built", 2.5) }],
    });
    const second = await store.commit(MAIN_BRANCH, {
      origin: "openPlan3D",
      message: "Higher wall",
      at: "2026-12-06T11:00:00Z",
      layers: [
        { name: "built", file: file("built", 2.5) },
        { name: "mine", file: file("mine", 2.6) },
      ],
    });
    expect(second.parent).toBe(first.id);
    expect(second.layers[0]?.hash).toBe(first.layers[0]?.hash);
    expect((await store.history(MAIN_BRANCH)).map((v) => v.id)).toEqual([second.id, first.id]);
    const layers = await store.layers(second.id);
    expect(layers.map((l) => l.name)).toEqual(["built", "mine"]);
    expect(layers[1]?.file).toEqual(file("mine", 2.6));
    expect((await store.version(second.id))?.message).toBe("Higher wall");
  });

  it("keeps a branch apart from main", async () => {
    const store = await make();
    const base = await store.commit(MAIN_BRANCH, {
      origin: "setup",
      layers: [{ name: "built", file: file("built", 2.5) }],
    });
    await store.createBranch("Barrier-free conversion", base.id);
    const changed = await store.commit("Barrier-free conversion", {
      origin: "openPlan3D",
      layers: [{ name: "built", file: file("built", 2.1) }],
    });
    expect((await store.history(MAIN_BRANCH)).map((v) => v.id)).toEqual([base.id]);
    expect((await store.history("Barrier-free conversion")).map((v) => v.id)).toEqual([
      changed.id,
      base.id,
    ]);
    const branches = await store.branches();
    expect(branches.find((b) => b.name === "Barrier-free conversion")?.from).toBe(base.id);
    await store.deleteBranch("Barrier-free conversion");
    expect((await store.branches()).map((b) => b.name)).toEqual([MAIN_BRANCH]);
  });

  it("refuses unknown branches, bad names and deleting main", async () => {
    const store = await make();
    await expect(store.commit("nope", { origin: "x", layers: [] })).rejects.toThrow();
    const base = await store.commit(MAIN_BRANCH, { origin: "x", layers: [] });
    await expect(store.createBranch("", base.id)).rejects.toThrow();
    await expect(store.createBranch(MAIN_BRANCH, base.id)).rejects.toThrow();
    await expect(store.createBranch("ok", "missing")).rejects.toThrow();
    await expect(store.deleteBranch(MAIN_BRANCH)).rejects.toThrow();
  });
}
