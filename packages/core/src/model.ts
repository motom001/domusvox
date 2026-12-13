/**
 * The DomusVox house model, version 0.1.
 *
 * The model has three levels with separate ownership (decision D25):
 * - building: the structure that stays (floors)
 * - apartment: the rooms of one home
 * - household: what belongs to the people living there (devices)
 *
 * Coordinates are in metres, measured from the top left corner of a floor
 * as seen on the floor plan (x to the right, y downwards).
 */
import type { HouseContact } from "./contacts.ts";
import type { WallLayer } from "./wall-buildup.ts";
import type { Electrical } from "./electrical.ts";
import type { Network } from "./network.ts";
import type { Zone } from "./zones.ts";
import type { PipeSystem } from "./pipes.ts";
import type { Route } from "./routes.ts";
import type { Riser } from "./risers.ts";
import type { Heating } from "./heating.ts";
import type { MemoryEntry } from "./memory.ts";
import type { Provenance } from "./measure-origin.ts";

import type { ApartmentExtent } from "./extent.ts";
import type { OutdoorArea, OutdoorKind, Site } from "./site.ts";

export const HOUSE_SCHEMA = "domusvox.house/0.1";

/** A plain name, or a name per language code (e.g. { en: "Kitchen", de: "Küche" }). */
export type LocalizedName = string | Readonly<Record<string, string>>;

/**
 * What a floor is: a basement, a full floor, an attic under the roof (lived
 * in or not), or the small top loft in the roof ridge ("Spitzboden"), which is
 * a level of its own but not for living. A plot ("Grundstück") is the ground
 * around the house as a level of its own: its "rooms" are the outside areas
 * (garden, paths, driveway, carport), with the house standing in them.
 */
export const FLOOR_KINDS = [
  "basement",
  "full",
  "attic",
  "attic-unused",
  "top-loft",
  "plot",
] as const;
export type FloorKind = (typeof FLOOR_KINDS)[number];

/** What a wall is built of, as far as it matters for radio and heat (#469). */
export const WALL_MATERIALS = [
  "drywall",
  "wood",
  "glass",
  "aerated_concrete",
  "brick",
  "sand_lime",
  "concrete",
  "metal",
] as const;
export type WallMaterial = (typeof WALL_MATERIALS)[number];

/** What the slab under a floor is built of (#469). */
export const SLAB_MATERIALS = ["concrete", "wood"] as const;
export type SlabMaterial = (typeof SLAB_MATERIALS)[number];

export interface Floor {
  readonly id: string;
  readonly name: LocalizedName;
  /** 0 is the ground floor, negative numbers are basements. */
  readonly level: number;
  /** What the floor is; a full floor (or a basement below ground) if missing. */
  readonly kind?: FloorKind;
  /** The slab under this floor (the ceiling of the one below); guessed as concrete if missing. */
  readonly slabMaterial?: SlabMaterial;
  /**
   * Height of its floor surface above the ground outside, in metres; below
   * zero for a basement. Missing: not known, the ground floor at ground level.
   */
  readonly elevation?: number;
}

/** Whether people live on a floor: not in a basement, an unused attic or the top loft. */
export function isLivingFloor(floor: Floor): boolean {
  const kind = floor.kind ?? (floor.level < 0 ? "basement" : "full");
  return kind === "full" || kind === "attic";
}

/** A usual storey, floor to floor, in metres: where a floor lies when its elevation is not known. */
export const USUAL_STOREY = 2.8;

/** Height of a floor's surface above the ground outside, in metres (see Floor.elevation). */
export function floorElevation(floor: Floor): number {
  return floor.elevation ?? floor.level * USUAL_STOREY;
}

/** Whether a floor is the plot around the house, not a storey of it. */
export function isPlotFloor(floor: Floor): boolean {
  return floor.kind === "plot";
}

/** The storeys of the house, without the plot around it. */
export function buildingFloors(house: House): Floor[] {
  return house.building.floors.filter((f) => !isPlotFloor(f));
}

/**
 * The house without the plot around it: its floors, areas, the pieces on them
 * and the lines in its ground left out. For views and exports that show only
 * the storeys, until they show the plot too.
 */
