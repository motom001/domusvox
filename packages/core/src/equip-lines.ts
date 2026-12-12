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
import { roomOutline, type Furniture, type House, type Point } from "./model.ts";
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
/** Where a riser stands beside the point it starts at, so its lines do not lie on each other. */
const RISER_STEP = 0.15;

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
  const floors = [...house.building.floors].sort((a, b) => a.level - b.level);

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
    for (const t of targets) byRoom.set(t.end.roomId, [...(byRoom.get(t.end.roomId) ?? []), t]);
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
        const { height } = runFor(house, first.end.floorId, kind);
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
      (f) => HOT_AND_COLD.has(f.category) || COLD_ONLY.has(f.category),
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
