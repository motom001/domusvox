/**
 * Calm hints about the home network (#467 step 9) and a check of a place
 * for a device that needs Wi-Fi or power (#472). Hints, never blocks: the
 * person can always keep what they have. Everything rests on the rough
 * coverage estimate (`coverage.ts`) and says so where it is shown.
 */
import {
  coverageLevel,
  coverageScene,
  roomCoverage,
  smoothSignalAt,
  transmittersOf,
  type CoverageLevel,
} from "./coverage.ts";
import { roomOutline, type House, type Point } from "./model.ts";
import {
  handsetsOf,
  linksOf,
  maxHandsetsOf,
  networkDevicePosition,
  networkOf,
  type NetworkDevice,
  type NetworkRole,
  type WifiBand,
} from "./network.ts";
import { pointInPolygon } from "./site.ts";

export type NetworkHint =
  /** Two boxes near each other send on the same or an overlapping channel. */
  | {
      readonly kind: "same_channel";
      readonly band: WifiBand;
      readonly channel: number;
      readonly deviceIds: readonly [string, string];
    }
  /** A room no box reaches on any band. */
  | { readonly kind: "no_coverage"; readonly roomId: string }
  /** An access point, repeater or switch connected to nothing. */
  | { readonly kind: "not_linked"; readonly deviceId: string }
  /** A box without a place, so it counts for no coverage. */
  | { readonly kind: "not_placed"; readonly deviceId: string }
  /** A DECT base or repeater with more handsets than it takes (#531). */
  | {
      readonly kind: "too_many_handsets";
      readonly deviceId: string;
      readonly count: number;
      readonly max: number;
    }
  /** A handset whose place DECT reaches weakly or not at all (#531). */
  | {
      readonly kind: "weak_dect";
      readonly deviceId: string;
      readonly level: "weak" | "none";
    };

const SENDING: readonly NetworkRole[] = ["router", "access_point", "repeater", "dect_base"];
/** Devices that do nothing until they are connected to something. */
const NEEDS_LINK: readonly NetworkRole[] = [
  "access_point",
  "repeater",
  "switch",
  "dect_base",
  "phone",
  "fax",
];

const sendsDect = (d: NetworkDevice) => d.radios?.some((r) => r.band === "dect") ?? false;
/** Further apart than this, two boxes on one channel hardly disturb each other indoors. */
const NEAR = 20;

/** 2.4 GHz channels closer than 5 overlap; on 5 and 6 GHz only the same channel counts. */
function overlaps(band: WifiBand, a: number, b: number): boolean {
  return band === 2.4 ? Math.abs(a - b) < 5 : a === b;
}

function floorOf(house: House, device: NetworkDevice): string | undefined {
  return house.apartment.rooms.find((r) => r.id === device.roomId)?.floorId;
}

/** The hints for the whole house, most useful first. */
export function networkHints(house: House): NetworkHint[] {
  const { devices } = networkOf(house);
  if (devices.length === 0) return [];
  const hints: NetworkHint[] = [];
  const sending = devices.filter((d) => SENDING.includes(d.role));

  for (const band of [2.4, 5, 6] as const) {
    const on = sending.filter((d) => d.radios?.some((r) => r.band === band && r.channel));
    for (let i = 0; i < on.length; i++) {
      for (let j = i + 1; j < on.length; j++) {
        const a = on[i];
        const b = on[j];
        if (!a || !b) continue;
        const ca = a.radios?.find((r) => r.band === band)?.channel ?? 0;
        const cb = b.radios?.find((r) => r.band === band)?.channel ?? 0;
        const pa = networkDevicePosition(house, a);
        const pb = networkDevicePosition(house, b);
        if (!pa || !pb || !overlaps(band, ca, cb)) continue;
        const floors = house.building.floors;
        const la = floors.find((f) => f.id === floorOf(house, a))?.level ?? 0;
        const lb = floors.find((f) => f.id === floorOf(house, b))?.level ?? 0;
        const distance = Math.hypot(pa.x - pb.x, pa.y - pb.y, (la - lb) * 3);
        if (distance < NEAR) {
          hints.push({ kind: "same_channel", band, channel: ca, deviceIds: [a.id, b.id] });
        }
      }
    }
  }

  const transmitters = ([2.4, 5] as const).flatMap((band) => transmittersOf(house, band));
  if (transmitters.length > 0) {
    const floorIds = [...new Set(house.apartment.rooms.map((r) => r.floorId))];
    const reached = new Set<string>();
    for (const band of [2.4, 5] as const) {
      const tx = transmittersOf(house, band);
      if (tx.length === 0) continue;
      for (const floorId of floorIds) {
        for (const room of roomCoverage(coverageScene(house, floorId, band), house, tx)) {
          if (room.level !== "none") reached.add(room.roomId);
        }
      }
    }
    for (const room of house.apartment.rooms) {
      if (!reached.has(room.id)) hints.push({ kind: "no_coverage", roomId: room.id });
    }
  }

  if (devices.length > 1) {
    for (const d of devices) {
      if (NEEDS_LINK.includes(d.role) && linksOf(house, d.id).length === 0) {
        hints.push({ kind: "not_linked", deviceId: d.id });
      }
    }
  }
  for (const d of devices) {
    if (SENDING.includes(d.role) && (!d.roomId || !networkDevicePosition(house, d))) {
      hints.push({ kind: "not_placed", deviceId: d.id });
    }
  }

  for (const d of devices.filter(sendsDect)) {
    const count = handsetsOf(house, d.id).length;
    const max = maxHandsetsOf(d);
    if (count > max) hints.push({ kind: "too_many_handsets", deviceId: d.id, count, max });
  }
  if (transmittersOf(house, "dect").length > 0) {
    const handsets = devices.filter(
      (d) => d.role === "phone" && linksOf(house, d.id).some((l) => l.medium === "dect"),
    );
    for (const d of handsets) {
      const floorId = floorOf(house, d);
      const position = networkDevicePosition(house, d);
      if (!floorId || !position) continue;
      const level = coverageLevel(
        smoothSignalAt(
          coverageScene(house, floorId, "dect"),
          transmittersOf(house, "dect"),
          position,
        ),
        "dect",
      );
      if (level === "weak" || level === "none")
        hints.push({ kind: "weak_dect", deviceId: d.id, level });
    }
  }
  return hints;
}