export function withoutPlot(house: House): House {
  const plot = new Set(house.building.floors.filter(isPlotFloor).map((f) => f.id));
  if (plot.size === 0) return house;
  const areas = new Set(house.apartment.rooms.filter((r) => plot.has(r.floorId)).map((r) => r.id));
  return {
    ...house,
    building: { ...house.building, floors: house.building.floors.filter((f) => !plot.has(f.id)) },
    apartment: {
      ...house.apartment,
      rooms: house.apartment.rooms.filter((r) => !areas.has(r.id)),
      ...(house.apartment.furniture
        ? { furniture: house.apartment.furniture.filter((f) => !areas.has(f.roomId)) }
        : {}),
      ...(house.apartment.walls
        ? { walls: house.apartment.walls.filter((w) => !plot.has(w.floorId)) }
        : {}),
      ...(house.apartment.openings
        ? { openings: house.apartment.openings.filter((o) => !plot.has(o.floorId)) }
        : {}),
    },
    ...(house.routes ? { routes: house.routes.filter((r) => !plot.has(r.floorId)) } : {}),
  };
}

/** Whether a room lies on the plot, outside the house (see isPlotFloor). */
export function isPlotRoom(house: House, room: Room): boolean {
  const floor = house.building.floors.find((f) => f.id === room.floorId);
  return floor !== undefined && isPlotFloor(floor);
}

/** Floors that sit inside the roof. */
export function isRoofFloor(floor: Floor): boolean {
  return floor.kind === "attic" || floor.kind === "attic-unused" || floor.kind === "top-loft";
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
}

/**
 * What a room is used for (#115), e.g. from the room type a scan app recognised.
 * It picks the floor (wood, tiles) in the 3D view and helps to describe the home.
 */
export const ROOM_USES = [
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
  "storage",
  "other",
  // The areas of the plot around the house (FloorKind "plot").
  "garden",
  "terrace",
  "path",
  "driveway",
  "carport",
  "planting",
] as const;
export type RoomUse = (typeof ROOM_USES)[number];

/** Uses of the areas outside, on the plot. */
export const OUTDOOR_USES_OF_ROOMS: ReadonlySet<RoomUse> = new Set([
  "garden",
  "terrace",
  "path",
  "driveway",
  "carport",
  "planting",
]);

/** Outside areas a person walks on: a lawn, a path, the terrace; not a bed full of shrubs. */
export const WALKABLE_USES: ReadonlySet<RoomUse> = new Set([
  "garden",
  "terrace",
  "path",
  "driveway",
  "carport",
]);

/**
 * How the ground of an outside area slopes: it rises by `rise` metres across
 * the area, towards `towards` degrees on the plan, clockwise from up (0 is
 * towards the top of the plan, 90 to the right).
 */
export interface GroundSlope {
  readonly rise: number;
  readonly towards: number;
}

export interface Room {
  readonly id: string;
  readonly floorId: string;
  readonly name: LocalizedName;
  /** What the room is used for, if known. */
  readonly use?: RoomUse;
  /** The room as a rectangle; for other shapes the rectangle around the outline. */
  readonly area: Rect;
  /** The real floor outline, one point per corner (e.g. from a room scan). */
  readonly outline?: readonly Point[];
  /**
   * For a scanned room: how far the plan is turned from the scan app's own frame,
   * in degrees clockwise. Lets a compass direction from the scan app be checked
   * against the house outline later.
   */
  readonly scanTurn?: number;
  /**
   * The room really reaches beyond the outline of the house (an oriel, a part
   * built out over the floor below), so the hint about it is not shown.
   */
  readonly overhang?: boolean;
  /** Where the measurements come from (D59): estimated, map, scan, plan or laser. */
  readonly provenance?: Provenance;
  /** An outside area on a slope (a "Hanggrundstück"): how its ground rises. */
  readonly slope?: GroundSlope;
}

/** A wall on the floor plan as its centre line. */
/**
 * A piece of furniture or a built-in appliance as a simple block: its footprint
 * on the floor plan and its height. No product, brand or colour (#115).
 */
