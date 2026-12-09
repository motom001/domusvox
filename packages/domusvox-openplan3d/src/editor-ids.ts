import type { House } from "@domusvox/core";
import { uuidFor } from "./convert.ts";

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The id openPlan3D gives each piece of furniture of the house, by the house's id.
 * A piece handed over by DomusVox is named by `uuidFor("object:<id>")`; a piece
 * drawn in openPlan3D keeps its id there and is "op-<id>" in the house (as
 * `applyOpenPlan` names it). `project` is openPlan3D's project when one is known;
 * without it, the ids a fresh handover gets.
 */
export function editorFurnitureIds(house: House, project?: unknown): Map<string, string> {
  const ours = house.apartment.furniture ?? [];
  const houseIds = new Set(ours.map((f) => f.id));
  const out = new Map<string, string>();
  const handed = new Map(ours.map((f) => [uuidFor(`object:${f.id}`), f.id]));
  const floors = isRec(project) && Array.isArray(project.floors) ? project.floors : [];
  for (const floor of floors) {
    if (!isRec(floor) || !Array.isArray(floor.furniture)) continue;
    for (const item of floor.furniture) {
      if (!isRec(item) || typeof item.id !== "string") continue;
      const id = item.id;
      const plain = id
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+/, "");
      const own = [handed.get(id), id, plain ? `op-${plain}` : undefined].find(
        (c) => c !== undefined && houseIds.has(c),
      );
      if (own && !out.has(own)) out.set(own, id);
    }
  }
  for (const f of ours) if (!out.has(f.id)) out.set(f.id, uuidFor(`object:${f.id}`));
  return out;
}
