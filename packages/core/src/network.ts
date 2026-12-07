/**
 * The home network (#467, #468): routers, switches, access points and the
 * other boxes that carry it, their Wi-Fi radios and which port is connected
 * to which.
 *
 * This is what the house keeps and versions. What changes by the minute
 * (online, connected clients, the channel a radio picked by itself) is state
 * from the system that runs the network (FRITZ!Box, Omada, UniFi) and is never
 * stored here. A device or link read from such a system names it in `source`;
 * the views show it as locked and say where to change it.
 *
 * A link is the "connection" stage of #464: A is connected to B, wherever the
 * cable runs. Where it runs is the "route" stage, a service line of kind
 * `network` drawn in the plan.
 *
 * Phones belong here too (#531): DECT bases, handsets, desk phones, fax
 * machines and the phone sockets they plug into. DECT is one more radio band;
 * a handset is linked to its base with the medium "dect", a base or fax to a
 * socket with "phone_line". An IP-DECT base on the network is a base with a
 * cable link, often with PoE.
 *
 * Words follow IFC 4.3 (IfcCommunicationsAppliance with its predefined types,
 * IfcCableSegment, ports at the ends); the link follows Brick "connectsTo".
 * Radio values have no place in IFC and stay DomusVox's own.
 */
import type { House, LocalizedName, Point } from "./model.ts";

/** What a network device does. */
export const NETWORK_ROLES = [
  "router",
  "switch",
  "access_point",
  "repeater",
  "nas",
  "dect_base",
  "phone",
  "fax",
  "socket",
  "other",
] as const;
export type NetworkRole = (typeof NETWORK_ROLES)[number];

/** Wi-Fi bands in GHz. */
export const WIFI_BANDS = [2.4, 5, 6] as const;
export type WifiBand = (typeof WIFI_BANDS)[number];

/** Every radio band: the Wi-Fi bands and DECT (1.9 GHz, for cordless phones). */
export const RADIO_BANDS = [...WIFI_BANDS, "dect"] as const;
export type RadioBand = (typeof RADIO_BANDS)[number];

export const isWifiBand = (band: RadioBand): band is WifiBand => band !== "dect";

/** Handsets a DECT base takes when nobody entered a number: GAP bases and the FRITZ!Box take six. */
export const DECT_MAX_HANDSETS = 6;

/** Plug types of a socket: the German TAE ones, Western (RJ11) for phones, RJ45 for the network. */
export const CONNECTORS = ["tae_nfn", "tae_f", "tae_nff", "rj11", "rj45"] as const;
export type Connector = (typeof CONNECTORS)[number];

/** Channel widths in MHz. */
export const CHANNEL_WIDTHS = [20, 40, 80, 160, 320] as const;
export type ChannelWidth = (typeof CHANNEL_WIDTHS)[number];

/** How two devices are connected. */
export const LINK_MEDIA = ["cable", "mesh", "powerline", "dect", "phone_line"] as const;
export type LinkMedium = (typeof LINK_MEDIA)[number];

/** Lowest and highest channel number per band. */
export const CHANNEL_RANGE: Record<WifiBand, readonly [number, number]> = {
  2.4: [1, 14],
  5: [32, 177],
  6: [1, 233],
};

/** IFC class and predefined type per role (IFC 4.3 IfcCommunicationsApplianceTypeEnum). */
export const NETWORK_IFC: Record<NetworkRole, { readonly code: string; readonly type: string }> = {
  router: { code: "IfcCommunicationsAppliance", type: "ROUTER" },
  switch: { code: "IfcCommunicationsAppliance", type: "NETWORKHUB" },
  access_point: { code: "IfcCommunicationsAppliance", type: "NETWORKAPPLIANCE" },
  repeater: { code: "IfcCommunicationsAppliance", type: "REPEATER" },
  nas: { code: "IfcCommunicationsAppliance", type: "COMPUTER" },
  dect_base: { code: "IfcCommunicationsAppliance", type: "TELEPHONYEXCHANGE" },
  phone: { code: "IfcAudioVisualAppliance", type: "TELEPHONE" },
  fax: { code: "IfcCommunicationsAppliance", type: "FAX" },
  socket: { code: "IfcOutlet", type: "TELEPHONEOUTLET" },
  other: { code: "IfcCommunicationsAppliance", type: "NOTDEFINED" },
};

