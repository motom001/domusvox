/**
 * The house in everyday words for an AI of the person's choice (#497, D68).
 *
 * An AI talks to DomusVox through the MCP server in the hub; the hub turns
 * every tool call into one of the functions here. They read the house and
 * answer in plain numbers and words, and they place an element the way the
 * plan editor would: the AI only says "under the window, 60 cm wide", the
 * core works out where exactly. Nothing here changes a house in place: a
 * placement returns a new house, which the hub keeps as a suggestion on a
 * branch of its own until a person accepts it.
 *
 * What never leaves through these functions: the address and the site, the
 * house memory, the fuse box, the network, camera addresses.
 */
import { compassOf, pointInPolygon } from "./site.ts";
import {
  boundingRect,
  furnitureInRoom,
  localize,
  outdoorAreaOf,
  roomOutline,
  type Furniture,
  type House,
  type Point,
  type Room,
} from "./model.ts";
import { roomSides, type RoomWallSide } from "./room-measures.ts";
import { elementRef, type ElementType } from "./package.ts";
import type { DeviceStates } from "./integration.ts";
import { roomInsideOf, summarize } from "./status.ts";
import { electricalOf, type BoardModule, type Circuit } from "./electrical.ts";

/** An element type with the package it comes from, as the AI finds it in the catalogue. */
export interface AssistantElement extends ElementType {
  readonly packageId: string;
}

/** The reference an AI uses for an element: "package:key", as stored on furniture (D50). */
const refOf = (e: Pick<AssistantElement, "packageId" | "key">): string =>
  elementRef(e.packageId, e.key);

const round = (n: number, digits = 2): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const scale = (a: Point, f: number): Point => ({ x: a.x * f, y: a.y * f });
const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y;

