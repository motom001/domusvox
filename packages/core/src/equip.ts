/**
 * Building services for a plan that has none yet, e.g. one started from a
 * floor plan template: the fuse box with its circuits and the home network.
 *
 * - The fuse box hangs in the utility room, else in the hall, on the
 *   entrance floor, on a wall away from doors and windows.
 * - Its circuits follow DIN 18015-1: a circuit for the sockets of each room
 *   with several of them, one for the small rooms of a floor, one for the
 *   lights of each floor, the cooker on three phases and the dishwasher,
 *   washing machine and dryer on circuits of their own. Every circuit sits
 *   behind a 30 mA residual current device, at most six behind one, and there
 *   are at least two, so one fault never darkens the whole home.
 * - The network: a router beside the fuse box. A house (more than one floor,
 *   or a garage) gets an access point on the ceiling of every floor, in the
 *   hall, or else in the middle of the floor's largest room, each on a cable
 *   from the router with power over it.
 *
 * Nothing that is there already is touched: a house with a board keeps it,
 * a house with a router or access point keeps its network.
 */
import { OUTDOOR_TAPS, withLines } from "./equip-lines.ts";
import {
  buildingFloors,
  isPlotFloor,
  roomOutline,
  type Furniture,
  type House,
  type LocalizedName,
  type Opening,
  type Point,
  type Room,
} from "./model.ts";
import {
  electricalOf,
  type BoardModule,
  type Circuit,
  type CircuitUse,
  type DistributionBoard,
  type Phase,
} from "./electrical.ts";
import { DRAIN_FIXTURE_CATEGORIES } from "./drain-fall.ts";
import { heatingOf, type HeatSource, type Manifold, type HeatingSurface } from "./heating.ts";
import { pipesOf, type Fitting, type Pipe, type PipeSystem } from "./pipes.ts";
import type { Riser } from "./risers.ts";
import {
  PLACED_NETWORK_ELEMENTS,
  placedDeviceId,
  placedNetworkDevices,
  storedNetworkOf,
  type NetworkLink,
} from "./network.ts";

export const FUSE_BOX_ELEMENT = "building_services:fuse_box";
const ROUTER_ELEMENT = "building_services:router";
const ACCESS_POINT_ELEMENT = "building_services:wifi_access_point";

const SOCKET = "electrical:socket";
const LIGHTS: ReadonlySet<string> = new Set([
  "basis:ceiling_lamp",
  "electrical:recessed_spot",
  "electrical:pendant_light",
  "electrical:wall_light",
  "electrical:chandelier",
]);
const SWITCH = "electrical:light_switch";

/** On the plot: what lights it, what has a socket, and what charges a car (#786). */
const OUTDOOR_LIGHTS: ReadonlySet<string> = new Set([...LIGHTS, "garden:lantern_post", SWITCH]);
const OUTDOOR_SOCKETS: ReadonlySet<string> = new Set([SOCKET, "garden:garden_socket"]);
const WALLBOXES: ReadonlySet<string> = new Set(["solar:wallbox", "garden:wallbox"]);
/** Pool pumps and counter-current units, on three phases. */
const POOL_PUMPS: ReadonlySet<string> = new Set(["garden:counter_current_unit"]);

/** Appliances on a circuit of their own, with their load in watts. */
const OWN_CIRCUIT: Readonly<
  Record<string, { name: LocalizedName; load: number; use: CircuitUse }>
> = {
  "basis:dishwasher": { name: { en: "Dishwasher", de: "Spülmaschine" }, load: 2200, use: "other" },
  "basis:washer_dryer": {
    name: { en: "Washing machine", de: "Waschmaschine" },
    load: 2200,
    use: "other",
  },
  "basis:dryer": { name: { en: "Dryer", de: "Trockner" }, load: 2200, use: "other" },
};
const COOKER = "basis:stove";
const WATER_METER = "building_services:water_meter";

/** Circuits behind one residual current device. */
const PER_RCD = 6;
/** Module widths on a row of the board. */
const ROW = 12;

const WALL_GAP = 0.12;
const ORIGIN: Point = { x: 0, y: 0 };

/** A house, not a flat: more than one floor with rooms, or a garage. */
export function isWholeHouse(house: House): boolean {
  const floors = new Set(house.apartment.rooms.map((r) => r.floorId));
  return floors.size > 1 || house.apartment.rooms.some((r) => /garage/i.test(nameOf(r)));
}

const nameOf = (room: Room): string =>
  typeof room.name === "string" ? room.name : Object.values(room.name).join(" ");

/** A name in one language, falling back to English or the plain name. */
const nameIn = (name: LocalizedName | undefined, lang: string): string =>
  name === undefined
    ? ""
    : typeof name === "string"
      ? name
      : (name[lang] ?? name.en ?? Object.values(name)[0] ?? "");

/** Whether the house has any network device yet, kept or placed in the plan. */
function hasNetwork(house: House): boolean {
  return (
    storedNetworkOf(house).devices.length > 0 ||
    (house.apartment.furniture ?? []).some((f) => f.element && PLACED_NETWORK_ELEMENTS[f.element])
  );
}

function areaOf(room: Room): number {
  const pts = roomOutline(room);
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i] ?? ORIGIN;
    const b = pts[(i + 1) % pts.length] ?? ORIGIN;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

function inside(p: Point, poly: readonly Point[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] ?? ORIGIN;
    const b = poly[j] ?? ORIGIN;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      hit = !hit;
  }
  return hit;
}

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** The floor people come in on: the ground floor, else the lowest with rooms. */
function entranceFloor(house: House): string | undefined {
  const used = buildingFloors(house).filter((f) =>
    house.apartment.rooms.some((r) => r.floorId === f.id),
  );
  return (used.find((f) => f.level === 0) ?? [...used].sort((a, b) => a.level - b.level)[0])?.id;
}

