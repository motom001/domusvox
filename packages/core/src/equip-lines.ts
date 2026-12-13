/**
 * Lines for an equipped house (#786): where its cables and pipes run, laid by
 * route-plan.ts the way an installer lays them. Each circuit runs from the
 * fuse box to the rooms it feeds and on to every socket, switch and light
 * there; drinking water runs from the house connection to every tap, hot water
 * from the water heater; gas from the house entry to the boiler. To another
 * floor a line goes up a riser beside where it starts.
 */
import { connectionId } from "./connections.ts";
import { cableText, electricalOf } from "./electrical.ts";
import {
  buildingFloors,
  isPlotFloor,
  roomOutline,
  type Furniture,
  type House,
  type Point,
} from "./model.ts";
import { pipesOf } from "./pipes.ts";
import type { Riser } from "./risers.ts";
import { planLine, roomAt, wallWay, runFor, type LineEnd } from "./route-plan.ts";
import type { Route, RouteKind, RouteMedium } from "./routes.ts";

const FUSE_BOX = "building_services:fuse_box";
const GAS_BOILER = "building_services:gas_boiler";
const HOT_WATER_TANK = "building_services:hot_water_tank";
/** Pieces that draw water, by furniture category; the first ones get hot water too. */
const HOT_AND_COLD: ReadonlySet<string> = new Set(["sink", "shower", "bathtub"]);
const COLD_ONLY: ReadonlySet<string> = new Set(["toilet", "dishwasher", "washerDryer"]);
/** Taps outside, on the plot: cold water only, on the garden meter. */
export const OUTDOOR_TAPS: ReadonlySet<string> = new Set(["gardenTap", "stoneFountain"]);
/** Where a riser stands beside the point it starts at, so its lines do not lie on each other. */
const RISER_STEP = 0.15;
/**
 * How deep lines lie in the ground of the plot, in metres: cables 0.6 m
 * (DIN VDE 0100-520), water 0.8 m, below the frost.
 */
const IN_GROUND: Readonly<Partial<Record<RouteKind, number>>> = { water: -0.8 };
const CABLE_DEPTH = -0.6;
/** How far a line in the ground keeps off the house, in metres. */
const OFF_HOUSE = 0.3;

const middleOf = (f: Furniture): Point => ({
  x: f.footprint.reduce((s, p) => s + p.x, 0) / (f.footprint.length || 1),
  y: f.footprint.reduce((s, p) => s + p.y, 0) / (f.footprint.length || 1),
});

