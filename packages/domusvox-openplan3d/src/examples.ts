/**
 * Example homes for trying DomusVox with everything in place: the demo house
 * and two homes from openPlan3D's floor plan templates, a family house and a
 * two-room flat. Each comes fully equipped by equipHouse: fuse box with its
 * circuits, home network, drinking water, waste water stacks, heating and in
 * the house gas. They are also the acceptance test of the checks: every check
 * of DomusVox runs on them without a finding (examples.test.ts).
 */
import {
  HOUSE_SCHEMA,
  acceptFinding,
  equipHouse,
  localize,
  planChecks,
  floorElevation,
  roomOutline,
  shiftOntoPlan,
  type FloorKind,
  type Furniture,
  type House,
  type LocalizedName,
  type Point,
  type Room,
  type RoomUse,
  type Route,
} from "@domusvox/core";
import { createDemoHouse } from "@domusvox/demo-house";
import flat from "../fixtures/template-two-room-balcony.json" with { type: "json" };
import familyHouse from "../fixtures/template-family-house.json" with { type: "json" };
import studio from "../fixtures/template-studio.json" with { type: "json" };
import bungalow from "../fixtures/template-bungalow.json" with { type: "json" };
import threeRoom from "../fixtures/template-three-room-balcony.json" with { type: "json" };
import lBungalow from "../fixtures/template-l-bungalow.json" with { type: "json" };
import fourRoom from "../fixtures/template-four-room.json" with { type: "json" };
import fourRoomOpen from "../fixtures/template-four-room-open.json" with { type: "json" };
import { applyOpenPlan } from "./convert.ts";
import { stairsFromProject, withStairs } from "./stairs.ts";

export interface ExampleHome {
  readonly key:
    | "demo-house"
    | "family-house"
    | "two-room-flat"
    | "studio"
    | "three-room-flat"
    | "four-room-flat"
    | "four-room-flat-open"
    | "bungalow"
    | "l-bungalow";
  readonly name: LocalizedName;
  readonly house: House;
}

/** A house from an openPlan3D project, as taking over a template makes it, with its stairs. */
function fromTemplate(project: unknown, name: LocalizedName): House {
  const empty: House = {
    schema: HOUSE_SCHEMA,
    building: { name, floors: [] },
    apartment: { rooms: [], walls: [], openings: [] },
    household: { devices: [] },
  };
  const taken = applyOpenPlan(empty, project, {
    newName: (n) => ({ en: `Room ${String(n)}`, de: `Raum ${String(n)}` }),
    language: "de",
  }).house;
  const house = withStairs(taken, stairsFromProject(project, taken, undefined));
  return wallHungToilets({ ...house, building: { ...house.building, name } });
}

/** Depth of a wall-hung toilet with its installation frame, and the frame's height, in metres. */
const WALL_HUNG = { width: 0.5, depth: 0.74, height: 1.12 };

/**
 * Every toilet as the wall-hung toilet on its installation frame that a house of today has
 * (#796): a tiled pre-wall in a bathroom, the frame inside a drywall wall in a guest toilet.
 * It keeps its back to the wall and grows into the room by the frame.
 */
function wallHungToilets(house: House): House {
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, r]));
  const furniture = (house.apartment.furniture ?? []).map((f): Furniture => {
    const [p, q, c, d] = f.footprint;
    const plain = f.element === undefined || f.element === "basis:toilet";
    if (f.category !== "toilet" || !plain || !p || !q || !c || !d) return f;
    const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    const along = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const u = { x: (q.x - p.x) / along, y: (q.y - p.y) / along };
    const deep = Math.hypot(d.x - p.x, d.y - p.y) || 1;
    const n = { x: (d.x - p.x) / deep, y: (d.y - p.y) / deep };
    const r = (v: number) => Math.round(v * 1000) / 1000;
    const at = (s: number, t: number) => ({
      x: r(mid.x + u.x * s + n.x * t),
      y: r(mid.y + u.y * s + n.y * t),
    });
    const half = WALL_HUNG.width / 2;
    const room = rooms.get(f.roomId);
    const guest = room?.use === "toilet" || /gäste|guest/i.test(localize(room?.name ?? "", "de"));
    // Its openPlan3D catalogue id ("toilet") goes: the element says what it is now.
    const rest = { ...f };
    delete rest.catalogId;
    return {
      ...rest,
      element: "building_services:wall_hung_toilet",
      variant: guest ? "in_wall" : "pre_wall",
      footprint: [at(-half, 0), at(half, 0), at(half, WALL_HUNG.depth), at(-half, WALL_HUNG.depth)],
      height: WALL_HUNG.height,
    };
  });
  return { ...house, apartment: { ...house.apartment, furniture } };
}