/**
 * A piece against a wall of the room, its back to the wall, clear of doors and
 * windows: as far from them as the room allows, or with `beside` as close to
 * that piece as there is room for. Width and depth in metres.
 */
function onWall(
  room: Room,
  openings: readonly Opening[],
  width: number,
  depth: number,
  beside?: Point,
): Point[] | undefined {
  const outline = roomOutline(room);
  let best: { score: number; footprint: Point[] } | undefined;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i] ?? ORIGIN;
    const b = outline[(i + 1) % outline.length] ?? ORIGIN;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < width + 0.8) continue;
    const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    let n = { x: -u.y, y: u.x };
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (!inside({ x: mid.x + n.x * 0.05, y: mid.y + n.y * 0.05 }, outline))
      n = { x: -n.x, y: -n.y };
    for (let d = 0.4 + width / 2; d <= len - 0.4 - width / 2; d += 0.1) {
      const onEdge = { x: a.x + u.x * d, y: a.y + u.y * d };
      const clearance = Math.min(
        ...openings.map((o) => segmentDistance(onEdge, o.start, o.end)),
        3,
      );
      if (clearance < width / 2 + 0.3) continue;
      const apart = beside ? Math.hypot(beside.x - onEdge.x, beside.y - onEdge.y) : undefined;
      if (apart !== undefined && apart < width / 2 + 0.45) continue;
      const score = apart === undefined ? clearance : -apart;
      if (best && score <= best.score + 1e-9) continue;
      const back = { x: onEdge.x + n.x * WALL_GAP, y: onEdge.y + n.y * WALL_GAP };
      const front = { x: back.x + n.x * depth, y: back.y + n.y * depth };
      const half = { x: (u.x * width) / 2, y: (u.y * width) / 2 };
      best = {
        score,
        // Back corners first, so the piece faces into the room (furnitureFacing).
        footprint: [
          { x: back.x - half.x, y: back.y - half.y },
          { x: back.x + half.x, y: back.y + half.y },
          { x: front.x + half.x, y: front.y + half.y },
          { x: front.x - half.x, y: front.y - half.y },
        ].map((p) => ({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 })),
      };
    }
  }
  return best?.footprint;
}

const centre = (footprint: readonly Point[]): Point => ({
  x: footprint.reduce((s, p) => s + p.x, 0) / footprint.length,
  y: footprint.reduce((s, p) => s + p.y, 0) / footprint.length,
});

/** A square piece centred on a point, e.g. an access point on the ceiling. */
function square(at: Point, size: number): Point[] {
  const h = size / 2;
  return [
    { x: at.x - h, y: at.y - h },
    { x: at.x + h, y: at.y - h },
    { x: at.x + h, y: at.y + h },
    { x: at.x - h, y: at.y + h },
  ];
}

/** A point well inside the room: the middle of its outline, or of its rectangle. */
function middleOf(room: Room): Point {
  const outline = roomOutline(room);
  const c = centre(outline);
  if (inside(c, outline)) return c;
  return { x: room.area.x + room.area.width / 2, y: room.area.y + room.area.depth / 2 };
}

function useOf(room: Room): "laundry" | "hallway" | "bathroom" | "kitchen" | "other" {
  const text = `${room.use ?? ""} ${nameOf(room)}`;
  if (/laundry|utility|hauswirtschaft|\bhwr\b|technik|plant room/i.test(text)) return "laundry";
  if (/hallway|flur|diele|vorkeller|hall\b|entrance|corridor|landing/i.test(text)) return "hallway";
  if (/bathroom|toilet|\bbad\b|duschbad|shower|\bwc\b/i.test(text)) return "bathroom";
  if (/kitchen|küche/i.test(text)) return "kitchen";
  return "other";
}

/** The room the fuse box and router go in: the utility room, else the largest hall. */
function serviceRoom(house: House, floorId: string): Room | undefined {
  const rooms = house.apartment.rooms.filter((r) => r.floorId === floorId);
  const by = (use: string) =>
    rooms.filter((r) => useOf(r) === use).sort((a, b) => areaOf(b) - areaOf(a))[0];
  return by("laundry") ?? by("hallway") ?? [...rooms].sort((a, b) => areaOf(b) - areaOf(a))[0];
}

function uniqueId(used: Set<string>, id: string): string {
  let candidate = id;
  for (let n = 2; used.has(candidate); n++) candidate = `${id}-${String(n)}`;
  used.add(candidate);
  return candidate;
}

function usedIds(house: House): Set<string> {
  const e = electricalOf(house);
  return new Set([
    ...(house.apartment.furniture ?? []).map((f) => f.id),
    ...house.apartment.rooms.map((r) => r.id),
    ...e.boards.map((b) => b.id),
    ...e.modules.map((m) => m.id),
    ...e.circuits.map((c) => c.id),
    ...storedNetworkOf(house).devices.map((d) => d.id),
    ...storedNetworkOf(house).links.map((l) => l.id),
    ...(["water", "gas"] as const).flatMap((t) => {
      const p = pipesOf(house, t);
      return [...p.fittings.map((f) => f.id), ...p.pipes.map((x) => x.id)];
    }),
    ...(() => {
      const h = heatingOf(house);
      return [
        ...h.heatSources.map((x) => x.id),
        ...h.circuits.map((x) => x.id),
        ...h.manifolds.map((x) => x.id),
        ...h.surfaces.map((x) => x.id),
      ];
    })(),
    ...(house.risers ?? []).map((r) => r.id),
  ]);
}