export interface Furniture {
  readonly id: string;
  readonly roomId: string;
  /** What it is, in RoomPlan's words in lower camel case, e.g. "sofa", "bed", "storage", "washerDryer". */
  readonly category: string;
  /** Optional: the person's own name for it, e.g. "Fuse box cellar" (#456), as given in the plan editor. */
  readonly name?: string;
  /** Footprint corners on the floor plan, in metres. */
  readonly footprint: readonly Point[];
  /** Height in metres. */
  readonly height: number;
  /**
   * Optional: how high its underside hangs above the floor of its room, in
   * metres, e.g. a canopy over a raised front door. Missing: the usual height
   * of its element (a socket at 0.3 m), else on the floor.
   */
  readonly elevation?: number;
  /**
   * Optional: the element type from a package it shows, as "package:key", e.g.
   * "basis:sofa" (D50). Footprint and height stay the truth, so without the
   * package it is still drawn as a block.
   */
  readonly element?: string;
  /**
   * Optional: the catalogue id of the piece in the plan editor it was drawn in, e.g. openPlan3D's
   * "dining_chair" (#796). It goes back unchanged, so the editor shows the same piece again
   * instead of one guessed from the category.
   */
  readonly catalogId?: string;
  /** Optional: the chosen variant of that element, e.g. "mirror" fronts (#203). */
  readonly variant?: string;
  /** Optional: chosen colour per slot of that element, slot → option key, e.g. { front: "oak" }. */
  readonly colours?: Readonly<Record<string, string>>;
  /**
   * Optional: optional parts switched on or off against the element's default,
   * node → on, e.g. { backrest: false } for a stool without its backrest (#237).
   */
  readonly parts?: Readonly<Record<string, boolean>>;
  /**
   * Optional: tilt in degrees, 0 to 90 (#262). A turn about the piece's width
   * axis at its lower front edge, raising its back edge, e.g. a solar module on
   * a stand. The footprint stays the untilted one. The front is the side from
   * the first two footprint corners to the last two; see furnitureFacing.
   */
  readonly tilt?: number;
  /** Optional: what a solar module delivers and how it is mounted (#262). */
  readonly solar?: SolarModule;
  /**
   * Optional: height of the drain outlet (trap) above the floor in metres, for
   * a sink, toilet, shower, bathtub or washing machine (#753). Missing means
   * the usual height of its kind (DRAIN_FIXTURES).
   */
  readonly drainHeight?: number;
}

/** How a solar module is mounted (#262). */
export const SOLAR_MOUNTINGS = ["stand", "roof", "railing", "facade"] as const;
export type SolarMounting = (typeof SOLAR_MOUNTINGS)[number];

/** A solar module's data for a yield forecast (#262, #263). */
export interface SolarModule {
  /** Peak power in watts peak (Wp). */
  readonly peakPower?: number;
  /** On a stand, flush on a roof, on a balcony railing or on a façade. */
  readonly mounting?: SolarMounting;
}

/**
 * The compass bearing the front of a piece faces, in degrees (0 north, 90
 * east), from its footprint on the north-up plan: the way from the first two
 * corners to the last two. For a tilted solar module this is its azimuth.
 */
export function furnitureFacing(furniture: Pick<Furniture, "footprint">): number | undefined {
  const [a, b, c, d] = furniture.footprint;
  if (!a || !b || !c || !d) return undefined;
  const dx = (c.x + d.x - a.x - b.x) / 2;
  const dy = (c.y + d.y - a.y - b.y) / 2;
  if (Math.hypot(dx, dy) < 1e-9) return undefined;
  // Plan y grows to the south, so north is -y.
  const bearing = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return Math.round((((bearing % 360) + 360) % 360) * 10) / 10;
}

export function furnitureInRoom(house: House, roomId: string): Furniture[] {
  return (house.apartment.furniture ?? []).filter((f) => f.roomId === roomId);
}

export interface Wall {
  readonly id: string;
  readonly floorId: string;
  /** The rooms this wall bounds (one, or two for a wall between rooms). */
  readonly roomIds: readonly string[];
  readonly start: Point;
  readonly end: Point;
  /** In metres; 0 or missing if unknown (room scans often do not measure it). */
  readonly thickness?: number;
  readonly height?: number;
  /** What it is built of; guessed from thickness and position if missing (#469). */
  readonly material?: WallMaterial;
  /**
   * Drawn along the measured outline: an editor that knows locking (openPlan3D)
   * gets it locked against moving, so the outline stays as measured.
   */
  readonly locked?: boolean;
  /**
   * Thermal transmittance in W/m²K (IFC ThermalTransmittance), e.g. from the
   * energy certificate. Without it the year of construction gives a rough one (#485).
   */
  readonly uValue?: number;
  /**
   * The layers of the wall from inside to outside (#570), e.g. plaster, brick,
   * insulation. Without a uValue, the U-value follows from them.
   */
  readonly layers?: readonly WallLayer[];
  /** Where the measurements come from (D59): estimated, map, scan, plan or laser. */
  readonly provenance?: Provenance;
}

