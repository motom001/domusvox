/**
 * What the network view (#467 steps 5 and 6) works out, apart from drawing:
 * the coverage of a floor on a band, with or without a trial access point,
 * the colours of the coverage picture, and placing a device in the plan.
 */
import {
  COVERAGE_LEVELS,
  DEFAULT_TX_POWER,
  RADIO_BANDS,
  defaultTxPower,
  newNetworkId as newLinkId,
  putNetworkLink,
  removeNetworkLink,
  coverageGrid,
  coverageLevel,
  coverageScene,
  networkOf,
  newNetworkId,
  pointInPolygon,
  putNetworkDevice,
  roomCoverage,
  roomOutline,
  transmittersOf,
  type CoverageGrid,
  type CoverageLevel,
  type House,
  type NetworkDevice,
  type NetworkRole,
  type Point,
  type Radio,
  type RoomCoverage,
  type Connector,
  type RadioBand,
  type Transmitter,
} from "@domusvox/core";

/** The trial access point: where it stands; it sends on every band with the usual power. */
export interface Trial {
  readonly floorId: string;
  readonly position: Point;
}

export const TRIAL_ID = "trial-access-point";

export interface CoverageView {
  readonly grid: CoverageGrid;
  readonly rooms: readonly RoomCoverage[];
  /** Without the trial access point, to compare; only when there is one. */
  readonly before?: readonly RoomCoverage[];
  /** How many radios send on this band on this floor or the others. */
  readonly transmitters: number;
}

/** The coverage of one floor on one band, every `step` metres. */
export function coverageView(
  house: House,
  floorId: string,
  band: RadioBand,
  trial?: Trial,
  step = 0.1,
): CoverageView {
  const scene = coverageScene(house, floorId, band);
  const own = transmittersOf(house, band);
  const tx: Transmitter[] = trial
    ? [
        ...own,
        {
          id: TRIAL_ID,
          floorId: trial.floorId,
          position: trial.position,
          txPower: defaultTxPower(band),
        },
      ]
    : own;
  return {
    grid: coverageGrid(scene, house, tx, step),
    rooms: roomCoverage(scene, house, tx),
    ...(trial ? { before: roomCoverage(scene, house, own) } : {}),
    transmitters: tx.length,
  };
}

/** Colour per level: calm, the same in light and dark; "none" stays clear. */
export const LEVEL_RGBA: Record<CoverageLevel, readonly [number, number, number, number]> = {
  good: [46, 125, 50, 110],
  enough: [124, 179, 66, 95],
  weak: [239, 154, 32, 110],
  none: [0, 0, 0, 0],
};

/** The grid as RGBA pixels, one per cell, row by row from the top (smallest y). */
export function coveragePixels(grid: CoverageGrid, band: RadioBand = 5): Uint8ClampedArray {
  const out = new Uint8ClampedArray(grid.columns * grid.rows * 4);
  for (let i = 0; i < grid.values.length; i++) {
    const rgba = LEVEL_RGBA[coverageLevel(grid.values[i] ?? -Infinity, band)];
    out.set(rgba, i * 4);
  }
  return out;
}