interface PlannedCircuit {
  readonly name: LocalizedName;
  readonly feeds: readonly string[];
  readonly use: CircuitUse;
  readonly load: number;
  readonly rated: number;
  readonly crossSection: number;
  readonly poles: 1 | 3;
  /** Feeds a room people sleep in: an arc fault detection device instead of a plain breaker. */
  readonly afdd?: boolean;
  /** Runs outside, in the ground: an earth cable, behind the RCD of the outside circuits. */
  readonly outdoor?: boolean;
  /** Needs a residual current device of its own, as a wallbox does (DIN VDE 0100-722). */
  readonly ownRcd?: boolean;
  /** A wallbox that detects DC fault currents itself, so an RCD type A is enough in front. */
  readonly dcDetection6mA?: boolean;
  /** One of several wallboxes that share the power through a load management. */
  readonly loadManaged?: boolean;
}

/** The circuits the home needs, in the order they go on the board. */
function plannedCircuits(house: House): PlannedCircuit[] {
  const furniture = house.apartment.furniture ?? [];
  const floors = buildingFloors(house).sort((a, b) => a.level - b.level);
  const floorName = (id: string): LocalizedName =>
    floors.find((f) => f.id === id)?.name ?? { en: "", de: "" };
  const several =
    floors.filter((f) => house.apartment.rooms.some((r) => r.floorId === f.id)).length > 1;
  const circuits: PlannedCircuit[] = [];
  // Two children's rooms are "Kinderzimmer 1" and "Kinderzimmer 2" on the board.
  const label = (room: Room, lang: string): string => {
    const name = nameIn(room.name, lang);
    const same = house.apartment.rooms.filter((r) => nameIn(r.name, lang) === name);
    return same.length > 1 ? `${name} ${String(same.indexOf(room) + 1)}` : name;
  };
  const sockets = (room: Room) =>
    furniture.filter((f) => f.roomId === room.id && f.element === SOCKET);

  for (const floor of floors) {
    const rooms = house.apartment.rooms.filter((r) => r.floorId === floor.id);
    if (rooms.length === 0) continue;
    const small: string[] = [];
    for (const room of rooms) {
      const own = sockets(room);
      if (own.length === 0) continue;
      // A bathroom and a kitchen always have their own circuit; other rooms from two sockets on.
      if (own.length >= 2 || useOf(room) === "bathroom" || useOf(room) === "kitchen") {
        circuits.push({
          name: {
            en: `${label(room, "en")} sockets`,
            de: `${label(room, "de")} Steckdosen`,
          },
          feeds: own.map((f) => f.id),
          use: "sockets",
          load: useOf(room) === "kitchen" ? 2500 : 2000,
          rated: 16,
          crossSection: 2.5,
          poles: 1,
        });
      } else small.push(...own.map((f) => f.id));
    }
    const suffix = (n: LocalizedName): LocalizedName =>
      several
        ? {
            en: `${nameIn(n, "en")} ${nameIn(floorName(floor.id), "en")}`.trim(),
            de: `${nameIn(n, "de")} ${nameIn(floorName(floor.id), "de")}`.trim(),
          }
        : n;
    if (small.length > 0)
      circuits.push({
        name: suffix({ en: "Small rooms sockets", de: "Nebenräume Steckdosen" }),
        feeds: small,
        use: "sockets",
        load: 1500,
        rated: 16,
        crossSection: 2.5,
        poles: 1,
      });
    const lights = furniture.filter(
      (f) =>
        rooms.some((r) => r.id === f.roomId) &&
        f.element &&
        (LIGHTS.has(f.element) || f.element === SWITCH),
    );
    if (lights.length > 0)
      circuits.push({
        name: suffix({ en: "Lights", de: "Licht" }),
        feeds: lights.map((f) => f.id),
        use: "lights",
        load: 600,
        rated: 10,
        crossSection: 1.5,
        poles: 1,
      });
  }
  circuits.push(...outdoorCircuits(house));
  for (const piece of furniture) {
    if (!piece.element) continue;
    if (piece.element === COOKER)
      circuits.push({
        name: { en: "Cooker", de: "Herd" },
        feeds: [piece.id],
        use: "cooker",
        load: 7500,
        rated: 16,
        crossSection: 2.5,
        poles: 3,
      });
    const own = OWN_CIRCUIT[piece.element];
    if (own) circuits.push({ ...own, feeds: [piece.id], rated: 16, crossSection: 2.5, poles: 1 });
  }
  // DIN VDE 0100-420 recommends arc fault detection where people sleep.
  const sleepRooms = new Set(
    house.apartment.rooms
      .filter((r) => r.use === "bedroom" || r.use === "children")
      .map((r) => r.id),
  );
  const roomOf = new Map(furniture.map((f) => [f.id, f.roomId]));
  return circuits.map((c) =>
    c.poles === 1 && c.feeds.some((id) => sleepRooms.has(roomOf.get(id) ?? ""))
      ? { ...c, afdd: true }
      : c,
  );
}

/**
 * The circuits of the plot around the house: its lights with their switches,
 * its sockets, the pool pump on three phases, and every wallbox on a circuit
 * and a residual current device of its own. All run as earth cable (NYY-J)
 * in the ground and sit behind residual current devices of their own, apart
 * from the house, so a fault in the garden never darkens the house.
 */