/** IFC class and predefined type of a device: a socket for RJ45 is a data outlet. */
export function networkIfc(device: Pick<NetworkDevice, "role" | "connector">): {
  readonly code: string;
  readonly type: string;
} {
  if (device.role === "socket" && device.connector === "rj45")
    return { code: "IfcOutlet", type: "DATAOUTLET" };
  return NETWORK_IFC[device.role];
}

/** One radio of a device: Wi-Fi, or DECT for a base or repeater. */
export interface Radio {
  readonly band: RadioBand;
  readonly channel?: number;
  readonly width?: ChannelWidth;
  /** Transmit power in dBm (EIRP), e.g. 20. */
  readonly txPower?: number;
  /** DECT only: how many handsets the base takes. */
  readonly maxHandsets?: number;
}

/** The system a device or link was read from, e.g. { integration: "omada", externalId: "AA-BB-…" }. */
export interface NetworkSource {
  readonly integration: string;
  readonly externalId: string;
}

export interface NetworkDevice {
  readonly id: string;
  /** E.g. "FRITZ!Box", "Access point hallway". */
  readonly name: LocalizedName;
  readonly role: NetworkRole;
  /** The room it is in, if known. */
  readonly roomId?: string;
  /** The piece placed in the plan, e.g. building_services:wifi_access_point. */
  readonly attachedTo?: string;
  /** Position on the floor plan in metres; defaults to the middle of what it is attached to. */
  readonly position?: Point;
  /** Height above the floor in metres, e.g. 2.4 for one on the ceiling. */
  readonly height?: number;
  readonly radios?: readonly Radio[];
  /** A socket's plug type. */
  readonly connector?: Connector;
  readonly source?: NetworkSource;
}

/** One end of a link: a device and, if known, its port ("3", "LAN 1", "WAN"). */
export interface LinkEnd {
  readonly deviceId: string;
  readonly port?: string;
}

export interface NetworkLink {
  readonly id: string;
  readonly from: LinkEnd;
  readonly to: LinkEnd;
  readonly medium: LinkMedium;
  /** Link speed in Mbit/s, e.g. 1000. */
  readonly speed?: number;
  /** Power over Ethernet from `from` to `to`. */
  readonly poe?: boolean;
  readonly source?: NetworkSource;
}

export interface Network {
  readonly devices: readonly NetworkDevice[];
  readonly links: readonly NetworkLink[];
}

/**
 * The network as the views see it: what the house keeps, plus every piece
 * placed in the plan that is a known network element and that no kept device
 * is attached to (#609). An access point placed in the floor plan editor thus
 * sends at once, without a second entry; once something is changed about it,
 * it is kept like any other device.
 */
export function networkOf(house: House): Network {
  const kept = storedNetworkOf(house);
  const placed = placedNetworkDevices(house, kept);
  return placed.length === 0 ? kept : { ...kept, devices: [...kept.devices, ...placed] };
}

/** Only what the house keeps, without the pieces in the plan; for writing and for export. */
export function storedNetworkOf(house: House): Network {
  return house.network ?? { devices: [], links: [] };
}

/** What a placed element is in the network, by its "package:key" (#609). */
export interface PlacedNetworkElement {
  readonly role: NetworkRole;
  readonly bands?: readonly RadioBand[];
  readonly connector?: Connector;
}

/** The elements of the official packages that are network devices. */
export const PLACED_NETWORK_ELEMENTS: Readonly<Record<string, PlacedNetworkElement>> = {
  "building_services:router": { role: "router", bands: [2.4, 5] },
  "building_services:wifi_access_point": { role: "access_point", bands: [2.4, 5] },
  "building_services:network_switch": { role: "switch" },
  "building_services:nas": { role: "nas" },
  "building_services:dect_base": { role: "dect_base", bands: ["dect"] },
  "building_services:dect_repeater": { role: "repeater", bands: ["dect"] },
  "building_services:cordless_phone": { role: "phone" },
  "building_services:desk_phone": { role: "phone" },
  "building_services:fax": { role: "fax" },
  "electrical:network_socket": { role: "socket", connector: "rj45" },
  "electrical:phone_socket": { role: "socket", connector: "tae_nfn" },
};