export const OPENING_KINDS = ["door", "window", "opening"] as const;
/** A building part in a wall. Sensors on it are devices of kind "window" or "door". */
export type OpeningKind = (typeof OPENING_KINDS)[number];

/** How a door opens: one leaf, two leaves, sliding and the like (#796); one leaf if missing. */
export const DOOR_LEAVES = [
  "single",
  "double",
  "sliding",
  "french",
  "pocket",
  "bifold",
  "garage",
] as const;
export type DoorLeaf = (typeof DOOR_LEAVES)[number];

export interface Opening {
  readonly id: string;
  readonly floorId: string;
  readonly kind: OpeningKind;
  /** The wall the opening sits in. */
  readonly wallId?: string;
  readonly roomIds: readonly string[];
  /** Both ends of the opening along its wall. */
  readonly start: Point;
  readonly end: Point;
  readonly height?: number;
  /** Height of the lower edge above the floor (windows). */
  readonly sillHeight?: number;
  /** Doors and windows: which end the hinge is at; the start if missing. */
  readonly hinge?: "start" | "end";
  /** Doors and windows: the side the leaf opens to, looking from start to end; left if missing. */
  readonly swing?: "left" | "right";
  /** Doors: how it opens; a wide terrace door slides or has two leaves (#796). */
  readonly leaf?: DoorLeaf;
  /** Where the measurements come from (D59): estimated, map, scan, plan or laser. */
  readonly provenance?: Provenance;
}

/**
 * What a device is. Windows, doors and gates stand for their contact sensors
 * (a garage door is a door), shutters for roller shutters or blinds that move up and down.
 * Cameras show where they look; their live picture opens from their stream address.
 * Doorbells (#264) are bell pushes and intercoms: they say when someone rings.
 * Fans (#483) are extract fans, decentral fans and ventilation units: they run
 * or not, at a speed. Humidity sensors measure the relative humidity of their room.
 * Thermostats (#479) are thermostat heads on radiators and room thermostats:
 * they measure the room and hold a set temperature.
 * Soil sensors (#491) sit in a bed or lawn and measure soil moisture. Valves are
 * watering valves at a tap (#491) and the valve actuators on an underfloor
 * heating manifold (#479): open or closed.
 * Locks (#236) are electric door locks on their door: locked, unlocked or jammed.
 * Plugs (#230) are smart plugs, on or off; attached to the appliance plugged in
 * (a fan heater, say), which then counts before leaving.
 * Motion sensors (#194) say whether someone moves in the room; they only show.
 * Alarms (#244) are smoke, carbon monoxide, gas, heat and water leak alarms on
 * their alarm object: quiet or sounding, and whether the battery is low.
 * Speakers (#240) play music or speak, on the speaker placed as furniture.
 * Power meters (#658) measure watts: the grid meter, a solar inverter, a home
 * battery; the fuse box's single-line diagram shows which way power flows.
 */
export const DEVICE_KINDS = [
  "light",
  "window",
  "door",
  "gate",
  "shutter",
  "temperature",
  "camera",
  "doorbell",
  "fan",
  "humidity",
  "thermostat",
  "soil",
  "valve",
  "lock",
  "alarm",
  "plug",
  "speaker",
  "motion",
  "power",
  // A device of a kind DomusVox does not know yet (#194): shown with a neutral
  // icon and, where the system says, on or off; never a button.
  "other",
] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

