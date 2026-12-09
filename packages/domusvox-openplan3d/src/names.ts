import { localize, pointInPolygon, roomOutline, type House } from "@domusvox/core";
import { editorFurnitureIds } from "./editor-ids.ts";
import { reverseTurn, turnPoints, type PlanTurn } from "./rotate.ts";

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

/** A room of openPlan3D's project and a point inside it, in cm on its plan, as it tells them. */
export interface EditorRoom {
  readonly id: string;
  readonly floorId: string;
  readonly inside: { readonly x: number; readonly y: number };
}

/**
 * openPlan3D's own project with what DomusVox knows on top (#195): the names of the
 * rooms and pieces as the house has them now. Everything else stays as openPlan3D
 * saved it: walls, furniture, materials. A room is found by the point inside it that
 * openPlan3D told with its last save (`rooms`), a piece by its id. `turn` is how the
 * plan was laid straight for openPlan3D. Returns the project itself when nothing changes.
 */
export function withHouseNames(
  project: unknown,
  house: House,
  rooms: readonly EditorRoom[],
  turn: PlanTurn | undefined,
  language: string,
): unknown {
  if (!isRec(project) || !Array.isArray(project.floors)) return project;
  const inside = new Map(rooms.map((r) => [r.id, r]));
  const back = turn && reverseTurn(turn);
  const levelOf = new Map(house.building.floors.map((f) => [f.id, f.level]));
  /** The house's room at that point, on the floor of that level. */
  const roomAt = (level: number, x: number, y: number) => {
    const [[hx, hy] = [x, y]] = turnPoints([[x / 100, y / 100]], back);
    return house.apartment.rooms.find(
      (r) => levelOf.get(r.floorId) === level && pointInPolygon({ x: hx, y: hy }, roomOutline(r)),
    );
  };
  // A piece's name by openPlan3D's id of it.
  const pieceNames = new Map<string, string>();
  const ids = editorFurnitureIds(house, project);
  for (const f of house.apartment.furniture ?? []) {
    const id = ids.get(f.id);
    if (id && f.name) pieceNames.set(id, f.name);
  }
  /** The list with each item's wanted name; the list itself when none changes. */
  const named = (list: unknown, name: (item: Rec) => string | undefined): unknown => {
    if (!Array.isArray(list)) return list;
    const items: readonly unknown[] = list;
    const next = items.map((item) => {
      if (!isRec(item)) return item;
      const wanted = name(item);
      return wanted && wanted !== item.name ? { ...item, name: wanted } : item;
    });
    return next.some((item, i) => item !== items[i]) ? next : list;
  };
  const before: readonly unknown[] = project.floors;
  const floors = before.map((floor) => {
    if (!isRec(floor)) return floor;
    const level = typeof floor.level === "number" ? floor.level : 0;
    const rooms = named(floor.rooms, (r) => {
      const told = typeof r.id === "string" ? inside.get(r.id) : undefined;
      if (!told || told.floorId !== floor.id) return undefined;
      const room = roomAt(level, told.inside.x, told.inside.y);
      return room ? localize(room.name, language) || undefined : undefined;
    });
    const furniture = named(floor.furniture, (f) =>
      typeof f.id === "string" ? pieceNames.get(f.id) : undefined,
    );
    return rooms === floor.rooms && furniture === floor.furniture
      ? floor
      : { ...floor, rooms, furniture };
  });
  return floors.some((floor, i) => floor !== before[i]) ? { ...project, floors } : project;
}
