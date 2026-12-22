import {
  airPaths,
  devicePosition,
  roomClimate,
  partById,
  pointInPolygon,
  roomOutline,
  type Device,
  type DeviceStates,
  type House,
  type Opening,
  type Point,
  type Room,
  type SunPosition,
} from "@domusvox/core";
import { reverseTurn, turnPoints, uuidFor, type PlanTurn } from "@domusvox/openplan3d";

/**
 * The 3D view of the hallway tablet is openPlan3D's view mode (#298): DomusVox
 * hands over the plan and then only tells what is live right now. This file
 * turns DomusVox's device states into openPlan3D's `states` message and a tap
 * there back into a room of the house.
 */

/** The ids a part of the house may have in openPlan3D: its own, or the one the handover gave it. */
export function openPlanIds(house: House, partId: string): string[] {
  const part = partById(house, partId);
  if (!part) return [partId];
  const handed =
    part.type === "opening"
      ? uuidFor(`${part.opening.kind}:${partId}`)
      : uuidFor(`object:${partId}`);
  return [partId, handed];
}

export interface OpenPlanStates {
  readonly type: "openplan3d";
  readonly version: 1;
  readonly kind: "states";
  readonly openings: Record<string, { open: boolean; tilted?: boolean; position?: number }>;
  readonly lights: Record<string, { on: boolean; at?: { x: number; y: number }; floor?: number }>;
  /** Roller shutters by window id: how far open, 0 down to 100 up. */
  readonly shutters: Record<string, number>;
  readonly sun?: { azimuth: number; elevation: number };
  /**
   * Doorbells ringing right now (#264): a calm marker above the door in 3D; an intercom
   * someone talks on (#585) has its own steady marker. `label` names the bell in words.
   */
  readonly alerts: Record<
    string,
    {
      kind: "doorbell";
      signal?: "talking";
      label?: string;
      at?: { x: number; y: number };
      floor?: number;
    }
  >;
}

/**
 * The sun while the sun layer is off: a warm afternoon in the west, so walls
 * and furniture cast soft shadows to the side at any hour. Only the sun layer
 * brings the real sun, and with it evening and night.
 */
export const DAYLIGHT: SunPosition = { azimuth: 245, altitude: 49 };

/** Metres on the house plan to cm on openPlan3D's plan, which is laid straight. */
function toPlan(point: { x: number; y: number }, turn: PlanTurn | undefined) {
  const [[x, y]] = turnPoints([[point.x, point.y]], turn) as [[number, number]];
  return { x: Math.round(x * 100), y: Math.round(y * 100) };
}

/**
 * What openPlan3D draws live: open windows and doors, roller shutters on their
 * window (#436), lights that are on (on the lamp when the light sits on one,
 * else glowing in its room), ringing doorbells (#264), and the sun.
 */