export interface Device {
  readonly id: string;
  /**
   * The room it is in, or an outdoor area of the site (garden, terrace,
   * balcony, parking) for a device outside (#614). Ids are unique in the
   * whole house, so one field names both.
   */
  readonly roomId: string;
  readonly kind: DeviceKind;
  readonly name: LocalizedName;
  /** Position on the floor plan in metres. Defaults to the middle of what it is attached to, else the room centre. */
  readonly position?: Point;
  /**
   * Windows, doors and gates: the part the sensor sits on, as the id of an
   * opening or of a piece of furniture (a garden gate placed as furniture).
   * The plan then draws that part open, tilted or closed.
   * Cameras: the camera placed as furniture, which shows where it looks.
   * Doorbells: the door (an opening) or the bell push or mailbox column
   * placed as furniture; a camera on the same part shows who rings.
   * Lights: the light fitting they sit in; shutters: their window.
   * Temperature sensors sit on nothing.
   */
  readonly attachedTo?: string;
  /**
   * Cameras: where the live picture is, as an http(s) or rtsp address.
   * It stays in the home's own data; tapping the camera opens it.
   */
  readonly stream?: string;
  /**
   * Door contacts on a door inside the house: it still counts before leaving
   * (#733), say the door to the cellar stairs. Doors to the outside always count.
   */
  readonly beforeLeaving?: boolean;
}

/**
 * A stair between two floors (#772): its walking line from the foot on the
 * lower floor to the head on the floor it leads to, in metres on the plan.
 * Enough to walk the house across floors; how it looks stays in openPlan3D.
 */
export interface Stair {
  readonly id: string;
  /** The floor its foot stands on. */
  readonly floorId: string;
  /** The floor it leads up to. */
  readonly toFloorId: string;
  /** Where the walking line starts at the bottom and ends at the top. */
  readonly foot: Point;
  readonly head: Point;
  /** Length of the walking line on the plan, in metres, landings included. */
  readonly run: number;
  /** Clear width, in metres. */
  readonly width?: number;
  /**
   * How it lies on the plan, as a plan editor draws it: its shape, the middle
   * of its footprint, its turn in degrees and its depth in metres, mirrored or
   * not. Missing: a straight flight from foot to head.
   */
  readonly layout?: StairLayout;
}

/** The shapes a stair takes on the plan. */
export const STAIR_SHAPES = ["straight", "l-shaped", "u-shaped", "winder", "spiral"] as const;
export type StairShape = (typeof STAIR_SHAPES)[number];

export interface StairLayout {
  readonly shape: StairShape;
  readonly center: Point;
  readonly rotation: number;
  readonly depth: number;
  readonly flipped?: boolean;
}

export interface House {
  readonly schema: typeof HOUSE_SCHEMA;
  readonly building: {
    readonly name: LocalizedName;
    readonly floors: readonly Floor[];
    /** Where the house stands and its outline, from public data (optional). */
    readonly site?: Site;
    /** Year of construction (IFC YearOfConstruction); a rough guide to how the walls are built (#485). */
    readonly built?: number;
    /** Layers of the outside walls from inside to outside, for walls without their own (#570). */
    readonly outsideWallLayers?: readonly WallLayer[];
    /** The stairs between the floors (#772), as drawn in openPlan3D. */
    readonly stairs?: readonly Stair[];
  };
  readonly apartment: {
    /** The floors this home spans; all floors of the building if missing (a whole house). */
    readonly floorIds?: readonly string[];
    /** Where on those floors the apartment lies, roughly; the whole floor if missing. */
    readonly extent?: ApartmentExtent;
    readonly rooms: readonly Room[];
    /** Walls and openings are optional; without them the plan shows rooms as shapes. */
    readonly walls?: readonly Wall[];
    readonly openings?: readonly Opening[];
    /** Furniture and built-in appliances, e.g. from a room scan; drawn as simple blocks. */
    readonly furniture?: readonly Furniture[];
  };
  readonly household: {
    readonly devices: readonly Device[];
    /**
     * Percent at or below which a device's battery counts as weak (#735),
     * where the system has no "battery low" of its own; 20 if missing.
     */
    readonly batteryLowAt?: number;
  };
  /**
   * What the house remembers about its parts (#406): maintenance, links to
   * documents and notes. Kept apart from building and apartment, so a handover
   * of the plan does not take private notes along.
   */
  readonly memory?: readonly MemoryEntry[];
  /**
   * The fuse box and its circuits (#440): distribution boards with their rows
   * and modules, circuits with breaker, cable and what they feed, and which
   * switch switches which lights.
   */
  readonly electrical?: Electrical;
  /**
   * The home network (#468): routers, switches and access points with their
   * Wi-Fi radios, and which port is connected to which.
   */
  readonly network?: Network;
  /**
   * Flats and other zones (#499): rooms grouped into a flat, also across
   * floors, and what the flats share. Missing: the house is one zone.
   */
  readonly zones?: readonly Zone[];
  /**
   * Drinking water (#557): house entry, meter, valves, water heater and
   * outlets, and which pipe feeds what (the connection stage of #464).
   */
  readonly water?: PipeSystem;
  /** Gas (#557): house entry, meter, gas cocks and appliances, and which pipe feeds what. */
  readonly gas?: PipeSystem;
  /**
   * Service lines drawn in the plan editor (#555): cables, pipes, ducts and
   * conduits with where they run, each optionally naming the connection it
   * carries (the route stage of #464).
   */
  readonly routes?: readonly Route[];
  /**
   * Upright pipes and ducts through the floors (openPlan3D fork #340), such
   * as a waste water stack, with where lines join them on each floor.
   */
  readonly risers?: readonly Riser[];
  /**
   * The heating (#477, #478): heat sources, circuits, manifolds with their
   * outlets and the underfloor, wall and ceiling heating of rooms.
   */
  readonly heating?: Heating;
  /**
   * Topics switched on for everyone in this home (D65): electrical, water,
   * network … A new home has none; hiding a topic switches nothing off.
   */
  readonly topics?: readonly string[];
  /**
   * Who to call (#666): contacts from the person's directory in a role of
   * this home, each with a copy of name and number for the box sticker.
   */
  readonly contacts?: readonly HouseContact[];
  /**
   * Findings of the plan check accepted as meant (#752). Each stays quiet
   * while the place it is about looks as it did when it was accepted.
   */
  readonly acceptedFindings?: readonly AcceptedFinding[];
}

