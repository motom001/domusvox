#!/usr/bin/env node
// Builds the contents of the published npm packages in registry/npm/:
//   @domusvox/core  compiled JavaScript, type declarations and the JSON Schema from packages/core
//   domusvox        the built Hallway View with the demo house (run `npm run build` first)
//                   and the server side: Homey bridge (lib/homey), Home Assistant
//                   bridge (lib/homeassistant), Overpass cache (lib/osm)
// The output folders are git-ignored; the release workflow runs this before packing.
// All paths are fixed inside the repository, not user input.
/* eslint-disable security/detect-non-literal-fs-filename */
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, posix } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const at = (...parts) => join(root, ...parts);

// @domusvox/core
const coreDist = at("registry/npm/core/dist");
rmSync(coreDist, { recursive: true, force: true });
execFileSync(
  process.execPath,
  [at("node_modules/typescript/bin/tsc"), "-p", at("packages/core/tsconfig.build.json")],
  {
    stdio: "inherit",
  },
);
// The sources import "./x.ts"; published declarations must point at "./x.js".
for (const file of readdirSync(coreDist).filter((f) => f.endsWith(".d.ts"))) {
  const path = join(coreDist, file);
  const text = readFileSync(path, "utf8").replace(
    /(from\s+["']\.{1,2}\/[^"']+)\.ts(["'])/g,
    "$1.js$2",
  );
  writeFileSync(path, text);
}

// The JSON Schema of the house model ships next to the code.
const coreSchema = at("registry/npm/core/schema");
rmSync(coreSchema, { recursive: true, force: true });
cpSync(at("packages/core/schema"), coreSchema, { recursive: true });

// domusvox: the demo
const wallDist = at("packages/wall/dist");
if (!existsSync(join(wallDist, "index.html"))) {
  console.error("✗ packages/wall/dist is missing. Run `npm run build` first.");
  process.exit(1);
}
const demo = at("registry/npm/domusvox/demo");
rmSync(demo, { recursive: true, force: true });
cpSync(wallDist, demo, { recursive: true });

// domusvox: what the server runs besides the files, the device hub
// (packages/hub/src/server.ts), the Homey bridge
// (packages/domusvox-homey/src/server.ts), the Home Assistant bridge
// (packages/domusvox-homeassistant/src/server.ts) and the Overpass cache
// (packages/domusvox-osm/src/cache-server.ts) and the MQTT publisher
// (packages/domusvox-mqtt/src/server.ts)
rmSync(at("registry/npm/domusvox/lib"), { recursive: true, force: true });
for (const pkg of [
  "hub",
  "domusvox-homey",
  "domusvox-homeassistant",
  "domusvox-osm",
  "domusvox-mqtt",
  "domusvox-fritzbox",
  "domusvox-omada",
  "domusvox-unifi",
]) {
  execFileSync(
    process.execPath,
    [at("node_modules/typescript/bin/tsc"), "-p", at(`packages/${pkg}/tsconfig.build.json`)],
    { stdio: "inherit" },
  );
}

// The server's own copy of the core (lib/core): the house versions (#52) need it at run time,
// and the container installs no npm packages. Imports of "@domusvox/core" point at it.
cpSync(coreDist, at("registry/npm/domusvox/lib/core"), {
  recursive: true,
  filter: (source) => !source.endsWith(".d.ts") && !source.includes("contract"),
});
for (const pkg of ["hub", "homey", "homeassistant", "osm", "mqtt", "fritzbox", "omada", "unifi"]) {
  const dir = at("registry/npm/domusvox/lib", pkg);
  if (!existsSync(dir)) continue;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".js"))) {
    const path = join(dir, file);
    writeFileSync(
      path,
      readFileSync(path, "utf8").replace(
        /(from\s+["'])@domusvox\/core(["'])/g,
        "$1../core/index.js$2",
      ),
    );
  }
}

// The backup of @basis-app/server (#805) and its container start (startContainer, #830, #832): the
// container installs no npm packages, so lib/basis-server gets these files of @basis-app/server and
// those they import (Node.js only), and the import in lib/hub/backup.js points at it.
const basisServer = [
  at("packages/hub/node_modules/@basis-app/server"),
  at("node_modules/@basis-app/server"),
].find((dir) => existsSync(dir));
if (!basisServer) throw new Error("@basis-app/server is not installed; run npm ci first.");
const basisDist = join(basisServer, "dist");
const basisTarget = at("registry/npm/domusvox/lib/basis-server");
rmSync(basisTarget, { recursive: true, force: true });
rmSync(at("registry/npm/domusvox/node_modules"), { recursive: true, force: true });
const pending = ["backup/index.js", "startup/data-owner.js", "startup/container-start.js"];
const copied = new Set();
while (pending.length > 0) {
  const file = pending.pop();
  if (copied.has(file)) continue;
  copied.add(file);
  const source = readFileSync(join(basisDist, file), "utf8");
  mkdirSync(dirname(join(basisTarget, file)), { recursive: true });
  writeFileSync(join(basisTarget, file), source.replace(/\n\/\/# sourceMappingURL=.*$/u, "\n"));
  // Examples in doc comments (`await import("./main.ts")`) are no imports.
  const code = source.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/^\s*\/\/.*$/gmu, "");
  const specs = [
    ...code.matchAll(/^\s*(?:import|export)\b[^;"'`]*?\bfrom\s*["']([^"']+)["']/gmu),
    ...code.matchAll(/^\s*import\s*["']([^"']+)["']/gmu),
    ...code.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/gu),
  ];
  for (const [, spec] of specs) {
    if (spec.startsWith(".")) pending.push(posix.join(posix.dirname(file), spec));
    else if (!spec.startsWith("node:"))
      throw new Error(
        `@basis-app/server imports ${spec} (${file}); lib/basis-server must need only Node.js.`,
      );
  }
}
for (const file of ["LICENSE"]) {
  const license = join(basisServer, file);
  if (existsSync(license)) cpSync(license, join(basisTarget, file));
}
const hubBackup = at("registry/npm/domusvox/lib/hub/backup.js");
writeFileSync(
  hubBackup,
  readFileSync(hubBackup, "utf8").replace(
    /(from\s+["'])@basis-app\/server\/backup(["'])/g,
    "$1../basis-server/backup/index.js$2",
  ),
);

console.log(
  "✓ registry/npm/core/dist, registry/npm/core/schema, registry/npm/domusvox/demo and registry/npm/domusvox/lib are ready.",
);
