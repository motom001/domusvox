/**
 * The plot around the house (DomusVox floor kind "plot", #793) in openPlan3D's
 * project, on the plot's own level (fork #204): its areas as garden areas
 * (lawn, bed, terrace, path, driveway, #243), the ground of a sloping area as
 * terrain points, the pieces standing on it as furniture, and the lines in its
 * ground as service lines. What the person drew there in the editor stays;
 * what DomusVox put there before is replaced, so this can run on every load.
 * Nothing of it comes back from the editor: the plot is kept in DomusVox.
 */
import {
  isPlotFloor,
  localize,
  roomOutline,
  type Furniture,
  type House,
  type Room,
  type RoomUse,
} from "@domusvox/core";
import { HOUSE_BUILDING, SITE_ID } from "./convert.ts";
import { catalogIdForElement, hostIdForElement } from "./elements.ts";
import { turnPoints, type PlanTurn } from "./rotate.ts";
import { lineOf } from "./routes.ts";

/** Ids of everything DomusVox puts on the plot's level. */
export const SITE_PREFIX = "domusvox-site-";

type Rec = Readonly<Record<string, unknown>>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRec) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const ours = (v: Rec) => str(v.id).startsWith(SITE_PREFIX);
const cm = (m: number) => Math.round(m * 1000) / 10;

/** openPlan3D's kind of garden area for each use of an outside area. */
const AREA_KIND: Readonly<Partial<Record<RoomUse, string>>> = {
  garden: "lawn",
  planting: "bed",
  terrace: "terrace",
  path: "path",
  driveway: "driveway",
  carport: "driveway",
};

/** openPlan3D's catalogue piece for what stands on the plot; others show as an unknown piece. */
const CATALOG: Readonly<Record<string, string>> = {
  "garden:carport": "pergola",
  "garden:lantern_post": "lamp_post",
  "garden:stone_fountain": "fountain",
  "electrical:pendant_light": "pendant_light",
  "electrical:light_switch": "sym_switch",
  pool: "pool_rectangular",
  gazebo: "gazebo",
  table: "patio_table",
  bench: "bench_outdoor",
};

function catalogFor(piece: Furniture, width: number): string {
  if (piece.category === "gate") return width > 2 ? "metal_gate_drive" : "metal_gate";
  return (
    catalogIdForElement(piece.element) ??
    (piece.element ? CATALOG[piece.element] : undefined) ??
    CATALOG[piece.category] ??
    "imported_object"
  );
}

function turned(points: readonly { x: number; y: number }[], turn: PlanTurn | undefined) {
  return turnPoints(
    points.map((p) => [p.x, p.y] as const),
    turn,
  ).map(([x, y]) => ({ x, y }));
}

function areaOf(room: Room, turn: PlanTurn | undefined, language: string): Rec | undefined {
  const kind = room.use ? AREA_KIND[room.use] : undefined;
  if (!kind) return undefined;
  return {
    id: `${SITE_PREFIX}${room.id}`,
    name: localize(room.name, language),
    kind,
    points: turned(roomOutline(room), turn).map((p) => ({ x: cm(p.x), y: cm(p.y) })),
  };
}

/** The ground of a sloping area: its corners, raised along the direction it rises. */
function groundOf(room: Room, turn: PlanTurn | undefined): Rec[] {
  const slope = room.slope;
  if (!slope) return [];
  const ring = roomOutline(room);
  // Rising towards `towards` degrees clockwise from the top of the plan (y down).
  const dir = {
    x: Math.sin((slope.towards * Math.PI) / 180),
    y: -Math.cos((slope.towards * Math.PI) / 180),
  };
  const along = ring.map((p) => p.x * dir.x + p.y * dir.y);
  const low = Math.min(...along);
  const span = Math.max(...along) - low || 1;
  return turned(ring, turn).map((p, i) => ({
    id: `${SITE_PREFIX}${room.id}-${String(i)}`,
    x: cm(p.x),
    y: cm(p.y),
    z: cm((slope.rise * ((along[i] ?? low) - low)) / span),
  }));
}

