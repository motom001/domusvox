/**
 * The layer "Reach" in the floor plan editor (#769, #770, #771): how many
 * seconds it is to walk from each point to the nearest fire extinguisher,
 * manual call point or defibrillator, as rings like the Wi-Fi coverage. Sent
 * as openPlan3D's `overlay`: green, lighter with every ring (20, 40, 60,
 * 90 s), soft red beyond; one line per room with its time. Never saved.
 */
import {
  REACH_RINGS,
  reachField,
  reachRing,
  reachSources,
  type House,
  type ReachKind,
} from "@domusvox/core";
import { turnPoints, type PlanTurn } from "@domusvox/openplan3d";
import { insidePoint } from "../house-3d/openplan-view.ts";
import { emptyOverlay, floorGrids, type CoverageOverlay } from "./coverage-overlay.ts";

/** The colour of each ring, nearest first, see-through so the plan stays readable. */
export const REACH_COLOUR = ["#1b7a3a73", "#2e9e4f59", "#66bb6a45", "#a5d6a73d"] as const;
/** Beyond the last ring, or no way there. */
export const REACH_FAR = "#c6282838";

/** The editor's choice: off or one kind. */
export type ReachChoice = "off" | ReachKind;

/** The time beside each room, in the person's language. */
export interface ReachWords {
  readonly room: (seconds: number | undefined) => string;
}

/**
 * The rings for one kind over every floor with rooms, in openPlan3D's plan.
 * Empty when the house has none of the kind, so nothing paints the plan red.
 */
export function reachOverlay(
  house: House,
  kind: ReachKind,
  turn: PlanTurn | undefined,
  words: ReachWords,
  step = 0.25,
): CoverageOverlay {
  const sources = reachSources(house, kind);
  const out = emptyOverlay();
  if (sources.length === 0) return out;
  const at = reachField(house, sources);
  out.grids.push(
    ...floorGrids(house, turn, step, (floorId) => (point) => {
      const ring = reachRing(at({ floorId, point }));
      return ring === undefined ? REACH_FAR : (REACH_COLOUR[ring] ?? REACH_FAR);
    }),
  );
  const level = new Map(house.building.floors.map((f) => [f.id, f.level]));
  for (const room of house.apartment.rooms) {
    const floor = level.get(room.floorId);
    if (floor === undefined) continue;
    const centre = insidePoint(room);
    const [[x, y]] = turnPoints([[centre.x, centre.y]], turn) as [[number, number]];
    out.labels.push({
      floor,
      // A little below the middle, clear of the room's own name.
      at: { x: Math.round(x * 100), y: Math.round(y * 100) + 40 },
      text: words.room(at({ floorId: room.floorId, point: centre })),
    });
  }
  out.labels.splice(100);
  return out;
}

/** The rings' limits, for the legend. */
export const REACH_LEGEND = REACH_RINGS;
