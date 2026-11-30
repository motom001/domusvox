/**
 * Rescanning a single room (issue #40): the new scan replaces one room, which
 * keeps its id, name and devices, and the person sees what changed in words.
 */
import {
  boundingRect,
  roomOutline,
  type Furniture,
  type House,
  type Opening,
  type Point,
  type Room,
} from "@domusvox/core";
import { joinSharedParts } from "./combine.ts";
import { distance, mm, polygonArea } from "./geometry.ts";
import { placeScanRoom, scanFurniture, scanParts, turnAfter, type PlaceOptions } from "./house.ts";
import type { ScanRoom } from "./roomplan.ts";

const centre = (points: readonly Point[]): Point => {
  const box = boundingRect(points);
  return { x: box.x + box.width / 2, y: box.y + box.depth / 2 };
};

/** How far apart two outlines are: each corner to the nearest corner of the other, both ways. */
function outlineGap(a: readonly Point[], b: readonly Point[]): number {
  const oneWay = (from: readonly Point[], to: readonly Point[]) =>
    from.reduce((sum, p) => sum + Math.min(...to.map((q) => distance(p, q))), 0) / from.length;
  return oneWay(a, b) + oneWay(b, a);
}

/**
 * Finds where a new scan of a room fits best onto the old room: tries the four
 * quarter turns and centres the outlines on each other.
 */
export function fitScanToRoom(scan: ScanRoom, old: readonly Point[]): PlaceOptions {
  const target = centre(old);
  let best: { options: PlaceOptions; gap: number } | undefined;
  for (let quarterTurns = 0; quarterTurns < 4; quarterTurns++) {
    const probe = placeScanRoom(scan, { at: { x: 0, y: 0 }, quarterTurns });
    const c = centre(probe.outline);
    const at = { x: mm(target.x - c.x), y: mm(target.y - c.y) };
    const moved = probe.outline.map((p) => ({ x: p.x + at.x, y: p.y + at.y }));
    const gap = outlineGap(moved, old);
    if (!best || gap < best.gap - 1e-9) best = { options: { at, quarterTurns }, gap };
  }
  return best?.options ?? { at: { x: 0, y: 0 } };
}

export interface RescanChanges {
  readonly areaBefore: number;
  readonly areaAfter: number;
  /** Difference in the number of doors, windows and openings (new minus old). */
  readonly doors: number;
  readonly windows: number;
  readonly openings: number;
  /** How far the new outline is from the old one on average, in metres. */
  readonly fit: number;
  /** Furniture in the room before and after, and what moved (categories, e.g. "sofa"). */
  readonly furniture?: {
    readonly before: number;
    readonly after: number;
    readonly moved: readonly string[];
  };
}

/** A piece of furniture counts as moved when its middle is this far from where it was (metres). */
const MOVED = 0.5;

/** Pieces of the same kind found again in the new scan, and the ones that moved. */
function movedFurniture(before: readonly Furniture[], after: readonly Furniture[]): string[] {
  const middle = (f: Furniture) => centre(f.footprint);
  const left = [...after];
  const moved: string[] = [];
  for (const old of before) {
    const same = left
      .filter((f) => f.category === old.category)
      .map((f) => ({ f, gap: distance(middle(f), middle(old)) }))
      .sort((a, b) => a.gap - b.gap)[0];
    if (!same) continue;
    left.splice(left.indexOf(same.f), 1);
    if (same.gap > MOVED && !moved.includes(old.category)) moved.push(old.category);
  }
  return moved;
}

const withoutTurn = (room: Room): Room => {
  const rest = { ...room };
  delete rest.scanTurn;
  return rest;
};

const without = <T extends { roomIds: readonly string[] }>(part: T, roomId: string): T => ({
  ...part,
  roomIds: part.roomIds.filter((id) => id !== roomId),
});

/**
 * Replaces one room with a new scan of it. The room keeps its id, name and
 * devices; devices with a position move along with the room. Its outline,
 * walls, doors and windows come from the new scan. A wall or door it shares
 * with another room stays for that room and is joined with the new scan's.
 * Returns what changed, for the person to confirm (see describeRescan).
 * Saving the result as a new version keeps the old room in the house chronicle.
 */
