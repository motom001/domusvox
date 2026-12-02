#!/usr/bin/env node
// Pins the official packages that ship inside DomusVox (#280) to the newest
// published versions: rewrites packages/wall/bundled-packages.json from the
// catalogue. The build then fetches exactly these archives and checks their
// checksums. Run it before a release, or when a new official package arrived:
//   node scripts/update-bundled-packages.mjs [catalogue URL or file]
// All paths are fixed inside the repository, not user input.
/* eslint-disable security/detect-non-literal-fs-filename */
import { readFileSync, writeFileSync } from "node:fs";

const lockFile = new URL("../packages/wall/bundled-packages.json", import.meta.url);
const lock = JSON.parse(readFileSync(lockFile, "utf8"));
const source = process.argv[2] ?? lock.catalog;
const catalog = JSON.parse(
  source.startsWith("https://") ? await (await fetch(source)).text() : readFileSync(source, "utf8"),
);
const ours = readFileSync(new URL("../version.txt", import.meta.url), "utf8").trim();

const parts = (v) => v.split("-")[0].split(".").map(Number);
const compare = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};
// Official packages ask for ">=x.y.z"; anything else is left out with a note.
const fits = (range) => {
  const match = /^>=\s*(\d+\.\d+\.\d+)$/.exec(range.trim());
  return match ? compare(ours, match[1]) >= 0 : false;
};

const packages = [];
for (const pkg of catalog.packages) {
  if (pkg.publisher !== "domusvox") continue;
  const version = pkg.versions
    .filter((v) => !v.version.includes("-") && fits(v.domusvox))
    .sort((a, b) => compare(b.version, a.version))[0];
  if (!version) {
    console.warn(`- ${pkg.id}: no version fits DomusVox ${ours}, left out`);
    continue;
  }
  packages.push({ id: pkg.id, version: version.version, sha256: version.sha256 });
}
packages.sort((a, b) => a.id.localeCompare(b.id));
writeFileSync(lockFile, `${JSON.stringify({ ...lock, packages }, null, 2)}\n`);
for (const p of packages) console.log(`✓ ${p.id} ${p.version}`);
