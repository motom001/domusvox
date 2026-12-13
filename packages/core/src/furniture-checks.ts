/**
 * Checks of the pieces in a plan (#801): where a piece hangs or stands, and
 * whether its doors open.
 *
 * - Mounting heights: a socket, a switch, a smoke alarm, a light, a radiator,
 *   a television or a wallbox at a height nobody mounts it (MOUNTING_HEIGHTS).
 * - Floating: a piece on an upper floor outside every room stands on nothing.
 * - Doors of appliances and wardrobes: the space in front must stay free as far
 *   as the door swings (Thomas: at least half, mostly the full width).
 * - In front of the kitchen counter 1.20 m stay free to move (DIN 18011).
 */
import {
  floorElevation,
  roomOutline,
  type Furniture,
  type House,
  type Point,
  type Room,
} from "./model.ts";
import { roomHeightOn } from "./route-plan.ts";
import { pointInPolygon } from "./site.ts";

/**
 * Where a kind of piece is usually mounted: the height of its underside above
 * the floor, in metres, or "ceiling" for a piece on the ceiling. A missing
 * elevation means the usual height of the element, except for a television,
 * which then stands on the floor.
 */
export interface MountingHeight {
  /** The usual height of its underside; for a piece on the ceiling the ceiling. */
  readonly usual: number | "ceiling";
  /** Lowest and highest underside that is still usual, in metres. */
  readonly min?: number;
  readonly max?: number;
  /** Where the numbers come from. */
  readonly source: string;
}

export const MOUNTING_HEIGHTS: Readonly<Record<string, MountingHeight>> = {
  // Lower installation zone 0.15 to 0.45 m; above a worktop 1.05 to 1.15 m.
  socket: { usual: 0.3, min: 0.15, max: 1.25, source: "DIN 18015-3" },
  // 1.05 m as DIN 18015-3 recommends, 0.85 m barrier-free (DIN 18040-2).
  lightSwitch: { usual: 1.05, min: 0.8, max: 1.2, source: "DIN 18015-3, DIN 18040-2" },
  smokeAlarm: { usual: "ceiling", source: "DIN 14676-1" },
  ceilingLamp: { usual: "ceiling", source: "usual" },
  // Over a table 0.6 to 0.8 m above it; where people walk, higher.
  pendantLight: { usual: 1.5, min: 1.2, max: 2.6, source: "usual" },
  // At least 0.1 m above the floor to clean under it.
  radiator: { usual: 0.15, min: 0.05, max: 0.6, source: "usual" },
  // The middle of the screen at eye height when seated, about 1.0 to 1.1 m.
  television: { usual: 0.7, min: 0.35, max: 1.3, source: "usual" },
  // Operated standing, the socket or plug at about 1.2 m.
  wallbox: { usual: 1.0, min: 0.6, max: 1.4, source: "manufacturers" },
  gardenSocket: { usual: 0.3, min: 0.2, max: 1.2, source: "usual" },
};

/** How close the top of a piece on the ceiling must come to the ceiling, in metres. */
const CEILING_TOLERANCE = 0.15;

export type FurnitureCode =
  | "piece-height-unusual"
  | "piece-floating"
  | "piece-door-blocked"
  | "kitchen-front-narrow"
  | "piece-before-window"
  | "toilet-frame-before-window";

export interface FurnitureFinding {
  readonly code: FurnitureCode;
  readonly floorId: string;
  readonly pieceId: string;
  readonly roomId: string;
  /** The window it stands in front of. */
  readonly openingId?: string;
  /** The measured value in metres: the height of its underside, or the free depth. */
  readonly value?: number;
  /** The usual range or the depth the rule asks for, in metres. */
  readonly min?: number;
  readonly max?: number;
}

const middleOf = (f: Furniture): Point => ({
  x: f.footprint.reduce((s, p) => s + p.x, 0) / (f.footprint.length || 1),
  y: f.footprint.reduce((s, p) => s + p.y, 0) / (f.footprint.length || 1),
});

const round = (n: number) => Math.round(n * 100) / 100;

