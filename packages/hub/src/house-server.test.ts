import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { DOMUSVOX_LAYER, ifcxLayer, MemoryLayerStore, type LayerStore } from "@domusvox/core";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonHomeDirectory, type HomeDirectory } from "./home-directory.ts";
import { handleHouseRequest } from "./house-server.ts";

const wall = (width: number) =>
  ifcxLayer("built", [
    {
      path: "w1",
      attributes: {
        "bsi::ifc::class": { code: "IfcWall", uri: "x" },
        "bsi::ifc::prop::Width": width,
      },
    },
  ]);

describe("/api/homes on the DomusVox server (#52)", () => {
  let server: Server | undefined;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
  });

  async function serve(
    store: LayerStore,
    directory: HomeDirectory = new JsonHomeDirectory(),
  ): Promise<string> {
    const stores = new Map<string, LayerStore>([["my-home", store]]);
    const storeFor = (id: string) => {
      const found = stores.get(id) ?? new MemoryLayerStore();
      stores.set(id, found);
      return found;
    };
    const created = createServer((req, res) => {
      void handleHouseRequest(req, res, storeFor, {}, directory).then((handled) => {
        if (!handled) res.writeHead(404).end();
      });
    });
    server = created;
    await new Promise<void>((resolve) => created.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${String((created.address() as AddressInfo).port)}`;
  }
  const json = { "Content-Type": "application/json" };
  const save = (base: string, body: unknown, headers: Record<string, string> = json) =>
    fetch(`${base}/api/homes/my-home/versions`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

  it("saves versions, lists them and gives each back with its layers", async () => {
    const base = await serve(new MemoryLayerStore());
    expect(await (await fetch(`${base}/api/homes/my-home/branches`)).json()).toEqual({
      branches: [],
    });
    const first = await save(base, {
      origin: "setup",
      layers: [{ name: "built", file: wall(0.2) }],
    });
    expect(first.status).toBe(201);
    const second = await save(base, {
      origin: "openPlan3D",
      message: "Wider wall",
      layers: [{ name: "built", file: wall(0.3) }],
    });
    const v2 = (await second.json()) as { id: string; parent: string };
    expect(v2.parent).toBe("v1");
    const history = (await (await fetch(`${base}/api/homes/my-home/history`)).json()) as {
      versions: { id: string }[];
    };
    expect(history.versions.map((v) => v.id)).toEqual([v2.id, "v1"]);
    const read = (await (await fetch(`${base}/api/homes/my-home/versions/${v2.id}`)).json()) as {
      layers: { name: string; file: { data: { attributes: Record<string, unknown> }[] } }[];
    };
    expect(read.layers[0]?.file.data[0]?.attributes["bsi::ifc::prop::Width"]).toBe(0.3);
    const exported = await fetch(`${base}/api/homes/my-home/versions/${v2.id}/export.ifcx`);
    expect(exported.headers.get("content-disposition")).toContain(`house-${v2.id}.ifcx`);
    expect(((await exported.json()) as { header: { author: string } }).header.author).toBe(
      "openPlan3D",
    );
    expect((await fetch(`${base}/api/homes/my-home/versions/v9`)).status).toBe(404);
  });

  it("refuses a save from a version the branch has moved on from (#685)", async () => {
    const base = await serve(new MemoryLayerStore());
    const layers = [{ name: "built", file: wall(0.2) }];
    const first = (await (await save(base, { origin: "setup", layers })).json()) as { id: string };
    // The laptop saves on top of the first version.
    const laptop = await save(base, { origin: "editor", parent: first.id, layers });
    const second = (await laptop.json()) as { id: string };
    expect(laptop.status).toBe(201);
    // The phone still started from the first one.
    const phone = await save(base, { origin: "editor", parent: first.id, layers });
    expect(phone.status).toBe(409);
    expect(await phone.json()).toMatchObject({ reason: "moved", head: second.id });
    // Without a parent it is saved as before.
    expect((await save(base, { origin: "editor", layers })).status).toBe(201);
  });

  it("takes a home off the list, so no device adds it again (#685)", async () => {
    const directory = new JsonHomeDirectory();
    const base = await serve(new MemoryLayerStore(), directory);
    await save(base, { origin: "setup", layers: [{ name: "built", file: wall(0.2) }] });
    expect((await directory.list()).map((h) => h.id)).toEqual(["my-home"]);
    const removed = await fetch(`${base}/api/homes/my-home`, { method: "DELETE" });
    expect(removed.status).toBe(204);
    expect(await directory.list()).toEqual([]);
    // Its versions stay, as a backup.
    expect((await fetch(`${base}/api/homes/my-home/history`)).status).toBe(200);
  });

  it("says whether it keeps the homes only in memory (#685)", async () => {
    const base = await serve(new MemoryLayerStore());
    expect(await (await fetch(`${base}/api/homes`)).json()).toMatchObject({ kept: "memory" });
  });

  it("lists the homes with their names and newest version, kept in a file", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "domusvox-homes-")), "index.json");
    const base = await serve(new MemoryLayerStore(), new JsonHomeDirectory(file));
    const homes = async () =>
      ((await (await fetch(`${base}/api/homes`)).json()) as { homes: unknown[] }).homes;
    expect(await homes()).toEqual([]);
    await save(base, { origin: "setup", layers: [{ name: "built", file: wall(0.2) }] });
    const listed = (await homes()) as { id: string; name: string; newest?: { id: string } }[];
    expect(listed.map((h) => [h.id, h.name, h.newest?.id])).toEqual([["my-home", "my-home", "v1"]]);
    const named = await fetch(`${base}/api/homes/my-home`, {
      method: "PUT",
      headers: json,
      body: JSON.stringify({ name: "  Haus   48 " }),
    });
    expect(named.status).toBe(204);
    expect(((await homes()) as { name: string }[])[0]?.name).toBe("Haus 48");
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a temporary folder
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual([{ id: "my-home", name: "Haus 48" }]);
    // Saving again keeps the name; a name sent with a version renames it.
    await save(base, { origin: "setup", layers: [{ name: "built", file: wall(0.3) }] });
    expect(((await homes()) as { name: string }[])[0]?.name).toBe("Haus 48");
    await save(base, {
      origin: "setup",
      homeName: "Zuhause",
      layers: [{ name: "built", file: wall(0.4) }],
    });
    expect(((await homes()) as { name: string }[])[0]?.name).toBe("Zuhause");
    expect((await fetch(`${base}/api/homes`, { method: "POST", headers: json })).status).toBe(405);
  });

  it("leaves the DomusVox layer out of the .ifcx export", async () => {
    const base = await serve(new MemoryLayerStore());
    await save(base, {
      origin: "setup",
      layers: [
        { name: "built", file: wall(0.2) },
        { name: DOMUSVOX_LAYER, file: wall(0.5) },
      ],
    });
    const exported = (await (
      await fetch(`${base}/api/homes/my-home/versions/v1/export.ifcx`)
    ).json()) as { data: { attributes: Record<string, unknown> }[] };
    expect(exported.data[0]?.attributes["bsi::ifc::prop::Width"]).toBe(0.2);
  });

  it("starts and drops branches, but keeps main", async () => {
    const base = await serve(new MemoryLayerStore());
    await save(base, { origin: "setup", layers: [{ name: "built", file: wall(0.2) }] });
    const branch = (body: unknown) =>
      fetch(`${base}/api/homes/my-home/branches`, {
        method: "POST",
        headers: json,
        body: JSON.stringify(body),
      });
    expect((await branch({ name: "Barrier-free", from: "v1" })).status).toBe(201);
    expect((await branch({ name: "Barrier-free", from: "v1" })).status).toBe(409);
    expect((await branch({ name: "" })).status).toBe(400);
    const onBranch = await save(base, {
      branch: "Barrier-free",
      origin: "openPlan3D",
      layers: [{ name: "built", file: wall(0.3) }],
    });
    expect(((await onBranch.json()) as { branch: string }).branch).toBe("Barrier-free");
    expect(
      (await fetch(`${base}/api/homes/my-home/branches/main`, { method: "DELETE" })).status,
    ).toBe(409);
    expect(
      (await fetch(`${base}/api/homes/my-home/branches/Barrier-free`, { method: "DELETE" })).status,
    ).toBe(204);
    const { branches } = (await (await fetch(`${base}/api/homes/my-home/branches`)).json()) as {
      branches: { name: string }[];
    };
    expect(branches.map((b) => b.name)).toEqual(["main"]);
  });

  it("takes changes only from its own pages, and only real IFCX", async () => {
    const base = await serve(new MemoryLayerStore());
    const body = { origin: "setup", layers: [{ name: "built", file: wall(0.2) }] };
    expect((await save(base, body, { ...json, Origin: "http://evil.example" })).status).toBe(403);
    expect((await save(base, body, { "Content-Type": "text/plain" })).status).toBe(400);
    expect((await save(base, { ...body, layers: [{ name: "built", file: {} }] })).status).toBe(400);
    expect((await save(base, { ...body, layers: [{ name: "../x", file: wall(1) }] })).status).toBe(
      400,
    );
    expect((await save(base, { ...body, branch: "nowhere" })).status).toBe(409);
    expect((await fetch(`${base}/api/homes/my-home/versions`, { method: "PUT" })).status).toBe(405);
    expect((await fetch(`${base}/index.html`)).status).toBe(404);
  });

  it("keeps each home apart and refuses names that are no home", async () => {
    const base = await serve(new MemoryLayerStore());
    await save(base, { origin: "setup", layers: [{ name: "built", file: wall(0.2) }] });
    const other = await fetch(`${base}/api/homes/holiday-flat/history`);
    expect(await other.json()).toEqual({ versions: [] });
    expect((await fetch(`${base}/api/homes/..%2Fx/history`)).status).toBe(404);
    expect((await fetch(`${base}/api/homes/My_Home/history`)).status).toBe(404);
  });
});