/** The house with lines for its circuits, water and gas, unless it has lines already. */
export function withLines(house: House): House {
  if ((house.routes ?? []).length > 0) return house;
  const furniture = house.apartment.furniture ?? [];
  const byId = new Map(furniture.map((f) => [f.id, f]));
  const floorOf = new Map(house.apartment.rooms.map((r) => [r.id, r.floorId]));
  const end = (f: Furniture): LineEnd | undefined => {
    const floorId = floorOf.get(f.roomId);
    return floorId ? { floorId, roomId: f.roomId, point: middleOf(f) } : undefined;
  };
  // A circuit that feeds a whole room ends at the middle of the room's first wall.
  const roomEnd = (id: string): LineEnd | undefined => {
    const room = house.apartment.rooms.find((r) => r.id === id);
    if (!room) return undefined;
    const ring = roomOutline(room);
    const a = ring[0];
    const b = ring[1];
    return a && b
      ? {
          floorId: room.floorId,
          roomId: room.id,
          point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        }
      : undefined;
  };
  const routes: Route[] = [];
  const risers: Riser[] = [];
  // Risers run through the storeys of the house, not the plot around it.
  const floors = buildingFloors(house).sort((a, b) => a.level - b.level);
  const plot = new Set(house.building.floors.filter((f) => isPlotFloor(f)).map((f) => f.id));
  const lowest = floors[0];
  const outer = lowest ? houseBox(house, lowest.id) : undefined;

  /** A riser beside `start` through every floor, for lines of a kind; added once. */
  const riserFor = (kind: RouteKind, start: LineEnd, n: number): Point => {
    const point = { x: start.point.x + RISER_STEP * (n + 1), y: start.point.y };
    const on = roomAt(house, start.floorId, point);
    const at = on ? nearestOnOutline(roomOutline(on), point) : point;
    const id = `riser-${kind}-${String(n + 1)}`;
    if (!risers.some((r) => r.id === id) && floors.length > 1) {
      const outlets = Object.fromEntries(
        floors.map((f) => [f.id, runFor(house, f.id, kind).height]),
      );
      risers.push({
        id,
        kind,
        position: at,
        fromFloorId: floors[0]?.id ?? start.floorId,
        toFloorId: floors[floors.length - 1]?.id ?? start.floorId,
        outlets,
      });
    }
    return at;
  };

  /**
   * One line from `from` to several ends: on the start floor one route per room
   * it reaches, through each piece there in turn; on another floor up the riser.
   */
  const lay = (
    id: string,
    kind: RouteKind,
    from: LineEnd,
    targets: readonly { readonly id: string; readonly end: LineEnd }[],
    extra: { medium?: RouteMedium; content?: string; connection?: (target: string) => string },
    riserIndex: number,
  ) => {
    const byRoom = new Map<string, { id: string; end: LineEnd }[]>();
    const outside = targets.filter((t) => plot.has(t.end.floorId));
    for (const t of targets)
      if (!plot.has(t.end.floorId))
        byRoom.set(t.end.roomId, [...(byRoom.get(t.end.roomId) ?? []), t]);
    if (outside.length > 0) layOutside(id, kind, from, outside, extra, riserIndex);
    let n = 0;
    for (const group of byRoom.values()) {
      const first = group[0];
      if (!first) continue;
      const lineId = `${id}-${String(++n)}`;
      const riser =
        first.end.floorId === from.floorId ? undefined : riserFor(kind, from, riserIndex);
      const laid = planLine(
        house,
        {
          id: lineId,
          kind,
          from,
          to: first.end,
          ...(extra.medium ? { medium: extra.medium } : {}),
          ...(extra.content ? { content: extra.content } : {}),
          ...(extra.connection ? { connection: extra.connection(first.id) } : {}),
        },
        riser,
      );
      // On from the first piece to the others in the room, round its walls.
      const last = laid[laid.length - 1];
      if (last && group.length > 1) {
        // At the height the line reached the room with: under a low wall's top after a drop.
        const height = last.height;
        const points = [...last.points];
        let at = first.end.point;
        for (const next of group.slice(1)) {
          const way = wallWay(
            house,
            first.end.floorId,
            { roomId: first.end.roomId, point: at },
            { roomId: next.end.roomId, point: next.end.point },
            height,
          );
          if (way) points.push(...way.slice(1));
          at = next.end.point;
        }
        laid[laid.length - 1] = { ...last, points, junctions: [last.points.length - 1] };
      }
      routes.push(...laid);
    }
  };

  /**
   * A line to the plot: inside to the outer wall of the lowest storey nearest
   * to where it goes, through the wall into the ground, and there round the
   * house to each piece in turn.
   */
  const layOutside = (
    id: string,
    kind: RouteKind,
    from: LineEnd,
    targets: readonly { readonly id: string; readonly end: LineEnd }[],
    extra: { medium?: RouteMedium; content?: string; connection?: (target: string) => string },
    riserIndex: number,
  ) => {
    const first = targets[0];
    if (!lowest || !outer || !first) return;
    const c = {
      x: targets.reduce((s, t) => s + t.end.point.x, 0) / targets.length,
      y: targets.reduce((s, t) => s + t.end.point.y, 0) / targets.length,
    };
    const { inner: wall, out } = exitPoint(outer, c);
    const room = roomAt(house, lowest.id, wall);
    if (!room) return;
    const exit: LineEnd = { floorId: lowest.id, roomId: room.id, point: wall };
    const riser = from.floorId === lowest.id ? undefined : riserFor(kind, from, riserIndex);
    const connection = extra.connection?.(first.id);
    routes.push(
      ...planLine(
        house,
        {
          id: `${id}-in`,
          kind,
          from,
          to: exit,
          ...(extra.medium ? { medium: extra.medium } : {}),
          ...(extra.content ? { content: extra.content } : {}),
          ...(connection ? { connection } : {}),
        },
        riser,
      ),
    );
    // In the ground: from the wall to the nearest piece, then on to the next nearest.
    const keepOut = grow(outer.box, OFF_HOUSE - 0.05);
    const points: Point[] = [out];
    const junctions: number[] = [];
    const left = [...targets];
    let at = out;
    while (left.length > 0) {
      left.sort(
        (a, b) =>
          Math.hypot(a.end.point.x - at.x, a.end.point.y - at.y) -
          Math.hypot(b.end.point.x - at.x, b.end.point.y - at.y),
      );
      const next = left.shift();
      if (!next) break;
      points.push(...aroundBox(at, next.end.point, keepOut, grow(outer.box, OFF_HOUSE)).slice(1));
      if (left.length > 0) junctions.push(points.length - 1);
      at = next.end.point;
    }
    const floorId = first.end.floorId;
    routes.push({
      id: `${id}-ground`,
      kind,
      floorId,
      points: points.map((p) => ({
        x: Math.round(p.x * 1000) / 1000,
        y: Math.round(p.y * 1000) / 1000,
      })),
      height: IN_GROUND[kind] ?? CABLE_DEPTH,
      run: "ground",
      ...(extra.medium ? { medium: extra.medium } : {}),
      ...(extra.content ? { content: extra.content } : {}),
      ...(connection ? { connection } : {}),
      ...(junctions.length > 0 ? { junctions } : {}),
    });
  };

  // Electricity: each circuit from the fuse box.
  const e = electricalOf(house);
  const board = e.boards[0];
  const box =
    furniture.find((f) => f.id === board?.attachedTo) ??
    furniture.find((f) => f.element === FUSE_BOX);
  // A board placed only in a room: on the room's first wall.
  const boardRoom = house.apartment.rooms.find((r) => r.id === board?.roomId);
  const from =
    (box && end(box)) ??
    (boardRoom && {
      floorId: boardRoom.floorId,
      roomId: boardRoom.id,
      point: roomOutline(boardRoom)[0] ?? { x: 0, y: 0 },
    });
  if (from) {
    for (const circuit of e.circuits) {
      const targets = circuit.feeds.flatMap((id) => {
        const piece = byId.get(id);
        const there = piece ? end(piece) : roomEnd(id);
        return there ? [{ id, end: there }] : [];
      });
      const content = circuit.cable && cableText(circuit.cable);
      lay(
        `line-${circuit.id}`,
        "electrical",
        from,
        targets,
        {
          ...(content ? { content } : {}),
          connection: (target) => connectionId(circuit.protectedBy ?? circuit.id, target),
        },
        0,
      );
    }
  }

  // Drinking water: cold from the house connection, hot from the water heater.
  const water = pipesOf(house, "water");
  const entryRoom = water.fittings.find((f) => f.role === "entry")?.roomId;
  const entryFloor = entryRoom ? floorOf.get(entryRoom) : undefined;
  const entryRing = house.apartment.rooms.find((r) => r.id === entryRoom);
  if (entryRoom && entryFloor && entryRing) {
    const entry: LineEnd = {
      floorId: entryFloor,
      roomId: entryRoom,
      point: roomOutline(entryRing)[0] ?? { x: 0, y: 0 },
    };
    const takers = furniture.filter(
      (f) =>
        HOT_AND_COLD.has(f.category) || COLD_ONLY.has(f.category) || OUTDOOR_TAPS.has(f.category),
    );
    const ends = (list: readonly Furniture[]) =>
      list.flatMap((f) => {
        const e = end(f);
        return e ? [{ id: f.id, end: e }] : [];
      });
    lay("line-water-cold", "water", entry, ends(takers), { medium: "cold" }, 1);
    const tank = furniture.find((f) => f.element === HOT_WATER_TANK);
    const heater = (tank && end(tank)) ?? entry;
    lay(
      "line-water-hot",
      "water",
      heater,
      ends(takers.filter((f) => HOT_AND_COLD.has(f.category))),
      { medium: "hot" },
      2,
    );
  }

  // Gas: from the house entry to the boiler.
  const gas = pipesOf(house, "gas");
  const boiler = furniture.find((f) => f.element === GAS_BOILER);
  const gasRoom = gas.fittings.find((f) => f.role === "entry")?.roomId;
  const gasFloor = gasRoom ? floorOf.get(gasRoom) : undefined;
  const gasRing = house.apartment.rooms.find((r) => r.id === gasRoom);
  const boilerEnd = boiler && end(boiler);
  if (gasRoom && gasFloor && gasRing && boilerEnd) {
    const ring = roomOutline(gasRing);
    const entry: LineEnd = {
      floorId: gasFloor,
      roomId: gasRoom,
      point: ring[1] ?? ring[0] ?? { x: 0, y: 0 },
    };
    lay("line-gas", "gas", entry, [{ id: boiler.id, end: boilerEnd }], {}, 3);
  }

  if (routes.length === 0) return house;
  return {
    ...house,
    routes,
    ...(risers.length > 0 ? { risers: [...(house.risers ?? []), ...risers] } : {}),
  };
}

