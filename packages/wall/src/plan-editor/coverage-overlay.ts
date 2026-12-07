/**
 * Wi-Fi and DECT coverage in the floor plan editor (#609): openPlan3D offers
 * the choice "Radio: Off | 2.4 | 5 GHz | DECT" with the Network topic and
 * tells DomusVox (`control`); DomusVox works the coverage out from the house
 * as it is drawn and sends it back as openPlan3D's `overlay`: a calm colour
 * grid per floor, only inside rooms, and one word per room. Never saved.
 */
import {
  coverageLevel,
  coverageScene,
  pointInPolygon,
  roomCoverage,
  roomOutline,
  smoothSignalAt,
  transmittersOf,
  type CoverageLevel,
  type House,
  type RadioBand,
} from "@domusvox/core";
import { reverseTurn, turnPoints, type PlanTurn } from "@domusvox/openplan3d";
import { insidePoint } from "../house-3d/openplan-view.ts";

/** The editor's choice, as openPlan3D sends it. */
export type RadioChoice = "off" | "2.4" | "5" | "dect";

export const isRadioChoice = (value: unknown): value is RadioChoice =>
  value === "off" || value === "2.4" || value === "5" || value === "dect";

export const bandOfChoice = (choice: RadioChoice): RadioBand | undefined =>
  choice === "2.4" ? 2.4 : choice === "5" ? 5 : choice === "dect" ? "dect" : undefined;

/** Colour per level, see-through so walls, furniture and names stay readable; "none" a soft red. */
export const OVERLAY_COLOUR: Record<CoverageLevel, string> = {
  good: "#2e7d3266",
  enough: "#7cb3425c",
  weak: "#ef9a2066",
  none: "#c6282840",
};

export interface CoverageOverlay {
  readonly type: "openplan3d";
  readonly version: 1;
  readonly kind: "overlay";
  readonly grids: {
    floor: number;
    origin: { x: number; y: number };
    cell: number;
    cols: number;
    rows: number;
    cells: (string | null)[];
  }[];
  readonly labels: { floor: number; at: { x: number; y: number }; text: string }[];
}

/** openPlan3D draws at most four grids and 40 000 cells in all. */
const MAX_GRIDS = 4;
const MAX_CELLS = 40_000;

const empty = (): CoverageOverlay => ({
  type: "openplan3d",
  version: 1,
  kind: "overlay",
  grids: [],
  labels: [],
});

/**
 * The coverage of every floor with rooms on one band, in openPlan3D's plan
 * (cm, laid straight). Empty when nothing sends on that band.
 */
export function coverageOverlay(
  house: House,
  band: RadioBand,
  turn: PlanTurn | undefined,
  word: (level: CoverageLevel) => string,
  step = 0.25,
): CoverageOverlay {
  const transmitters = transmittersOf(house, band);
  if (transmitters.length === 0) return empty();
  const back = turn && reverseTurn(turn);
  const floors = house.building.floors
    .filter((f) => house.apartment.rooms.some((r) => r.floorId === f.id))
    .slice(0, MAX_GRIDS);
  const out = empty();
  for (const floor of floors) {
    const rooms = house.apartment.rooms.filter((r) => r.floorId === floor.id);
    const outlines = rooms.map((r) => roomOutline(r));
    const corners = turnPoints(
      outlines.flat().map((p) => [p.x, p.y] as const),
      turn,
    );
    const x0 = Math.min(...corners.map(([x]) => x));
    const y0 = Math.min(...corners.map(([, y]) => y));
    const width = Math.max(...corners.map(([x]) => x)) - x0;
    const height = Math.max(...corners.map(([, y]) => y)) - y0;
    // Coarser where a floor is large, so all floors fit openPlan3D's limit.
    let cell = step;
    while ((width / cell + 1) * (height / cell + 1) > MAX_CELLS / floors.length) cell *= 1.25;
    cell = Math.round(cell * 100) / 100;
    const cols = Math.max(1, Math.ceil(width / cell));
    const rows = Math.max(1, Math.ceil(height / cell));
    const scene = coverageScene(house, floor.id, band);
    const cells: (string | null)[] = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const [[x, y]] = turnPoints([[x0 + (c + 0.5) * cell, y0 + (r + 0.5) * cell]], back) as [
          [number, number],
        ];
        const point = { x, y };
        cells.push(
          outlines.some((o) => pointInPolygon(point, o))
            ? OVERLAY_COLOUR[coverageLevel(smoothSignalAt(scene, transmitters, point), band)]
            : null,
        );
      }
    out.grids.push({
      floor: floor.level,
      origin: { x: Math.round(x0 * 100), y: Math.round(y0 * 100) },
      cell: Math.round(cell * 100),
      cols,
      rows,
      cells,
    });
    for (const room of roomCoverage(scene, house, transmitters)) {
      const inRoom = rooms.find((r) => r.id === room.roomId);
      if (!inRoom) continue;
      const centre = insidePoint(inRoom);
      const [[x, y]] = turnPoints([[centre.x, centre.y]], turn) as [[number, number]];
      out.labels.push({
        floor: floor.level,
        // A little below the middle, clear of the room's own name.
        at: { x: Math.round(x * 100), y: Math.round(y * 100) + 40 },
        text: word(room.level),
      });
    }
  }
  out.labels.splice(100);
  return out;
}