/**
 * A house standing on its own gets its outline and a gabled roof, as a house
 * taken from the map would; the outline runs round the outer face of the walls
 * of the floors above ground. A floor named in `kinds` gets that kind, such as
 * the attic under the roof.
 */
function withRoof(
  house: House,
  kinds: Readonly<Record<string, FloorKind>> = {},
  outline?: readonly Point[],
): House {
  const above = new Set(house.building.floors.filter((f) => f.level >= 0).map((f) => f.id));
  const points = house.apartment.rooms
    .filter((r) => above.has(r.floorId))
    .flatMap((r) => roomOutline(r));
  for (const w of house.apartment.walls ?? []) {
    if (!above.has(w.floorId)) continue;
    const half = (w.thickness ?? 0) / 2;
    for (const p of [w.start, w.end])
      points.push({ x: p.x - half, y: p.y - half }, { x: p.x + half, y: p.y + half });
  }
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const r = (n: number) => Math.round(n * 100) / 100;
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map(
    r,
  );
  return {
    ...house,
    building: {
      ...house.building,
      floors: house.building.floors.map((f) => {
        const kind = kinds[f.id];
        return kind ? { ...f, kind } : f;
      }),
      site: outline
        ? // openPlan3D draws a roof over a rectangle only: an L-shaped house stays without one.
          { outline: [...outline], levels: above.size, sources: [] }
        : {
            outline: [
              { x: x0 ?? 0, y: y0 ?? 0 },
              { x: x1 ?? 0, y: y0 ?? 0 },
              { x: x1 ?? 0, y: y1 ?? 0 },
              { x: x0 ?? 0, y: y1 ?? 0 },
            ],
            levels: above.size,
            roof: "gabled",
            roofPitch: 40,
            roofOverhang: 0.4,
            roofColor: "#8a4b3c",
            roofProvenance: { origin: "estimated" },
            sources: [],
          },
    },
  };
}

/**
 * A raised ground floor ("Hochparterre"): the house stands `by` metres higher
 * out of the ground, so the basement reaches out of it by a strip and its
 * windows sit in that strip, just under its ceiling, above the ground.
 */
function raised(house: House, by: number): House {
  const r = (n: number) => Math.round(n * 1000) / 1000;
  const floors = house.building.floors.map((f) => ({ ...f, elevation: r(floorElevation(f) + by) }));
  const elevation = new Map(floors.map((f) => [f.id, f.elevation]));
  const openings = (house.apartment.openings ?? []).map((o) => {
    const floor = elevation.get(o.floorId) ?? 0;
    if (o.kind !== "window" || floor >= 0) return o;
    // From just above the ground up to just under the ceiling.
    const sill = r(CELLAR_WINDOW_CLEARANCE - floor);
    return { ...o, sillHeight: sill, height: r(CELLAR_CEILING - CELLAR_WINDOW_LINTEL - sill) };
  });
  return {
    ...house,
    building: { ...house.building, floors },
    apartment: { ...house.apartment, openings },
  };
}

/** How far a cellar window's bottom stays above the ground, in metres. */
const CELLAR_WINDOW_CLEARANCE = 0.05;
/** Clear height of the basement, and the lintel left over a cellar window, in metres. */
const CELLAR_CEILING = 2.4;
const CELLAR_WINDOW_LINTEL = 0.05;