function nearestOnOutline(ring: readonly Point[], p: Point): Point {
  let best = ring[0] ?? p;
  let bestDistance = Infinity;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length] ?? a;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t =
      len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    const q = { x: a.x + dx * t, y: a.y + dy * t };
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bestDistance) {
      best = q;
      bestDistance = d;
    }
  });
  return { x: Math.round(best.x * 1000) / 1000, y: Math.round(best.y * 1000) / 1000 };
}

interface Box {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** The house on a floor: the box round its rooms, and round the outer faces of its walls. */
function houseBox(house: House, floorId: string): { rooms: Box; box: Box } | undefined {
  const inner = house.apartment.rooms.filter((r) => r.floorId === floorId).flatMap(roomOutline);
  if (inner.length === 0) return undefined;
  const boxOf = (ps: readonly Point[]): Box => ({
    minX: Math.min(...ps.map((p) => p.x)),
    minY: Math.min(...ps.map((p) => p.y)),
    maxX: Math.max(...ps.map((p) => p.x)),
    maxY: Math.max(...ps.map((p) => p.y)),
  });
  const outer = [...inner];
  for (const w of house.apartment.walls ?? []) {
    if (w.floorId !== floorId) continue;
    const half = (w.thickness ?? 0) / 2;
    for (const p of [w.start, w.end])
      outer.push({ x: p.x - half, y: p.y - half }, { x: p.x + half, y: p.y + half });
  }
  return { rooms: boxOf(inner), box: boxOf(outer) };
}

const grow = (b: Box, by: number): Box => ({
  minX: b.minX - by,
  minY: b.minY - by,
  maxX: b.maxX + by,
  maxY: b.maxY + by,
});

/**
 * Where a line leaves the house towards `p`: a point on the inner face of the
 * outer wall nearest to it, and the point in the ground just outside.
 */
function exitPoint(house: { rooms: Box; box: Box }, p: Point): { inner: Point; out: Point } {
  const { rooms, box } = house;
  const x = Math.min(rooms.maxX - 0.3, Math.max(rooms.minX + 0.3, p.x));
  const y = Math.min(rooms.maxY - 0.3, Math.max(rooms.minY + 0.3, p.y));
  const sides = [
    {
      d: Math.abs(p.y - box.minY) + (p.y < box.minY ? 0 : 99),
      inner: { x, y: rooms.minY },
      out: { x, y: box.minY - OFF_HOUSE },
    },
    {
      d: Math.abs(p.y - box.maxY) + (p.y > box.maxY ? 0 : 99),
      inner: { x, y: rooms.maxY },
      out: { x, y: box.maxY + OFF_HOUSE },
    },
    {
      d: Math.abs(p.x - box.minX) + (p.x < box.minX ? 0 : 99),
      inner: { x: rooms.minX, y },
      out: { x: box.minX - OFF_HOUSE, y },
    },
    {
      d: Math.abs(p.x - box.maxX) + (p.x > box.maxX ? 0 : 99),
      inner: { x: rooms.maxX, y },
      out: { x: box.maxX + OFF_HOUSE, y },
    },
  ].sort((a, b) => a.d - b.d);
  const best = sides[0] ?? { inner: p, out: p };
  return { inner: best.inner, out: best.out };
}

/** Whether a straight piece from a to b (along an axis) passes through the box. */
function cutsBox(a: Point, b: Point, k: Box): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return maxX > k.minX && minX < k.maxX && maxY > k.minY && minY < k.maxY;
}