function outdoorCircuits(house: House): PlannedCircuit[] {
  const plot = new Set(house.building.floors.filter((f) => isPlotFloor(f)).map((f) => f.id));
  if (plot.size === 0) return [];
  const outside = new Set(
    house.apartment.rooms.filter((r) => plot.has(r.floorId)).map((r) => r.id),
  );
  const pieces = (house.apartment.furniture ?? []).filter(
    (f) => outside.has(f.roomId) && f.element,
  );
  const of = (kinds: ReadonlySet<string>) =>
    pieces.filter((f) => kinds.has(f.element ?? "")).map((f) => f.id);
  const circuits: PlannedCircuit[] = [];
  const lights = of(OUTDOOR_LIGHTS);
  if (lights.length > 0)
    circuits.push({
      name: { en: "Outdoor lights", de: "Außenbeleuchtung" },
      feeds: lights,
      use: "lights",
      load: 300,
      rated: 10,
      crossSection: 1.5,
      poles: 1,
      outdoor: true,
    });
  const sockets = of(OUTDOOR_SOCKETS);
  if (sockets.length > 0)
    circuits.push({
      name: { en: "Garden sockets", de: "Gartensteckdosen" },
      feeds: sockets,
      use: "sockets",
      load: 2000,
      rated: 16,
      crossSection: 2.5,
      poles: 1,
      outdoor: true,
    });
  for (const pump of of(POOL_PUMPS))
    circuits.push({
      name: { en: "Pool counter-current unit", de: "Pool Gegenstromanlage" },
      feeds: [pump],
      use: "other",
      load: 3000,
      rated: 16,
      crossSection: 2.5,
      poles: 3,
      outdoor: true,
    });
  const boxes = of(WALLBOXES);
  boxes.forEach((box, i) => {
    const n = boxes.length > 1 ? ` ${String(i + 1)}` : "";
    circuits.push({
      name: { en: `Wallbox${n}`, de: `Wallbox${n}` },
      feeds: [box],
      use: "wallbox",
      // 11 kW on three phases (16 A), on a 20 A breaker; 6 mm² for the long way to the carport.
      load: 11000,
      rated: 20,
      crossSection: 6,
      poles: 3,
      outdoor: true,
      ownRcd: true,
      dcDetection6mA: true,
      // Several wallboxes share the house connection through a load management.
      ...(boxes.length > 1 ? { loadManaged: true } : {}),
    });
  });
  return circuits;
}

/** The fuse box and its circuits, for a house without a board. */
function withBoard(house: House, used: Set<string>): House {
  const planned = plannedCircuits(house);
  const floorId = entranceFloor(house);
  if (planned.length === 0 || !floorId) return house;
  const room = serviceRoom(house, floorId);
  if (!room) return house;
  const openings = (house.apartment.openings ?? []).filter((o) => o.floorId === floorId);
  const footprint = onWall(room, openings, 0.55, 0.12);
  const furniture: Furniture[] = [...(house.apartment.furniture ?? [])];
  let attachedTo: string | undefined;
  if (footprint) {
    attachedTo = uniqueId(used, "fuse-box");
    furniture.push({
      id: attachedTo,
      roomId: room.id,
      category: "storage",
      footprint,
      height: 1.1,
      element: FUSE_BOX_ELEMENT,
    });
  }

  // Groups behind residual current devices, at least two for the house.
  const inside = planned.filter((c) => !c.outdoor);
  const groups = Math.max(2, Math.ceil(inside.length / PER_RCD));
  const perGroup: PlannedCircuit[][] = Array.from({ length: groups }, () => []);
  // In order, so the circuits of a floor stay together.
  const size = Math.ceil(inside.length / groups);
  inside.forEach((c, i) => perGroup[Math.floor(i / size)]?.push(c));
  // The plot behind an RCD of its own, a wallbox each behind one of its own.
  const outside = planned.filter((c) => c.outdoor && !c.ownRcd);
  const own = planned.filter((c) => c.ownRcd);
  const names: (LocalizedName | undefined)[] = perGroup.map(() => undefined);
  for (let i = 0; i < outside.length; i += PER_RCD) {
    perGroup.push(outside.slice(i, i + PER_RCD));
    names.push({ en: "outside", de: "Außen" });
  }
  for (const c of own) {
    perGroup.push([c]);
    names.push(c.name);
  }

  // A wallbox wants a stronger house connection: 63 A instead of 35 A.
  const strong = planned.some((c) => c.use === "wallbox");
  const boardId = uniqueId(used, "board");
  const modules: BoardModule[] = [];
  const circuits: Circuit[] = [];
  modules.push({
    id: uniqueId(used, "main-switch"),
    boardId,
    row: 0,
    slot: 0,
    width: 4,
    kind: "main_switch",
    ratedCurrent: 63,
    poles: 4,
  });
  modules.push({ id: uniqueId(used, "surge"), boardId, row: 0, slot: 4, width: 4, kind: "surge" });
  const phases: Phase[] = ["L1", "L2", "L3"];
  let next = 0;
  let row = 1;
  perGroup.forEach((group, g) => {
    if (group.length === 0) return;
    const rcd: BoardModule = {
      id: uniqueId(used, `rcd-${String(g + 1)}`),
      boardId,
      row,
      slot: 0,
      width: 4,
      kind: "rcd",
      name: names[g]
        ? { en: `RCD ${nameIn(names[g], "en")}`, de: `FI ${nameIn(names[g], "de")}` }
        : { en: `RCD ${String(g + 1)}`, de: `FI ${String(g + 1)}` },
      // Not more than the main fuse can back up: 63 A behind a 63 A connection.
      ratedCurrent: strong ? 63 : 40,
      poles: 4,
      residualCurrent: 30,
      rcdType: "A",
    };
    modules.push(rcd);
    let slot = 4;
    for (const c of group) {
      const width = c.afdd ? 2 : c.poles;
      if (slot + width > ROW) {
        row++;
        slot = 0;
      }
      const breaker: BoardModule = {
        id: uniqueId(used, "breaker"),
        boardId,
        row,
        slot,
        width,
        kind: c.afdd ? "afdd" : "mcb",
        name: c.name,
        ratedCurrent: c.rated,
        characteristic: "B",
        poles: c.poles,
        fedBy: rcd.id,
        phase: c.poles === 1 ? (phases[next++ % 3] ?? "L1") : "L123",
      };
      modules.push(breaker);
      slot += width;
      circuits.push({
        id: uniqueId(used, "circuit"),
        name: c.name,
        protectedBy: breaker.id,
        cable: {
          cores: c.poles === 3 ? 5 : 3,
          crossSection: c.crossSection,
          type: c.outdoor ? "NYY-J" : "NYM-J",
        },
        load: c.load,
        use: c.use,
        feeds: c.feeds,
        ...(c.outdoor ? { outdoor: true } : {}),
        ...(c.dcDetection6mA ? { dcDetection6mA: true } : {}),
        ...(c.loadManaged ? { loadManaged: true } : {}),
      });
    }
    row++;
  });
  const board: DistributionBoard = {
    id: boardId,
    name: { en: "Fuse box", de: "Sicherungskasten" },
    roomId: room.id,
    ...(attachedTo ? { attachedTo } : {}),
    rows: Array.from({ length: row }, () => ({ modules: ROW })),
    labels: { scheme: "rcd", prefix: "F" },
    supply: { mainFuse: strong ? 63 : 35, phases: 3 },
  };
  const e = electricalOf(house);
  return {
    ...house,
    apartment: { ...house.apartment, furniture },
    electrical: {
      ...e,
      boards: [...e.boards, board],
      modules: [...e.modules, ...modules],
      circuits: [...e.circuits, ...circuits],
    },
  };
}