function heights(house: House): FurnitureFinding[] {
  const out: FurnitureFinding[] = [];
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  for (const f of house.apartment.furniture ?? []) {
    const rule = MOUNTING_HEIGHTS[f.category];
    const room = rooms.get(f.roomId);
    if (!rule || !room) continue;
    if (rule.usual === "ceiling") {
      if (f.elevation === undefined) continue;
      const ceiling = roomHeightOn(house, room.floorId);
      if (Math.abs(f.elevation + f.height - ceiling) > CEILING_TOLERANCE)
        out.push({
          code: "piece-height-unusual",
          floorId: room.floorId,
          pieceId: f.id,
          roomId: room.id,
          value: round(f.elevation),
          min: round(ceiling - f.height),
          max: round(ceiling - f.height),
        });
      continue;
    }
    // A television without a height stands on the floor; on a board it has the board's height.
    const base = f.elevation ?? (f.category === "television" ? 0 : rule.usual);
    const ok =
      (rule.min === undefined || base >= rule.min - 0.005) &&
      (rule.max === undefined || base <= rule.max + 0.005);
    if (ok) continue;
    out.push({
      code: "piece-height-unusual",
      floorId: room.floorId,
      pieceId: f.id,
      roomId: room.id,
      value: round(base),
      ...(rule.min === undefined ? {} : { min: rule.min }),
      ...(rule.max === undefined ? {} : { max: rule.max }),
    });
  }
  return out;
}

/** Pieces on a floor above the ground that lie outside every room of their floor. */
function floating(house: House): FurnitureFinding[] {
  const out: FurnitureFinding[] = [];
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  for (const f of house.apartment.furniture ?? []) {
    const room = rooms.get(f.roomId);
    const floor = house.building.floors.find((x) => x.id === room?.floorId);
    if (!room || !floor || floor.kind === "plot") continue;
    if (floor.level < 1 && floorElevation(floor) < 0.5) continue;
    const m = middleOf(f);
    const onFloor = house.apartment.rooms.some(
      (r) => r.floorId === floor.id && inOrNear(m, roomOutline(r)),
    );
    // On the ceiling or a wall a piece hangs; only what stands needs a floor.
    const rule = MOUNTING_HEIGHTS[f.category];
    if (onFloor || rule) continue;
    out.push({ code: "piece-floating", floorId: floor.id, pieceId: f.id, roomId: room.id });
  }
  return out;
}

function inOrNear(p: Point, ring: readonly Point[], reach = 0.05): boolean {
  if (pointInPolygon(p, ring)) return true;
  return ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t =
      len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) <= reach;
  });
}

/**
 * How far the door of a kind of piece swings out in front of it, in metres,
 * from its width: a fridge, an oven or a dishwasher the full width of its door,
 * a wardrobe half its width (two leaves).
 */
export const DOOR_SWING: Readonly<Record<string, (width: number) => number>> = {
  refrigerator: (w) => Math.min(w, 0.9),
  dishwasher: (w) => Math.min(w, 0.6),
  stove: (w) => Math.min(w, 0.6),
  oven: (w) => Math.min(w, 0.6),
  washerDryer: (w) => Math.min(w, 0.6),
  wardrobe: (w) => Math.min(w / 2, 0.6),
};

/** Pieces of a kitchen run that need room in front to work (DIN 18011). */
const KITCHEN_RUN = new Set(["counter", "sink", "stove", "oven", "dishwasher", "refrigerator"]);
/** Free room in front of a kitchen run, in metres (DIN 18011). */
export const KITCHEN_FRONT = 1.2;

/** The front edge of a piece (its last two corners), its width and the way it faces. */
function front(f: Furniture): { a: Point; b: Point; out: Point; width: number } | undefined {
  const [p, q, c, d] = f.footprint;
  if (!p || !q || !c || !d || f.footprint.length !== 4) return undefined;
  const dx = (c.x + d.x - p.x - q.x) / 2;
  const dy = (c.y + d.y - p.y - q.y) / 2;
  const depth = Math.hypot(dx, dy);
  if (depth < 1e-6) return undefined;
  return {
    a: d,
    b: c,
    out: { x: dx / depth, y: dy / depth },
    width: Math.hypot(c.x - d.x, c.y - d.y),
  };
}

/**
 * How deep the room in front of a piece is free, up to `limit`: the walls of
 * its room and other pieces standing in the way, over the middle of its width.
 */
function freeInFront(
  house: House,
  f: Furniture,
  room: Room,
  limit: number,
  kitchen = false,
): number | undefined {
  const edge = front(f);
  if (!edge) return undefined;
  const ring = roomOutline(room);
  const others = (house.apartment.furniture ?? []).filter(
    (g) =>
      g.id !== f.id &&
      // In an L or U kitchen the run goes on round the corner: what joins it is no obstacle.
      !(kitchen && (KITCHEN_RUN.has(g.category) || g.category === "storage") && touches(f, g)) &&
      g.roomId === f.roomId &&
      g.height >= 0.1 &&
      // Hanging higher than the door's top, such as a wall cabinet, it is not in the way.
      (g.elevation ?? 0) < (f.elevation ?? 0) + f.height - 0.05 &&
      !MOUNTING_HEIGHTS[g.category],
  );
  const across = [0.15, 0.5, 0.85];
  for (let d = 0.05; d <= limit + 1e-9; d += 0.05) {
    for (const s of across) {
      const p = {
        x: edge.a.x + (edge.b.x - edge.a.x) * s + edge.out.x * d,
        y: edge.a.y + (edge.b.y - edge.a.y) * s + edge.out.y * d,
      };
      if (!pointInPolygon(p, ring) || others.some((g) => pointInPolygon(p, g.footprint)))
        return round(d - 0.05);
    }
  }
  return limit;
}

