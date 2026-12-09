/**
 * The versions and branches of each home on the DomusVox server (#52, D57):
 * every app in the home network reads and saves the same house here. A home
 * is named by its id (the homes list, D51); each has a store of its own.
 *
 *   GET    /api/homes                                  the homes on the server, with their newest version,
 *                                                      and kept: "disk" or "memory" (no data folder, #685)
 *   PUT    /api/homes/<home>                           { name }: add a home or rename it
 *   DELETE /api/homes/<home>                           take it off the list; its versions stay (#685)
 *   GET    /api/homes/<home>/branches                  the branches, main first
 *   POST   /api/homes/<home>/branches                  { name, from }: start a branch
 *   DELETE /api/homes/<home>/branches/<name>           drop a branch (not main)
 *   GET    /api/homes/<home>/history?branch=<name>     versions of a branch, newest first
 *   GET    /api/homes/<home>/versions/<id>             a version with its layers
 *   GET    /api/homes/<home>/versions/<id>/export.ifcx the version as one plain .ifcx file
 *   POST   /api/homes/<home>/versions                  { branch, origin, message?, homeName?, parent?, layers }: save
 *                                                      parent: the version the save started from; if the
 *                                                      branch moved on since, 409 with reason "moved" (#685)
 *
 * Changes are only accepted from DomusVox's own pages. The layers are IFCX
 * files; the apps turn the house into layers and back (houseToIfcx, ifcxToHouse).
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  IfcxError,
  LayerStoreError,
  MAIN_BRANCH,
  assertIfcxFile,
  DOMUSVOX_LAYER,
  exportIfcx,
  isHomeId,
  type IfcxFile,
  type LayerStore,
  type NewVersion,
} from "@domusvox/core";
import { JsonHomeDirectory, type HomeDirectory } from "./home-directory.ts";
import { readJson, sameOrigin, sendJson } from "./server.ts";

/** A whole house with furniture and devices stays far below this. */
export const HOUSE_BODY_LIMIT = 20 * 1024 * 1024;

/** A version to save from a request body; undefined if it is not one. */
export function parseVersion(data: unknown):
  | {
      readonly branch: string;
      readonly version: NewVersion;
      readonly homeName: string;
      readonly parent?: string | undefined;
    }
  | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const d = data as Record<string, unknown>;
  if (typeof d.origin !== "string" || d.origin.length === 0 || d.origin.length > 200)
    return undefined;
  if (d.message !== undefined && (typeof d.message !== "string" || d.message.length > 2000))
    return undefined;
  if (!Array.isArray(d.layers) || d.layers.length === 0 || d.layers.length > 32) return undefined;
  const layers: { name: string; file: IfcxFile }[] = [];
  for (const layer of d.layers as unknown[]) {
    const l = layer as { name?: unknown; file?: unknown } | null;
    if (!l || typeof l.name !== "string" || !/^[\w -]{1,64}$/u.test(l.name)) return undefined;
    try {
      assertIfcxFile(l.file);
    } catch {
      return undefined;
    }
    layers.push({ name: l.name, file: l.file });
  }
  return {
    branch: typeof d.branch === "string" ? d.branch : MAIN_BRANCH,
    // The home's name, so other devices find it under that name; checked by the directory.
    homeName: typeof d.homeName === "string" ? d.homeName : "",
    // What the saving device started from, so it never replaces another device's save unseen.
    parent: typeof d.parent === "string" ? d.parent : undefined,
    version: {
      origin: d.origin,
      ...(typeof d.message === "string" && { message: d.message }),
      layers,
    },
  };
}

/** Where no directory is given (tests, a server without a data folder): in memory. */
const memoryDirectory = new JsonHomeDirectory();