/** The room on a floor a point lies in. */
export function roomAt(house: House, floorId: string, point: Point): string | undefined {
  return house.apartment.rooms.find(
    (r) => r.floorId === floorId && pointInPolygon(point, roomOutline(r)),
  )?.id;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** A device put at a point of the plan: its position and the room there. */
export function placeDevice(house: House, deviceId: string, floorId: string, point: Point): House {
  const device = networkOf(house).devices.find((d) => d.id === deviceId);
  const roomId = roomAt(house, floorId, point);
  if (!device || !roomId) return house;
  return putNetworkDevice(house, {
    ...device,
    roomId,
    position: { x: round(point.x), y: round(point.y) },
  });
}

/** Radios a new access point or router gets until the person or a leading system says better. */
export const USUAL_RADIOS: readonly Radio[] = [
  { band: 2.4, channel: 1, width: 20, txPower: DEFAULT_TX_POWER },
  { band: 5, channel: 36, width: 80, txPower: DEFAULT_TX_POWER },
];

/** Radios in the order of RADIO_BANDS. */
const byBand = (a: Radio, b: Radio) => RADIO_BANDS.indexOf(a.band) - RADIO_BANDS.indexOf(b.band);

/** A new device of a role; one that sends gets the usual radios, a DECT base its DECT radio. */
export function newDevice(
  house: House,
  role: NetworkRole,
  name: string,
  where?: { readonly floorId: string; readonly position: Point },
): { house: House; id: string } {
  const id = newNetworkId(house, "net");
  const sends = role === "router" || role === "access_point" || role === "repeater";
  const roomId = where ? roomAt(house, where.floorId, where.position) : undefined;
  const device: NetworkDevice = {
    id,
    name: { en: name },
    role,
    ...(sends ? { radios: USUAL_RADIOS } : {}),
    ...(role === "dect_base" ? { radios: [{ band: "dect" as const }] } : {}),
    ...(role === "socket" ? { connector: "tae_nfn" as const } : {}),
    ...(roomId && where
      ? { roomId, position: { x: round(where.position.x), y: round(where.position.y) } }
      : {}),
  };
  return { house: putNetworkDevice(house, device), id };
}

/** A radio's channel set by hand; an empty value takes it away. */
export function setChannel(
  house: House,
  deviceId: string,
  band: RadioBand,
  channel: number | undefined,
): House {
  const device = networkOf(house).devices.find((d) => d.id === deviceId);
  if (!device || device.source) return house;
  const others = (device.radios ?? []).filter((r) => r.band !== band);
  const old = (device.radios ?? []).find((r) => r.band === band);
  const base: Radio = old ?? { band };
  const next: Radio =
    channel === undefined
      ? (Object.fromEntries(Object.entries(base).filter(([k]) => k !== "channel")) as Radio)
      : { ...base, channel };
  const radios = [...others, next].sort(byBand);
  return putNetworkDevice(house, { ...device, radios });
}

/** Turns a band's radio on or off on a device placed by hand. */
export function toggleRadio(house: House, deviceId: string, band: RadioBand, on: boolean): House {
  const device = networkOf(house).devices.find((d) => d.id === deviceId);
  if (!device || device.source) return house;
  const others = (device.radios ?? []).filter((r) => r.band !== band);
  const radios = on
    ? [...others, band === "dect" ? { band } : { band, txPower: DEFAULT_TX_POWER }].sort(byBand)
    : others;
  const rest = Object.fromEntries(
    Object.entries(device).filter(([key]) => key !== "radios"),
  ) as Omit<NetworkDevice, "radios">;
  return putNetworkDevice(house, radios.length > 0 ? { ...rest, radios } : rest);
}

/** Per level, how many rooms reach it: for a short summary. */
export function levelCounts(rooms: readonly RoomCoverage[]): Record<CoverageLevel, number> {
  const out = Object.fromEntries(COVERAGE_LEVELS.map((l) => [l, 0])) as Record<
    CoverageLevel,
    number
  >;
  for (const r of rooms) out[r.level]++;
  return out;
}

/**
 * What a device hangs on, by hand: a handset on its DECT base ("dect"), a
 * base, fax or desk phone on a phone socket ("phone_line") or on the network
 * ("cable", e.g. an IP-DECT base with PoE). Replaces the device's own link of
 * that kind; no target takes it away. Links read from a leading system stay.
 */
export function attachTo(
  house: House,
  deviceId: string,
  kind: "dect" | "line",
  targetId: string | undefined,
): House {
  const { devices, links } = networkOf(house);
  const media = kind === "dect" ? ["dect"] : ["phone_line", "cable"];
  let next = house;
  for (const l of links) {
    if (l.source || !media.includes(l.medium)) continue;
    if (l.to.deviceId === deviceId || (kind === "line" && l.from.deviceId === deviceId))
      next = removeNetworkLink(next, l.id);
  }
  const target = devices.find((d) => d.id === targetId);
  if (!target) return next;
  const medium = kind === "dect" ? "dect" : target.role === "socket" ? "phone_line" : "cable";
  return putNetworkLink(next, {
    id: newLinkId(next, "link"),
    from: { deviceId: target.id },
    to: { deviceId },
    medium,
  });
}

/** The device a handset or phone line hangs on, as attachTo set it. */
export function attachedTo(
  house: House,
  deviceId: string,
  kind: "dect" | "line",
): string | undefined {
  const media = kind === "dect" ? ["dect"] : ["phone_line", "cable"];
  const link = networkOf(house).links.find(
    (l) => media.includes(l.medium) && (l.to.deviceId === deviceId || l.from.deviceId === deviceId),
  );
  if (!link) return undefined;
  return link.to.deviceId === deviceId ? link.from.deviceId : link.to.deviceId;
}

/** A socket's plug type set by hand. */
export function setConnector(house: House, deviceId: string, connector: Connector): House {
  const device = networkOf(house).devices.find((d) => d.id === deviceId);
  if (!device || device.source) return house;
  return putNetworkDevice(house, { ...device, connector });
}