/** What a place needs: Wi-Fi, power, and for phones DECT or a phone socket (#531). */
export interface PlaceNeeds {
  readonly wifi: boolean;
  readonly power: boolean;
  readonly dect?: boolean;
  readonly phoneSocket?: boolean;
}

export interface PlaceCheck {
  readonly roomId?: string;
  /** The best level any band reaches there; undefined when nothing sends yet or Wi-Fi is not needed. */
  readonly wifi?: CoverageLevel;
  readonly band?: WifiBand;
  /** Metres to the nearest socket on that floor; undefined when there is none or power is not needed. */
  readonly socket?: number;
  /** The DECT level there; undefined when no base sends yet or DECT is not needed. */
  readonly dect?: CoverageLevel;
  /** Metres to the nearest phone socket on that floor; undefined when there is none or it is not needed. */
  readonly phoneSocket?: number;
  /** True when the place is fine for what it needs. */
  readonly fine: boolean;
}

export interface PlaceSuggestion extends PlaceCheck {
  readonly position: Point;
  /** Metres from the place that was checked. */
  readonly moved: number;
}

/** A socket in the plan: furniture of the element electrical:socket. */
export function isSocket(piece: {
  readonly element?: string;
  readonly category?: string;
}): boolean {
  return (
    piece.element === "electrical:socket" ||
    piece.category === "socket" ||
    piece.category === "outlet"
  );
}

/** A phone socket in the plan: furniture of the element electrical:phone_socket. */
export function isPhoneSocket(piece: { readonly element?: string }): boolean {
  return piece.element === "electrical:phone_socket";
}

/** Within this, a socket is in reach of a plug-in power supply. */
export const SOCKET_REACH = 1.5;
/** How far a suggestion may move from the place checked. */
export const SUGGEST_RADIUS = 1.5;

const middle = (points: readonly Point[]): Point => {
  const s = points.reduce((a, p) => ({ x: a.x + p.x, y: a.y + p.y }), { x: 0, y: 0 });
  return { x: s.x / points.length, y: s.y / points.length };
};

const RANK: Record<CoverageLevel, number> = { good: 3, enough: 2, weak: 1, none: 0 };

/** Prepared once per check: scenes per band and the sockets of the floor. */
function prepare(house: House, floorId: string) {
  const bands = ([5, 2.4] as const)
    .map((band) => ({
      band,
      scene: coverageScene(house, floorId, band),
      tx: transmittersOf(house, band),
    }))
    .filter((b) => b.tx.length > 0);
  const rooms = house.apartment.rooms.filter((r) => r.floorId === floorId);
  const roomIds = new Set(rooms.map((r) => r.id));
  const pieces = (house.apartment.furniture ?? []).filter(
    (f) => roomIds.has(f.roomId) && f.footprint.length > 0,
  );
  const sockets = pieces.filter((f) => isSocket(f)).map((f) => middle(f.footprint));
  const phoneSockets = pieces.filter((f) => isPhoneSocket(f)).map((f) => middle(f.footprint));
  const dectTx = transmittersOf(house, "dect");
  const dect =
    dectTx.length > 0 ? { scene: coverageScene(house, floorId, "dect"), tx: dectTx } : undefined;
  return { bands, rooms, sockets, phoneSockets, dect };
}