const PLACED_NAME: Record<NetworkRole, { readonly en: string; readonly de: string }> = {
  router: { en: "Router", de: "Router" },
  switch: { en: "Switch", de: "Switch" },
  access_point: { en: "Access point", de: "Accesspoint" },
  repeater: { en: "Repeater", de: "Repeater" },
  nas: { en: "NAS", de: "NAS" },
  dect_base: { en: "DECT base", de: "DECT-Basis" },
  phone: { en: "Phone", de: "Telefon" },
  fax: { en: "Fax", de: "Fax" },
  socket: { en: "Socket", de: "Dose" },
  other: { en: "Device", de: "Gerät" },
};

/** The id a placed piece has as a network device until it is kept. */
export const placedDeviceId = (furnitureId: string): string => `placed-${furnitureId}`;

/** The placed pieces that count as network devices and are not kept yet (#609). */
export function placedNetworkDevices(
  house: House,
  kept: Network = storedNetworkOf(house),
): NetworkDevice[] {
  const attached = new Set(kept.devices.flatMap((d) => (d.attachedTo ? [d.attachedTo] : [])));
  const ids = new Set(kept.devices.map((d) => d.id));
  return (house.apartment.furniture ?? []).flatMap((piece): NetworkDevice[] => {
    const element = piece.element ? PLACED_NETWORK_ELEMENTS[piece.element] : undefined;
    const id = placedDeviceId(piece.id);
    if (!element || attached.has(piece.id) || ids.has(id)) return [];
    const connector =
      element.connector &&
      piece.variant &&
      (CONNECTORS as readonly string[]).includes(piece.variant)
        ? (piece.variant as Connector)
        : element.connector;
    return [
      {
        id,
        name: piece.name ?? PLACED_NAME[element.role],
        role: element.role,
        roomId: piece.roomId,
        attachedTo: piece.id,
        ...(element.bands ? { radios: element.bands.map((band) => ({ band })) } : {}),
        ...(connector ? { connector } : {}),
      },
    ];
  });
}

const withNetwork = (house: House, network: Network): House => ({ ...house, network });

const replace = <T extends { readonly id: string }>(items: readonly T[], item: T): T[] => {
  const at = items.findIndex((i) => i.id === item.id);
  return at < 0 ? [...items, item] : items.map((i, n) => (n === at ? item : i));
};

const dropKey = <T extends object, K extends keyof T>(item: T, key: K): Omit<T, K> => {
  return Object.fromEntries(Object.entries(item).filter(([k]) => k !== key)) as Omit<T, K>;
};

/** A new id with a prefix, unused in the house's network part. */
export function newNetworkId(
  house: House,
  prefix: "net" | "link",
  random: () => number = Math.random,
): string {
  const n = networkOf(house);
  const used = new Set<string>([...n.devices.map((d) => d.id), ...n.links.map((l) => l.id)]);
  for (;;) {
    const id = `${prefix}-${Math.floor(random() * 36 ** 6)
      .toString(36)
      .padStart(6, "0")}`;
    if (!used.has(id)) return id;
  }
}

/** Adds a device or replaces the one with the same id. */
export function putNetworkDevice(house: House, device: NetworkDevice): House {
  const n = storedNetworkOf(house);
  return withNetwork(house, { ...n, devices: replace(n.devices, device) });
}

/** Removes a device and every link to it. */
export function removeNetworkDevice(house: House, deviceId: string): House {
  const n = storedNetworkOf(house);
  return withNetwork(house, {
    devices: n.devices.filter((d) => d.id !== deviceId),
    links: n.links.filter((l) => l.from.deviceId !== deviceId && l.to.deviceId !== deviceId),
  });
}

/** Adds a link or replaces the one with the same id. */
export function putNetworkLink(house: House, link: NetworkLink): House {
  const n = storedNetworkOf(house);
  return withNetwork(house, { ...n, links: replace(n.links, link) });
}

export function removeNetworkLink(house: House, linkId: string): House {
  const n = storedNetworkOf(house);
  return withNetwork(house, { ...n, links: n.links.filter((l) => l.id !== linkId) });
}

/** The links at a device, either end. */
export function linksOf(house: House, deviceId: string): NetworkLink[] {
  return networkOf(house).links.filter(
    (l) => l.from.deviceId === deviceId || l.to.deviceId === deviceId,
  );
}

/** The device at the other end of a link, seen from one end. */
export function otherEnd(link: NetworkLink, deviceId: string): LinkEnd {
  return link.from.deviceId === deviceId ? link.to : link.from;
}

