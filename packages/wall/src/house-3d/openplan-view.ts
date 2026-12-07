import {
  devicePosition,
  partById,
  pointInPolygon,
  roomOutline,
  type DeviceStates,
  type House,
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
  /** Doorbells ringing right now (#264): a calm marker above the door in 3D. */
  readonly alerts: Record<
    string,
    { kind: "doorbell"; at?: { x: number; y: number }; floor?: number }
  >;
}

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
    if (state?.kind === "doorbell" && state.ringing) {
      // Above the door it belongs to, else where the bell hangs.
      if (device.attachedTo && partById(house, device.attachedTo)) {
        for (const id of openPlanIds(house, device.attachedTo)) alerts[id] = { kind: "doorbell" };
      } else {
        const floorId = floorOf.get(device.roomId);
        const floor = floorId === undefined ? undefined : level.get(floorId);
        alerts[device.id] = {
          kind: "doorbell",
          at: toPlan(devicePosition(house, device), turn),
          ...(floor !== undefined ? { floor } : {}),
        };
      }
    }
    if (state?.kind === "light") {
      if (device.attachedTo && partById(house, device.attachedTo)?.type === "furniture") {
        for (const id of openPlanIds(house, device.attachedTo)) lights[id] = { on: state.on };
      } else {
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
