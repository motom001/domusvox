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
import {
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
  const used = house.building.floors.filter((f) =>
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
}

/** The circuits the home needs, in the order they go on the board. */
function plannedCircuits(house: House): PlannedCircuit[] {
  const furniture = house.apartment.furniture ?? [];
  const floors = [...house.building.floors].sort((a, b) => a.level - b.level);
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

  // Groups behind residual current devices, at least two.
  const groups = Math.max(2, Math.ceil(planned.length / PER_RCD));
  const perGroup: PlannedCircuit[][] = Array.from({ length: groups }, () => []);
  // In order, so the circuits of a floor stay together.
  const size = Math.ceil(planned.length / groups);
  planned.forEach((c, i) => perGroup[Math.floor(i / size)]?.push(c));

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
      name: { en: `RCD ${String(g + 1)}`, de: `FI ${String(g + 1)}` },
      ratedCurrent: 40,
      poles: 4,
      residualCurrent: 30,
      rcdType: "A",
    };
    modules.push(rcd);
    let slot = 4;
    for (const c of group) {
      if (slot + c.poles > ROW) {
        row++;
        slot = 0;
      }
      const breaker: BoardModule = {
        id: uniqueId(used, "breaker"),
        boardId,
        row,
        slot,
        width: c.poles,
        kind: "mcb",
        name: c.name,
        ratedCurrent: c.rated,
        characteristic: "B",
        poles: c.poles,
        fedBy: rcd.id,
        phase: c.poles === 1 ? (phases[next++ % 3] ?? "L1") : "L123",
      };
      modules.push(breaker);
      slot += c.poles;
      circuits.push({
        id: uniqueId(used, "circuit"),
        name: c.name,
        protectedBy: breaker.id,
        cable: { cores: c.poles === 3 ? 5 : 3, crossSection: c.crossSection, type: "NYM-J" },
        load: c.load,
        use: c.use,
        feeds: c.feeds,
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
    supply: { mainFuse: 35, phases: 3 },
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
    for (const floor of house.building.floors) {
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
  if (electricalOf(house).boards.length === 0) next = withBoard(next, used);
  if (!hasNetwork(next)) next = withNetworkDevices(next, used);
  return next;
}