/** The devices that send on a band, with that radio. */
export function radiosOn(house: House, band: RadioBand): { device: NetworkDevice; radio: Radio }[] {
  return networkOf(house).devices.flatMap((device) =>
    (device.radios ?? []).filter((r) => r.band === band).map((radio) => ({ device, radio })),
  );
}

/** Where a device is on the plan: its own position, else the middle of what it is attached to. */
export function networkDevicePosition(house: House, device: NetworkDevice): Point | undefined {
  if (device.position) return device.position;
  const piece = (house.apartment.furniture ?? []).find((f) => f.id === device.attachedTo);
  if (!piece || piece.footprint.length === 0) return undefined;
  const sum = piece.footprint.reduce((a, p) => ({ x: a.x + p.x, y: a.y + p.y }), { x: 0, y: 0 });
  return { x: sum.x / piece.footprint.length, y: sum.y / piece.footprint.length };
}

/** Drops room and plan links to parts that are gone, e.g. after the access point was removed in the plan. */
export function pruneNetwork(house: House): House {
  if (!house.network) return house;
  const rooms = new Set(house.apartment.rooms.map((r) => r.id));
  const furniture = new Set((house.apartment.furniture ?? []).map((f) => f.id));
  const n = house.network;
  const devices = n.devices.map((d) => {
    let next: NetworkDevice = d;
    if (d.roomId && !rooms.has(d.roomId)) next = dropKey(next, "roomId");
    if (d.attachedTo && !furniture.has(d.attachedTo)) next = dropKey(next, "attachedTo");
    return next;
  });
  if (devices.every((d, i) => d === n.devices[i])) return house;
  return withNetwork(house, { ...n, devices });
}

/**
 * Problems in the network part, as short English sentences; empty when it is
 * fine. Links between devices must hold; room and plan links may point to
 * parts that are gone for now and are dropped by pruneNetwork. `parts` are
 * the ids of rooms, furniture, devices and fuse box parts, which a network
 * device or link must not reuse.
 */
