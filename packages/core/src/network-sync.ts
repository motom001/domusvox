/**
 * Reading the network from the system that runs it (#467 steps 7 and 8):
 * FRITZ!Box, TP-Link Omada, UniFi. Each integration package turns its own
 * answer into a `NetworkReading`; this file merges it into `House.network`.
 *
 * What the system knows (name, role, radios, which port goes where) is taken
 * over and stays locked. What only the person knows (where a box stands, its
 * room and height, the piece in the plan) stays as it is. Devices and links
 * are matched by `source`, so a second reading changes nothing that did not
 * change. Clients are only counted: their names and addresses never reach
 * the house, and the count is state, not part of the house.
 */
import type { House, LocalizedName } from "./model.ts";
import {
  storedNetworkOf,
  type LinkMedium,
  type Network,
  type NetworkDevice,
  type NetworkLink,
  type NetworkRole,
  type Radio,
} from "./network.ts";

/** One box as the leading system reports it. */
export interface ReadDevice {
  /** The system's own stable id, e.g. a mesh node's uid or the device MAC of an access point. */
  readonly externalId: string;
  readonly name: string;
  readonly role: NetworkRole;
  readonly radios?: readonly Radio[];
}

/** One link between two boxes, by their external ids. */
export interface ReadLink {
  readonly from: { readonly externalId: string; readonly port?: string };
  readonly to: { readonly externalId: string; readonly port?: string };
  readonly medium: LinkMedium;
  /** Mbit/s. */
  readonly speed?: number;
}

export interface NetworkReading {
  /** "fritzbox", "omada", "unifi". */
  readonly integration: string;
  readonly devices: readonly ReadDevice[];
  readonly links: readonly ReadLink[];
  /** Connected clients per external id: only the count, never who. */
  readonly clients?: Readonly<Record<string, number>>;
}

export interface NetworkSyncResult {
  readonly house: House;
  /** Ids of devices new in the house; they still need a place in the plan. */
  readonly added: readonly string[];
  /** Ids of devices whose name, role or radios changed. */
  readonly changed: readonly string[];
  /** Ids of devices from this system that it no longer reports (switched off, or gone). */
  readonly missing: readonly string[];
  /** Connected clients per house device id (state, shown, never stored). */
  readonly clients: Readonly<Record<string, number>>;
}

/** Lowercase letters, digits and dashes, as device ids are. */
const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "") || "x";

/** JSON with sorted keys, so the order fields were written in does not count. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
const same = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);

/** The device id a reading gets in the house: stable for the same system and external id. */
export function syncedDeviceId(integration: string, externalId: string): string {
  return `${slug(integration)}-${slug(externalId)}`;
}

/**
 * Merges a reading into the house's network. Devices placed by hand keep
 * their place; links from this system are replaced by the reading's, links
 * drawn by hand stay.
 */
export function applyNetworkReading(house: House, reading: NetworkReading): NetworkSyncResult {
  const before: Network = storedNetworkOf(house);
  const { integration } = reading;
  const fromHere = (d: { readonly source?: { readonly integration: string } }) =>
    d.source?.integration === integration;
  const byExternal = new Map(
    before.devices.filter(fromHere).map((d) => [d.source?.externalId ?? "", d]),
  );
  const used = new Set(before.devices.map((d) => d.id));
  const idOf = new Map<string, string>();
  const added: string[] = [];
  const changed: string[] = [];
  const devices: NetworkDevice[] = [...before.devices];

  for (const read of reading.devices) {
    const old = byExternal.get(read.externalId);
    const name: LocalizedName = { en: read.name };
    const radios = read.radios && read.radios.length > 0 ? { radios: read.radios } : {};
    if (old) {
      idOf.set(read.externalId, old.id);
      const rest = Object.fromEntries(
        Object.entries(old).filter(([key]) => key !== "radios"),
      ) as Omit<NetworkDevice, "radios">;
      const next: NetworkDevice = { ...rest, name, role: read.role, ...radios };
      if (!same(next, old)) {
        devices[devices.indexOf(old)] = next;
        changed.push(old.id);
      }
      continue;
    }
    let id = syncedDeviceId(integration, read.externalId);
    for (let n = 2; used.has(id); n++)
      id = `${syncedDeviceId(integration, read.externalId)}-${String(n)}`;
    used.add(id);
    idOf.set(read.externalId, id);
    devices.push({
      id,
      name,
      role: read.role,
      ...radios,
      source: { integration, externalId: read.externalId },
    });
    added.push(id);
  }

  const seen = new Set(reading.devices.map((d) => d.externalId));
  const missing = before.devices
    .filter((d) => fromHere(d) && !seen.has(d.source?.externalId ?? ""))
    .map((d) => d.id);

  const links: NetworkLink[] = before.links.filter((l) => !fromHere(l));
  const linkIds = new Set(links.map((l) => l.id));
  for (const read of reading.links) {
    const from = idOf.get(read.from.externalId);
    const to = idOf.get(read.to.externalId);
    if (!from || !to || from === to) continue;
    const key = [read.from.externalId, read.to.externalId].sort().join("~");
    let id = `${slug(integration)}-link-${slug(key)}`;
    for (let n = 2; linkIds.has(id); n++)
      id = `${slug(integration)}-link-${slug(key)}-${String(n)}`;
    linkIds.add(id);
    links.push({
      id,
      from: { deviceId: from, ...(read.from.port ? { port: read.from.port } : {}) },
      to: { deviceId: to, ...(read.to.port ? { port: read.to.port } : {}) },
      medium: read.medium,
      ...(read.speed ? { speed: read.speed } : {}),
      source: { integration, externalId: key },
    });
  }

  const clients: Record<string, number> = {};
  for (const [externalId, count] of Object.entries(reading.clients ?? {})) {
    const id = idOf.get(externalId);
    if (id && Number.isFinite(count) && count >= 0) clients[id] = Math.round(count);
  }

  const network: Network = { devices, links };
  return {
    house: same(network, before) && house.network ? house : { ...house, network },
    added,
    changed,
    missing,
    clients,
  };
}