/** A finding of the plan check the person said is meant so (#752). */
export interface AcceptedFinding {
  /** Which finding: what it is and where (`PlanCheck.key`). */
  readonly key: string;
  /** Fingerprint of its place when accepted (`PlanCheck.at`). */
  readonly at: string;
  /** Day it was accepted, ISO 8601. */
  readonly on?: string;
}

/** Returns the name in the requested language, falling back to English, then to any name. */
export function localize(name: LocalizedName, language: string): string {
  if (typeof name === "string") return name;
  return name[language] ?? name.en ?? Object.values(name)[0] ?? "";
}

export function roomsOnFloor(house: House, floorId: string): Room[] {
  return house.apartment.rooms.filter((room) => room.floorId === floorId);
}

export function devicesInRoom(house: House, roomId: string): Device[] {
  return house.household.devices.filter((device) => device.roomId === roomId);
}

/** The outdoor area (garden, terrace …) with this id, if the site has one (#614). */
export function outdoorAreaOf(house: House, id: string): OutdoorArea | undefined {
  return house.building.site?.outdoor?.find((area) => area.id === id);
}

/** A device placed in the garden, on the terrace or another outdoor area, not in a room (#614). */
export function isOutside(house: House, device: Device): boolean {
  return outdoorAreaOf(house, device.roomId) !== undefined;
}

/**
 * The house with an outdoor area of this kind, so a device can be placed
 * there (#614): an existing one of the kind is kept, else a private one is
 * added with the kind as its id. Without a site there is nowhere to add it.
 */
export function withOutdoorArea(
  house: House,
  kind: OutdoorKind,
): { house: House; id: string } | undefined {
  const site = house.building.site;
  if (!site) return undefined;
  const had = site.outdoor?.find((area) => area.kind === kind);
  if (had) return { house, id: had.id };
  const taken = new Set([
    ...house.building.floors.map((f) => f.id),
    ...house.apartment.rooms.map((r) => r.id),
    ...(site.outdoor ?? []).map((a) => a.id),
  ]);
  let id: string = kind;
  for (let n = 2; taken.has(id); n++) id = `${kind}-${n}`;
  const area: OutdoorArea = { id, kind, use: "private" };
  return {
    house: {
      ...house,
      building: { ...house.building, site: { ...site, outdoor: [...(site.outdoor ?? []), area] } },
    },
    id,
  };
}