/** The router beside the fuse box, and in a house an access point on every floor. */
function withNetworkDevices(house: House, used: Set<string>): House {
  const floorId = entranceFloor(house);
  if (!floorId) return house;
  const room = serviceRoom(house, floorId);
  if (!room) return house;
  const furniture: Furniture[] = [...(house.apartment.furniture ?? [])];
  const openings = (house.apartment.openings ?? []).filter((o) => o.floorId === floorId);
  const box = furniture.find((f) => f.element === FUSE_BOX_ELEMENT && f.roomId === room.id);
  const footprint = onWall(room, openings, 0.25, 0.08, box && centre(box.footprint));
  const routerId = footprint ? uniqueId(used, "router") : undefined;
  const points: string[] = [];
  if (footprint && routerId)
    furniture.push({
      id: routerId,
      roomId: room.id,
      category: "storage",
      name: "Router",
      footprint,
      height: 0.2,
      element: ROUTER_ELEMENT,
    });
  if (isWholeHouse(house)) {
    for (const floor of buildingFloors(house)) {
      const rooms = house.apartment.rooms.filter((r) => r.floorId === floor.id);
      if (rooms.length === 0) continue;
      const halls = rooms
        .filter((r) => useOf(r) === "hallway")
        .sort((a, b) => areaOf(b) - areaOf(a));
      const where = halls[0] ?? [...rooms].sort((a, b) => areaOf(b) - areaOf(a))[0];
      if (!where) continue;
      const pointId = uniqueId(used, "access-point");
      points.push(pointId);
      furniture.push({
        id: pointId,
        roomId: where.id,
        category: "storage",
        footprint: square(middleOf(where), 0.2),
        height: 0.05,
        element: ACCESS_POINT_ELEMENT,
      });
    }
  }
  // Every access point on a cable from the router, as a house is wired: a LAN socket per floor.
  const kept = storedNetworkOf(house);
  const placed: House = { ...house, apartment: { ...house.apartment, furniture } };
  if (!routerId || points.length === 0) return placed;
  // A link needs devices the house keeps: the router and access points as placed, kept.
  const devices = placedNetworkDevices(placed, kept);
  const links: NetworkLink[] = points.map((pointId) => ({
    id: uniqueId(used, "link"),
    from: { deviceId: placedDeviceId(routerId) },
    to: { deviceId: placedDeviceId(pointId) },
    medium: "cable",
    poe: true,
  }));
  return {
    ...placed,
    network: { devices: [...kept.devices, ...devices], links: [...kept.links, ...links] },
  };
}

/**
 * The house with a fuse box, its circuits and a home network where it has
 * none; the house itself when there is nothing to add.
 */
export function equipHouse(house: House): House {
  const used = usedIds(house);
  let next = house;
  if (heatingOf(next).heatSources.length === 0) next = withHeatingPlant(next, used);
  if (electricalOf(next).boards.length === 0) next = withBoard(next, used);
  if (!hasNetwork(next)) next = withNetworkDevices(next, used);
  if (pipesOf(next, "water").fittings.length === 0) next = withWater(next, used);
  if (!(next.risers ?? []).some((r) => r.kind === "water" && r.medium === "waste"))
    next = withWasteRisers(next, used);
  // Where its cables and pipes run, along the walls and up the risers (#786).
  return withLines(next);
}

// --- Water, gas, heating and waste (#2 of the template equipment) ---

