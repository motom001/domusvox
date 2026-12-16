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
 */
import { statSync } from "node:fs";
import { dirname } from "node:path";
import {
  chooseDataOwner,
  handOverData,
  NODE_IMAGE_USER,
  startAsDataOwner,
} from "../lib/basis-server/startup/data-owner.js";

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

try {
  startAsDataOwner({ app: "DomusVox", dir: data });
} catch (error) {
  // DomusVox still starts and keeps everything in memory; the log says what fixes the folder.
  console.error(`✗ ${error.message}`);
}
if (process.getuid?.() === 0) {
  // Never go on as root, whatever went wrong above.
  try {
    process.setgroups([NODE_IMAGE_USER.gid]);
    process.setgid(NODE_IMAGE_USER.gid);
    process.setuid(NODE_IMAGE_USER.uid);
  } catch (error) {
    console.error(
      `✗ DomusVox cannot leave root (${error.message}) and does not run as root. ` +
        "Give the container cap_add: [SETUID, SETGID, CHOWN] next to cap_drop: [ALL] " +
        "(deploy/docker-compose.yml), or start it with --user 1000:1000.",
    );
    process.exit(1);
  }
}

await import("./domusvox.js");
