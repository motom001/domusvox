#!/usr/bin/env node
/**
 * The container's start (#830): DomusVox never runs as root. The image starts as root only for
 * this first moment; `startAsDataOwner` of @basis-app/server (docs/guides/server.md there,
 * "Container start") reads who owns the mounted data folder, hands over what belongs to root,
 * drops root for good and checks that the folder can be written. Nothing to set by hand: no
 * PUID/PGID, no chmod 777.
 *
 * The key folder (/keys) and the backup folder (/backups) get the same user, so the secret key
 * and the backups can be written too.
 *
 * Outside a container, or started with `docker run --user`, only the write test runs.
 *
 * The container never just stops (#832): when the data folder cannot be written or root cannot be
 * left, `startContainer` keeps the port open with a page that says what is wrong, what fixes it and
 * where the help is (in the browser's language). Once the folder can be written, DomusVox starts
 * without a restart. Without the right to leave root, DomusVox itself is never loaded.
 */
import { statSync } from "node:fs";
import { dirname } from "node:path";
import { startContainer } from "../lib/basis-server/startup/container-start.js";
import { chooseDataOwner, handOverData } from "../lib/basis-server/startup/data-owner.js";

const data = process.env.DOMUSVOX_DATA ?? "/data";
const beside = [
  process.env.DOMUSVOX_SECRET_KEY_FILE ? dirname(process.env.DOMUSVOX_SECRET_KEY_FILE) : "/keys",
  process.env.DOMUSVOX_BACKUP ?? "/backups",
];

/** Owner of a folder, or undefined when it is missing. */
function ownerOf(dir) {
  try {
    // The folders come from the image and the person's own variables.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    return statSync(dir);
  } catch {
    return undefined;
  }
}

if (process.getuid?.() === 0) {
  // The user the data folder decides on (a missing one becomes the image's user, as in
  // startAsDataOwner); folders of root next to it go to that user as well.
  const owner = ownerOf(data) ?? { uid: 0, gid: 0 };
  const { user } = chooseDataOwner({ uid: owner.uid, gid: owner.gid });
  for (const dir of beside) {
    const s = ownerOf(dir);
    if (!s || (s.uid !== 0 && s.gid !== 0)) continue;
    try {
      const n = handOverData(dir, user);
      if (n)
        console.log(
          `Folder ${dir} belonged to root: handed ${n} entries over to ${user.uid}:${user.gid}.`,
        );
    } catch (error) {
      console.error(`Could not hand ${dir} over to ${user.uid}:${user.gid}: ${error.message}`);
    }
  }
}

await startContainer({
  app: "DomusVox",
  dir: data,
  port: Number(process.env.PORT ?? 8080),
  ...(process.env.HOST ? { host: process.env.HOST } : {}),
});

await import("./domusvox.js");