export function networkProblems(input: unknown, parts: ReadonlySet<unknown>): string[] {
  const problems: string[] = [];
  const problem = (text: string) => problems.push(text);
  const isObj = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const isName = (v: unknown) =>
    (typeof v === "string" && v.trim() !== "") ||
    (isObj(v) &&
      Object.keys(v).length > 0 &&
      Object.values(v).every((x) => typeof x === "string" && x.trim() !== ""));
  const isNum = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  const isPositive = (v: unknown) => isNum(v) && (v as number) > 0;
  const isText = (v: unknown) => typeof v === "string" && v.trim() !== "";
  if (!isObj(input)) return ["network must be an object"];
  const list = (key: "devices" | "links"): Record<string, unknown>[] => {
    const value = input[key];
    if (!Array.isArray(value)) {
      problem(`network.${key} must be a list`);
      return [];
    }
    return value.map((v, i) => {
      if (!isObj(v)) problem(`network.${key}[${String(i)}] must be an object`);
      return isObj(v) ? v : {};
    });
  };
  const checkSource = (source: unknown, path: string) => {
    if (source === undefined) return;
    if (!isObj(source) || !isText(source.integration) || !isText(source.externalId))
      problem(`${path}.source needs integration and externalId`);
  };
  const devices = list("devices");
  const links = list("links");
  const ids = new Set<unknown>();
  const checkId = (item: Record<string, unknown>, path: string) => {
    if (typeof item.id !== "string" || item.id === "") problem(`${path}.id is missing`);
    else if (ids.has(item.id) || parts.has(item.id))
      problem(`${path}.id "${item.id}" is used twice`);
    else ids.add(item.id);
  };
  devices.forEach((d, i) => {
    checkId(d, `network.devices[${String(i)}]`);
  });
  links.forEach((l, i) => {
    checkId(l, `network.links[${String(i)}]`);
  });
  const deviceIds = new Set(devices.map((d) => d.id));

  devices.forEach((d, i) => {
    const path = `network.devices[${String(i)}]`;
    if (!isName(d.name)) problem(`${path}.name is missing`);
    if (!(NETWORK_ROLES as readonly unknown[]).includes(d.role))
      problem(`${path}.role must be one of ${NETWORK_ROLES.join(", ")}`);
    if (d.roomId !== undefined && typeof d.roomId !== "string")
      problem(`${path}.roomId must be text`);
    if (d.attachedTo !== undefined && typeof d.attachedTo !== "string")
      problem(`${path}.attachedTo must be text`);
    if (d.position !== undefined) {
      const p = d.position;
      if (!isObj(p) || !isNum(p.x) || !isNum(p.y)) problem(`${path}.position needs x and y`);
    }
    if (d.height !== undefined && !(isNum(d.height) && (d.height as number) >= 0))
      problem(`${path}.height must be metres above the floor`);
    if (d.connector !== undefined && !(CONNECTORS as readonly unknown[]).includes(d.connector))
      problem(`${path}.connector must be one of ${CONNECTORS.join(", ")}`);
    checkSource(d.source, path);
    if (d.radios === undefined) return;
    if (!Array.isArray(d.radios)) {
      problem(`${path}.radios must be a list`);
      return;
    }
    const bands = new Set<unknown>();
    d.radios.forEach((r: unknown, j) => {
      const at = `${path}.radios[${String(j)}]`;
      if (!isObj(r)) {
        problem(`${at} must be an object`);
        return;
      }
      if (r.band === "dect") {
        if (bands.has(r.band)) problem(`${at} repeats the DECT band`);
        bands.add(r.band);
        if (
          r.maxHandsets !== undefined &&
          !(Number.isInteger(r.maxHandsets) && (r.maxHandsets as number) > 0)
        )
          problem(`${at}.maxHandsets must be a whole number above 0`);
        if (r.txPower !== undefined && !(isNum(r.txPower) && Math.abs(r.txPower as number) <= 40))
          problem(`${at}.txPower must be dBm between -40 and 40`);
        return;
      }
      if (!(WIFI_BANDS as readonly unknown[]).includes(r.band)) {
        problem(`${at}.band must be one of ${WIFI_BANDS.join(", ")} GHz or dect`);
        return;
      }
      if (bands.has(r.band)) problem(`${at} repeats the ${String(r.band)} GHz band`);
      bands.add(r.band);
      const [low, high] = CHANNEL_RANGE[r.band as WifiBand];
      if (
        r.channel !== undefined &&
        !(
          Number.isInteger(r.channel) &&
          (r.channel as number) >= low &&
          (r.channel as number) <= high
        )
      )
        problem(`${at}.channel must be ${String(low)} to ${String(high)}`);
      if (r.width !== undefined && !(CHANNEL_WIDTHS as readonly unknown[]).includes(r.width))
        problem(`${at}.width must be one of ${CHANNEL_WIDTHS.join(", ")} MHz`);
      if (r.txPower !== undefined && !(isNum(r.txPower) && Math.abs(r.txPower as number) <= 40))
        problem(`${at}.txPower must be dBm between -40 and 40`);
    });
  });

  links.forEach((l, i) => {
    const path = `network.links[${String(i)}]`;
    for (const end of ["from", "to"] as const) {
      const e = l[end];
      if (!isObj(e) || !deviceIds.has(e.deviceId)) problem(`${path}.${end}.deviceId is unknown`);
      else if (e.port !== undefined && !isText(e.port)) problem(`${path}.${end}.port must be text`);
    }
    if (isObj(l.from) && isObj(l.to) && l.from.deviceId === l.to.deviceId)
      problem(`${path} must connect two different devices`);
    if (!(LINK_MEDIA as readonly unknown[]).includes(l.medium))
      problem(`${path}.medium must be one of ${LINK_MEDIA.join(", ")}`);
    if (l.speed !== undefined && !isPositive(l.speed))
      problem(`${path}.speed must be a positive number of Mbit/s`);
    if (l.poe !== undefined && typeof l.poe !== "boolean")
      problem(`${path}.poe must be true or false`);
    checkSource(l.source, path);
  });
  return problems;
}

/** The handsets registered at a DECT base or repeater: devices linked to it over DECT. */
export function handsetsOf(house: House, baseId: string): NetworkDevice[] {
  const devices = networkOf(house).devices;
  return linksOf(house, baseId)
    .filter((l) => l.medium === "dect")
    .map((l) => devices.find((d) => d.id === otherEnd(l, baseId).deviceId))
    .filter((d): d is NetworkDevice => d?.role === "phone");
}

/** How many handsets a base takes: its own number, else the usual six. */
export function maxHandsetsOf(device: NetworkDevice): number {
  return device.radios?.find((r) => r.band === "dect")?.maxHandsets ?? DECT_MAX_HANDSETS;
}