export function viewStates(
  house: House,
  states: DeviceStates,
  turn: PlanTurn | undefined,
  sun?: SunPosition,
  /** The words under a bell's marker, e.g. "Garden gate: someone is ringing" (#585). */
  words?: (device: Device, signal: "ringing" | "talking") => string,
): OpenPlanStates {
  const openings: OpenPlanStates["openings"] = {};
  const lights: OpenPlanStates["lights"] = {};
  const shutters: OpenPlanStates["shutters"] = {};
  const alerts: OpenPlanStates["alerts"] = {};
  const level = new Map(house.building.floors.map((f) => [f.id, f.level]));
  const floorOf = new Map(house.apartment.rooms.map((r) => [r.id, r.floorId]));
  for (const device of house.household.devices) {
    const state = states.get(device.id);
    if (state?.kind === "contact" && device.attachedTo) {
      const open = {
        open: state.open,
        ...(state.tilted ? { tilted: true } : {}),
        ...(state.position !== undefined ? { position: state.position } : {}),
      };
      for (const id of openPlanIds(house, device.attachedTo)) openings[id] = open;
    }
    if (state?.kind === "cover" && device.attachedTo) {
      const position = Math.round(Math.max(0, Math.min(100, state.position)));
      for (const id of openPlanIds(house, device.attachedTo)) shutters[id] = position;
    }
    if (state?.kind === "doorbell" && (state.ringing || state.talking)) {
      // A talk on the intercom says more than the ring before it (#585).
      const signal: "ringing" | "talking" = state.talking ? "talking" : "ringing";
      const alert = {
        kind: "doorbell" as const,
        ...(signal === "talking" ? { signal: "talking" as const } : {}),
        ...(words ? { label: words(device, signal).slice(0, 60) } : {}),
      };
      // Above the door it belongs to, else where the bell hangs.
      if (device.attachedTo && partById(house, device.attachedTo)) {
        for (const id of openPlanIds(house, device.attachedTo)) alerts[id] = alert;
      } else {
        const floorId = floorOf.get(device.roomId);
        const floor = floorId === undefined ? undefined : level.get(floorId);
        alerts[device.id] = {
          ...alert,
          at: toPlan(devicePosition(house, device), turn),
          ...(floor !== undefined ? { floor } : {}),
        };
      }
    }
    if (state?.kind === "light") {
      if (device.attachedTo && partById(house, device.attachedTo)?.type === "furniture") {
        for (const id of openPlanIds(house, device.attachedTo)) lights[id] = { on: state.on };
      } else if (floorOf.has(device.roomId) || device.position) {
        // A light outside (#614) without a place of its own is not drawn.
        const floorId = floorOf.get(device.roomId);
        const floor = floorId === undefined ? undefined : level.get(floorId);
        lights[device.id] = {
          on: state.on,
          at: toPlan(devicePosition(house, device), turn),
          ...(floor !== undefined ? { floor } : {}),
        };
      }
    }
  }
  return {
    type: "openplan3d",
    version: 1,
    kind: "states",
    openings,
    lights,
    shutters,
    alerts,
    ...(sun
      ? {
          sun: {
            azimuth: Math.round(sun.azimuth * 10) / 10,
            elevation: Math.round(sun.altitude * 10) / 10,
          },
        }
      : {}),
  };
}

/** A tap in openPlan3D (cm, laid straight, on a floor level) as the room of the house there. */
export function roomAtTap(
  house: House,
  tap: { readonly level: number; readonly at: { readonly x: number; readonly y: number } },
  turn: PlanTurn | undefined,
): string | undefined {
  const [[x, y]] = turnPoints([[tap.at.x / 100, tap.at.y / 100]], turn && reverseTurn(turn)) as [
    [number, number],
  ];
  const floors = new Set(
    house.building.floors.filter((f) => f.level === tap.level).map((f) => f.id),
  );
  return house.apartment.rooms.find(
    (r) => floors.has(r.floorId) && pointInPolygon({ x, y }, roomOutline(r)),
  )?.id;
}

interface PlanPoint {
  x: number;
  y: number;
}

export interface OpenPlanOverlay {
  readonly type: "openplan3d";
  readonly version: 1;
  readonly kind: "overlay";
  readonly rooms: readonly { at: PlanPoint; floor?: number; color: string; opacity: number }[];
  readonly arrows: readonly { from: PlanPoint; to: PlanPoint; floor?: number; color: string }[];
  readonly labels: readonly { at: PlanPoint; floor?: number; text: string; height: number }[];
}

/** Calm colours, the same in light and dark: they lie see-through on the floor. */
export const OVERLAY_COLORS = {
  cross: "#5fae8f",
  aired: "#86bcd6",
  sunny: "#f0c45a",
  arrow: "#2f7fa3",
} as const;

/** A point inside a room: the centre when it lies inside, else the middle of a line through it. */
export function insidePoint(room: Room): Point {
  const outline = roomOutline(room);
  const centre = {
    x: outline.reduce((s, p) => s + p.x, 0) / outline.length,
    y: outline.reduce((s, p) => s + p.y, 0) / outline.length,
  };
  if (pointInPolygon(centre, outline)) return centre;
  const xs: number[] = [];
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length] ?? a;
    if (a.y > centre.y !== b.y > centre.y)
      xs.push(a.x + ((centre.y - a.y) * (b.x - a.x)) / (b.y - a.y));
  });
  xs.sort((a, b) => a - b);
  const [left, right] = xs;
  return left !== undefined && right !== undefined
    ? { x: (left + right) / 2, y: centre.y }
    : centre;
}

