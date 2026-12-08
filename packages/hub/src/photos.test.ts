/* A temporary folder made by the test itself. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PhotoStore, handlePhotoRequest, isPhotoId, photoType } from "./photos.ts";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");

let dir: string | undefined;
let server: Server | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
  const open = server;
  if (open) {
    await new Promise<void>((done) => {
      open.close(() => {
        done();
      });
    });
  }
  server = undefined;
});

describe("photos in the house memory (#410)", () => {
  it("knows JPEG, PNG and WebP by their first bytes, nothing else", () => {
    expect(photoType(JPEG)).toBe("jpg");
    expect(photoType(PNG)).toBe("png");
    expect(photoType(WEBP)).toBe("webp");
    expect(photoType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeUndefined();
    expect(photoType(new Uint8Array())).toBeUndefined();
  });

  it("names a photo by its hash and keeps the same picture once", async () => {
    dir = await mkdtemp(join(tmpdir(), "photos-"));
    const store = new PhotoStore(dir);
    const id = await store.put("mine", JPEG);
    expect(isPhotoId(id)).toBe(true);
    expect(await store.put("mine", JPEG)).toBe(id);
    expect(await readdir(join(dir, "mine"))).toEqual([id]);
    expect(await store.get("mine", id ?? "")).toEqual(new Uint8Array(JPEG));
    expect(await store.get("other", id ?? "")).toBeUndefined();
    expect(await store.get("mine", "../mine.sqlite")).toBeUndefined();
    expect(await store.put("../x", JPEG)).toBeUndefined();
  });

  it("keeps and serves a photo over HTTP, only from DomusVox itself", async () => {
    const store = new PhotoStore();
    const created = createServer((req, res) => {
      void handlePhotoRequest(req, res, store).then((handled) => {
        if (!handled) res.writeHead(404).end();
      });
    });
    server = created;
    await new Promise<void>((done) => {
      created.listen(0, "127.0.0.1", done);
    });
    const base = `http://127.0.0.1:${String((created.address() as AddressInfo).port)}`;

    const put = await fetch(`${base}/api/homes/mine/photos`, { method: "POST", body: PNG });
    expect(put.status).toBe(201);
    const { id } = (await put.json()) as { id: string };
    expect(id).toMatch(/\.png$/);
    const got = await fetch(`${base}/api/homes/mine/photos/${id}`);
    expect(got.headers.get("content-type")).toBe("image/png");
    expect(got.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(PNG);

    const html = await fetch(`${base}/api/homes/mine/photos`, {
      method: "POST",
      body: "<html></html>",
    });
    expect(html.status).toBe(415);
    const foreign = await fetch(`${base}/api/homes/mine/photos`, {
      method: "POST",
      body: PNG,
      headers: { Origin: "http://evil.example" },
    });
    expect(foreign.status).toBe(403);
    const big = await fetch(`${base}/api/homes/mine/photos`, {
      method: "POST",
      body: new Uint8Array(8 * 1024 * 1024 + 1),
    });
    expect(big.status).toBe(413);
    expect((await fetch(`${base}/api/homes/mine/versions`)).status).toBe(404);
  });
});