/** A rectangle from x0/y0 to x1/y1 as footprint corners, the first two on its back. */
function box(x0: number, y0: number, x1: number, y1: number): Point[] {
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

/** An area of the plot from x0/y0 to x1/y1. */
function area(
  id: string,
  en: string,
  de: string,
  use: RoomUse,
  [x0, y0, x1, y1]: readonly [number, number, number, number],
  extra: Partial<Room> = {},
): Room {
  const r = (n: number) => Math.round(n * 100) / 100;
  return {
    id,
    floorId: "plot",
    name: { en, de },
    use,
    area: { x: x0, y: y0, width: r(x1 - x0), depth: r(y1 - y0) },
    ...extra,
  };
}

/**
 * The plot of the family house (#786), as a level of its own around the
 * house: the street in front (bottom of the plan), the garden behind it rising
 * up the slope. A path with entrance steps and a canopy leads to the raised
 * front door; a driveway with a gate to the carport with two wallboxes, a tap
 * and a hose reel on its post; a lamp post at the path. Behind the house the
 * terrace, the lawn with the pool and its counter-current unit, a pavilion
 * with light, switch and socket, garden sockets, a stone fountain on the
 * garden water meter, and a bench with a table. Beds lie in front of and
 * behind the house; everything else is reached over paths and lawn.
 * Coordinates as the house's before it moves onto the plan (x, y >= 0).
 */
function withPlot(house: House): House {
  const rooms: Room[] = [
    area("plot-driveway", "Driveway", "Einfahrt", "driveway", [10.5, 9, 16.5, 15]),
    area("plot-carport", "Carport", "Carport", "carport", [10.5, 3, 16.5, 9]),
    area("plot-path", "Path to the door", "Weg zur Haustür", "path", [3, 8.85, 4.6, 15]),
    area("plot-front-west", "Front garden", "Vorgarten", "garden", [-5, 8.85, 3, 15]),
    area("plot-bed-front", "Bed at the house", "Beet am Haus", "planting", [4.6, 8.85, 10.5, 11]),
    area(
      "plot-front-east",
      "Lawn at the driveway",
      "Rasen an der Einfahrt",
      "garden",
      [4.6, 11, 10.5, 15],
    ),
    area("plot-side-path", "Side path", "Seitenweg", "path", [9.45, -4, 10.5, 8.85]),
    area("plot-terrace", "Terrace", "Terrasse", "terrace", [4.5, -4, 9.45, -0.15]),
    area(
      "plot-bed-back",
      "Bed behind the house",
      "Beet hinterm Haus",
      "planting",
      [-0.15, -4, 4.5, -0.15],
    ),
    area("plot-garden-west", "Side garden", "Seitengarten", "garden", [-5, -4, -0.15, 8.85]),
    area(
      "plot-garden-east",
      "Garden behind the carport",
      "Garten hinterm Carport",
      "garden",
      [10.5, -4, 16.5, 3],
    ),
    area("plot-garden", "Garden", "Garten", "garden", [-5, -16, 16.5, -4], {
      slope: { rise: 1.5, towards: 0 },
    }),
  ];
  const furniture: Furniture[] = [
    // At the raised front door (0.7 m): four steps of 17.5 cm and a canopy above the door.
    piece("entrance-steps", "plot-path", "entranceSteps", box(3.1, 8.85, 4.5, 10.05), 0.7, {
      element: "garden:entrance_steps",
      variant: "steps_4",
    }),
    piece("canopy", "plot-path", "canopy", box(3, 8.85, 4.6, 9.85), 0.4, {
      element: "garden:canopy",
      elevation: 2.95,
    }),
    piece("garden-gate", "plot-path", "gate", box(3.25, 14.85, 4.35, 14.95), 1.2, {
      name: "Gartentor",
    }),
    piece("lamp-post", "plot-front-east", "lanternPost", box(4.75, 14.2, 5.5, 14.7), 2.2, {
      element: "garden:lantern_post",
      variant: "lanterns_1",
    }),
    // Driveway and carport for two cars.
    piece("drive-gate", "plot-driveway", "gate", box(10.8, 14.85, 16.2, 14.95), 1.2, {
      name: "Einfahrtstor",
    }),
    piece("carport-left", "plot-carport", "carport", box(10.6, 3.2, 13.5, 8.8), 2.4, {
      element: "garden:carport",
      variant: "posts_3",
    }),
    piece("carport-right", "plot-carport", "carport", box(13.5, 3.2, 16.4, 8.8), 2.4, {
      element: "garden:carport",
      variant: "posts_3",
    }),
    piece("wallbox-1", "plot-carport", "wallbox", box(11.9, 3.2, 12.2, 3.36), 0.4, {
      element: "solar:wallbox",
    }),
    piece("wallbox-2", "plot-carport", "wallbox", box(14.9, 3.2, 15.2, 3.36), 0.4, {
      element: "solar:wallbox",
    }),
    piece("garden-tap-carport", "plot-carport", "gardenTap", box(10.6, 5.55, 10.72, 5.63), 0.15, {
      name: "Wasseranschluss Carport",
      elevation: 0.6,
    }),
    // On the post beside the tap, its middle about 1 m above the ground.
    piece(
      "hose-reel",
      "plot-carport",
      "hoseReel",
      [
        { x: 10.6, y: 6.25 },
        { x: 10.6, y: 5.8 },
        { x: 10.9, y: 5.8 },
        { x: 10.9, y: 6.25 },
      ],
      0.45,
      { element: "garden:hose_reel", elevation: 0.8 },
    ),
    // Behind the house.
    piece("terrace-table", "plot-terrace", "table", box(6, -2.8, 7.2, -1.6), 0.75, {
      name: "Terrassentisch",
    }),
    piece(
      "garden-socket-terrace",
      "plot-terrace",
      "gardenSocket",
      box(9.2, -3.9, 9.32, -3.78),
      0.45,
      {
        element: "garden:garden_socket",
      },
    ),
    piece("pool", "plot-garden", "pool", box(9, -12, 14, -9), 0.15, { name: "Pool" }),
    piece(
      "counter-current-unit",
      "plot-garden",
      "counterCurrentUnit",
      [
        { x: 14, y: -10.725 },
        { x: 14, y: -10.275 },
        { x: 13.75, y: -10.275 },
        { x: 13.75, y: -10.725 },
      ],
      0.45,
      { element: "garden:counter_current_unit" },
    ),
    piece(
      "garden-socket-pool",
      "plot-garden",
      "gardenSocket",
      box(8.2, -10.56, 8.32, -10.44),
      0.45,
      {
        element: "garden:garden_socket",
      },
    ),
    piece("pavilion", "plot-garden", "gazebo", box(-4, -13, -1, -10), 2.8, { name: "Pavillon" }),
    piece("pavilion-light", "plot-garden", "pendantLight", box(-2.7, -11.7, -2.3, -11.3), 0.5, {
      element: "electrical:pendant_light",
      elevation: 1.9,
    }),
    piece("pavilion-switch", "plot-garden", "lightSwitch", box(-1, -10.18, -0.98, -10.1), 0.08, {
      element: "electrical:light_switch",
      elevation: 1.05,
    }),
    piece(
      "garden-socket-pavilion",
      "plot-garden",
      "gardenSocket",
      box(-0.9, -10.6, -0.78, -10.48),
      0.45,
      {
        element: "garden:garden_socket",
      },
    ),
    piece("stone-fountain", "plot-garden", "stoneFountain", box(1, -8, 1.7, -7.25), 1, {
      element: "garden:stone_fountain",
    }),
    piece("garden-bench", "plot-garden", "bench", box(0, -12, 1.5, -11.5), 0.8, {
      name: "Gartenbank",
    }),
    piece("garden-table", "plot-garden", "table", box(0.15, -11.3, 1.35, -10.5), 0.75, {
      name: "Gartentisch",
    }),
    // The garden water meter on the wall of the technical room, beside the house connection.
    piece(
      "garden-water-meter",
      "room-3",
      "waterMeter",
      [
        { x: 2.2, y: 8.7 },
        { x: 2, y: 8.7 },
        { x: 2, y: 8.6 },
        { x: 2.2, y: 8.6 },
      ],
      0.13,
      { element: "building_services:water_meter", name: "Gartenwasserzähler", elevation: 0.5 },
    ),
  ];
  return onPlot(house, rooms, furniture);
}

/** A piece standing on the plot. */
const piece = (
  id: string,
  roomId: string,
  category: string,
  footprint: Point[],
  height: number,
  extra: Partial<Furniture> = {},
): Furniture => ({ id, roomId, category, footprint, height, ...extra });

/** The house with its plot as a level of its own, with these areas and pieces. */
function onPlot(house: House, rooms: Room[], furniture: Furniture[]): House {
  return {
    ...house,
    building: {
      ...house.building,
      floors: [
        ...house.building.floors,
        // A level number of its own, below the storeys, so it never stands for one;
        // its elevation says it lies at the ground.
        {
          id: "plot",
          level: Math.min(...house.building.floors.map((f) => f.level)) - 1,
          kind: "plot",
          name: { en: "Plot", de: "Grundstück" },
          elevation: 0,
        },
      ],
    },
    apartment: {
      ...house.apartment,
      rooms: [...house.apartment.rooms, ...rooms],
      furniture: [...(house.apartment.furniture ?? []), ...furniture],
    },
  };
}

/** Pieces most plots have: a gate in the fence, a garden socket, a tap at the wall, a bench. */
const gate = (id: string, roomId: string, x0: number, x1: number, y: number, de: string) =>
  piece(id, roomId, "gate", box(x0, y - 0.15, x1, y - 0.05), 1.2, { name: de });
const gardenSocket = (id: string, roomId: string, x: number, y: number) =>
  piece(id, roomId, "gardenSocket", box(x, y, x + 0.12, y + 0.12), 0.45, {
    element: "garden:garden_socket",
  });

/**
 * The plot of the bungalow: the street in front (bottom of the plan), the path
 * to the front door, beside it the terrace before the living room's sliding
 * door, screened from the street by a hedge, the driveway at the side and the
 * garden round the back. Coordinates as the house's (outer faces at -0.15 and
 * 10.15 by -0.15 and 8.15).
 */
function bungalowPlot(house: House): House {
  const rooms: Room[] = [
    area("plot-path", "Path to the door", "Weg zur Haustür", "path", [4.3, 8.15, 5.3, 15]),
    area("plot-front-west", "Front garden", "Vorgarten", "garden", [-3, 8.15, 4.3, 15]),
    area("plot-terrace", "Terrace", "Terrasse", "terrace", [5.3, 8.15, 10.15, 11]),
    area("plot-hedge", "Hedge", "Hecke", "planting", [5.3, 11, 10.15, 12]),
    area(
      "plot-front-east",
      "Lawn at the street",
      "Rasen an der Straße",
      "garden",
      [5.3, 12, 10.15, 15],
    ),
    area("plot-driveway", "Driveway", "Einfahrt", "driveway", [10.15, 8.15, 14, 15]),
    area("plot-side-west", "Side garden", "Seitengarten", "garden", [-3, -0.15, -0.15, 8.15]),
    area("plot-side-east", "Side path", "Seitenweg", "path", [10.15, -0.15, 14, 8.15]),
    area("plot-garden", "Garden", "Garten", "garden", [-3, -8, 14, -0.15]),
  ];
  const furniture: Furniture[] = [
    gate("garden-gate", "plot-path", 4.4, 5.2, 15, "Gartentor"),
    gate("drive-gate", "plot-driveway", 10.4, 13.8, 15, "Einfahrtstor"),
    piece("lamp-post", "plot-front-west", "lanternPost", box(3.5, 14.2, 4.25, 14.7), 2.2, {
      element: "garden:lantern_post",
      variant: "lanterns_1",
    }),
    piece("terrace-table", "plot-terrace", "table", box(6.9, 9.4, 8.1, 10.2), 0.75, {
      name: "Terrassentisch",
    }),
    gardenSocket("garden-socket-terrace", "plot-terrace", 9.9, 8.2),
    piece("garden-tap", "plot-side-east", "gardenTap", box(10.15, 4, 10.27, 4.08), 0.15, {
      name: "Wasseranschluss Garten",
      elevation: 0.6,
    }),
    piece("garden-bench", "plot-garden", "bench", box(3, -6.5, 4.5, -6), 0.8, {
      name: "Gartenbank",
    }),
    gardenSocket("garden-socket-garden", "plot-garden", 8, -0.3),
  ];
  return onPlot(house, rooms, furniture);
}

/** The outline of the L-shaped bungalow: its outer walls' outer faces. */
const L_OUTLINE: readonly Point[] = [
  { x: -0.15, y: -0.15 },
  { x: 14.15, y: -0.15 },
  { x: 14.15, y: 5.15 },
  { x: 7.15, y: 5.15 },
  { x: 7.15, y: 11.15 },
  { x: -0.15, y: 11.15 },
];

/**
 * The plot of the L-shaped bungalow: the street in front (bottom of the plan),
 * the driveway to the garage, the path along the wing to the front door, the
 * terrace in the corner of the L before the living room, screened from the
 * street by a hedge, and the garden round the back.
 */
function lBungalowPlot(house: House): House {
  const rooms: Room[] = [
    area("plot-driveway", "Driveway", "Einfahrt", "driveway", [-0.15, 11.15, 3.5, 17]),
    area("plot-front-west", "Front garden", "Vorgarten", "garden", [3.5, 11.15, 7.15, 17]),
    area("plot-path", "Path to the door", "Weg zur Haustür", "path", [7.15, 5.15, 8.4, 17]),
    area("plot-terrace", "Terrace", "Terrasse", "terrace", [8.4, 5.15, 14.15, 9]),
    area("plot-hedge", "Hedge", "Hecke", "planting", [8.4, 9, 14.15, 10]),
    area(
      "plot-front-east",
      "Lawn at the street",
      "Rasen an der Straße",
      "garden",
      [8.4, 10, 14.15, 17],
    ),
    area("plot-side-west", "Side garden", "Seitengarten", "garden", [-3, -0.15, -0.15, 17]),
    area("plot-side-east", "Side garden", "Seitengarten", "garden", [14.15, -0.15, 17, 17]),
    area("plot-garden", "Garden", "Garten", "garden", [-3, -8, 17, -0.15]),
  ];
  const furniture: Furniture[] = [
    gate("garden-gate", "plot-path", 7.25, 8.3, 17, "Gartentor"),
    gate("drive-gate", "plot-driveway", 0, 3.4, 17, "Einfahrtstor"),
    piece("lamp-post", "plot-front-west", "lanternPost", box(6.3, 16.2, 7.05, 16.7), 2.2, {
      element: "garden:lantern_post",
      variant: "lanterns_1",
    }),
    piece("terrace-table", "plot-terrace", "table", box(10.6, 6.6, 11.8, 7.4), 0.75, {
      name: "Terrassentisch",
    }),
    gardenSocket("garden-socket-terrace", "plot-terrace", 13.9, 5.2),
    piece("garden-tap", "plot-side-west", "gardenTap", box(-0.27, 3, -0.15, 3.08), 0.15, {
      name: "Wasseranschluss Garten",
      elevation: 0.6,
    }),
    piece("garden-bench", "plot-garden", "bench", box(5, -6.5, 6.5, -6), 0.8, {
      name: "Gartenbank",
    }),
    gardenSocket("garden-socket-garden", "plot-garden", 12, -0.3),
  ];
  return onPlot(house, rooms, furniture);
}

/**
 * A spare conduit through the garden, from the house to the pavilion, for
 * cables that come later (network, speakers): laid with the others, empty.
 */
function withConduit(house: House, by: Point): House {
  const at = (x: number, y: number) => ({ x: x + by.x, y: y + by.y });
  const conduit: Route = {
    id: "conduit-garden",
    kind: "conduit",
    floorId: "plot",
    points: [at(-0.45, 2), at(-2.5, 2), at(-2.5, -10)],
    height: -0.6,
    run: "ground",
    diameter: 0.05,
    content: "empty, spare for network and speaker cable",
  };
  return { ...house, routes: [...(house.routes ?? []), conduit] };
}

/** Its wallboxes told to the grid operator, as the electrician does when fitting them. */
function notified(house: House): House {
  const e = house.electrical;
  if (!e) return house;
  const circuits = e.circuits.map((c) => (c.use === "wallbox" ? { ...c, gridNotified: true } : c));
  return { ...house, electrical: { ...e, circuits } };
}

/** The family house with its plot, moved onto the plan, then equipped. */
function familyHome(name: LocalizedName): House {
  const built = withPlot(
    withRoof(raised(fromTemplate(familyHouse, name), 0.7), { "level-1": "attic" }),
  );
  const { house, by } = shiftOntoPlan(built);
  return withConduit(notified(equipHouse(house)), by);
}

type Named = readonly [ExampleHome["key"], unknown, LocalizedName];

/** Flats from openPlan3D's templates, each on one storey of a bigger building. */
const FLATS: readonly Named[] = [
  ["studio", studio, { en: "Example studio flat", de: "Beispiel 1-Zimmer-Wohnung" }],
  [
    "three-room-flat",
    threeRoom,
    { en: "Example three-room flat with balcony", de: "Beispiel 3-Zimmer-Wohnung mit Balkon" },
  ],
  ["four-room-flat", fourRoom, { en: "Example four-room flat", de: "Beispiel 4-Zimmer-Wohnung" }],
  [
    "four-room-flat-open",
    fourRoomOpen,
    { en: "Example open four-room flat", de: "Beispiel 4-Zimmer-Wohnung, offen" },
  ],
];

/** Single-storey houses from openPlan3D's templates, each with a roof and a plot. */
const HOUSES: readonly (readonly [...Named, (house: House) => House])[] = [
  [
    "bungalow",
    bungalow,
    { en: "Example bungalow", de: "Beispiel Bungalow" },
    (h) => bungalowPlot(withRoof(h)),
  ],
  [
    "l-bungalow",
    lBungalow,
    { en: "Example L-shaped bungalow", de: "Beispiel Winkelbungalow" },
    (h) => lBungalowPlot(withRoof(h, {}, L_OUTLINE)),
  ],
];

/** A bungalow with its roof and plot, moved onto the plan, then equipped. */
function bungalowHome(project: unknown, name: LocalizedName, plot: (house: House) => House): House {
  return equipHouse(shiftOntoPlan(plot(fromTemplate(project, name))).house);
}

/** The example homes, each a complete house. */
export function exampleHomes(): ExampleHome[] {
  const demo = createDemoHouse();
  const homes: ExampleHome[] = [
    { key: "demo-house", name: demo.building.name, house: withRoof(demo) },
    {
      key: "family-house",
      name: { en: "Example family house", de: "Beispiel Familienhaus" },
      house: familyHome({ en: "Example family house", de: "Beispiel Familienhaus" }),
    },
    {
      key: "two-room-flat",
      name: { en: "Example two-room flat", de: "Beispiel 2-Zimmer-Wohnung" },
      house: fromTemplate(flat, { en: "Example two-room flat", de: "Beispiel 2-Zimmer-Wohnung" }),
    },
    ...FLATS.map(([key, project, name]) => ({ key, name, house: fromTemplate(project, name) })),
    ...HOUSES.map(([key, project, name, plot]) => ({
      key,
      name,
      house: bungalowHome(project, name, plot),
    })),
  ];
  // equipHouse leaves an equipped house as it is: the family house is equipped already.
  return homes.map((h) => ({ ...h, house: unheatedAsMeant(equipHouse(h.house)) }));
}

/** Rooms that need no heating: outside (a balcony), or kept cool (#788). */
const COOL = /balkon|balcony|terrass|loggia|veranda|carport|garage/i;

/**
 * Rooms without heating where none is needed, accepted as meant (#788), as a
 * planner would: store rooms and the outside rooms (the demo house accepts its
 * unheated laundry and landing itself). Every other room has heating.
 */
function unheatedAsMeant(house: House): House {
  const meant = new Set(
    house.apartment.rooms
      .filter(
        (r) =>
          r.use === "storage" || COOL.test(`${localize(r.name, "de")} ${localize(r.name, "en")}`),
      )
      .map((r) => r.id),
  );
  return planChecks(house)
    .filter((c) => c.code === "room-unheated" && meant.has(c.ids[0] ?? ""))
    .reduce((next, check) => acceptFinding(next, check, "2026-01-01"), house);
}
