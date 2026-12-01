#!/usr/bin/env node
// DomusVox Wall with the demo house, served from this package without any
// dependencies: `npx domusvox` and open the printed address.
// Options: --port <n> (default 4173), --host <address> (default 127.0.0.1).
// The environment variables PORT and HOST do the same (used by the container).
// Homey Pro (optional): HOMEY_ADDRESS and HOMEY_API_KEY (or HOMEY_API_KEY_FILE)
// connect the house to Homey; the key stays on this server (docs/guides/homey.md).
// --data <folder> or DOMUSVOX_DATA: where the server keeps what it caches
// (answers from OpenStreetMap's Overpass, #209); without it, in memory only.
import { createReadStream, readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { handleHomeyRequest, HomeyBridge, homeyConfigFromEnv } from "../lib/homey/server.js";
import { handleOverpassRequest, OverpassCache } from "../lib/osm/cache-server.js";

const { values } = parseArgs({
  options: {
    port: { type: "string", default: process.env.PORT ?? "4173" },
    host: { type: "string", default: process.env.HOST ?? "127.0.0.1" },
    data: { type: "string", default: process.env.DOMUSVOX_DATA },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (values.help) {
  console.log("Usage: domusvox [--port 4173] [--host 127.0.0.1] [--data <folder>]");
  process.exit(0);
}

const port = Number(values.port);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`✗ Invalid port: ${values.port}`);
  process.exit(1);
}

let homeyConfig;
try {
  homeyConfig = homeyConfigFromEnv();
} catch (error) {
  console.error(`✗ Homey: cannot read HOMEY_API_KEY_FILE (${error.code ?? "error"})`);
  process.exit(1);
}
const homey = homeyConfig ? new HomeyBridge(homeyConfig) : undefined;
const version = JSON.parse(
  // The package's own package.json, a fixed path.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version;
const overpass = new OverpassCache({
  dir: values.data ? join(values.data, "cache", "overpass") : undefined,
  userAgent: `DomusVox/${version} (+https://github.com/motom001/domusvox)`,
});

const root = fileURLToPath(new URL("../demo/", import.meta.url));
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};
const headers = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
  // connect-src: the setup assistant asks the map and land register services
  // itself, from the browser (address search, buildings, parcels; an own
  // Overpass server may run on plain http at home). Scripts stay 'self'.
  "Content-Security-Policy":
    "default-src 'self'; connect-src 'self' https: http:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
};

/** Maps a URL path to a file inside the demo folder, or null if it leaves the folder. */
function resolve(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0] ?? "/");
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const file = normalize(join(root, decoded.endsWith("/") ? `${decoded}index.html` : decoded));
  return file.startsWith(root.endsWith(sep) ? root : root + sep) ? file : null;
}

const server = createServer(async (req, res) => {
  if (await handleHomeyRequest(req, res, homey, headers)) return;
  if (await handleOverpassRequest(req, res, overpass, headers)) return;
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { ...headers, Allow: "GET, HEAD" }).end();
    return;
  }
  if (req.url === "/healthz") {
    res.writeHead(200, { ...headers, "Content-Type": "text/plain" }).end("ok");
    return;
  }
  const file = resolve(req.url ?? "/");
  // resolve() keeps every path inside the demo folder.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const info = file ? await stat(file).catch(() => null) : null;
  if (!file || !info?.isFile()) {
    res.writeHead(404, { ...headers, "Content-Type": "text/plain" }).end("Not found");
    return;
  }
  res.writeHead(200, {
    ...headers,
    "Content-Type": types[extname(file)] ?? "application/octet-stream",
    "Content-Length": info.size,
    "Cache-Control": file.includes(`${sep}assets${sep}`)
      ? "public, max-age=31536000, immutable"
      : "no-cache",
  });
  if (req.method === "HEAD") res.end();
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  else createReadStream(file).pipe(res);
});

server.listen(port, values.host, () => {
  const shown = values.host === "0.0.0.0" || values.host === "::" ? "localhost" : values.host;
  console.log(`DomusVox Wall with the demo house: http://${shown}:${port}/`);
  void overpass.keptOn().then((where) => {
    console.log(
      where === "disk"
        ? "OpenStreetMap answers are kept in the data folder."
        : "OpenStreetMap answers are kept in memory only (no writable data folder).",
    );
  });
  if (homey) {
    homey.start();
    console.log(`Homey: connecting to ${homeyConfig.address} (the API key stays on this server).`);
  }
  console.log("Press Ctrl+C to stop.");
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    homey?.stop();
    server.closeAllConnections();
    server.close(() => process.exit(0));
  });
}
