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
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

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

// The backup of @basis-app/server (#805): the container installs no npm packages, so the
// server's copy goes next to lib/. It needs nothing but Node.js (@basis-app/server/backup).
const basisServer = at("node_modules/@basis-app/server");
const basisTarget = at("registry/npm/domusvox/node_modules/@basis-app/server");
rmSync(at("registry/npm/domusvox/node_modules"), { recursive: true, force: true });
cpSync(join(basisServer, "package.json"), join(basisTarget, "package.json"));
cpSync(join(basisServer, "dist"), join(basisTarget, "dist"), {
  recursive: true,
  filter: (source) => !source.endsWith(".d.ts") && !source.endsWith(".map"),
});
for (const file of ["LICENSE", "README.md"]) {
  if (existsSync(join(basisServer, file))) cpSync(join(basisServer, file), join(basisTarget, file));
}

console.log(
  "✓ registry/npm/core/dist, registry/npm/core/schema, registry/npm/domusvox/demo and registry/npm/domusvox/lib are ready.",
);
