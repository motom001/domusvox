/**
 * The round trip with laserlog (docs/concept/14-laserlog.md, #296, #297): a floor
 * goes to laserlog to be measured room by room and comes back. Both ways the
 * floor travels after the `#` of a link, in openPlan3D's handoff format inside a
 * small envelope, so nothing is uploaded.
 */
import { houseToOpenPlan, type OpenPlan } from "./convert.ts";
import { LINK_LIMIT, OpenPlanLinkError, pipe, sortedJson, trimChar } from "./link.ts";
import { straighteningTurn, turnPlan, type PlanTurn } from "./rotate.ts";
import { localize, roomOutline, type House, type Point } from "@domusvox/core";

/** Where laserlog lives. */
export const LASERLOG_APP = "https://app.laserlog.de";
export const ROUND_TRIP_VERSION = 1;
const TO_LASERLOG = "#/domusvox/v1/";
const FROM_LASERLOG = "#/laserlog/v1/";

/** What travels both ways. */
export interface RoundTrip {
  readonly domusvoxRoundTrip: typeof ROUND_TRIP_VERSION;
  readonly home: { readonly id: string; readonly name: string };
  readonly floor: { readonly level: number; readonly name: string };
  /** DomusVox → laserlog only: the page that takes the floor back. */
  readonly returnTo?: string;
  /**
   * DomusVox's rooms by the index of their section in the plan, with their outline
   * on the wall centre lines as [x, y] in metres, laid like the plan. laserlog sends
   * the id back; a room it adds has none. The outline only goes to laserlog.
   */
  readonly rooms: readonly {
    readonly id: string;
    readonly section: number;
    readonly outline?: readonly (readonly [number, number])[];
  }[];
  /**
   * How the plan was turned to lie along the axes (laserlog measures square rooms);
   * the way back turns it back. Angle in radians about the pivot, as in openPlan3D.
   */
  readonly turn?: PlanTurn;
  readonly plan: OpenPlan;
}

/**
 * One floor of the house for laserlog: its walls, doors, windows and rooms, laid
 * along the axes, with the room ids. No furniture, no address, no position.
 */
export function floorToLaserlog(
  house: House,
  floorId: string,
  options: {
    readonly home: { readonly id: string; readonly name: string };
    readonly returnTo: string;
    readonly language?: string;
  },
): RoundTrip {
  const language = options.language ?? "en";
  const floor = house.building.floors.find((f) => f.id === floorId);
  if (!floor) throw new Error(`No floor ${floorId}.`);
  const level = floor.level;
  const whole = houseToOpenPlan(house, { language });
  const here = <T extends { readonly story?: number }>(list: readonly T[] | undefined) =>
    (list ?? []).filter((s) => (s.story ?? 0) === level);
  // Sections come in the order of the house's rooms.
  const sectionsOf = house.apartment.rooms
    .map((room, i) => ({ room, section: whole.sections?.[i] }))
    .flatMap(({ room, section }) =>
      room.floorId === floorId && section ? [{ room, section }] : [],
    );
  const flat: OpenPlan = {
    ...whole,
    walls: here(whole.walls),
    doors: here(whole.doors),
    windows: here(whole.windows),
    openings: here(whole.openings),
    objects: [],
    sections: sectionsOf.map(({ section }) => section),
    stories: [{ index: level, name: localize(floor.name, language) }],
  };
  const turn = straighteningTurn(flat);
  const mm = (v: number) => Math.round(v * 1000) / 1000 + 0;
  const turned = (p: Point): readonly [number, number] => {
    if (!turn) return [mm(p.x), mm(p.y)];
    const cos = Math.cos(turn.angle);
    const sin = Math.sin(turn.angle);
    const x = p.x - turn.pivot.x;
    const y = p.y - turn.pivot.y;
    return [mm(x * cos - y * sin + turn.pivot.x), mm(x * sin + y * cos + turn.pivot.y)];
  };
  return {
    domusvoxRoundTrip: ROUND_TRIP_VERSION,
    home: options.home,
    floor: { level, name: localize(floor.name, language) },
    returnTo: options.returnTo,
    rooms: sectionsOf.map(({ room }, section) => ({
      id: room.id,
      section,
      outline: roomOutline(room).map(turned),
    })),
    ...(turn ? { turn } : {}),
    plan: turnPlan(flat, turn),
  };
}

/** The plan as it lies in the house again: turned back the way it went. */
export function planInHouse(trip: RoundTrip): OpenPlan {
  const turn = trip.turn;
  return turn ? turnPlan(trip.plan, { angle: -turn.angle, pivot: turn.pivot }) : trip.plan;
}

function base64url(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

/** The link that opens the floor in laserlog. */
export async function laserlogLink(
  trip: RoundTrip,
  origin: string = LASERLOG_APP,
): Promise<string> {
  if (typeof CompressionStream === "undefined") throw new OpenPlanLinkError("unsupported");
  const bytes = new TextEncoder().encode(sortedJson(trip));
  const payload = base64url(
    await pipe(
      bytes,
      new CompressionStream("deflate-raw") as unknown as TransformStream<Uint8Array, Uint8Array>,
    ),
  );
  if (payload.length > LINK_LIMIT) throw new OpenPlanLinkError("too-large");
  return `${trimChar(origin, "/", false)}/${TO_LASERLOG}${payload}`;
}

/** Why a floor from laserlog could not be read. */
export class RoundTripError extends Error {
  constructor(
    readonly code: "not-a-floor" | "newer-version",
    message: string,
  ) {
    super(message);
    this.name = "RoundTripError";
  }
}

/** Checks what came back; throws a RoundTripError when it is not a floor DomusVox can take. */
export function readRoundTrip(value: unknown): RoundTrip {
  const v = (value ?? {}) as Record<string, unknown>;
  const version = v.domusvoxRoundTrip;
  if (typeof value !== "object" || typeof version !== "number")
    throw new RoundTripError("not-a-floor", "This is not a floor from laserlog.");
  if (version > ROUND_TRIP_VERSION)
    throw new RoundTripError("newer-version", "This floor uses a newer format.");
  const home = (v.home ?? {}) as Record<string, unknown>;
  const floor = (v.floor ?? {}) as Record<string, unknown>;
  const rooms: unknown = v.rooms;
  const ok =
    typeof home.id === "string" &&
    typeof floor.level === "number" &&
    Array.isArray(rooms) &&
    rooms.every((r: unknown) => {
      const room = (r ?? {}) as Record<string, unknown>;
      return typeof room.id === "string" && Number.isInteger(room.section);
    }) &&
    typeof v.plan === "object" &&
    v.plan !== null;
  if (!ok) throw new RoundTripError("not-a-floor", "This is not a floor from laserlog.");
  return value as RoundTrip;
}

/** The floor in a link back from laserlog (`#/laserlog/v1/…`), or undefined when it carries none. */
export async function roundTripFromLink(link: string): Promise<RoundTrip | undefined> {
  const at = link.indexOf(FROM_LASERLOG);
  if (at < 0) return undefined;
  const text = link.slice(at + FROM_LASERLOG.length);
  const plain = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = await pipe(
    Uint8Array.from(plain, (c) => c.charCodeAt(0)),
    new DecompressionStream("deflate-raw") as unknown as TransformStream<Uint8Array, Uint8Array>,
  );
  return readRoundTrip(JSON.parse(new TextDecoder().decode(bytes)) as unknown);
}