/** Whether two pieces touch or overlap, within a few centimetres. */
function touches(f: Furniture, g: Furniture, reach = 0.05): boolean {
  const near = (ps: readonly Point[], ring: readonly Point[]) =>
    ps.some((p) => inOrNear(p, ring, reach));
  return near(f.footprint, g.footprint) || near(g.footprint, f.footprint);
}

function doorsAndFronts(house: House): FurnitureFinding[] {
  const out: FurnitureFinding[] = [];
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  for (const f of house.apartment.furniture ?? []) {
    const room = rooms.get(f.roomId);
    if (!room) continue;
    const swing = DOOR_SWING[f.category];
    const edge = front(f);
    if (swing && edge) {
      const need = round(swing(edge.width));
      const free = freeInFront(house, f, room, need);
      if (free !== undefined && free < need - 0.01) {
        out.push({
          code: "piece-door-blocked",
          floorId: room.floorId,
          pieceId: f.id,
          roomId: room.id,
          value: free,
          min: need,
        });
        continue;
      }
    }
    if (room.use === "kitchen" && KITCHEN_RUN.has(f.category)) {
      const free = freeInFront(house, f, room, KITCHEN_FRONT, true);
      if (free !== undefined && free < KITCHEN_FRONT - 0.01)
        out.push({
          code: "kitchen-front-narrow",
          floorId: room.floorId,
          pieceId: f.id,
          roomId: room.id,
          value: free,
          min: KITCHEN_FRONT,
        });
    }
  }
  return out;
}

/** Tall pieces that take the light when they stand in front of a window. */
const TALL = new Set([
  "television",
  "wardrobe",
  "storage",
  "bookshelf",
  "shelf",
  "cabinet",
  "refrigerator",
]);
/** How close in front of a window a piece takes its light, in metres. */
export const BEFORE_WINDOW = 0.5;
const SILL = 0.9;
/** How much of a window's width a piece must cover to take its light, in metres. */
const COVERS = 0.15;
const WINDOW_HEIGHT = 1.2;

/**
 * A television, a cupboard, a shelf or a fridge within 0.5 m in front of a
 * window and higher than its sill: it takes the light and the view. Below the
 * sill (a low shelf under a basement window) or above the window it is fine.
 */
function beforeWindows(house: House): FurnitureFinding[] {
  const out: FurnitureFinding[] = [];
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  const windows = (house.apartment.openings ?? []).filter((o) => o.kind === "window");
  for (const f of house.apartment.furniture ?? []) {
    const room = rooms.get(f.roomId);
    const toilet = f.category === "toilet";
    if (!room || !(TALL.has(f.category) || toilet)) continue;
    const base = f.elevation ?? 0;
    const top = base + f.height;
    const hit = windows.find((o) => {
      if (!o.roomIds.includes(f.roomId)) return false;
      const sill = o.sillHeight ?? SILL;
      // The frame of a wall-hung toilet must stay 5 cm under the sill to tile the window reveal.
      if (
        top <= sill + (toilet ? -0.05 : 0.02) ||
        base >= sill + (o.height ?? WINDOW_HEIGHT) - 0.02
      )
        return false;
      const len = Math.hypot(o.end.x - o.start.x, o.end.y - o.start.y);
      if (len < 1e-6) return false;
      const u = { x: (o.end.x - o.start.x) / len, y: (o.end.y - o.start.y) / len };
      const along = f.footprint.map((p) => (p.x - o.start.x) * u.x + (p.y - o.start.y) * u.y);
      const off = f.footprint.map((p) =>
        Math.abs((p.x - o.start.x) * -u.y + (p.y - o.start.y) * u.x),
      );
      // Across part of the window's width, and its nearest side close to the wall.
      return (
        Math.max(...along) > COVERS &&
        Math.min(...along) < len - COVERS &&
        Math.min(...off) <= BEFORE_WINDOW
      );
    });
    if (hit)
      out.push({
        code: toilet ? "toilet-frame-before-window" : "piece-before-window",
        floorId: room.floorId,
        pieceId: f.id,
        roomId: room.id,
        openingId: hit.id,
      });
  }
  return out;
}

/** Every finding about the pieces of a house. */
export function furnitureChecks(house: House): FurnitureFinding[] {
  return [...heights(house), ...floating(house), ...doorsAndFronts(house), ...beforeWindows(house)];
}