const nearest = (points: readonly Point[], point: Point): number | undefined =>
  points.length > 0
    ? Math.min(...points.map((s) => Math.hypot(s.x - point.x, s.y - point.y)))
    : undefined;

function checkWith(
  prepared: ReturnType<typeof prepare>,
  point: Point,
  needs: PlaceNeeds,
): PlaceCheck {
  const room = prepared.rooms.find((r) => pointInPolygon(point, roomOutline(r)));
  let wifi: CoverageLevel | undefined;
  let band: WifiBand | undefined;
  if (needs.wifi) {
    for (const b of prepared.bands) {
      const level = coverageLevel(smoothSignalAt(b.scene, b.tx, point));
      if (wifi === undefined || RANK[level] > RANK[wifi]) {
        wifi = level;
        band = b.band;
      }
    }
  }
  const socket = needs.power ? nearest(prepared.sockets, point) : undefined;
  const phoneSocket = needs.phoneSocket ? nearest(prepared.phoneSockets, point) : undefined;
  const dect =
    needs.dect && prepared.dect
      ? coverageLevel(smoothSignalAt(prepared.dect.scene, prepared.dect.tx, point), "dect")
      : undefined;
  const wifiFine = !needs.wifi || wifi === undefined || wifi === "good";
  const powerFine = !needs.power || (socket !== undefined && socket <= SOCKET_REACH);
  const dectFine = dect === undefined || dect === "good" || dect === "enough";
  const phoneFine =
    !needs.phoneSocket || (phoneSocket !== undefined && phoneSocket <= SOCKET_REACH);
  return {
    ...(room ? { roomId: room.id } : {}),
    ...(wifi ? { wifi } : {}),
    ...(band ? { band } : {}),
    ...(socket !== undefined ? { socket: Math.round(socket * 10) / 10 } : {}),
    ...(dect ? { dect } : {}),
    ...(phoneSocket !== undefined ? { phoneSocket: Math.round(phoneSocket * 10) / 10 } : {}),
    fine: room !== undefined && wifiFine && powerFine && dectFine && phoneFine,
  };
}

/** How a place on a floor fares for a device with these needs (#472). */
export function checkPlace(
  house: House,
  floorId: string,
  point: Point,
  needs: PlaceNeeds,
): PlaceCheck {
  return checkWith(prepare(house, floorId), point, needs);
}

/**
 * The nearest better place within about 1.5 m: in a room, good Wi-Fi if it
 * is needed and reachable, a socket in reach if power is needed. Undefined
 * when the place is fine already or nothing nearby is better.
 */
export function suggestPlace(
  house: House,
  floorId: string,
  point: Point,
  needs: PlaceNeeds,
  step = 0.25,
): PlaceSuggestion | undefined {
  const prepared = prepare(house, floorId);
  const here = checkWith(prepared, point, needs);
  if (here.fine) return undefined;
  const score = (c: PlaceCheck) =>
    (c.roomId ? 100 : 0) +
    (needs.wifi && c.wifi ? RANK[c.wifi] * 10 : 0) +
    (needs.power && c.socket !== undefined && c.socket <= SOCKET_REACH ? 20 : 0) +
    (c.dect ? RANK[c.dect] * 10 : 0) +
    (needs.phoneSocket && c.phoneSocket !== undefined && c.phoneSocket <= SOCKET_REACH ? 20 : 0);
  let best: PlaceSuggestion | undefined;
  for (let dx = -SUGGEST_RADIUS; dx <= SUGGEST_RADIUS + 1e-9; dx += step) {
    for (let dy = -SUGGEST_RADIUS; dy <= SUGGEST_RADIUS + 1e-9; dy += step) {
      const moved = Math.hypot(dx, dy);
      if (moved > SUGGEST_RADIUS + 1e-9 || moved === 0) continue;
      const position = {
        x: Math.round((point.x + dx) * 100) / 100,
        y: Math.round((point.y + dy) * 100) / 100,
      };
      const c = checkWith(prepared, position, needs);
      const candidate: PlaceSuggestion = { ...c, position, moved: Math.round(moved * 10) / 10 };
      if (score(c) <= score(here)) continue;
      if (!best || score(c) > score(best) || (score(c) === score(best) && moved < best.moved)) {
        best = candidate;
      }
    }
  }
  return best;
}