/** Floors sorted from the top down, as people read a house. */
export function floorsTopDown(house: House): Floor[] {
  return [...house.building.floors].sort((a, b) => b.level - a.level);
}

/** The extent of all rooms on a floor, used to scale the floor plan. */
export function floorExtent(house: House, floorId: string): { width: number; depth: number } {
  let width = 0;
  let depth = 0;
  for (const room of roomsOnFloor(house, floorId)) {
    width = Math.max(width, room.area.x + room.area.width);
    depth = Math.max(depth, room.area.y + room.area.depth);
  }
  return { width, depth };
}

/**
 * Position of a device on the floor plan: its own, else the middle of the part
 * it sits on, else the room centre. Several devices without a place in one
 * room stand one below the other around the centre, so none hides another.
 */
export function devicePosition(house: House, device: Device): Point {
  if (device.position) return device.position;
  const part = device.attachedTo ? partById(house, device.attachedTo) : undefined;
  if (part) return middleOf(part);
  const room = house.apartment.rooms.find((r) => r.id === device.roomId);
  if (!room) return { x: 0, y: 0 };
  const loose = house.household.devices.filter(
    (d) =>
      d.roomId === device.roomId && !d.position && !(d.attachedTo && partById(house, d.attachedTo)),
  );
  const i = Math.max(
    0,
    loose.findIndex((d) => d.id === device.id),
  );
  const step = Math.min(0.8, room.area.depth / (loose.length + 1));
  return {
    x: room.area.x + room.area.width / 2,
    y: room.area.y + room.area.depth / 2 + (i - (loose.length - 1) / 2) * step,
  };
}

/** The outline of a room: its real shape, or the corners of its rectangle. */
export function roomOutline(room: Room): readonly Point[] {
  if (room.outline && room.outline.length >= 3) return room.outline;
  const { x, y, width, depth } = room.area;
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + depth },
    { x, y: y + depth },
  ];
}

/** The rectangle around a set of points, e.g. to derive Room.area from an outline. */
export function boundingRect(points: readonly Point[]): Rect {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, depth: Math.max(...ys) - y };
}

export function wallsOnFloor(house: House, floorId: string): Wall[] {
  return (house.apartment.walls ?? []).filter((wall) => wall.floorId === floorId);
}

export function openingsOnFloor(house: House, floorId: string): Opening[] {
  return (house.apartment.openings ?? []).filter((opening) => opening.floorId === floorId);
}

/** A window, door or gate that can stand open: an opening in a wall or a gate placed as furniture. */
export type MovablePart =
  | { readonly type: "opening"; readonly opening: Opening }
  | { readonly type: "furniture"; readonly furniture: Furniture };

/** The opening or piece of furniture with this id, if there is one. */
export function partById(house: House, id: string): MovablePart | undefined {
  const opening = house.apartment.openings?.find((o) => o.id === id);
  if (opening) return { type: "opening", opening };
  const furniture = house.apartment.furniture?.find((f) => f.id === id);
  return furniture ? { type: "furniture", furniture } : undefined;
}