/** Pieces that draw water, by furniture category; the first ones get hot water too. */
const HOT_AND_COLD: ReadonlySet<string> = new Set(["sink", "shower", "bathtub"]);
const COLD_ONLY: ReadonlySet<string> = new Set(["toilet", "dishwasher", "washerDryer"]);
/** Rooms heated by the floor; storage and outdoor spaces stay unheated. */
const HEATED: ReadonlySet<string> = new Set([
  "living",
  "dining",
  "kitchen",
  "bedroom",
  "children",
  "office",
  "bathroom",
  "toilet",
  "hallway",
  "laundry",
]);
/** Underfloor loop: pipe per square metre at 15 cm spacing, and floor per loop at most. */
const PIPE_PER_SQM = 6.7;
const SQM_PER_LOOP = 12;
/** Heat load used to size the boiler, W/m² of heated floor (a house from 2002 to 2015). */
const LOAD_PER_SQM = 60;
/** Sizes in kW gas condensing boilers and district heating stations commonly come in. */
const PLANT_SIZES = [5, 8, 11, 15, 20, 24, 30, 35, 45, 60];
/** Heating plus warming drinking water: a quarter more than the rooms alone need. */
const HOT_WATER_RESERVE = 1.25;
/** Where a waste stack takes the pipes of a floor: just under the finished floor, in metres. */
const STACK_OUTLET = -0.1;
/** A device's drain reaches a stack this far along the walls at most, in metres (DIN EN 12056-2). */
const STACK_REACH = 3.8;

const lowestFloor = (house: House): string | undefined =>
  buildingFloors(house)
    .filter((f) => house.apartment.rooms.some((r) => r.floorId === f.id))
    .sort((a, b) => a.level - b.level)[0]?.id;

/** The room the house connections come in: a utility or technical room on the lowest floor, else the fuse box room. */
function supplyRoom(house: House): Room | undefined {
  const low = lowestFloor(house);
  const rooms = house.apartment.rooms.filter((r) => r.floorId === low);
  const plant = rooms
    .filter((r) => useOf(r) === "laundry")
    .sort((a, b) => areaOf(b) - areaOf(a))[0];
  if (plant) return plant;
  const floorId = entranceFloor(house);
  // Without a cellar or utility room the boiler hangs in the garage, not in a narrow hall.
  const garage = house.apartment.rooms.find(
    (r) =>
      r.floorId === floorId && /garage/i.test(`${nameIn(r.name, "de")} ${nameIn(r.name, "en")}`),
  );
  if (garage && isWholeHouse(house)) return garage;
  return floorId ? serviceRoom(house, floorId) : undefined;
}

/** Rooms of use "other" that are outside and stay unheated: a balcony, a terrace, a loggia. */
const OUTSIDE = /balkon|balcony|terrass|loggia|veranda|carport|garage/i;

function heatedRooms(house: House): Room[] {
  return house.apartment.rooms.filter(
    (r) =>
      r.use !== undefined &&
      (HEATED.has(r.use) ||
        // A hobby or technical room is lived and worked in: heated too.
        (r.use === "other" && !OUTSIDE.test(nameIn(r.name, "de") + " " + nameIn(r.name, "en")))),
  );
}

/**
 * Heating: in a house a gas condensing boiler in the utility or technical room
 * with its gas connection, in a flat the district heating station; an
 * underfloor heating circuit, one manifold per floor in the hall, and one loop
 * per 12 m² of every heated room.
 */
function withHeatingPlant(house: House, used: Set<string>): House {
  const rooms = heatedRooms(house);
  const plant = supplyRoom(house);
  if (rooms.length === 0 || !plant) return house;
  const whole = isWholeHouse(house);
  const area = rooms.reduce((sum, r) => sum + areaOf(r), 0);
  // The next size boilers and stations come in, with a reserve for hot water.
  const need = (area * LOAD_PER_SQM * HOT_WATER_RESERVE) / 1000;
  const power = PLANT_SIZES.find((kw) => kw >= need) ?? Math.ceil(need);
  const furniture: Furniture[] = [...(house.apartment.furniture ?? [])];
  const openingsOn = (floorId: string) =>
    (house.apartment.openings ?? []).filter((o) => o.floorId === floorId);

  const sourceId = uniqueId(used, whole ? "gas-boiler" : "district-heating");
  let attachedTo: string | undefined;
  if (whole) {
    const taken = furniture.filter((f) => f.roomId === plant.id);
    const spot = onWall(
      plant,
      openingsOn(plant.floorId),
      0.45,
      0.35,
      taken[0] && centre(taken[0].footprint),
    );
    if (spot) {
      attachedTo = uniqueId(used, "boiler");
      furniture.push({
        id: attachedTo,
        roomId: plant.id,
        category: "storage",
        name: "Gas-Brennwerttherme",
        footprint: spot,
        height: 0.75,
        element: "building_services:gas_boiler",
      });
    }
  }
  const source: HeatSource = whole
    ? {
        id: sourceId,
        name: { en: "Gas condensing boiler", de: "Gas-Brennwerttherme" },
        kind: "gas_boiler",
        roomId: plant.id,
        ...(attachedTo ? { attachedTo } : {}),
        combustionAir: "outside",
        power,
      }
    : {
        id: sourceId,
        name: { en: "District heating station", de: "Fernwärme-Wohnungsstation" },
        kind: "district_heating",
        roomId: plant.id,
        power,
      };
  const circuitId = uniqueId(used, "heating-underfloor");
  const surfaces: HeatingSurface[] = [];
  const manifolds: Manifold[] = [];
  const floors = [...house.building.floors].sort((a, b) => a.level - b.level);
  for (const floor of floors) {
    const here = rooms.filter((r) => r.floorId === floor.id);
    if (here.length === 0) continue;
    const hall =
      here.filter((r) => useOf(r) === "hallway").sort((a, b) => areaOf(b) - areaOf(a))[0] ??
      [...here].sort((a, b) => areaOf(b) - areaOf(a))[0];
    if (!hall) continue;
    const at = middleOf(hall);
    const outlets: { number: number; feeds: string; length: number }[] = [];
    for (const room of here) {
      const surfaceId = uniqueId(used, `surface-${room.id}`);
      surfaces.push({ id: surfaceId, roomId: room.id, kind: "floor", spacing: 15 });
      const a = areaOf(room);
      const loops = Math.max(1, Math.ceil(a / SQM_PER_LOOP));
      const c = middleOf(room);
      const lead = 2 * (Math.abs(c.x - at.x) + Math.abs(c.y - at.y));
      for (let i = 0; i < loops; i++)
        outlets.push({
          number: outlets.length + 1,
          feeds: surfaceId,
          length: Math.round((a / loops) * PIPE_PER_SQM + lead),
        });
    }
    const spot = onWall(hall, openingsOn(floor.id), 0.6, 0.12);
    const placedId = spot ? uniqueId(used, "manifold-box") : undefined;
    if (spot && placedId)
      furniture.push({
        id: placedId,
        roomId: hall.id,
        category: "storage",
        footprint: spot,
        height: 0.75,
        element: "building_services:underfloor_manifold",
      });
    manifolds.push({
      id: uniqueId(used, `manifold-${floor.id}`),
      name: {
        en: `Manifold ${nameIn(floor.name, "en")}`.trim(),
        de: `Heizkreisverteiler ${nameIn(floor.name, "de")}`.trim(),
      },
      circuitId,
      roomId: hall.id,
      ...(placedId ? { attachedTo: placedId } : {}),
      outlets,
    });
  }
  const h = heatingOf(house);
  let next: House = {
    ...house,
    apartment: { ...house.apartment, furniture },
    heating: {
      ...h,
      heatSources: [...h.heatSources, source],
      circuits: [
        ...h.circuits,
        {
          id: circuitId,
          name: { en: "Underfloor heating", de: "Fußbodenheizung" },
          heatSourceId: sourceId,
          type: "mixed",
          flowTemperature: 35,
          returnTemperature: 28,
        },
      ],
      manifolds: [...h.manifolds, ...manifolds],
      surfaces: [...h.surfaces, ...surfaces],
    },
  };
  if (whole) next = withGas(next, used, plant, attachedTo ?? sourceId);
  return next;
}

