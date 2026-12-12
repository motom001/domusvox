import type { Point, RoomUse, Wall } from "@domusvox/core";
import type { MessageKey } from "../i18n/index.ts";

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Which way a wall runs, in words; north is up on the plan. */
export function direction(wall: Wall): "ew" | "ns" | "diagonal" {
  const dx = Math.abs(wall.end.x - wall.start.x);
  const dy = Math.abs(wall.end.y - wall.start.y);
  if (dy <= dx * 0.05) return "ew";
  if (dx <= dy * 0.05) return "ns";
  return "diagonal";
}

/** The compass names of a wall's two ends: west/east, north/south, or start/end. */
export function endNames(wall: Wall): readonly [MessageKey, MessageKey] {
  const way = direction(wall);
  if (way === "ew")
    return wall.start.x <= wall.end.x ? ["edit.west", "edit.east"] : ["edit.east", "edit.west"];
  if (way === "ns")
    return wall.start.y <= wall.end.y ? ["edit.north", "edit.south"] : ["edit.south", "edit.north"];
  return ["edit.start", "edit.end"];
}

export const DIRECTION_KEY = {
  ew: "edit.runsEw",
  ns: "edit.runsNs",
  diagonal: "edit.runsDiagonal",
} as const;

/** The word for each room use, also a new room's name. */
export const USE_KEY: Record<RoomUse, MessageKey> = {
  living: "edit.use.living",
  dining: "edit.use.dining",
  kitchen: "edit.use.kitchen",
  bedroom: "edit.use.bedroom",
  children: "edit.use.children",
  office: "edit.use.office",
  bathroom: "edit.use.bathroom",
  toilet: "edit.use.toilet",
  hallway: "edit.use.hallway",
  laundry: "edit.use.laundry",
  storage: "edit.use.storage",
  other: "edit.use.other",
  garden: "edit.use.garden",
  terrace: "edit.use.terrace",
  path: "edit.use.path",
  driveway: "edit.use.driveway",
  carport: "edit.use.carport",
  planting: "edit.use.planting",
};