function middleOf(part: MovablePart): Point {
  if (part.type === "opening") {
    const { start, end } = part.opening;
    return { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  }
  const f = part.furniture.footprint;
  return {
    x: f.reduce((sum, p) => sum + p.x, 0) / f.length,
    y: f.reduce((sum, p) => sum + p.y, 0) / f.length,
  };
}

/**
 * One leaf of a door, window or gate on the plan: it turns about `hinge`,
 * reaches `tip` when closed and swings towards `towards` (a unit vector).
 */
export interface Leaf {
  readonly hinge: Point;
  readonly tip: Point;
  readonly towards: Point;
}

/** Gates wider than this have two leaves that meet in the middle. */
const DOUBLE_GATE = 2;

/**
 * The leaves of a window, door or gate. An opening has one, on its hinge and
 * swing side; a gate placed as furniture lies along its footprint's first
 * edge and gets two leaves when it is wider than 2 m. An opening that does
 * not say its swing side opens towards `inside` when given (e.g. its room's
 * middle), as windows and most doors do.
 */
export function leavesOf(part: MovablePart, inside?: Point): Leaf[] {
  const unit = (v: Point) => {
    const l = Math.hypot(v.x, v.y) || 1;
    return { x: v.x / l, y: v.y / l };
  };
  if (part.type === "opening") {
    const { start, end, hinge, swing } = part.opening;
    const d = unit({ x: end.x - start.x, y: end.y - start.y });
    // "right" is the wall normal (-dy, dx), as openPlan3D's "opens inward".
    const right = { x: -d.y, y: d.x };
    const inward =
      inside !== undefined && (inside.x - start.x) * right.x + (inside.y - start.y) * right.y > 0;
    const opensRight = swing === undefined ? inward : swing === "right";
    const towards = opensRight ? right : { x: d.y, y: -d.x };
    return hinge === "end"
      ? [{ hinge: end, tip: start, towards }]
      : [{ hinge: start, tip: end, towards }];
  }
  const [p0, p1, p2, p3] = part.furniture.footprint;
  if (!p0 || !p1 || !p2 || !p3) return [];
  const a = { x: (p0.x + p3.x) / 2, y: (p0.y + p3.y) / 2 };
  const b = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const towards = unit({ x: p3.x - p0.x, y: p3.y - p0.y });
  if (Math.hypot(b.x - a.x, b.y - a.y) <= DOUBLE_GATE) return [{ hinge: a, tip: b, towards }];
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return [
    { hinge: a, tip: middle, towards },
    { hinge: b, tip: middle, towards },
  ];
}

/**
 * Where a leaf's tip is when it stands open by `degrees` (0 closed, 90 square
 * to the wall), turned about its hinge towards its swing side.
 */
export function leafTip(leaf: Leaf, degrees: number): Point {
  const rad = (Math.max(0, Math.min(180, degrees)) * Math.PI) / 180;
  const along = { x: leaf.tip.x - leaf.hinge.x, y: leaf.tip.y - leaf.hinge.y };
  const length = Math.hypot(along.x, along.y);
  const ux = along.x / (length || 1);
  const uy = along.y / (length || 1);
  return {
    x: leaf.hinge.x + length * (ux * Math.cos(rad) + leaf.towards.x * Math.sin(rad)),
    y: leaf.hinge.y + length * (uy * Math.cos(rad) + leaf.towards.y * Math.sin(rad)),
  };
}

/** How far a window, door or gate may have moved for its sensor to follow it. */
const REATTACH_DISTANCE = 1;

/**
 * Keeps sensors on their windows, doors and gates when the plan changes: a
 * sensor whose part is gone moves to the nearest part of the same kind within
 * 1 m (an opening read in again gets a new id), or else stays where its part
 * was, without the link. `before` is the house the links were made in.
 */
export function reattachSensors(before: House, after: House): House {
  const devices = after.household.devices.map((device) => {
    if (!device.attachedTo || partById(after, device.attachedTo)) return device;
    const { attachedTo, ...rest } = device;
    const old = partById(before, attachedTo);
    if (!old) return rest;
    const at = middleOf(old);
    const kindOf = (p: MovablePart) => (p.type === "opening" ? p.opening.kind : "furniture");
    const floorOf = (house: House, p: MovablePart) =>
      p.type === "opening"
        ? p.opening.floorId
        : house.apartment.rooms.find((r) => r.id === p.furniture.roomId)?.floorId;
    const candidates: MovablePart[] = [
      ...(after.apartment.openings ?? []).map((opening) => ({ type: "opening" as const, opening })),
      ...(after.apartment.furniture ?? []).map((furniture) => ({
        type: "furniture" as const,
        furniture,
      })),
    ].filter((p) => kindOf(p) === kindOf(old) && floorOf(after, p) === floorOf(before, old));
    let best: { id: string; distance: number } | undefined;
    for (const p of candidates) {
      const m = middleOf(p);
      const distance = Math.hypot(m.x - at.x, m.y - at.y);
      const id = p.type === "opening" ? p.opening.id : p.furniture.id;
      if (distance <= REATTACH_DISTANCE && (!best || distance < best.distance))
        best = { id, distance };
    }
    if (best) return { ...rest, attachedTo: best.id };
    return rest.position ? rest : { ...rest, position: at };
  });
  const changed = devices.some((d, i) => d !== after.household.devices[i]);
  return changed ? { ...after, household: { ...after.household, devices } } : after;
}