/** Gas: house entry with its main cock, meter and the pipe to the boiler. */
function withGas(house: House, used: Set<string>, room: Room, boiler: string): House {
  const g = pipesOf(house, "gas");
  if (g.fittings.length > 0) return house;
  const fitting = (id: string, role: Fitting["role"], en: string, de: string): Fitting => ({
    id: uniqueId(used, id),
    role,
    name: { en, de },
    roomId: room.id,
  });
  const entry = fitting("gas-entry", "entry", "Gas house connection", "Gas-Hausanschluss");
  const main = fitting("gas-main", "shutoff", "Main gas cock", "Hauptabsperreinrichtung Gas");
  const meter = fitting("gas-meter", "meter", "Gas meter", "Gaszähler");
  const cock = fitting("gas-cock-boiler", "shutoff", "Gas cock boiler", "Gashahn Therme");
  const pipe = (from: string, to: string): Pipe => ({
    id: uniqueId(used, "gas-pipe"),
    from,
    to,
    material: "steel",
  });
  const system: PipeSystem = {
    fittings: [...g.fittings, entry, main, meter, cock],
    pipes: [
      ...g.pipes,
      pipe(entry.id, main.id),
      pipe(main.id, meter.id),
      pipe(meter.id, cock.id),
      pipe(cock.id, boiler),
    ],
  };
  return { ...house, gas: system };
}

/**
 * Drinking water: house connection, meter, main stopcock, filter and pressure
 * reducer in the supply room, a shut-off valve for every floor with taps, the
 * hot water from the tank placed in the plan (else a water heater), and a
 * cold and where needed a hot pipe to every piece that draws water.
 */
