/**
 * The whole house in numbers (#755): areas, wall areas per room, the length
 * of the lines per kind, and the sockets, network outlets and switches per
 * room against the guideline values of RAL-RG 678 (one star). Every number
 * is the sum of what is drawn, so it can be traced back to the plan.
 */
import { DEFAULT_WALL_HEIGHT } from "./glb.ts";
import { isLivingFloor, roomOutline, type House, type Room } from "./model.ts";
import { routeLength, ROUTE_KINDS, type RouteKind } from "./routes.ts";
import { polygonArea } from "./site.ts";

/** Usual height of a door or a passage when the plan does not say, in metres. */
const DOOR_HEIGHT = 2.01;
/** Usual height of a window when the plan does not say, in metres. */
const WINDOW_HEIGHT = 1.25;

/** What a room is fitted with, counted from what is drawn in it. */
export interface Outlets {
  readonly sockets: number;
  readonly network: number;
  readonly phone: number;
  readonly switches: number;
}

export interface RoomReport extends Outlets {
  readonly roomId: string;
  readonly floorId: string;
  /** Floor area in m², from the outline. */
  readonly area: number;
  /** Wall area in m²: perimeter × wall height, less doors and windows (for paint, tiles, wallpaper). */
  readonly wallArea: number;
  /** Sockets RAL-RG 678 asks for at one star, for this use and size; missing for rooms it does not name. */
  readonly socketsWanted?: number;
}

export interface FloorReport {
  readonly floorId: string;
  /** Sum of the room areas in m². */
  readonly area: number;
  /** Whether people live on this floor (not a basement or an unused loft). */
  readonly living: boolean;
  readonly rooms: readonly RoomReport[];
}

export interface HouseReport {
  readonly floors: readonly FloorReport[];
  /** Sum of all room areas in m². */
  readonly area: number;
  /**
   * Rooms on living floors in m², counted in full: a first estimate of the
   * living area. The rules of the WoFlV (half below 2 m of headroom, nothing
   * below 1 m, a quarter of a balcony) need heights the plan does not have yet.
   */
  readonly livingArea: number;
  /** Length of the drawn lines per kind, in metres; only kinds that are drawn. */
  readonly lines: Readonly<Partial<Record<RouteKind, number>>>;
  readonly outlets: Outlets;
}

/** Sockets RAL-RG 678 asks for at one star (the minimum), after use and floor area. */
export function socketsWanted(use: Room["use"], area: number): number | undefined {
  switch (use) {
    case "living":
    case "dining":
      return area <= 20 ? 4 : area <= 30 ? 5 : 6;
    case "bedroom":
    case "children":
    case "office":
      return area <= 12 ? 3 : area <= 20 ? 4 : 5;
    case "kitchen":
      return 5;
    case "bathroom":
      return 2;
    case "hallway":
      return area <= 5 ? 1 : 2;
    case "toilet":
    case "laundry":
    case "storage":
      return 1;
    default:
      return undefined;
  }
}

/** What a drawn piece counts as, by its category (from openPlan3D's symbols or the electrical package). */
function outletKind(category: string): keyof Outlets | undefined {
  if (category === "socket" || category === "outlet") return "sockets";
  if (category === "networkSocket") return "network";
  if (category === "phoneSocket") return "phone";
  if (category === "lightSwitch" || category === "switch") return "switches";
  return undefined;
}

const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;

function perimeter(points: readonly { x: number; y: number }[]): number {
  let sum = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    if (q) sum += Math.hypot(q.x - p.x, q.y - p.y);
  });
  return sum;
}

function roomReport(house: House, room: Room): RoomReport {
  const outline = roomOutline(room);
  const area = polygonArea(outline);
  const walls = (house.apartment.walls ?? []).filter((w) => w.roomIds.includes(room.id));
  const height =
    walls.length > 0
      ? Math.max(...walls.map((w) => w.height ?? DEFAULT_WALL_HEIGHT))
      : DEFAULT_WALL_HEIGHT;
  const holes = (house.apartment.openings ?? [])
    .filter((o) => o.roomIds.includes(room.id))
    .reduce((sum, o) => {
      const width = Math.hypot(o.end.x - o.start.x, o.end.y - o.start.y);
      const h = o.height ?? (o.kind === "window" ? WINDOW_HEIGHT : DOOR_HEIGHT);
      return sum + width * h;
    }, 0);
  const counts = { sockets: 0, network: 0, phone: 0, switches: 0 };
  for (const f of house.apartment.furniture ?? []) {
    if (f.roomId !== room.id) continue;
    const kind = outletKind(f.category);
    if (kind) counts[kind] += 1;
  }
  const wanted = socketsWanted(room.use, area);
  return {
    roomId: room.id,
    floorId: room.floorId,
    area: round(area),
    wallArea: round(Math.max(0, perimeter(outline) * height - holes)),
    ...counts,
    ...(wanted !== undefined ? { socketsWanted: wanted } : {}),
  };
}

/** The house in numbers, floor by floor from the top. */
export function houseReport(house: House): HouseReport {
  const floors = [...house.building.floors]
    .sort((a, b) => b.level - a.level)
    .map((floor) => {
      const rooms = house.apartment.rooms
        .filter((r) => r.floorId === floor.id)
        .map((r) => roomReport(house, r));
      return {
        floorId: floor.id,
        area: round(rooms.reduce((s, r) => s + r.area, 0)),
        living: isLivingFloor(floor),
        rooms,
      };
    })
    .filter((f) => f.rooms.length > 0);
  const lines: Partial<Record<RouteKind, number>> = {};
  for (const kind of ROUTE_KINDS) {
    const length = (house.routes ?? [])
      .filter((r) => r.kind === kind)
      .reduce((s, r) => s + routeLength(r), 0);
    if (length > 0) lines[kind] = round(length, 1);
  }
  const all = floors.flatMap((f) => f.rooms);
  const sum = (key: keyof Outlets) => all.reduce((s, r) => s + r[key], 0);
  return {
    floors,
    area: round(all.reduce((s, r) => s + r.area, 0)),
    livingArea: round(floors.filter((f) => f.living).reduce((s, f) => s + f.area, 0)),
    lines,
    outlets: {
      sockets: sum("sockets"),
      network: sum("network"),
      phone: sum("phone"),
      switches: sum("switches"),
    },
  };
}