/** Answers the requests under /api/homes. Returns false for every other path. */
export async function handleHouseRequest(
  req: IncomingMessage,
  res: ServerResponse,
  storeFor: (homeId: string) => LayerStore,
  headers: Readonly<Record<string, string>> = {},
  directory: HomeDirectory = memoryDirectory,
  kept: "disk" | "memory" = "memory",
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://domusvox");
  if (url.pathname !== "/api/homes" && !url.pathname.startsWith("/api/homes/")) return false;
  const reading = req.method === "GET" || req.method === "HEAD";
  if (url.pathname === "/api/homes" || url.pathname === "/api/homes/") {
    if (!reading) {
      sendJson(res, 405, { error: "Not allowed." }, headers);
      return true;
    }
    const homes = await Promise.all(
      (await directory.list()).map(async (home) => {
        const newest = (await storeFor(home.id).history(MAIN_BRANCH))[0];
        return { ...home, ...(newest && { newest: { id: newest.id, at: newest.at } }) };
      }),
    );
    sendJson(res, 200, { homes, kept }, headers);
    return true;
  }
  const rest = url.pathname.slice("/api/homes/".length);
  const slash = rest.indexOf("/");
  const homeId = slash < 0 ? rest : rest.slice(0, slash);
  if (!isHomeId(homeId)) {
    sendJson(res, 404, { error: "No such home." }, headers);
    return true;
  }
  const path = `/api/house${slash < 0 ? "" : rest.slice(slash)}`;
  if (!reading && !sameOrigin(req)) {
    sendJson(res, 403, { error: "Changes are only accepted from DomusVox itself." }, headers);
    return true;
  }
  const store = storeFor(homeId);
  const fail = (error: unknown) => {
    if (error instanceof LayerStoreError || error instanceof IfcxError) {
      sendJson(res, 409, { error: error.message }, headers);
      return;
    }
    throw error;
  };

  try {
    if (path === "/api/house" && req.method === "PUT") {
      const body = (await readJson(req)) as { name?: unknown } | undefined;
      if (typeof body?.name !== "string") {
        sendJson(res, 400, { error: "A home needs a name." }, headers);
        return true;
      }
      await directory.put(homeId, body.name);
      res.writeHead(204, headers).end();
      return true;
    }
    if (path === "/api/house" && req.method === "DELETE") {
      await directory.remove(homeId);
      res.writeHead(204, headers).end();
      return true;
    }
    if (path === "/api/house/branches" && reading) {
      sendJson(res, 200, { branches: await store.branches() }, headers);
      return true;
    }
    if (path === "/api/house/branches" && req.method === "POST") {
      const body = (await readJson(req)) as { name?: unknown; from?: unknown } | undefined;
      if (typeof body?.name !== "string" || typeof body.from !== "string") {
        sendJson(
          res,
          400,
          { error: "A branch needs a name and the version it starts from." },
          headers,
        );
        return true;
      }
      sendJson(res, 201, await store.createBranch(body.name, body.from), headers);
      return true;
    }
    const branch = /^\/api\/house\/branches\/([^/]+)$/u.exec(path)?.[1];
    if (branch !== undefined && req.method === "DELETE") {
      await store.deleteBranch(decodeURIComponent(branch));
      res.writeHead(204, headers).end();
      return true;
    }
    if (path === "/api/house/history" && reading) {
      const name = url.searchParams.get("branch") ?? MAIN_BRANCH;
      sendJson(res, 200, { versions: await store.history(name) }, headers);
      return true;
    }
    if (path === "/api/house/versions" && req.method === "POST") {
      const parsed = parseVersion(await readJson(req, HOUSE_BODY_LIMIT));
      if (!parsed) {
        sendJson(res, 400, { error: "Not a house version DomusVox understands." }, headers);
        return true;
      }
      if (parsed.parent !== undefined) {
        const head = (await store.branches()).find((b) => b.name === parsed.branch)?.head;
        if (head !== undefined && head !== parsed.parent) {
          sendJson(
            res,
            409,
            { error: "Changed on another device.", reason: "moved", head },
            headers,
          );
          return true;
        }
      }
      const saved = await store.commit(parsed.branch, parsed.version);
      // A home that keeps versions is listed, under its id until it is given a name.
      await directory.put(homeId, parsed.homeName);
      sendJson(res, 201, saved, headers);
      return true;
    }
    const match = /^\/api\/house\/versions\/([\w-]+)(\/export\.ifcx)?$/u.exec(path);
    if (match?.[1] && reading) {
      const version = await store.version(match[1]);
      if (!version) {
        sendJson(res, 404, { error: "No such version." }, headers);
        return true;
      }
      const layers = await store.layers(version.id);
      if (match[2]) {
        // The DomusVox layer is the house as DomusVox keeps it, for DomusVox only.
        const file = exportIfcx(
          layers.filter((l) => l.name !== DOMUSVOX_LAYER).map((l) => l.file),
          `domusvox-${version.id}`,
          { author: version.origin, timestamp: version.at },
        );
        res
          .writeHead(200, {
            ...headers,
            "Content-Type": "application/json; charset=utf-8",
            "Content-Disposition": `attachment; filename="house-${version.id}.ifcx"`,
            "Cache-Control": "no-store",
          })
          .end(JSON.stringify(file));
        return true;
      }
      sendJson(res, 200, { version, layers }, headers);
      return true;
    }
  } catch (error) {
    fail(error);
    return true;
  }

  sendJson(res, reading ? 404 : 405, { error: reading ? "Not found." : "Not allowed." }, headers);
  return true;
}