/** Floor area of a polygon in square metres. */
function polygonArea(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (a && b) sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/** The compass direction a vector on the north-up plan points to (y grows to the south). */
const facing = (v: Point) => compassOf((Math.atan2(v.x, -v.y) * 180) / Math.PI);

const fold = (text: string) =>
  text.toLocaleLowerCase("de").normalize("NFKD").replace(/\p{M}/gu, "").replace(/ß/gu, "ss").trim();

/** Everyday words for room uses, so "Bad" or "bathroom" finds the room without its name. */
const USE_WORDS: Readonly<Record<string, readonly string[]>> = {
  living: ["wohnzimmer", "living room", "living", "stube"],
  dining: ["esszimmer", "dining room", "dining"],
  kitchen: ["kuche", "kitchen"],
  bedroom: ["schlafzimmer", "bedroom"],
  children: ["kinderzimmer", "children", "kids room", "nursery"],
  office: ["arbeitszimmer", "buro", "office", "study"],
  bathroom: ["bad", "badezimmer", "bathroom", "bath"],
  toilet: ["wc", "gaste-wc", "toilet", "toilette"],
  hallway: ["flur", "diele", "hallway", "hall", "corridor"],
  laundry: ["waschkuche", "hauswirtschaftsraum", "laundry", "utility room"],
  storage: ["abstellraum", "kammer", "storage", "store room"],
};

/** A room by its id, its name or its use; several when the words fit more than one. */
export function findRooms(house: House, words: string): Room[] {
  const rooms = house.apartment.rooms;
  const byId = rooms.find((r) => r.id === words);
  if (byId) return [byId];
  const wanted = fold(words);
  if (!wanted) return [];
  const names = (r: Room) =>
    typeof r.name === "string" ? [r.name] : Object.values(r.name).filter(Boolean);
  const exact = rooms.filter((r) => names(r).some((n) => fold(n) === wanted));
  if (exact.length > 0) return exact;
  const use = Object.entries(USE_WORDS).find(([, list]) => list.includes(wanted))?.[0];
  const byUse = use ? rooms.filter((r) => r.use === use) : [];
  if (byUse.length > 0) return byUse;
  return rooms.filter((r) => names(r).some((n) => fold(n).includes(wanted)));
}

/** What an AI may know about the whole house: floors, rooms, how much is in them. No address. */
export function houseOverview(house: House, language: string) {
  const rooms = house.apartment.rooms;
  const openings = house.apartment.openings ?? [];
  return {
    name: localize(house.building.name, language),
    floors: [...house.building.floors]
      .sort((a, b) => a.level - b.level)
      .map((floor) => ({
        id: floor.id,
        name: localize(floor.name, language),
        level: floor.level,
        rooms: rooms
          .filter((r) => r.floorId === floor.id)
          .map((room) => ({
            id: room.id,
            name: localize(room.name, language),
            ...(room.use && { use: room.use }),
            areaSquareMetres: round(polygonArea(roomOutline(room)), 1),
            windows: openings.filter((o) => o.kind === "window" && o.roomIds.includes(room.id))
              .length,
            furniture: furnitureInRoom(house, room.id).length,
            devices: house.household.devices.filter((d) => d.roomId === room.id).length,
          })),
      })),
  };
}

/** The walls of a room seen from inside: which way each faces, how long it is, what is in it. */
function wallsOfRoom(house: House, room: Room) {
  return roomSides(house, room.id).map((side) => {
    const leftIsStart = startIsLeft(side);
    const length = side.to - side.from;
    // Distances are given from the left end, as a person facing the wall sees it.
    const fromLeft = (t: number) => (leftIsStart ? t - side.from : side.to - t);
    return {
      wall: side.index + 1,
      facing: facing(side.out),
      lengthMetres: round(length),
      hasWall: side.walls.length > 0,
      openings: side.openings.map(({ opening, near, far }) => ({
        id: opening.id,
        kind: opening.kind,
        widthMetres: round(far - near),
        fromLeftMetres: round(Math.min(fromLeft(near), fromLeft(far))),
        ...(opening.sillHeight !== undefined && { sillMetres: round(opening.sillHeight) }),
        ...(opening.height !== undefined && { heightMetres: round(opening.height) }),
      })),
    };
  });
}

/** Facing the wall from inside, is the side's start on the left? */
function startIsLeft(side: RoomWallSide): boolean {
  // Facing `out`; on the y-down plan the right hand points to (-out.y, out.x).
  const right = { x: -side.out.y, y: side.out.x };
  return dot(right, side.dir) > 0;
}

/** Name of an element reference, or the furniture's category where the element is not known. */
function itemName(
  item: Furniture,
  elements: readonly AssistantElement[],
  language: string,
): string {
  const element = item.element ? elements.find((e) => refOf(e) === item.element) : undefined;
  if (!element) return item.category;
  return element.names[language] ?? element.names.en;
}

/** One room in detail: size, walls with their doors and windows, furniture and devices. */
export function describeRoom(
  house: House,
  room: Room,
  elements: readonly AssistantElement[],
  language: string,
  options: { readonly devices?: boolean } = {},
) {
  const outline = roomOutline(room);
  const box = boundingRect(outline);
  const floor = house.building.floors.find((f) => f.id === room.floorId);
  return {
    id: room.id,
    name: localize(room.name, language),
    ...(room.use && { use: room.use }),
    floor: floor ? localize(floor.name, language) : room.floorId,
    widthMetres: round(box.width),
    depthMetres: round(box.depth),
    areaSquareMetres: round(polygonArea(outline), 1),
    ...(room.provenance && { measured: room.provenance.origin }),
    walls: wallsOfRoom(house, room),
    furniture: furnitureInRoom(house, room.id).map((item) => {
      const b = boundingRect(item.footprint);
      return {
        id: item.id,
        name: itemName(item, elements, language),
        ...(item.element && { element: item.element }),
        widthMetres: round(Math.max(b.width, b.depth)),
        depthMetres: round(Math.min(b.width, b.depth)),
        heightMetres: round(item.height),
      };
    }),
    ...(options.devices !== false && {
      devices: house.household.devices
        .filter((d) => d.roomId === room.id)
        .map((d) => ({ id: d.id, kind: d.kind, name: localize(d.name, language) })),
    }),
  };
}

/** Elements whose name, words or category fit; the best first, at most `limit`. */
export function searchElements(
  elements: readonly AssistantElement[],
  words: string,
  language: string,
  limit = 8,
) {
  const parts = fold(words).split(/\s+/u).filter(Boolean);
  const scored = elements.flatMap((e) => {
    const text = fold(
      [
        e.key.replace(/_/gu, " "),
        e.category,
        ...Object.values(e.names),
        ...Object.values(e.spoken),
      ].join(" "),
    );
    const hits = parts.filter((p) => text.includes(p)).length;
    return hits > 0 ? [{ e, hits }] : [];
  });
  return scored
    .sort((a, b) => b.hits - a.hits || a.e.key.localeCompare(b.e.key))
    .slice(0, limit)
    .map(({ e }) => ({
      element: refOf(e),
      name: e.names[language] ?? e.names.en,
      description: e.spoken[language] ?? e.spoken.en,
      category: e.category,
      placement: e.placement.rule,
      size: {
        widthMetres: e.size.width,
        depthMetres: e.size.depth,
        heightMetres: e.size.height,
        ...(e.size.elevation !== undefined && { aboveFloorMetres: e.size.elevation }),
      },
      ...(e.resize && {
        resize: Object.fromEntries(
          Object.entries(e.resize).map(([side, range]) => [`${side}Metres`, range]),
        ),
      }),
    }));
}

/** What an AI asks to place. Sizes in metres; anything left out comes from the element. */
export interface PlaceRequest {
  /** "package:key" from the catalogue. */
  readonly element: string;
  readonly room: string;
  readonly width?: number | undefined;
  readonly depth?: number | undefined;
  readonly height?: number | undefined;
  /** The id of a window to stand under; picks the wall too. */
  readonly underWindow?: string | undefined;
  /** The wall by its number from describe_room, or a compass direction ("N", "SW"). */
  readonly wall?: string | number | undefined;
  /** Along the wall, seen from inside: left, middle or right; middle if missing. */
  readonly along?: "left" | "middle" | "right" | undefined;
  /** Instead of `along`: metres from the wall's left end to the element's left edge. */
  readonly fromLeft?: number | undefined;
  /** Replaces this piece of furniture (a suggestion that is changed, or an existing piece moved). */
  readonly replaces?: string | undefined;
  /** Starts the id of a new piece, e.g. the suggestion's name, so two suggestions never share one. */
  readonly idPrefix?: string | undefined;
}

export type PlaceResult =
  | {
      readonly ok: true;
      readonly house: House;
      readonly item: Furniture;
      /** In plain words what was done, for the AI to say back. */
      readonly placed: {
        readonly room: string;
        readonly wall?: number;
        readonly facing?: string;
        readonly fromLeftMetres?: number;
        readonly widthMetres: number;
        readonly depthMetres: number;
        readonly heightMetres: number;
      };
      /** Things a person should look at: an adjusted size, a blocked door, a window sill. */
      readonly notes: readonly string[];
    }
  | {
      readonly ok: false;
      /** What went wrong, in words the AI can turn into a question. */
      readonly problem: string;
      /** Choices to ask about: rooms, walls, windows. */
      readonly choices?: readonly string[];
    };

/** Distance kept to a corner when placing at the left or right end of a wall. */
const CORNER_GAP = 0.05;
/** Gap to the wall for at-wall elements that do not name one. */
const WALL_GAP = 0.02;

function pickSize(
  element: AssistantElement,
  request: PlaceRequest,
  notes: string[],
): { width: number; depth: number; height: number } {
  const pick = (side: "width" | "depth" | "height") => {
    const asked = request[side];
    const base = element.size[side];
    if (asked === undefined || !Number.isFinite(asked) || asked <= 0) return base;
    const range = element.resize?.[side];
    if (!range) {
      if (Math.abs(asked - base) > 0.005) {
        notes.push(`${side} stays ${String(base)} m: this element has a fixed ${side}`);
      }
      return base;
    }
    const value = Math.min(range[1], Math.max(range[0], asked));
    if (value !== asked) {
      notes.push(
        `${side} set to ${String(value)} m: this element comes between ${String(range[0])} and ${String(range[1])} m`,
      );
    }
    return value;
  };
  return { width: pick("width"), depth: pick("depth"), height: pick("height") };
}

/** A new id for a placed piece, unique in the house. */
function newId(house: House, element: string, prefix = "ai"): string {
  const taken = new Set((house.apartment.furniture ?? []).map((f) => f.id));
  const base = `${prefix}-${element}`.replace(/[^a-z0-9]+/giu, "-").toLowerCase();
  for (let n = 1; ; n++) {
    const id = `${base}-${String(n)}`;
    if (!taken.has(id)) return id;
  }
}

/** True when two axis-free quadrilaterals overlap (separating axis test). */
function overlaps(a: readonly Point[], b: readonly Point[]): boolean {
  const axes = [a, b].flatMap((poly) =>
    poly.map((p, i) => {
      const q = poly[(i + 1) % poly.length] ?? p;
      return { x: -(q.y - p.y), y: q.x - p.x };
    }),
  );
  return axes.every((axis) => {
    const pa = a.map((p) => dot(p, axis));
    const pb = b.map((p) => dot(p, axis));
    return Math.max(...pa) - 1e-6 > Math.min(...pb) && Math.max(...pb) - 1e-6 > Math.min(...pa);
  });
}

/**
 * Places an element in a room as a suggestion: at a wall (under a window, at
 * a wall by number or direction, left, middle or right) or, for free-standing
 * elements without a wall, in the middle of the room. Returns a new house.
 */
export function placeElement(
  house: House,
  request: PlaceRequest,
  elements: readonly AssistantElement[],
  language: string,
): PlaceResult {
  const element = elements.find((e) => refOf(e) === request.element);
  if (!element) {
    return {
      ok: false,
      problem: `No element "${request.element}" in the installed packages; search the catalogue first`,
    };
  }
  if (element.placement.rule === "in-wall") {
    return {
      ok: false,
      problem: "Doors and windows are drawn in the plan editor; an AI cannot place them yet",
    };
  }
  const rooms = findRooms(house, request.room);
  const room = rooms.length === 1 ? rooms[0] : undefined;
  if (!room) {
    return rooms.length === 0
      ? {
          ok: false,
          problem: `No room fits "${request.room}"`,
          choices: house.apartment.rooms.map((r) => `${r.id}: ${localize(r.name, language)}`),
        }
      : {
          ok: false,
          problem: `Several rooms fit "${request.room}"; ask which one`,
          choices: rooms.map((r) => `${r.id}: ${localize(r.name, language)}`),
        };
  }
  const notes: string[] = [];
  const size = pickSize(element, request, notes);
  const sides = roomSides(house, room.id);

  let side: RoomWallSide | undefined;
  let centre: number | undefined;
  if (request.underWindow) {
    for (const s of sides) {
      const hit = s.openings.find((o) => o.opening.id === request.underWindow);
      if (hit) {
        side = s;
        centre = (hit.near + hit.far) / 2;
        const sill = hit.opening.sillHeight;
        if (sill !== undefined && size.height + (element.size.elevation ?? 0) > sill + 0.005) {
          notes.push(
            `it is ${String(round(size.height))} m high, the window sill only ${String(round(sill))} m`,
          );
        }
      }
    }
    if (!side) {
      return {
        ok: false,
        problem: `No window "${request.underWindow}" in this room`,
        choices: sides.flatMap((s) =>
          s.openings
            .filter((o) => o.opening.kind === "window")
            .map((o) => `${o.opening.id}: window in wall ${String(s.index + 1)}`),
        ),
      };
    }
  } else if (request.wall !== undefined) {
    const wanted = String(request.wall).toUpperCase();
    side = sides.find((s) => String(s.index + 1) === wanted || facing(s.out) === wanted);
    const matches = sides.filter((s) => facing(s.out) === wanted);
    if (matches.length > 1 && String(Number(wanted)) !== wanted) {
      return {
        ok: false,
        problem: `Several walls face ${wanted}; ask which one`,
        choices: matches.map(
          (s) => `wall ${String(s.index + 1)}, ${String(round(s.to - s.from))} m long`,
        ),
      };
    }
    if (!side) {
      return {
        ok: false,
        problem: `No wall "${String(request.wall)}" in this room`,
        choices: sides.map(
          (s) =>
            `wall ${String(s.index + 1)}: faces ${facing(s.out)}, ${String(round(s.to - s.from))} m`,
        ),
      };
    }
  } else if (element.placement.rule === "at-wall" || element.placement.rule === "under") {
    return {
      ok: false,
      problem: "This element stands at a wall; ask which wall or which window",
      choices: sides.map(
        (s) =>
          `wall ${String(s.index + 1)}: faces ${facing(s.out)}, ${String(round(s.to - s.from))} m` +
          (s.openings.length
            ? `, with ${s.openings.map((o) => `${o.opening.kind} ${o.opening.id}`).join(", ")}`
            : ""),
      ),
    };
  }

  let footprint: Point[];
  let placed: Extract<PlaceResult, { ok: true }>["placed"];
  if (side) {
    const length = side.to - side.from;
    if (size.width > length + 0.005) {
      return {
        ok: false,
        problem: `It is ${String(size.width)} m wide, but this wall has only ${String(round(length))} m`,
      };
    }
    const leftIsStart = startIsLeft(side);
    // `t` runs along the side from its start; `left` is t of the wall's left end, `sign` the way to the right.
    const left = leftIsStart ? side.from : side.to;
    const sign = leftIsStart ? 1 : -1;
    if (centre === undefined) {
      if (request.fromLeft !== undefined && Number.isFinite(request.fromLeft)) {
        centre = left + sign * (request.fromLeft + size.width / 2);
      } else if (request.along === "left") {
        centre = left + sign * (CORNER_GAP + size.width / 2);
      } else if (request.along === "right") {
        centre = left + sign * (length - CORNER_GAP - size.width / 2);
      } else {
        centre = (side.from + side.to) / 2;
      }
    }
    // Keep it on the wall.
    centre = Math.min(side.to - size.width / 2, Math.max(side.from + size.width / 2, centre));
    const half =
      side.walls.length > 0 ? Math.max(...side.walls.map((w) => w.thickness ?? 0.12)) / 2 : 0;
    const back = half + (element.placement.gap ?? WALL_GAP);
    const inward = scale(side.out, -1);
    const along = (t: number) => add(side.start, scale(side.dir, t));
    const a = add(along(centre - size.width / 2), scale(inward, back));
    const b = add(along(centre + size.width / 2), scale(inward, back));
    footprint = [a, b, add(b, scale(inward, size.depth)), add(a, scale(inward, size.depth))];
    const near = centre - size.width / 2;
    const far = centre + size.width / 2;
    for (const { opening, near: on, far: of } of side.openings) {
      if (opening.kind !== "window" && on < far && of > near) {
        notes.push(`it stands in front of the ${opening.kind} ${opening.id}`);
      }
    }
    placed = {
      room: localize(room.name, language),
      wall: side.index + 1,
      facing: facing(side.out),
      fromLeftMetres: round(leftIsStart ? near - side.from : side.to - far),
      widthMetres: size.width,
      depthMetres: size.depth,
      heightMetres: size.height,
    };
  } else {
    const box = boundingRect(roomOutline(room));
    const c = { x: box.x + box.width / 2, y: box.y + box.depth / 2 };
    const w = size.width / 2;
    const d = size.depth / 2;
    // Front to the south, as the plan editor puts a new piece.
    footprint = [
      { x: c.x - w, y: c.y - d },
      { x: c.x + w, y: c.y - d },
      { x: c.x + w, y: c.y + d },
      { x: c.x - w, y: c.y + d },
    ];
    placed = {
      room: localize(room.name, language),
      widthMetres: size.width,
      depthMetres: size.depth,
      heightMetres: size.height,
    };
    notes.push("placed in the middle of the room; say which wall if it stands at one");
  }
  footprint = footprint.map((p) => ({ x: round(p.x, 3), y: round(p.y, 3) }));

  const outline = roomOutline(room);
  const inside = (p: Point) => {
    const pulled = add(p, scale(sub(boundingCentre(footprint), p), 0.01));
    return pointInPolygon(pulled, outline);
  };
  if (!footprint.every(inside)) notes.push("it reaches beyond the room's outline");
  const others = (house.apartment.furniture ?? []).filter(
    (f) => f.roomId === room.id && f.id !== request.replaces,
  );
  for (const other of others) {
    if (other.footprint.length >= 3 && overlaps(footprint, other.footprint)) {
      notes.push(`it overlaps ${itemName(other, elements, language)} (${other.id})`);
    }
  }

  const id = request.replaces ?? newId(house, element.key, request.idPrefix);
  const item: Furniture = {
    id,
    roomId: room.id,
    category: element.category,
    footprint,
    height: size.height,
    element: refOf(element),
  };
  const furniture = [...(house.apartment.furniture ?? []).filter((f) => f.id !== id), item];
  return {
    ok: true,
    house: { ...house, apartment: { ...house.apartment, furniture } },
    item,
    placed,
    notes,
  };
}

function boundingCentre(points: readonly Point[]): Point {
  const b = boundingRect(points);
  return { x: b.x + b.width / 2, y: b.y + b.depth / 2 };
}

/** Takes a piece of furniture out, as a suggestion. */
export function removeItem(house: House, id: string): House | undefined {
  const furniture = house.apartment.furniture ?? [];
  if (!furniture.some((f) => f.id === id)) return undefined;
  return {
    ...house,
    apartment: { ...house.apartment, furniture: furniture.filter((f) => f.id !== id) },
  };
}

/** What a suggestion changes compared with the house it was made from. */
export interface SuggestionChanges {
  readonly added: readonly Furniture[];
  readonly changed: readonly Furniture[];
  readonly removed: readonly string[];
  /** The fuse box changes (#497), when there are any. */
  readonly electrical?: ElectricalChanges;
}

/** The furniture and fuse box parts a suggestion adds, changes or removes. */
export function suggestionChanges(base: House, suggestion: House): SuggestionChanges {
  const before = new Map((base.apartment.furniture ?? []).map((f) => [f.id, f]));
  const after = suggestion.apartment.furniture ?? [];
  const afterIds = new Set(after.map((f) => f.id));
  return {
    added: after.filter((f) => !before.has(f.id)),
    changed: after.filter((f) => {
      const old = before.get(f.id);
      return old !== undefined && JSON.stringify(old) !== JSON.stringify(f);
    }),
    removed: [...before.keys()].filter((id) => !afterIds.has(id)),
    ...((e) => (e ? { electrical: e } : {}))(electricalChanges(base, suggestion)),
  };
}

/**
 * Brings a suggestion's changes into the house as it is now, which may have
 * moved on since the suggestion was made: everything else stays as it is now.
 * Pieces in rooms that no longer exist are left out.
 */
export function applySuggestion(current: House, changes: SuggestionChanges): House {
  const rooms = new Set(current.apartment.rooms.map((r) => r.id));
  const replaced = new Set([...changes.changed, ...changes.added].map((f) => f.id));
  const removed = new Set(changes.removed);
  const furniture = [
    ...(current.apartment.furniture ?? []).filter((f) => !removed.has(f.id) && !replaced.has(f.id)),
    ...[...changes.changed, ...changes.added].filter((f) => rooms.has(f.roomId)),
  ];
  const next = { ...current, apartment: { ...current.apartment, furniture } };
  return changes.electrical ? applyElectricalChanges(next, changes.electrical) : next;
}

/** What a suggestion changes in the fuse box, by id. */
export interface ElectricalChanges {
  readonly modules: { readonly put: readonly BoardModule[]; readonly removed: readonly string[] };
  readonly circuits: { readonly put: readonly Circuit[]; readonly removed: readonly string[] };
  readonly boards: { readonly put: readonly NonNullable<House["electrical"]>["boards"][number][] };
}

function diff<T extends { readonly id: string }>(before: readonly T[], after: readonly T[]) {
  const old = new Map(before.map((x) => [x.id, JSON.stringify(x)]));
  const ids = new Set(after.map((x) => x.id));
  return {
    put: after.filter((x) => old.get(x.id) !== JSON.stringify(x)),
    removed: before.filter((x) => !ids.has(x.id)).map((x) => x.id),
  };
}

/** The fuse box changes from `base` to `suggestion`; undefined when there are none. */
export function electricalChanges(base: House, suggestion: House): ElectricalChanges | undefined {
  const a = electricalOf(base);
  const b = electricalOf(suggestion);
  const modules = diff(a.modules, b.modules);
  const circuits = diff(a.circuits, b.circuits);
  const boards = diff(a.boards, b.boards);
  const none =
    modules.put.length +
      modules.removed.length +
      circuits.put.length +
      circuits.removed.length +
      boards.put.length ===
    0;
  return none ? undefined : { modules, circuits, boards: { put: boards.put } };
}

/** Brings fuse box changes into the house as it is now; everything else stays as it is. */
export function applyElectricalChanges(current: House, changes: ElectricalChanges): House {
  const e = electricalOf(current);
  const merge = <T extends { readonly id: string }>(
    list: readonly T[],
    put: readonly T[],
    removed: readonly string[] = [],
  ) => {
    const byId = new Map(put.map((x) => [x.id, x]));
    const gone = new Set(removed);
    const kept = list.filter((x) => !gone.has(x.id)).map((x) => byId.get(x.id) ?? x);
    const known = new Set(list.map((x) => x.id));
    return [...kept, ...put.filter((x) => !known.has(x.id))];
  };
  return {
    ...current,
    electrical: {
      ...e,
      boards: merge(e.boards, changes.boards.put),
      modules: merge(e.modules, changes.modules.put, changes.modules.removed),
      circuits: merge(e.circuits, changes.circuits.put, changes.circuits.removed),
    },
  };
}

/** The state of the house in short: what is open, which lights are on. Read only. */
export function houseState(house: House, states: DeviceStates, language: string) {
  const s = summarize(house, states);
  const room = (id: string) => {
    const r = house.apartment.rooms.find((x) => x.id === id);
    // Outside (#614): the kind of area, "garden" or "terrace".
    return r ? localize(r.name, language) : (outdoorAreaOf(house, id)?.kind ?? id);
  };
  const list = (devices: typeof s.openWindows) =>
    devices.map((d) => ({ name: localize(d.name, language), room: room(d.roomId) }));
  return {
    // Never "all closed" while a window or door has nothing that reports on it (#845).
    allClosedAndOff: s.level === "ok" && s.watching && s.unseen.length === 0,
    cannotSee: s.unseen.map((o) => ({
      kind: o.kind,
      room: room(roomInsideOf(house, o)?.id ?? o.roomIds[0] ?? ""),
    })),
    openWindows: list(s.openWindows),
    tiltedWindows: list(s.tilted),
    openDoors: list(s.openDoors),
    openGates: list(s.openGates),
    lightsOn: list(s.lightsOn),
    notAnswering: list(s.unavailable),
    temperatures: house.household.devices.flatMap((d) => {
      const state = states.get(d.id);
      return state?.kind === "temperature"
        ? [{ room: room(d.roomId), celsius: round(state.celsius, 1) }]
        : [];
    }),
  };
}