export function rescanRoom(
  house: House,
  roomId: string,
  scan: ScanRoom,
  placement?: PlaceOptions,
): { house: House; changes: RescanChanges } {
  const old = house.apartment.rooms.find((r) => r.id === roomId);
  if (!old) throw new Error(`There is no room with the id "${roomId}".`);
  const oldOutline = roomOutline(old);
  const options = placement ?? fitScanToRoom(scan, oldOutline);
  const placed = placeScanRoom(scan, options);
  const room: Room = {
    ...withoutTurn(old),
    area: boundingRect(placed.outline),
    outline: placed.outline,
    ...turnAfter(scan.turn, 90 * Math.round(options.quarterTurns ?? 0)),
  };
  const from = centre(oldOutline);
  const to = centre(placed.outline);
  const shift = (p: Point): Point => ({ x: mm(p.x + to.x - from.x), y: mm(p.y + to.y - from.y) });
  const { walls, openings } = scanParts(placed, roomId, old.floorId);
  // The new scan's furniture replaces the room's old furniture.
  const oldFurniture = (house.apartment.furniture ?? []).filter((f) => f.roomId === roomId);
  const newFurniture = scanFurniture(placed, roomId);
  const furniture = [
    ...(house.apartment.furniture ?? []).filter((f) => f.roomId !== roomId),
    ...newFurniture,
  ];
  // The old parts no longer belong to this room; parts left with no room go.
  const others = <T extends { roomIds: readonly string[] }>(parts: readonly T[] = []) =>
    parts.map((p) => without(p, roomId)).filter((p) => p.roomIds.length > 0);
  const replaced = joinSharedParts(
    {
      ...house,
      apartment: {
        ...house.apartment,
        rooms: house.apartment.rooms.map((r) => (r.id === roomId ? room : r)),
        walls: [...others(house.apartment.walls), ...walls],
        openings: [...others(house.apartment.openings), ...openings],
        ...(furniture.length > 0 || house.apartment.furniture ? { furniture } : {}),
      },
      household: {
        ...house.household,
        devices: house.household.devices.map((d) =>
          d.roomId === roomId && d.position ? { ...d, position: shift(d.position) } : d,
        ),
      },
    },
    old.floorId,
  );
  const inRoom = (h: House) =>
    (h.apartment.openings ?? []).filter((o) => o.roomIds.includes(roomId));
  const count = (list: readonly Opening[], kind: Opening["kind"]) =>
    list.filter((o) => o.kind === kind).length;
  const before = inRoom(house);
  const after = inRoom(replaced);
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    house: replaced,
    changes: {
      areaBefore: round(polygonArea(oldOutline)),
      areaAfter: round(polygonArea(placed.outline)),
      doors: count(after, "door") - count(before, "door"),
      windows: count(after, "window") - count(before, "window"),
      openings: count(after, "opening") - count(before, "opening"),
      fit: round(outlineGap(placed.outline, oldOutline) / 2),
      ...(oldFurniture.length > 0 || newFurniture.length > 0
        ? {
            furniture: {
              before: oldFurniture.length,
              after: newFurniture.length,
              // Compared where the new scan sits, so only real moves count.
              moved: movedFurniture(
                oldFurniture.map((f) => ({ ...f, footprint: f.footprint.map(shift) })),
                newFurniture,
              ),
            },
          }
        : {}),
    },
  };
}

/** Above this average distance (in metres) the person is asked to check the position. */
const POOR_FIT = 0.25;

