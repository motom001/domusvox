/**
 * Photos in the house memory (#410): the type plate, the pipe behind the
 * wall, taken right at the room and kept on the DomusVox server at home,
 * next to the house versions. Never sent anywhere else.
 *
 *   POST /api/homes/<home>/photos        the picture's bytes (JPEG, PNG or WebP): keep it
 *   GET  /api/homes/<home>/photos/<id>   the picture
 *
 * A photo is named by the SHA-256 of its bytes, so the same picture is kept
 * once and its address never changes. The page makes the picture smaller
 * before sending it, which also drops what the camera wrote into it (place,
 * device). Only pictures whose first bytes say what they are are taken.
 */
/* File names are the data folder plus a home id and a hash checked below. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { isHomeId, isPhotoId } from "@domusvox/core";
import { sameOrigin, sendJson } from "./server.ts";

/** A photo made smaller on the tablet stays far below this. */
export const PHOTO_LIMIT = 8 * 1024 * 1024;

export type PhotoType = "jpg" | "png" | "webp";

const MIME: Record<PhotoType, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/** What a picture is, by its first bytes; undefined for anything else. */
export function photoType(bytes: Uint8Array): PhotoType | undefined {
  const at = (i: number) => bytes[i] ?? -1;
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "jpg";
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return "png";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  return undefined;
}

export { isPhotoId };

export class PhotoStore {
  private readonly kept = new Map<string, Uint8Array>();

  /** `dir`: the folder for the photos; leave out to keep them in memory only. */
  constructor(private readonly dir?: string) {}

  /** Keeps a picture and gives its id; undefined if it is no JPEG, PNG or WebP. */
  async put(homeId: string, bytes: Uint8Array): Promise<string | undefined> {
    const type = photoType(bytes);
    if (!type || !isHomeId(homeId)) return undefined;
    const id = `${createHash("sha256").update(bytes).digest("hex")}.${type}`;
    if (!this.dir) {
      this.kept.set(`${homeId}/${id}`, bytes);
      return id;
    }
    const folder = join(this.dir, homeId);
    await mkdir(folder, { recursive: true });
    const file = join(folder, id);
    const temp = `${file}.tmp`;
    await writeFile(temp, bytes, { mode: 0o600 });
    await rename(temp, file);
    return id;
  }

  async get(homeId: string, id: string): Promise<Uint8Array | undefined> {
    if (!isHomeId(homeId) || !isPhotoId(id)) return undefined;
    if (!this.dir) return this.kept.get(`${homeId}/${id}`);
    try {
      return new Uint8Array(await readFile(join(this.dir, homeId, id)));
    } catch {
      return undefined;
    }
  }
}

async function readBytes(req: IncomingMessage, limit: number): Promise<Uint8Array | undefined> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) return undefined;
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/** Answers the requests under /api/homes/<home>/photos. Returns false for every other path. */
export async function handlePhotoRequest(
  req: IncomingMessage,
  res: ServerResponse,
  store: PhotoStore,
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://domusvox");
  // "", "api", "homes", <home>, "photos" and maybe <id>
  const parts = url.pathname.split("/");
  if (
    parts[1] !== "api" ||
    parts[2] !== "homes" ||
    parts[4] !== "photos" ||
    parts.length < 5 ||
    parts.length > 6
  ) {
    return false;
  }
  let homeId: string;
  let id: string | undefined;
  try {
    homeId = decodeURIComponent(parts[3] ?? "");
    id = parts[5] === undefined ? undefined : decodeURIComponent(parts[5]);
  } catch {
    sendJson(res, 404, { error: "Not found." }, headers);
    return true;
  }

  if (id === undefined) {
    if (req.method !== "POST") {
      sendJson(res, 405, { error: "Not allowed." }, headers);
      return true;
    }
    if (!sameOrigin(req)) {
      sendJson(res, 403, { error: "Only DomusVox itself can keep photos." }, headers);
      return true;
    }
    const declared = Number(req.headers["content-length"] ?? "0");
    if (declared > PHOTO_LIMIT) {
      sendJson(res, 413, { error: "The photo is too big." }, headers);
      return true;
    }
    const bytes = await readBytes(req, PHOTO_LIMIT);
    if (!bytes) {
      sendJson(res, 413, { error: "The photo is too big." }, headers);
      return true;
    }
    try {
      const kept = await store.put(homeId, bytes);
      if (!kept) {
        sendJson(res, 415, { error: "Only JPEG, PNG and WebP photos are kept." }, headers);
        return true;
      }
      sendJson(res, 201, { id: kept }, headers);
    } catch {
      sendJson(res, 500, { error: "The photo could not be kept." }, headers);
    }
    return true;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { error: "Not allowed." }, headers);
    return true;
  }
  const bytes = await store.get(homeId, id);
  if (!bytes) {
    sendJson(res, 404, { error: "Not found." }, headers);
    return true;
  }
  const type = id.slice(id.lastIndexOf(".") + 1) as PhotoType;
  res
    .writeHead(200, {
      ...headers,
      "Content-Type": MIME[type],
      "Content-Length": String(bytes.length),
      "X-Content-Type-Options": "nosniff",
      // The id is the hash of the bytes: the picture behind it never changes.
      "Cache-Control": "private, max-age=31536000, immutable",
    })
    .end(req.method === "HEAD" ? undefined : bytes);
  return true;
}