/** For an opening to the outside: its middle and the way into its room, as a unit vector. */
function inward(opening: Opening, room: Room): { mid: Point; n: Point } | undefined {
  const dx = opening.end.x - opening.start.x;
  const dy = opening.end.y - opening.start.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return undefined;
  const mid = {
    x: (opening.start.x + opening.end.x) / 2,
    y: (opening.start.y + opening.end.y) / 2,
  };
  let n = { x: -dy / length, y: dx / length };
  const c = insidePoint(room);
  if ((c.x - mid.x) * n.x + (c.y - mid.y) * n.y < 0) n = { x: -n.x, y: -n.y };
  return { mid, n };
}

/**
 * What DomusVox draws over the house in openPlan3D (#298), for the layers that are on:
 * with air, rooms that get fresh air (green with cross ventilation, light blue otherwise),
 * an arrow where air comes in, and temperature and humidity where a sensor tells them;
 * with the sun, the rooms the sun shines into. Air wins where both colour a room.
 */
export function viewOverlay(
  house: House,
  states: DeviceStates,
  turn: PlanTurn | undefined,
  layers: { readonly air: boolean; readonly sunny: readonly string[]; readonly language: string },
): OpenPlanOverlay {
  const level = new Map(house.building.floors.map((f) => [f.id, f.level]));
  const floorOf = (room: Room) => {
    const floor = level.get(room.floorId);
    return floor === undefined ? {} : { floor };
  };
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  const coloured = new Map<string, string>();
  const arrows: OpenPlanOverlay["arrows"][number][] = [];
  const labels: OpenPlanOverlay["labels"][number][] = [];
  if (layers.air) {
    const air = airPaths(house, states);
    for (const r of air) {
      if (r.status !== "none")
        coloured.set(r.roomId, r.status === "cross" ? OVERLAY_COLORS.cross : OVERLAY_COLORS.aired);
    }
    const via = new Set(air.flatMap((r) => r.via));
    for (const opening of house.apartment.openings ?? []) {
      const room = rooms.get(opening.roomIds[0] ?? "");
      if (!via.has(opening.id) || !room) continue;
      const way = inward(opening, room);
      if (!way) continue;
      // Wide open: a longer arrow; tilted: a short one. Metres on the house plan.
      const wide = air.find((a) => a.roomId === room.id)?.mode !== "tilted";
      const reach = wide ? 0.9 : 0.5;
      arrows.push({
        from: toPlan({ x: way.mid.x - way.n.x * 0.3, y: way.mid.y - way.n.y * 0.3 }, turn),
        to: toPlan({ x: way.mid.x + way.n.x * reach, y: way.mid.y + way.n.y * reach }, turn),
        ...floorOf(room),
        color: OVERLAY_COLORS.arrow,
      });
    }
    const number = (value: number, digits: number) =>
      value.toLocaleString(layers.language, {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
      });
    for (const room of house.apartment.rooms) {
      const climate = roomClimate(house, states, room.id);
      const parts = [
        ...(climate.celsius !== undefined ? [`${number(climate.celsius, 1)} °C`] : []),
        ...(climate.humidity !== undefined ? [`${number(climate.humidity, 0)} %`] : []),
      ];
      if (parts.length === 0) continue;
      const at = insidePoint(room);
      // A little below the room's name, which the view already shows in the middle.
      labels.push({
        at: toPlan({ x: at.x, y: at.y + 0.6 }, turn),
        ...floorOf(room),
        text: parts.join(" · "),
        height: 60,
      });
    }
  }
  for (const id of layers.sunny) if (!coloured.has(id)) coloured.set(id, OVERLAY_COLORS.sunny);
  return {
    type: "openplan3d",
    version: 1,
    kind: "overlay",
    rooms: [...coloured].flatMap(([id, color]) => {
      const room = rooms.get(id);
      return room
        ? [{ at: toPlan(insidePoint(room), turn), ...floorOf(room), color, opacity: 0.35 }]
        : [];
    }),
    arrows,
    labels,
  };
}
