#!/usr/bin/env node
// DomusVox Wall with the demo house, served from this package without any
// dependencies: `npx domusvox` and open the printed address.
// Options: --port <n> (default 4173), --host <address> (default 127.0.0.1).
// The environment variables PORT and HOST do the same (used by the container).
// --openplan3d <dir|url> (or OPENPLAN3D): serves the openPlan3D editor under /plan/,
// either by starting its built server from <dir> on 127.0.0.1 or by forwarding to <url>.
// Homey Pro (optional): HOMEY_ADDRESS and HOMEY_API_KEY (or HOMEY_API_KEY_FILE)
// connect the house to Homey; the key stays on this server (docs/guides/homey.md).
// Home Assistant (optional): HOMEASSISTANT_ADDRESS and HOMEASSISTANT_TOKEN (or
// HOMEASSISTANT_TOKEN_FILE); as a Home Assistant add-on it connects by itself
// (docs/guides/home-assistant.md). zigbee2mqtt (optional, #48): ZIGBEE2MQTT_URL with
// ZIGBEE2MQTT_USERNAME and ZIGBEE2MQTT_PASSWORD (or _FILE) reads the Zigbee devices straight
// from the MQTT broker (docs/guides/zigbee2mqtt.md). All three can also be added in the Workbench.
// Ablago (optional): ABLAGO_ADDRESS and ABLAGO_API_KEY (or ABLAGO_API_KEY_FILE) link
// documents into the house memory; the key stays on this server (docs/guides/ablago.md).
// Home network (optional, read only, #467): FRITZBOX_PASSWORD (or _FILE) with FRITZBOX_USER and
// FRITZBOX_ADDRESS; OMADA_ADDRESS, OMADA_ID, OMADA_CLIENT_ID, OMADA_CLIENT_SECRET (or _FILE),
// OMADA_SITE; UNIFI_ADDRESS, UNIFI_API_KEY (or _FILE), UNIFI_SITE. Secrets stay on this server.
// --data <folder> or DOMUSVOX_DATA: where the server keeps what it caches
// (answers from OpenStreetMap's Overpass, #209) and the house's versions and branches
// (homes/<home>.sqlite, #52); without it, in memory only.
// DOMUSVOX_SECRET_KEY (a passphrase) or DOMUSVOX_SECRET_KEY_FILE (created if missing): encrypts
// the keys and passwords kept in the data folder (#582); keep it apart from the backup.
// Tablets (#413, D60): until the first tablet is paired in the Workbench, everyone in the
// network may do everything. --recover (or DOMUSVOX_RECOVER=1) prints a setup code in the log
// to pair a device that may set up again; it is printed anyway while no such device exists.
// Persons (#683): accounts with passkey or password and an authenticator app, kept in
// <data>/persons/; created in the Workbench under People, each with a setup link.
// AI assistants (#497): an AI of your choice reads the house and suggests changes through the
// MCP server at /mcp, with a key created in the Workbench (docs/guides/ai-assistant.md).
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createServer, request as httpRequest } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { HomeyBridge, homeyConfigFromEnv, homeySourceKind } from "../lib/homey/server.js";
import {
  HomeAssistantBridge,
  homeAssistantConfigFromEnv,
  homeAssistantSourceKind,
} from "../lib/homeassistant/server.js";
import { DeviceHub, handleHubRequest, healthText } from "../lib/hub/server.js";
import { handleSourcesRequest, SourceSettings } from "../lib/hub/settings.js";
import { loadSecretKey, secretKeyMessage, useSecretKey } from "../lib/hub/sealed.js";
import { AblagoLink, ablagoConfigFromEnv, handleAblagoRequest } from "../lib/hub/ablago.js";
import { handleNetworkRequest, NetworkHomes } from "../lib/hub/network-read.js";
import { fritzboxReaderFromEnv } from "../lib/fritzbox/server.js";
import { omadaReaderFromEnv } from "../lib/omada/server.js";
import { unifiReaderFromEnv } from "../lib/unifi/server.js";
import { JsonHomeDirectory } from "../lib/hub/home-directory.js";
import { createDomusVoxBackup } from "../lib/hub/backup.js";
import { accessGate, fenceOf, handleTabletRequest, mayUnlock, whoIs } from "../lib/hub/access.js";
import { TabletRegistry } from "../lib/hub/tablets.js";
import { PersonRegistry } from "../lib/hub/persons.js";
import { handleAuthRequest, handlePersonRequest } from "../lib/hub/auth.js";
import { handleTabletCareRequest, TabletPresence } from "../lib/hub/tablet-care.js";
import { handleKioskRequest, KioskLink } from "../lib/hub/kiosk.js";
import { handlePinRequest, PinLock, withPin } from "../lib/hub/pin.js";
import { handleHouseRequest } from "../lib/hub/house-server.js";
import { FileDocStore, handleDocRequest } from "../lib/hub/docs.js";
import { PhotoStore, handlePhotoRequest } from "../lib/hub/photos.js";
import { handleScopedRequest, roomsOfScope, scopeOf, ZoneGuard } from "../lib/hub/zones-access.js";
import { fencedDirectory, homeFence } from "../lib/hub/home-fence.js";
import { AiKeyRegistry, handleAiKeyRequest } from "../lib/hub/ai-keys.js";
import { handleMcpRequest } from "../lib/hub/mcp.js";
import { handleOAuthRequest, OAuthServer } from "../lib/hub/oauth.js";
import { checkTextsFromFile, elementsFromFile } from "../lib/hub/elements-file.js";
import {
  ExportSettings,
  handleExportRequest,
  maintenanceDoneOnMain,
  NewestHouses,
} from "../lib/hub/export-server.js";
import { mqttConfigFromEnv, MqttPublisher } from "../lib/mqtt/server.js";
import {
  Zigbee2MqttBridge,
  zigbee2MqttConfigFromEnv,
  zigbee2MqttSourceKind,
} from "../lib/mqtt/zigbee2mqtt-bridge.js";
import { handleDiscoverRequest } from "../lib/hub/discover.js";
import { announce, defaultNames, lanAddresses } from "../lib/hub/announce.js";
import { ClimateHistory, MemoryLayerStore } from "../lib/core/index.js";
import { handleOverpassRequest, OverpassCache } from "../lib/osm/cache-server.js";