function itemOf(piece: Furniture, turn: PlanTurn | undefined): Rec | undefined {
  const [a, b, , d] = turned(piece.footprint, turn);
  if (!a || !b || !d || piece.footprint.length !== 4) return undefined;
  const width = Math.hypot(b.x - a.x, b.y - a.y);
  const depth = Math.hypot(d.x - a.x, d.y - a.y);
  const middle = turned(
    [
      {
        x: piece.footprint.reduce((s, p) => s + p.x, 0) / 4,
        y: piece.footprint.reduce((s, p) => s + p.y, 0) / 4,
      },
    ],
    turn,
  )[0];
  if (!middle) return undefined;
  const catalogId = catalogFor(piece, width);
  return {
    id: `${SITE_PREFIX}${piece.id}`,
    catalogId,
    ...(piece.name ? { name: piece.name } : {}),
    ...(catalogId === "imported_object" ? { sourceCategory: piece.category } : {}),
    ...(piece.element ? { hostId: hostIdForElement(piece.element, piece.variant) } : {}),
    position: { x: cm(middle.x), y: cm(middle.y) },
    rotation: Math.round(((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI) * 100) / 100,
    scale: { x: 1, y: 1, z: 1 },
    width: cm(width),
    depth: cm(depth),
    height: cm(piece.height),
    ...(piece.elevation !== undefined ? { elevation: cm(piece.elevation) } : {}),
    locked: true,
  };
}

const EMPTY_LEVEL = {
  walls: [],
  rooms: [],
  doors: [],
  windows: [],
  furniture: [],
  stairs: [],
  columns: [],
  guides: [],
  measurements: [],
  annotations: [],
  textAnnotations: [],
  groups: [],
};

/**
 * openPlan3D's project with the house's plot on the plot's own level; the
 * project as it is when the house has no plot. A level made for it is named
 * as the house names its plot.
 */
export function withPlotLevel(
  project: unknown,
  house: House,
  turn: PlanTurn | undefined,
  options: { readonly language?: string } = {},
): unknown {
  if (!isRec(project) || !Array.isArray(project.floors)) return project;
  const plotFloors = house.building.floors.filter(isPlotFloor);
  const plots = new Set(plotFloors.map((f) => f.id));
  const first = plotFloors[0];
  if (!first) return project;
  const language = options.language ?? "en";
  const rooms = house.apartment.rooms.filter((r) => plots.has(r.floorId));
  const areaIds = new Set(rooms.map((r) => r.id));
  const areas = rooms.flatMap((r) => areaOf(r, turn, language) ?? []);
  const ground = rooms.flatMap((r) => groundOf(r, turn));
  const items = (house.apartment.furniture ?? [])
    .filter((f) => areaIds.has(f.roomId))
    .flatMap((f) => itemOf(f, turn) ?? []);
  const lines = (house.routes ?? [])
    .filter((r) => plots.has(r.floorId))
    .map((r) => lineOf(r, turn));
  const lineIds = new Set(lines.map((l) => str(l.id)));

  const oldSite = isRec(project.site) ? project.site : undefined;
  const siteId = str(oldSite?.id) || SITE_ID;
  const terrain = isRec(oldSite?.terrain) ? oldSite.terrain : {};
  const site = {
    ...(oldSite ?? { boundary: [] }),
    id: siteId,
    areas: [...list(oldSite?.areas).filter((a) => !ours(a)), ...areas],
    terrain: { ...terrain, points: [...list(terrain.points).filter((p) => !ours(p)), ...ground] },
  };

  const floors = list(project.floors);
  const onSite = (f: Rec) => f.buildingId === siteId;
  const level = floors.find(onSite) ?? {
    id: `${siteId}-level`,
    name: localize(first.name, language),
    level: 0,
    buildingId: siteId,
    ...EMPTY_LEVEL,
  };
  const filled = {
    ...level,
    furniture: [...list(level.furniture).filter((f) => !ours(f)), ...items],
    serviceLines: [...list(level.serviceLines).filter((l) => !lineIds.has(str(l.id))), ...lines],
  };
  // The plot shows as a level of its own only beside a building: name the house one if need be.
  const buildings = list(project.buildings);
  const houseId = str(buildings[0]?.id) || HOUSE_BUILDING;
  const houseFloors = floors
    .filter((f) => !onSite(f))
    .map((f) => (str(f.buildingId) ? f : { ...f, buildingId: houseId }));
  return {
    ...project,
    ...(buildings.length > 0
      ? {}
      : {
          buildings: [
            { id: houseId, name: localize(house.building.name, language), ifcClass: "IfcBuilding" },
          ],
          activeBuildingId: houseId,
        }),
    floors: [...houseFloors, filled],
    site,
  };
}
