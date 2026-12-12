/**
 * Wi-Fi and DECT coverage in the floor plan editor (#609): openPlan3D offers
 * the choice "Radio: Off | 2.4 | 5 GHz | DECT" with the Network topic and
 * tells DomusVox (`control`); DomusVox works the coverage out from the house
 * as it is drawn and sends it back as openPlan3D's `overlay`: a calm colour
 * grid per floor, only inside rooms, and one word per room. Never saved.
 */
import {
  checkPlace,
  coverageLevel,
  coverageScene,
  pointInPolygon,
  roomCoverage,
  roomOutline,
  smoothSignalAt,
  transmittersOf,
  type CoverageLevel,
  type Furniture,
  type House,
  type PlaceCheck,
  type PlaceNeeds,
  type RadioBand,
} from "@domusvox/core";
import { reverseTurn, turnPoints, type PlanTurn } from "@domusvox/openplan3d";
import { insidePoint } from "../house-3d/openplan-view.ts";
import type { Language, Translate } from "../i18n/index.ts";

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

export const emptyOverlay = (): CoverageOverlay => ({
  type: "openplan3d",
  version: 1,
  kind: "overlay",
  grids: [],
  labels: [],
});

/**
 * A colour grid over every floor with rooms (at most four), in openPlan3D's
 * plan (cm, laid straight): one cell every `step` metres, coarser on large
 * floors so all fit openPlan3D's limit, coloured only inside rooms.
 */
export function floorGrids(
  house: House,
  turn: PlanTurn | undefined,
  step: number,
  colourOn: (floorId: string) => (point: { x: number; y: number }) => string | null,
): CoverageOverlay["grids"] {
  const back = turn && reverseTurn(turn);
  const floors = house.building.floors
    .filter((f) => house.apartment.rooms.some((r) => r.floorId === f.id))
    .slice(0, MAX_GRIDS);
  const grids: CoverageOverlay["grids"] = [];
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
    const colour = colourOn(floor.id);
    const cells: (string | null)[] = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const [[x, y]] = turnPoints([[x0 + (c + 0.5) * cell, y0 + (r + 0.5) * cell]], back) as [
          [number, number],
        ];
        const point = { x, y };
        cells.push(outlines.some((o) => pointInPolygon(point, o)) ? colour(point) : null);
      }
    grids.push({
      floor: floor.level,
      origin: { x: Math.round(x0 * 100), y: Math.round(y0 * 100) },
      cell: Math.round(cell * 100),
      cols,
      rows,
      cells,
    });
  }
  return grids;
}

/**
 * The coverage of every floor with rooms on one band, in openPlan3D's plan
 * (cm, laid straight). Empty when nothing sends on that band.
 */
export function coverageOverlay(
  house: House,
  band: RadioBand,
  turn: PlanTurn | undefined,
  words: OverlayWords,
  before?: ReadonlyMap<string, CoverageLevel>,
  step = 0.25,
): { overlay: CoverageOverlay; levels: Map<string, CoverageLevel> } {
  const levels = new Map<string, CoverageLevel>();
  const transmitters = transmittersOf(house, band);
  if (transmitters.length === 0) return { overlay: emptyOverlay(), levels };
  const out = emptyOverlay();
  const scenes = new Map<string, ReturnType<typeof coverageScene>>();
  const sceneOf = (floorId: string) => {
    let scene = scenes.get(floorId);
    if (!scene) {
      scene = coverageScene(house, floorId, band);
      scenes.set(floorId, scene);
    }
    return scene;
  };
  out.grids.push(
    ...floorGrids(house, turn, step, (floorId) => {
      const scene = sceneOf(floorId);
      return (point) =>
        OVERLAY_COLOUR[coverageLevel(smoothSignalAt(scene, transmitters, point), band)];
    }),
  );
  const floors = house.building.floors
    .filter((f) => house.apartment.rooms.some((r) => r.floorId === f.id))
    .slice(0, MAX_GRIDS);
  for (const floor of floors) {
    const rooms = house.apartment.rooms.filter((r) => r.floorId === floor.id);
    const scene = sceneOf(floor.id);
    for (const room of roomCoverage(scene, house, transmitters)) {
      const inRoom = rooms.find((r) => r.id === room.roomId);
      if (!inRoom) continue;
      const centre = insidePoint(inRoom);
      const [[x, y]] = turnPoints([[centre.x, centre.y]], turn) as [[number, number]];
      levels.set(room.roomId, room.level);
      const was = before?.get(room.roomId);
      out.labels.push({
        floor: floor.level,
        // A little below the middle, clear of the room's own name.
        at: { x: Math.round(x * 100), y: Math.round(y * 100) + 40 },
        // Since the choice was made, e.g. with an access point placed to try: before → after.
        text: was && was !== room.level ? words.changed(was, room.level) : words.room(room.level),
      });
    }
  }
  out.labels.push(...placeLabels(house, turn, words));
  out.labels.splice(100);
  return { overlay: out, levels };
}