const { values } = parseArgs({
  options: {
    port: { type: "string", default: process.env.PORT ?? "4173" },
    host: { type: "string", default: process.env.HOST ?? "127.0.0.1" },
    openplan3d: { type: "string", default: process.env.OPENPLAN3D ?? "" },
    data: { type: "string", default: process.env.DOMUSVOX_DATA },
    // The backups (#805): their own folder, never inside the data folder; in Docker a volume on /backups.
    backup: {
      type: "string",
      default: process.env.DOMUSVOX_BACKUP ?? (existsSync("/backups") ? "/backups" : undefined),
    },
    recover: { type: "boolean", default: process.env.DOMUSVOX_RECOVER === "1" },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (values.help) {
  console.log(
    "Usage: domusvox [--port 4173] [--host 127.0.0.1] [--openplan3d <dir|url>] [--data <folder>] [--backup <folder>] [--recover]",
  );
  process.exit(0);
}

const port = Number(values.port);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`✗ Invalid port: ${values.port}`);
  process.exit(1);
}

/**
 * openPlan3D under /plan/ (#187): the editor is shipped next to DomusVox and opened inside it,
 * so a plan never has to be downloaded and uploaded again. A folder holds openPlan3D's built
 * server (built with OPENPLAN3D_BASE_PATH=/plan), which is started on the loopback address only;
 * a URL names one that already runs.
 */
const OPENPLAN3D_PORT = 4190;
let planTarget = null;
let planServer = null;
if (values.openplan3d) {
  if (/^https?:\/\//.test(values.openplan3d)) {
    planTarget = new URL(values.openplan3d);
  } else {
    planTarget = new URL(`http://127.0.0.1:${OPENPLAN3D_PORT}`);
    planServer = spawn(process.execPath, [join(values.openplan3d, "build", "index.js")], {
      env: {
        PATH: process.env.PATH ?? "",
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: String(OPENPLAN3D_PORT),
        BODY_SIZE_LIMIT: "0",
        // openPlan3D's embed mode (embed v1) is on only for the origins named here; "self" is
        // DomusVox itself, which serves the editor under /plan/.
        PUBLIC_EMBED_ALLOWED_ORIGINS: "self",
      },
      stdio: ["ignore", "inherit", "inherit"],
    });
    planServer.on("exit", (code) => {
      console.error(`✗ openPlan3D stopped (${code ?? "signal"}); /plan/ is unavailable.`);
      planServer = null;
    });
  }
}

/** Forwards a request under /plan/ to openPlan3D, keeping its own answer headers. */
function forwardToPlan(req, res) {
  const upstream = httpRequest(
    {
      host: planTarget.hostname,
      port: planTarget.port,
      method: req.method,
      path: req.url,
      headers: { ...req.headers, host: planTarget.host },
    },
    (answer) => {
      res.writeHead(answer.statusCode ?? 502, {
        ...answer.headers,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      });
      answer.pipe(res);
    },
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { ...headers, "Content-Type": "text/plain" });
    res.end("openPlan3D is not running.");
  });
  req.pipe(upstream);
}
// Keys and passwords in the data folder are encrypted at rest (#582), with DOMUSVOX_SECRET_KEY
// or the key file DOMUSVOX_SECRET_KEY_FILE; the key never lies in the data folder.
let secretKey;
if (values.data) {
  // In the container the key lies in its own folder /keys, next to /data.
  secretKey = await loadSecretKey(
    process.env,
    existsSync("/keys") ? "/keys/secret.key" : undefined,
  );
  useSecretKey(secretKey.key);
  console.log(secretKeyMessage(secretKey.source));
}
let homeyConfig;
try {
  homeyConfig = homeyConfigFromEnv();
} catch (error) {
  console.error(`✗ Homey: cannot read HOMEY_API_KEY_FILE (${error.code ?? "error"})`);
  process.exit(1);
}
let mqttConfig;
try {
  mqttConfig = mqttConfigFromEnv();
} catch (error) {
  console.error(`✗ MQTT: cannot read MQTT_PASSWORD_FILE (${error.code ?? "error"})`);
  process.exit(1);
}
let zigbee2MqttConfig;
try {
  zigbee2MqttConfig = zigbee2MqttConfigFromEnv();
} catch (error) {
  console.error(`✗ zigbee2mqtt: cannot read ZIGBEE2MQTT_PASSWORD_FILE (${error.code ?? "error"})`);
  process.exit(1);
}
let homeAssistantConfig;
try {
  homeAssistantConfig = homeAssistantConfigFromEnv();
} catch (error) {
  console.error(
    `✗ Home Assistant: cannot read HOMEASSISTANT_TOKEN_FILE (${error.code ?? "error"})`,
  );
  process.exit(1);
}
// Every smart home system feeds the device hub; the views only talk to the hub (D53).
const hub = new DeviceHub();
// Ablago for the house memory (#409): set up in the house memory or through the environment.
let ablagoEnv;
try {
  ablagoEnv = await ablagoConfigFromEnv(process.env);
} catch (error) {
  console.error(`✗ Ablago: cannot read ABLAGO_API_KEY_FILE (${error.code ?? "error"})`);
  process.exit(1);
}
const ablago = new AblagoLink({
  dir: values.data ? join(values.data, "integrations") : undefined,
  fromEnv: ablagoEnv,
});
await ablago.load();
// The systems that run the home network, read only (#467).
let networkReaders;
try {
  networkReaders = (
    await Promise.all([
      fritzboxReaderFromEnv(process.env),
      omadaReaderFromEnv(process.env),
      unifiReaderFromEnv(process.env),
    ])
  ).filter((reader) => reader !== undefined);
} catch (error) {
  console.error(`✗ Network: cannot read a *_FILE secret (${error.code ?? "error"})`);
  process.exit(1);
}
/** Which home each of them belongs to: a home network lies in one home. */
const networkHomes = new NetworkHomes(
  values.data ? join(values.data, "integrations", "network.json") : undefined,
);
await networkHomes.load();
const version = JSON.parse(
  // The package's own package.json, a fixed path.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version;
const overpass = new OverpassCache({
  dir: values.data ? join(values.data, "cache", "overpass") : undefined,
  userAgent: `DomusVox/${version} (+https://github.com/motom001/domusvox)`,
});

/**
 * The versions and branches of each home (#52, D57): one SQLite file per home in the data
 * folder (homes/<home>.sqlite), a copy of which is a backup; in memory only without a data
 * folder or where Node.js has no SQLite.
 */
let SqliteLayerStore;
let houseKept = "memory";
if (values.data) {
  try {
    ({ SqliteLayerStore } = await import("../lib/hub/sqlite-layer-store.js"));
    // The data folder is the person's own choice (--data or DOMUSVOX_DATA).
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    await mkdir(join(values.data, "homes"), { recursive: true });
    houseKept = "disk";
  } catch (error) {
    console.error(`✗ House versions: cannot use the data folder (${error.code ?? error.message}).`);
  }
}
if (houseKept === "memory") {
  // Every device would see the same, but only until the server stops (#685).
  console.error(
    "✗ No data folder: homes, versions, contacts and settings are kept in memory only and are gone after a restart. " +
      "Give a writable folder with --data or DOMUSVOX_DATA (in Docker: a volume on /data).",
  );
} else {
  console.log(`✓ Data folder: ${values.data}`);
}
/** Photos of the house memory (#410), next to the house versions (photos/<home>/ in the data folder). */
const photos = new PhotoStore(houseKept === "disk" ? join(values.data, "photos") : undefined);
/** Which homes there are and what they are called, so every device finds them (homes/index.json). */
const homeDirectory = new JsonHomeDirectory(
  houseKept === "disk" ? join(values.data, "homes", "index.json") : undefined,
);
/** What the pages kept in the browser before (#685): docs/ and homes/<home>/docs/ in the data folder. */
const docs = new FileDocStore(houseKept === "disk" ? values.data : undefined);
const houseStores = new Map();
/**
 * Back up and restore the whole DomusVox (#805): every home, photos, packages and integrations,
 * tablets and persons, encrypted with a key derived from the secret key. After a restore DomusVox
 * stops, and Docker starts it anew (restart: unless-stopped), so everything is read again.
 */
let backup;
if (houseKept === "disk" && values.backup) {
  try {
    backup = createDomusVoxBackup({
      data: values.data,
      folder: values.backup,
      key: () => secretKey?.key,
      version,
      pause: () => {
        for (const store of houseStores.values()) store.close?.();
        houseStores.clear();
      },
      restart: () => {
        server.closeAllConnections();
        process.exit(0);
      },
      log: (line) => console.log(line),
    });
    backup.backups.start();
    console.log(
      secretKey?.key
        ? `✓ Backups: ${values.backup} (encrypted; keep the emergency sheet apart from them).`
        : "✗ Backups: no secret key, so no backup can be made (DOMUSVOX_SECRET_KEY_FILE).",
    );
  } catch (error) {
    console.error(`✗ Backups: ${error.message}`);
  }
} else if (houseKept === "disk") {
  console.log("Backups: off. Give a folder of their own with --backup or DOMUSVOX_BACKUP.");
}
/** The store of one home; `homeId` is checked by handleHouseRequest (letters, digits, dashes). */
function houseStore(homeId) {
  let store = houseStores.get(homeId);
  if (!store) {
    store =
      houseKept === "disk"
        ? new SqliteLayerStore(join(values.data, "homes", `${homeId}.sqlite`))
        : new MemoryLayerStore();
    houseStores.set(homeId, store);
  }
  return store;
}

/** Reads the houses to check rights per zone (#500). */
const zoneGuard = new ZoneGuard(houseStore);
/** What DomusVox works out, for Home Assistant, Homey and MQTT (#533): the newest house of each home. */
const newestHouses = new NewestHouses(houseStore);
/**
 * The smart home systems of every home (#47): added in the Workbench and kept in the data
 * folder per home, or set up through environment variables (which then cannot be changed
 * there). A system from before systems belonged to a home goes to the home whose house
 * already holds the most of its devices.
 */
const sourceSettings = new SourceSettings(hub, {
  kinds: [homeySourceKind(homeyConfig?.pollMs), homeAssistantSourceKind(), zigbee2MqttSourceKind()],
  dir: values.data ? join(values.data, "integrations") : undefined,
  fromEnv: [
    ...(homeyConfig ? [new HomeyBridge(homeyConfig)] : []),
    ...(homeAssistantConfig ? [new HomeAssistantBridge(homeAssistantConfig)] : []),
    ...(zigbee2MqttConfig ? [new Zigbee2MqttBridge(zigbee2MqttConfig)] : []),
  ],
  guessHome: async (sourceId) => {
    let best;
    let most = 0;
    for (const { id } of await homeDirectory.list()) {
      const house = await newestHouses.house(id).catch(() => undefined);
      const count =
        house?.household.devices.filter((d) => d.id.startsWith(`${sourceId}-`)).length ?? 0;
      if (count > most) {
        best = id;
        most = count;
      }
    }
    return best;
  },
});
/** What goes out at all, chosen in the Workbench (#534). */
const exportSettings = new ExportSettings(
  values.data ? join(values.data, "integrations", "export.json") : undefined,
);
await exportSettings.load();
/** The humidity of the last 24 hours, in memory only: airing trends and the mould estimate (#537). */
const climateHistory = new ClimateHistory();
// A device that two systems report is shown once; a house may know it by either id (#48).
const deviceStates = () =>
  new Map(
    hub.status().devices.flatMap((d) => [d.id, ...(d.aliases ?? [])].map((id) => [id, d.state])),
  );
hub.subscribe((event) => {
  if (event.type === "status") climateHistory.add(deviceStates(), Date.now());
});
const exportSources = {
  groups: (homeId) => exportSettings.groups(homeId),
  homes: async () => (await homeDirectory.list()).map((h) => h.id),
  house: (homeId) => newestHouses.house(homeId),
  states: deviceStates,
  history: climateHistory,
  // The tablets on the wall, not the hubs; presence and registry come below and are read only later.
  tablets: () => {
    const wall = tablets.list().filter((t) => t.kind !== "hub");
    const status = presence.status(wall.map((t) => t.id));
    return wall.map((t) => ({
      id: t.id,
      name: t.name,
      online: status[t.id]?.online ?? false,
      ...(status[t.id]?.report?.battery && { battery: status[t.id].report.battery }),
      ...(t.start.view && { startView: t.start.view }),
    }));
  },
  // What hubs may do (#537, #538): mark maintenance done, wake tablets, set where they open.
  actions: {
    maintenanceDone: (homeId, entryId, date, by) =>
      maintenanceDoneOnMain(zoneGuard, homeId, entryId, date, by),
    tabletCommand: (tabletId, command) => presence.command(tabletId, command),
    tabletStartView: async (tabletId, view) => {
      const tablet = tablets.get(tabletId);
      if (tablet) await tablets.update(tabletId, { start: { ...tablet.start, view } });
    },
  },
  subscribe: (listener) =>
    hub.subscribe((event) => {
      if (event.type === "status") listener();
    }),
  // A tablet or hub with rights per flat reads only its flats' rooms, and nothing of another home (#500).
  roomsFor: (requester, house) => {
    const scope = scopeOf(requester);
    return scope ? roomsOfScope(house, scope).see : undefined;
  },
};

/** DomusVox's own results to an MQTT broker, with Home Assistant discovery (#536). */
const mqtt = mqttConfig
  ? new MqttPublisher(mqttConfig, { ...exportSources, homes: () => homeDirectory.list() }, version)
  : undefined;

/** The tablets paired with this server and what each may do (#413, #414). */
const tablets = new TabletRegistry({
  file: values.data ? join(values.data, "tablets", "tablets.json") : undefined,
});
const tabletsKept = await tablets.load();
/** Person accounts (#683): sign-in with passkey or password and a second factor. */
const persons = new PersonRegistry({
  dir: values.data ? join(values.data, "persons") : undefined,
});
await persons.load();
/** Which tablets are online and what they reported, to look after them (#416). */
const presence = new TabletPresence();
const tabletIds = () => tablets.list().map((t) => t.id);
/** Fully Kiosk on a tablet, if set up in the Workbench (#417); the password stays here. */
const kiosk = new KioskLink({
  file: values.data ? join(values.data, "tablets", "kiosk.json") : undefined,
});
await kiosk.load();
/** The PIN that unlocks the Workbench on a wall tablet for 15 minutes (#129). */
const pin = new PinLock({
  file: values.data ? join(values.data, "tablets", "pin.json") : undefined,
});
await pin.load();

const root = fileURLToPath(new URL("../demo/", import.meta.url));

/** Keys of AI assistants and their log (#497); only the keys' hashes are kept. */
const aiKeys = new AiKeyRegistry({
  file: values.data ? join(values.data, "tablets", "ai-keys.json") : undefined,
});
await aiKeys.load();
/** Apps a person connects with their own account, e.g. Claude as a connector (OAuth, #497, #683). */
const oauth = new OAuthServer({
  file: values.data ? join(values.data, "tablets", "ai-oauth.json") : undefined,
  personOf: (id) => persons.get(id),
});
await oauth.load();
/** What the AI tools read and where suggestions go: the same homes as the apps (#497, D65). */
const mcp = {
  keys: aiKeys,
  oauth,
  storeFor: houseStore,
  directory: homeDirectory,
  elements: elementsFromFile(join(root, "bundled", "elements.json")),
  checkTexts: checkTextsFromFile(join(root, "bundled", "check-texts.json")),
  states: () => new Map(hub.status().devices.map((device) => [device.id, device.state])),
  version,
};
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".zip": "application/zip",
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
  const requester = withPin(whoIs(req, tablets, persons), pin);
  if (accessGate(req, res, requester, headers)) return;
  // Signing in comes before the home fence: it is how one gets a home (#683).
  if (await handleAuthRequest(req, res, persons, requester, headers)) return;
  // An app signs in as a person (OAuth); the connections are looked after in the Workbench.
  if (await handleOAuthRequest(req, res, oauth, requester, headers)) return;
  // Back up and restore everything (#805): set up, for every home.
  if (backup && (await backup.handle(req, res, requester, headers))) return;
  // While a restore runs nothing else changes; DomusVox starts anew afterwards.
  if (backup?.maintenance() && req.url?.startsWith("/api/")) {
    res
      .writeHead(503, { ...headers, "Content-Type": "text/plain", "Retry-After": "30" })
      .end("DomusVox is restoring a backup.");
    return;
  }
  // A tablet of one home reaches that home only, never another one.
  if (await homeFence(req, res, requester, hub, headers)) return;
  if (await handlePinRequest(req, res, pin, requester, headers)) return;
  if (await handleTabletCareRequest(req, res, presence, requester, tabletIds, headers)) return;
  if (await handleKioskRequest(req, res, kiosk, (id) => tablets.get(id) !== undefined, headers))
    return;
  if (await handleTabletRequest(req, res, tablets, requester, headers)) return;
  if (await handlePersonRequest(req, res, persons, requester, headers)) return;
  if (await handleAiKeyRequest(req, res, aiKeys, headers)) return;
  // An AI comes with its own key, not as a tablet; the MCP server checks it (#497).
  if (await handleMcpRequest(req, res, mcp, headers)) return;
  if (
    planTarget &&
    (req.url === "/plan" || req.url?.startsWith("/plan/") || req.url?.startsWith("/plan?"))
  ) {
    forwardToPlan(req, res);
    return;
  }
  // Tablets with rights per zone get only their zones' rooms and devices (#500).
  if (await handleScopedRequest(req, res, requester, zoneGuard, hub, homeDirectory, headers))
    return;
  if (await handleExportRequest(req, res, exportSources, requester, headers, exportSettings))
    return;
  // Unlocking a door needs a tablet that may set up (#236).
  if (await handleHubRequest(req, res, hub, headers, mayUnlock(requester))) return;
  if (await handleSourcesRequest(req, res, sourceSettings, headers)) return;
  if (await handleAblagoRequest(req, res, ablago, headers)) return;
  if (await handleNetworkRequest(req, res, networkReaders, headers, networkHomes)) return;
  if (await handleDiscoverRequest(req, res, headers)) return;
  if (await handleOverpassRequest(req, res, overpass, headers)) return;
  if (await handlePhotoRequest(req, res, photos, headers)) return;
  if (await handleDocRequest(req, res, docs, headers, undefined, requester)) return;
  if (
    await handleHouseRequest(
      req,
      res,
      houseStore,
      headers,
      fencedDirectory(homeDirectory, fenceOf(requester)),
      houseKept,
    )
  )
    return;
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { ...headers, Allow: "GET, HEAD" }).end();
    return;
  }
  if (req.url === "/healthz") {
    // Each smart home connection by name; the container stays healthy when one is down (#583).
    const connections = [
      ...hub.status().sources,
      ...(mqtt && mqttConfig ? [{ name: "MQTT", connected: mqtt.state.connected }] : []),
    ];
    res
      .writeHead(200, { ...headers, "Content-Type": "text/plain; charset=utf-8" })
      .end(healthText(connections));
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

/** Answers mDNS questions once the server listens; stopped with the server. */
let announcer;
const isLoopback = (host) => host === "localhost" || host === "::1" || host.startsWith("127.");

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
  for (const reader of networkReaders) {
    console.log(
      `${reader.name}: the network is read from there (the secret stays on this server).`,
    );
  }
  if (mqtt && mqttConfig) {
    mqtt.start();
    console.log(
      `MQTT: publishing DomusVox's results to ${new URL(mqttConfig.url).host} under ${mqttConfig.base}/.`,
    );
  }
  if (homeyConfig) {
    console.log(`Homey: connecting to ${homeyConfig.address} (the API key stays on this server).`);
  }
  if (homeAssistantConfig) {
    console.log(
      `Home Assistant: connecting to ${homeAssistantConfig.address} (the token stays on this server).`,
    );
  }
  if (zigbee2MqttConfig) {
    console.log(
      `zigbee2mqtt: reading ${zigbee2MqttConfig.base}/ on ${new URL(zigbee2MqttConfig.url).host} (the password stays on this server).`,
    );
  }
  void sourceSettings.load().then(() => {
    for (const setup of sourceSettings.setups()) {
      const homes = setup.elsewhere?.length ?? 0;
      if (homes > 0) console.log(`${setup.name}: set up for ${homes} home(s).`);
      if (setup.set)
        console.log(`${setup.name}: not yet part of a home; the first home that asks takes it.`);
    }
  });
  console.log(
    houseKept === "disk"
      ? "House versions are kept in the data folder (homes/)."
      : "House versions are kept in memory only (no writable data folder).",
  );
  if (tablets.isOpen() && persons.isEmpty()) {
    console.log(
      tabletsKept === "disk"
        ? "Tablets: none paired yet, so everyone in the network may do everything. Pair one in the Workbench."
        : "Tablets: none paired; without a writable data folder pairings last until restart.",
    );
  } else if (values.recover || (!tablets.hasSetup() && !persons.hasSetup())) {
    const { code, expires } = tablets.createPairing("Setup", "setup");
    console.log(
      `Tablets: setup code ${code} (once, until ${expires}). Open /pair.html on the device that should set up DomusVox.`,
    );
  }
  // Homey and Home Assistant find DomusVox by itself when a device is added (mDNS).
  if (!isLoopback(values.host) && process.env.DOMUSVOX_MDNS !== "off") {
    const { instance, host, id } = defaultNames();
    announcer = announce(
      { instance, host, port, addresses: lanAddresses(), txt: { version, id } },
      (error) => {
        console.log(
          `mDNS: DomusVox cannot announce itself (${error.message}); enter its address by hand.`,
        );
      },
    );
    console.log(`mDNS: announced as "${instance}", so Homey and Home Assistant find it.`);
  }
  console.log("Press Ctrl+C to stop.");
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    void announcer?.stop();
    backup?.backups.stop();
    planServer?.kill(signal);
    hub.stop();
    mqtt?.stop();
    for (const store of houseStores.values()) store.close?.();
    server.closeAllConnections();
    server.close(() => process.exit(0));
  });
}