/**
 * A way at right angles from a to b in the ground that keeps out of the box
 * of the house: one bend if that is clear, else round one or two corners of
 * the box (`round`, a little larger than `keep`).
 */
function aroundBox(a: Point, b: Point, keep: Box, round: Box): Point[] {
  const clear = (ps: readonly Point[]) =>
    ps.every((p, i) => i === 0 || !cutsBox(ps[i - 1] ?? p, p, keep));
  const bends = (p: Point, q: Point): Point[][] => [
    [p, { x: q.x, y: p.y }, q],
    [p, { x: p.x, y: q.y }, q],
  ];
  const length = (ps: readonly Point[]) =>
    ps.reduce(
      (s, p, i) =>
        i === 0 ? 0 : s + Math.hypot(p.x - (ps[i - 1]?.x ?? 0), p.y - (ps[i - 1]?.y ?? 0)),
      0,
    );
  const tidy = (ps: readonly Point[]): Point[] =>
    ps.filter(
      (p, i) => i === 0 || Math.hypot(p.x - (ps[i - 1]?.x ?? 0), p.y - (ps[i - 1]?.y ?? 0)) > 1e-6,
    );
  const direct = bends(a, b).filter(clear);
  const shortest = (ways: Point[][]) => [...ways].sort((x, y) => length(x) - length(y))[0];
  const best = shortest(direct);
  if (best) return tidy(best);
  const corners: Point[] = [
    { x: round.minX, y: round.minY },
    { x: round.maxX, y: round.minY },
    { x: round.maxX, y: round.maxY },
    { x: round.minX, y: round.maxY },
  ];
  const ways: Point[][] = [];
  for (const c of corners)
    for (const one of bends(a, c))
      for (const two of bends(c, b)) {
        const way = [...one, ...two.slice(1)];
        if (clear(way)) ways.push(way);
      }
  if (ways.length === 0)
    for (const c of corners)
      for (const d of corners)
        for (const one of bends(a, c))
          for (const two of bends(c, d))
            for (const three of bends(d, b)) {
              const way = [...one, ...two.slice(1), ...three.slice(1)];
              if (clear(way)) ways.push(way);
            }
  return tidy(shortest(ways) ?? [a, b]);
}