/** The words of the overlay, in the person's language. */
export interface OverlayWords {
  /** One room, e.g. "5 GHz: good". */
  readonly room: (level: CoverageLevel) => string;
  /** One room since the choice was made, e.g. "5 GHz: weak → good". */
  readonly changed: (before: CoverageLevel, after: CoverageLevel) => string;
  /** What a placed device finds where it stands: at most two short lines. */
  readonly place: (check: PlaceCheck, needs: PlaceNeeds) => string;
}

/** What a placed piece needs where it stands (#472), by its element or kind. */
export function needsOf(piece: Pick<Furniture, "element" | "category">): PlaceNeeds | undefined {
  switch (piece.element) {
    case "electrical:wall_tablet":
    case "appliances:smart_speaker":
      return { wifi: true, power: true };
    case "building_services:cordless_phone":
      return { wifi: false, power: false, dect: true };
    case "building_services:desk_phone":
    case "building_services:fax":
    case "building_services:dect_base":
      return { wifi: false, power: true, phoneSocket: true };
    default:
      return piece.category === "camera" ? { wifi: true, power: true } : undefined;
  }
}

/** Checking a place (#472) in the editor: every placed device that needs Wi-Fi, DECT or a socket says what it finds. */
export function placeLabels(
  house: House,
  turn: PlanTurn | undefined,
  words: Pick<OverlayWords, "place">,
): CoverageOverlay["labels"] {
  const floorOf = new Map(house.apartment.rooms.map((r) => [r.id, r.floorId]));
  const level = new Map(house.building.floors.map((f) => [f.id, f.level]));
  return (house.apartment.furniture ?? []).flatMap((piece) => {
    const needs = needsOf(piece);
    const floorId = floorOf.get(piece.roomId);
    const floor = floorId === undefined ? undefined : level.get(floorId);
    if (!needs || floorId === undefined || floor === undefined || piece.footprint.length === 0)
      return [];
    const n = piece.footprint.length;
    const at = {
      x: piece.footprint.reduce((a, p) => a + p.x, 0) / n,
      y: piece.footprint.reduce((a, p) => a + p.y, 0) / n,
    };
    const text = words.place(checkPlace(house, floorId, at, needs), needs);
    const [[x, y]] = turnPoints([[at.x, at.y]], turn) as [[number, number]];
    // Just above the piece, so the piece itself stays visible.
    return text
      ? [{ floor, at: { x: Math.round(x * 100), y: Math.round(y * 100) - 45 }, text }]
      : [];
  });
}

/** The overlay's words for a band, in the person's language. */
export function overlayWords(t: Translate, language: Language, band: RadioBand): OverlayWords {
  const name =
    band === "dect"
      ? "DECT"
      : t("network.ghz", { band: band === 2.4 ? `2${t("network.decimal")}4` : "5" });
  const level = (l: CoverageLevel) => t(`network.level.${l}`);
  const metres = (m: number) => m.toLocaleString(language, { maximumFractionDigits: 1 });
  return {
    room: (l) => t("edit.openPlanCoverageRoom", { band: name, level: level(l) }),
    changed: (b, a) =>
      t("edit.openPlanCoverageChanged", { band: name, before: level(b), after: level(a) }),
    place: (check, needs) => {
      const radio = [
        ...(needs.wifi
          ? [check.wifi ? t("edit.placeWifi", { level: level(check.wifi) }) : t("edit.placeNoWifi")]
          : []),
        ...(needs.dect
          ? [check.dect ? t("edit.placeDect", { level: level(check.dect) }) : t("edit.placeNoDect")]
          : []),
      ];
      const sockets = [
        ...(needs.power
          ? [
              check.socket === undefined
                ? t("edit.placeNoSocket")
                : t("edit.placeSocket", { metres: metres(check.socket) }),
            ]
          : []),
        ...(needs.phoneSocket
          ? [
              check.phoneSocket === undefined
                ? t("edit.placeNoPhoneSocket")
                : t("edit.placePhoneSocket", { metres: metres(check.phoneSocket) }),
            ]
          : []),
      ];
      return [radio.join(" · "), sockets.join(" · ")].filter(Boolean).join("\n");
    },
  };
}