function withWater(house: House, used: Set<string>): House {
  const furniture = house.apartment.furniture ?? [];
  const takers = furniture.filter(
    (f) =>
      HOT_AND_COLD.has(f.category) || COLD_ONLY.has(f.category) || OUTDOOR_TAPS.has(f.category),
  );
  const room = supplyRoom(house);
  if (takers.length === 0 || !room) return house;
  const fitting = (
    id: string,
    role: Fitting["role"],
    name: LocalizedName,
    roomId = room.id,
    attachedTo?: string,
  ): Fitting => ({
    id: uniqueId(used, id),
    role,
    name,
    roomId,
    ...(attachedTo ? { attachedTo } : {}),
  });
  const entry = fitting("water-entry", "entry", { en: "House connection", de: "Hausanschluss" });
  const meter = fitting("water-meter", "meter", { en: "Water meter", de: "Wasserzähler" });
  const main = fitting("water-main", "shutoff", { en: "Main stopcock", de: "Hauptabsperrventil" });
  const filter = fitting("water-filter", "filter", { en: "Filter", de: "Filter" });
  const reducer = fitting("water-reducer", "pressure_reducer", {
    en: "Pressure reducer",
    de: "Druckminderer",
  });
  const tank = furniture.find((f) => f.element === "building_services:hot_water_tank");
  const heater = fitting(
    "water-heater",
    "water_heater",
    tank
      ? { en: "Hot water tank", de: "Warmwasserspeicher" }
      : { en: "Water heater", de: "Warmwasserbereiter" },
    tank?.roomId ?? room.id,
    tank?.id,
  );
  const fittings: Fitting[] = [entry, meter, main, filter, reducer, heater];
  const pipes: Pipe[] = [];
  const pipe = (from: string, to: string, medium: NonNullable<Pipe["medium"]>) =>
    pipes.push({ id: uniqueId(used, "water-pipe"), from, to, medium, material: "multilayer" });
  pipe(entry.id, meter.id, "cold");
  pipe(meter.id, main.id, "cold");
  pipe(main.id, filter.id, "cold");
  pipe(filter.id, reducer.id, "cold");
  pipe(reducer.id, heater.id, "cold");
  const roomFloor = new Map(house.apartment.rooms.map((r) => [r.id, r.floorId]));
  const floors = [...house.building.floors].sort((a, b) => a.level - b.level);
  for (const floor of floors) {
    const here = takers.filter((f) => roomFloor.get(f.roomId) === floor.id);
    if (here.length === 0) continue;
    if (isPlotFloor(floor)) {
      // The garden on a valve of its own, to drain it before the frost, and on a
      // meter of its own ("Abzugszähler"): water that runs off into the garden
      // owes no waste water fee. The meter placed in the plan, if there is one.
      const placed = furniture.find(
        (f) => f.element === WATER_METER && /garten|garden/i.test(f.name ?? ""),
      );
      const valve = fitting("water-valve-garden", "shutoff", {
        en: "Valve garden, with drain",
        de: "Ventil Garten mit Entleerung",
      });
      const gardenMeter = fitting(
        "water-meter-garden",
        "meter",
        { en: "Garden water meter", de: "Gartenwasserzähler" },
        placed?.roomId ?? room.id,
        placed?.id,
      );
      fittings.push(valve, gardenMeter);
      pipe(reducer.id, valve.id, "cold");
      pipe(valve.id, gardenMeter.id, "cold");
      for (const piece of here) pipe(gardenMeter.id, piece.id, "cold");
      continue;
    }
    const valve = fitting(`water-valve-${floor.id}`, "shutoff", {
      en: `Valve ${nameIn(floor.name, "en")}`.trim(),
      de: `Ventil ${nameIn(floor.name, "de")}`.trim(),
    });
    fittings.push(valve);
    pipe(reducer.id, valve.id, "cold");
    for (const piece of here) {
      pipe(valve.id, piece.id, "cold");
      if (HOT_AND_COLD.has(piece.category)) pipe(heater.id, piece.id, "hot");
    }
  }
  return { ...house, water: { fittings, pipes } };
}

/**
 * Waste water stacks: each device with a drain reaches a stack within the
 * longest unventilated pipe along the walls. A stack stands at the wall
 * nearest to the devices it serves and runs from the lowest floor up to the
 * highest floor it serves; the floor pipes join it just under the floor.
 */
function withWasteRisers(house: House, used: Set<string>): House {
  const drains = (house.apartment.furniture ?? []).filter((f) =>
    (DRAIN_FIXTURE_CATEGORIES as readonly string[]).includes(f.category),
  );
  const low = lowestFloor(house);
  if (drains.length === 0 || !low) return house;
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  const level = new Map(house.building.floors.map((f) => [f.id, f.level]));
  const byLevel = [...drains].sort(
    (a, b) =>
      (level.get(rooms.get(b.roomId)?.floorId ?? "") ?? 0) -
      (level.get(rooms.get(a.roomId)?.floorId ?? "") ?? 0),
  );
  const stacks: { position: Point; top: string }[] = [];
  const reach = (p: Point, q: Point) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y);
  for (const piece of byLevel) {
    const room = rooms.get(piece.roomId);
    if (!room) continue;
    const at = centre(piece.footprint);
    if (stacks.some((s) => reach(s.position, at) <= STACK_REACH)) continue;
    // At the wall of the room nearest to the device, a little inside.
    const outline = roomOutline(room);
    let best: Point = at;
    let bestDistance = Infinity;
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i] ?? ORIGIN;
      const b = outline[(i + 1) % outline.length] ?? ORIGIN;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      const t =
        len2 === 0
          ? 0
          : Math.max(0.05, Math.min(0.95, ((at.x - a.x) * dx + (at.y - a.y) * dy) / len2));
      const foot = { x: a.x + t * dx, y: a.y + t * dy };
      const d = Math.hypot(foot.x - at.x, foot.y - at.y);
      if (d < bestDistance) {
        bestDistance = d;
        const len = Math.sqrt(len2) || 1;
        let n = { x: -dy / len, y: dx / len };
        if (!inside({ x: foot.x + n.x * 0.05, y: foot.y + n.y * 0.05 }, outline))
          n = { x: -n.x, y: -n.y };
        best = {
          x: Math.round((foot.x + n.x * 0.08) * 1000) / 1000,
          y: Math.round((foot.y + n.y * 0.08) * 1000) / 1000,
        };
      }
    }
    stacks.push({ position: best, top: room.floorId });
  }
  const floorIds = buildingFloors(house)
    .sort((a, b) => a.level - b.level)
    .map((f) => f.id);
  const risers: Riser[] = stacks.map((s) => {
    const span = floorIds.slice(floorIds.indexOf(low), floorIds.indexOf(s.top) + 1);
    return {
      id: uniqueId(used, "waste-stack"),
      kind: "water",
      medium: "waste",
      position: s.position,
      fromFloorId: low,
      toFloorId: s.top,
      diameter: 0.11,
      outlets: Object.fromEntries(span.map((f) => [f, STACK_OUTLET])),
    };
  });
  return { ...house, risers: [...(house.risers ?? []), ...risers] };
}