const WORDS = {
  en: {
    area: (before: string, after: string) => `Floor area ${after} m² instead of ${before} m²`,
    sameArea: (area: string) => `Floor area unchanged at ${area} m²`,
    door: ["door", "doors"],
    window: ["window", "windows"],
    opening: ["opening", "openings"],
    more: (n: number, [one, many]: readonly string[]) =>
      n === 1 ? `One ${one} more` : `${n} ${many} more`,
    fewer: (n: number, [one, many]: readonly string[]) =>
      n === 1 ? `One ${one} fewer` : `${n} ${many} fewer`,
    poorFit: (cm: number) =>
      `The new scan differs from the old room by ${cm} cm on average. Please check where it sits.`,
    furniture: (before: number, after: number) =>
      `${after} pieces of furniture instead of ${before}`,
    moved: (names: string) => `Moved: ${names}`,
    names: {
      bathtub: "bathtub",
      bed: "bed",
      chair: "chair",
      dishwasher: "dishwasher",
      fireplace: "fireplace",
      oven: "oven",
      refrigerator: "fridge",
      sink: "sink",
      sofa: "sofa",
      stairs: "stairs",
      storage: "cupboard",
      stove: "stove",
      table: "table",
      television: "TV",
      toilet: "toilet",
      washerDryer: "washing machine",
    } as Readonly<Record<string, string>>,
  },
  de: {
    area: (before: string, after: string) => `Grundfläche ${after} m² statt ${before} m²`,
    sameArea: (area: string) => `Grundfläche unverändert ${area} m²`,
    door: ["Tür", "Türen"],
    window: ["Fenster", "Fenster"],
    opening: ["Durchgang", "Durchgänge"],
    more: (n: number, [one, many]: readonly string[]) =>
      n === 1 ? `Ein${one === "Tür" ? "e" : ""} ${one} mehr` : `${n} ${many} mehr`,
    fewer: (n: number, [one, many]: readonly string[]) =>
      n === 1 ? `Ein${one === "Tür" ? "e" : ""} ${one} weniger` : `${n} ${many} weniger`,
    poorFit: (cm: number) =>
      `Der neue Scan weicht im Mittel ${cm} cm vom alten Raum ab. Bitte die Lage prüfen.`,
    furniture: (before: number, after: number) => `${after} Möbelstücke statt ${before}`,
    moved: (names: string) => `Verschoben: ${names}`,
    names: {
      bathtub: "Badewanne",
      bed: "Bett",
      chair: "Stuhl",
      dishwasher: "Spülmaschine",
      fireplace: "Kamin",
      oven: "Backofen",
      refrigerator: "Kühlschrank",
      sink: "Spüle",
      sofa: "Sofa",
      stairs: "Treppe",
      storage: "Schrank",
      stove: "Herd",
      table: "Tisch",
      television: "Fernseher",
      toilet: "Toilette",
      washerDryer: "Waschmaschine",
    } as Readonly<Record<string, string>>,
  },
} as const;

/**
 * What a rescan changed, as a list of short sentences for the person to
 * confirm (a list, so a screen reader reads it item by item).
 * English and German; other languages fall back to English.
 */
export function describeRescan(changes: RescanChanges, language: string): string[] {
  const lang = language.toLowerCase().startsWith("de") ? "de" : "en";
  const words = WORDS[lang];
  const number = new Intl.NumberFormat(lang, {
    maximumFractionDigits: 1,
    minimumFractionDigits: 1,
  });
  const before = number.format(changes.areaBefore);
  const after = number.format(changes.areaAfter);
  const lines = [before === after ? words.sameArea(after) : words.area(before, after)];
  for (const kind of ["door", "window", "opening"] as const) {
    const n = changes[`${kind}s`];
    if (n > 0) lines.push(words.more(n, words[kind]));
    if (n < 0) lines.push(words.fewer(-n, words[kind]));
  }
  const furniture = changes.furniture;
  if (furniture && furniture.before !== furniture.after) {
    lines.push(words.furniture(furniture.before, furniture.after));
  }
  if (furniture && furniture.moved.length > 0) {
    const names = furniture.moved.map((c) => words.names[c] ?? c);
    lines.push(words.moved(new Intl.ListFormat(lang, { type: "conjunction" }).format(names)));
  }
  if (changes.fit > POOR_FIT) lines.push(words.poorFit(Math.round(changes.fit * 100)));
  return lines;
}
