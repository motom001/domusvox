/**
 * DomusVox RoomPlan import: reads room scans that iPhone apps based on Apple
 * RoomPlan export as USDZ, and turns them into floor plan rooms with walls,
 * doors, windows and furniture. Runs in the browser and in Node.js; the scan
 * is read in memory and never sent anywhere.
 */
import { buildImport, type RoomPlanImport } from "./roomplan.ts";
import { collectElements, describeStructure, loadScene } from "./scene.ts";

export * from "./geometry.ts";
export * from "./roomplan.ts";
export { RoomPlanImportError, type ImportErrorCode, type RawElement } from "./scene.ts";

/** Imports a room scan (USDZ, USDA, USDC, GLB or glTF bytes). Throws RoomPlanImportError. */
export function importRoomPlan(bytes: Uint8Array): RoomPlanImport {
  return buildImport(collectElements(loadScene(bytes)));
}

export interface ScanStructure {
  /** Prim type and name per line, indented. No measurements. */
  readonly lines: readonly string[];
  /** How many walls, doors, windows, openings, floors and objects were recognised. */
  readonly counts: Readonly<Record<string, number>>;
  /** Furniture categories with their count, e.g. { Sofa: 1 }. */
  readonly categories: Readonly<Record<string, number>>;
  /** Room types RoomPlan recognised, e.g. ["kitchen"]. */
  readonly sections: readonly string[];
}

/**
 * Describes what a scan contains without any measurement, so that a scan of a
 * real home can be checked and shared without revealing its floor plan.
 */
export function inspectRoomPlan(bytes: Uint8Array): ScanStructure {
  const scene = loadScene(bytes);
  const counts: Record<string, number> = {
    wall: 0,
    door: 0,
    window: 0,
    opening: 0,
    floor: 0,
    object: 0,
  };
  const categories: Record<string, number> = {};
  const sections: string[] = [];
  for (const element of collectElements(scene)) {
    if (element.kind === "section") {
      sections.push(element.category ?? "room");
      continue;
    }
    counts[element.kind] = (counts[element.kind] ?? 0) + 1;
    if (element.category) categories[element.category] = (categories[element.category] ?? 0) + 1;
  }
  return { lines: describeStructure(scene), counts, categories, sections };
}
export * from "./house.ts";
export * from "./combine.ts";
export * from "./rescan.ts";
export * from "./fit.ts";
export * from "./outer.ts";
export * from "./report.ts";
export * from "./openings.ts";
