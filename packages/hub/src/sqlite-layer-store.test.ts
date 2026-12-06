import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MAIN_BRANCH, ifcxLayer } from "@domusvox/core";
import { layerStoreContract } from "../../core/src/layer-store.contract.ts";
import { SqliteLayerStore } from "./sqlite-layer-store.ts";

describe("SqliteLayerStore", () => {
  layerStoreContract(() => new SqliteLayerStore(":memory:"));

  const dir = mkdtempSync(join(tmpdir(), "domusvox-layers-"));
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("keeps versions in the file across restarts", async () => {
    const path = join(dir, "house.sqlite");
    const first = new SqliteLayerStore(path);
    const file = ifcxLayer("built", [{ path: "wall", attributes: { h: 2.5 } }], { timestamp: "t" });
    const version = await first.commit(MAIN_BRANCH, {
      origin: "setup",
      layers: [{ name: "built", file }],
    });
    first.close();
    const again = new SqliteLayerStore(path);
    expect((await again.history(MAIN_BRANCH)).map((v) => v.id)).toEqual([version.id]);
    expect((await again.layers(version.id))[0]?.file).toEqual(file);
    again.close();
  });
});
