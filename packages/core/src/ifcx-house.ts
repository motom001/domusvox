/**
 * The DomusVox house model as IFCX layers (decision D57, #344).
 *
 * - "built": project → site → building → storeys → spaces and walls; doors
 *   and windows are children of their wall, as in the official Hello Wall.
 *   A wall is its axis plus `Width` and `Height`; the body mesh is derived
 *   from them and marked so (`domusvox::derived`), with a fingerprint of
 *   values and mesh to tell later which one another program changed.
 * - "furnishing": furniture as children of the spaces.
 * - "smart home": devices as children of the spaces.
 * - "memory": the house memory (#406) as children of the part they are
 *   about: maintenance as `IfcTask`, links to documents as
 *   `IfcDocumentReference` (with `Location`), notes without a class.
 * - "electrical": the fuse box (#440): IfcElectricDistributionBoard in its
 *   space, its modules (IfcProtectiveDevice, IfcSwitchingDevice …) and
 *   IfcDistributionCircuit as children; links named after Brick/223P:
 *   `domusvox::feeds` (board → module → circuit → part) and
 *   `domusvox::controls` (switch → lights).
 * - "network": the home network (#468): routers, switches and access points
 *   as IfcCommunicationsAppliance in their space, links between them as
 *   children of the building (IfcCableSegment for cables) with Brick
 *   `domusvox::connectsTo` naming both ends; radios in `domusvox::network`.
 * - "routes": service lines drawn in the editor (#555) as IfcCableSegment,
 *   IfcPipeSegment, IfcDuctSegment or IfcCableCarrierSegment in their
 *   storey, the line itself in `domusvox::route` (plan metres, height above
 *   the floor) and `domusvox::carries` naming the connection id.
 * - "heating": the heating (#478): heat sources (IfcBoiler, IfcHeatExchanger,
 *   IfcSpaceHeater …) and manifolds (IfcPipeFitting JUNCTION) in their space,
 *   circuits as IfcDistributionCircuit and heating surfaces as IfcSpaceHeater
 *   in their room; links as Brick `domusvox::feeds`, values in
 *   `domusvox::heating`.
 * - "water" and "gas" (#557): house entry, meter, valves, water heater and
 *   outlets (IfcPipeFitting, IfcFlowMeter, IfcValve, IfcFilter, IfcTank)
 *   in their space, pipes as IfcPipeSegment children of the building with
 *   `domusvox::feeds` naming the end they feed; all in `domusvox::pipes`.
 * - "domusvox": the house as DomusVox keeps it (`domusvox::house` on the
 *   project), for what IFCX has no place for: a door's swing, the site from
 *   the address search. Other programs can ignore it; DomusVox reads the
 *   other layers over it (ifcxToHouse). Left out of a file for others.
 *
 * Paths are stable UUIDs computed from the DomusVox ids, so the same house
 * always gives the same paths and layers from different sources meet.
 * Coordinates: metres, x east, y north (plan y points south), z up.
 */
import { DEFAULT_WALL_HEIGHT } from "./glb.ts";
import { MEASURE_ORIGINS, type Provenance } from "./measure-origin.ts";
import { IFC_ROOF_TYPES, roofShapeOf } from "./roof.ts";
import {
  ifcxLayer,
  type IfcxFile,
  type IfcxNode,
  type IfcxSchemas,
  type IfcxValueDescription,
} from "./ifcx.ts";
import { WHOLE_HOUSE, memoryOf, type DocumentTarget } from "./memory.ts";
import { MODULE_IFC, electricalOf } from "./electrical.ts";
import { networkIfc, storedNetworkOf } from "./network.ts";
import { fittingIfc, pipesOf, type PipeTrade } from "./pipes.ts";
import { ROUTE_IFC } from "./routes.ts";
import { HEAT_SOURCE_IFC, heatingOf } from "./heating.ts";
import {
  localize,
  roomOutline,
  type Device,
  type DeviceKind,
  type Furniture,
  type House,
  type Opening,
  type Point,
  type Wall,
} from "./model.ts";

/** Height from one storey's floor to the next, when nothing better is known. */
export const DEFAULT_STOREY_HEIGHT = 2.8;
/** Wall width when a scan did not measure it. */
export const DEFAULT_WALL_WIDTH = 0.1;
const DOOR_HEIGHT = 2.0;
const WINDOW_SILL = 0.9;
const WINDOW_HEIGHT = 1.2;

const IFC_CLASS = "https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/class/";

const S = (dataType: IfcxValueDescription["dataType"], extra = {}): IfcxValueDescription => ({
  dataType,
  ...extra,
});
const list = (value: IfcxValueDescription) => S("Array", { arrayRestrictions: { value } });
const object = (values: Record<string, IfcxValueDescription>) => ({
  value: S("Object", { objectRestrictions: { values } }),
});
const point3 = list(S("Real"));

/**
 * The standard schemas DomusVox writes, mirrored from ifcx.dev (ifc, prop
 * and usd, alpha versions). Kept here so checks work offline; the files still
 * import the originals.
 */
export const IFCX_STANDARD_SCHEMAS: IfcxSchemas = {
  "bsi::ifc::class": object({ code: S("String"), uri: S("String") }),
  "bsi::ifc::prop::Name": { value: S("String") },
  "bsi::ifc::prop::IsExternal": { value: S("Boolean") },
  "bsi::ifc::prop::Width": { value: S("Real") },
  "bsi::ifc::prop::Height": { value: S("Real") },
  "bsi::ifc::prop::IsMilestone": { value: S("Boolean") },
  "bsi::ifc::prop::PredefinedType": { value: S("String") },
  "bsi::ifc::prop::Location": { value: S("String") },
  "bsi::ifc::prop::NominalCurrent": { value: S("Real") },
  "bsi::ifc::prop::ThermalTransmittance": { value: S("Real") },
  "bsi::ifc::prop::YearOfConstruction": { value: S("String") },
  "bsi::ifc::presentation::diffuseColor": { value: list(S("Real")) },
  "bsi::ifc::presentation::opacity": { value: S("Real") },
  "usd::usdgeom::mesh": object({ points: list(point3), faceVertexIndices: list(S("Integer")) }),
  "usd::usdgeom::basiscurves": object({ points: list(point3) }),
  "usd::usdgeom::visibility": object({ visibility: S("String") }),
  "usd::xformop": object({ transform: list(list(S("Real"))) }),
};

/** DomusVox's own attributes: only what no standard attribute covers (D57). */
export const DOMUSVOX_SCHEMAS: IfcxSchemas = {
  "domusvox::id": { value: S("String") },
  "domusvox::name": { value: S("Object") },
  "domusvox::room": object({ use: S("String") }),
  "domusvox::derived": object({ from: list(S("String")) }),
  "domusvox::fingerprint": object({ values: S("String"), mesh: S("String") }),
  "domusvox::package": object({
    element: S("String"),
    variant: S("String", { optional: true }),
    /** Chosen colour per slot, slot → option key (#203). */
    colours: S("Object", { optional: true }),
    /** Optional parts switched on or off, node → on (#237). */
    parts: S("Object", { optional: true }),
  }),
  "domusvox::device": object({ kind: S("String") }),
  "domusvox::house": { value: S("Object") },
  /** The roof's shape (OpenStreetMap names) and measures; IfcRoof and PredefinedType carry the standard part. */
  "domusvox::roof": object({
    shape: S("String"),
    pitch: S("Real", { optional: true }),
    upperPitch: S("Real", { optional: true }),
    overhang: S("Real", { optional: true }),
    color: S("String", { optional: true }),
  }),
  /** A house memory entry as DomusVox keeps it (#406); Name and class carry the standard part. */
  "domusvox::memory": { value: S("Object") },
  /** A board, module, circuit or switch link as DomusVox keeps it (#440), with its IFC predefined type. */
  "domusvox::electrical": object({
    part: S("String"),
    predefinedType: S("String", { optional: true }),
    value: S("Object"),
  }),
  /** Brick/223P "feeds": the paths this part feeds. */
  "domusvox::feeds": { value: list(S("String")) },
  /** A network device or link as DomusVox keeps it (#468), with its IFC predefined type. */
  "domusvox::network": object({
    part: S("String"),
    predefinedType: S("String", { optional: true }),
    value: S("Object"),
  }),
  /** A drawn service line as DomusVox keeps it (#555), with its IFC predefined type. */
  "domusvox::route": object({
    predefinedType: S("String", { optional: true }),
    value: S("Object"),
  }),
  /** The id of the connection a route carries (connectionsOf, #464). */
  "domusvox::carries": { value: S("String") },
  /** A heating part as DomusVox keeps it (#478), with its IFC predefined type. */
  "domusvox::heating": object({
    part: S("String"),
    predefinedType: S("String", { optional: true }),
    value: S("Object"),
  }),
  /** A water or gas fitting or pipe as DomusVox keeps it (#557), with its IFC predefined type. */
  "domusvox::pipes": object({
    part: S("String"),
    predefinedType: S("String", { optional: true }),
    value: S("Object"),
  }),
  /** Brick "connectsTo": the devices a network link connects. */
  "domusvox::connectsTo": { value: list(S("String")) },
  /** A flat or other zone as DomusVox keeps it (#499); IfcZone and Name carry the standard part. */
  "domusvox::zone": object({ kind: S("String"), value: S("Object") }),
  /** IfcRelAssignsToGroup: the spaces a zone groups. */
  "domusvox::groups": { value: list(S("String")) },
  /** The stairs between the floors, as walking lines (#772). */
  "domusvox::stairs": { value: list(S("Object")) },
  /** Brick "controls": the lights a switch switches. */
  "domusvox::controls": { value: list(S("String")) },
  "domusvox::origin": object({
    origin: S("Enum", { enumRestrictions: { options: [...MEASURE_ORIGINS] } }),
    accuracy: S("Real", { optional: true }),
    at: S("String", { optional: true }),
  }),
};

/** Where a part's measurements come from (D59); estimated when nobody said. */
const origin = (provenance: Provenance | undefined) => ({
  "domusvox::origin": provenance ?? { origin: "estimated" },
});

export interface HouseLayers {
  readonly built: IfcxFile;
  readonly furnishing: IfcxFile;
  readonly smartHome: IfcxFile;
  /** The house memory (#406): maintenance as IfcTask, documents as IfcDocumentReference. */
  readonly memory: IfcxFile;
  /** The fuse box and circuits (#440). */
  readonly electrical: IfcxFile;
  /** The home network (#468). */
  readonly network: IfcxFile;
  /** Service lines drawn in the editor (#555). */
  readonly routes: IfcxFile;
  /** The heating (#478). */
  readonly heating: IfcxFile;
  /** Drinking water (#557). */
  readonly water: IfcxFile;
  /** Gas (#557). */
  readonly gas: IfcxFile;
  /** The house as DomusVox keeps it; only for DomusVox (see above). */
  readonly domusvox: IfcxFile;
}

/** The name of the layer that carries the house as DomusVox keeps it. */
export const DOMUSVOX_LAYER = "domusvox";

/** 128-bit FNV-1a over UTF-16 code units, enough for stable ids and change fingerprints; works in browsers. */
export function hash128(text: string): string {
  let h = 0x6c62272e07bb014262b821756295c58dn;
  const prime = 0x0000000001000000000000000000013bn;
  const mask = (1n << 128n) - 1n;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * prime) & mask;
  }
  return h.toString(16).padStart(32, "0");
}

/** A stable UUID-shaped path for a DomusVox id. */
export function ifcxPath(kind: string, id: string): string {
  const h = hash128(`domusvox:${kind}:${id}`);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const fingerprint = (value: unknown) => hash128(JSON.stringify(value)).slice(0, 12);
const ifcClass = (code: string) => ({ "bsi::ifc::class": { code, uri: IFC_CLASS + code } });
/** A child name: the id with only letters, digits and underscores. */
/** Lengths in metres, rounded to the millimetre: 0.9 stays 0.9, not 0.8999999999999999. */
const mm = (value: number) => Math.round(value * 1000) / 1000;
const childName = (prefix: string, id: string) => `${prefix}_${id.replace(/[^A-Za-z0-9_]/g, "_")}`;

interface MeshData {
  readonly points: number[][];
  readonly faceVertexIndices: number[];
}

/** A prism over a plan polygon from z0 to z1 (plan y south → IFCX y north). */
export function prism(polygon: readonly Point[], z0: number, z1: number): MeshData {
  const n = polygon.length;
  const points = [...polygon.map((p) => [p.x, -p.y, z0]), ...polygon.map((p) => [p.x, -p.y, z1])];
  const faceVertexIndices: number[] = [];
  for (let i = 1; i < n - 1; i++) faceVertexIndices.push(0, i + 1, i, n, n + i, n + i + 1);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faceVertexIndices.push(i, j, n + j, i, n + j, n + i);
  }
  return { points, faceVertexIndices };
}

/** The band of `width` along a→b, as four plan corners. */
function band(a: Point, b: Point, width: number): Point[] {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const nx = (-(b.y - a.y) / length) * (width / 2);
  const ny = ((b.x - a.x) / length) * (width / 2);
  return [
    { x: a.x + nx, y: a.y + ny },
    { x: b.x + nx, y: b.y + ny },
    { x: b.x - nx, y: b.y - ny },
    { x: a.x - nx, y: a.y - ny },
  ];
}

const DEVICE_CLASS: Record<DeviceKind, string> = {
  light: "IfcLightFixture",
  window: "IfcSensor",
  door: "IfcSensor",
  gate: "IfcSensor",
  shutter: "IfcActuator",
  temperature: "IfcSensor",
  camera: "IfcAudioVisualAppliance",
  doorbell: "IfcAlarm",
  fan: "IfcFan",
  humidity: "IfcSensor",
  thermostat: "IfcUnitaryControlElement",
  soil: "IfcSensor",
  // Watering valves and heating valve actuators alike (#491, #479).
  valve: "IfcValve",
  // An electric door lock (#236): IFC has no lock class; an actuator on the door.
  lock: "IfcActuator",
  // Smoke, CO, gas, heat and water leak alarms (#244).
  alarm: "IfcAlarm",
  // A smart plug (#230): an outlet that switches.
  plug: "IfcOutlet",
  // A motion or presence sensor (#194).
  motion: "IfcSensor",
  // Speakers that play music or speak (#240).
  speaker: "IfcAudioVisualAppliance",
  // A grid meter, solar inverter or battery's measurement (#658).
  power: "IfcFlowMeter",
  // A device of a kind DomusVox does not know yet (#194).
  other: "IfcDistributionControlElement",
};

const node = (
  path: string,
  attributes?: Record<string, unknown>,
  children?: Record<string, string>,
): IfcxNode => ({
  path,
  ...(children && Object.keys(children).length > 0 && { children }),
  ...(attributes && { attributes }),
});

function wallNodes(wall: Wall, z: number, openings: readonly Opening[]): IfcxNode[] {
  const path = ifcxPath("wall", wall.id);
  const width = wall.thickness && wall.thickness > 0 ? wall.thickness : DEFAULT_WALL_WIDTH;
  const height = wall.height ?? DEFAULT_WALL_HEIGHT;
  const axis = {
    points: [
      [wall.start.x, -wall.start.y, z],
      [wall.end.x, -wall.end.y, z],
    ],
  };
  const body = prism(band(wall.start, wall.end, width), z, z + height);
  const axisPath = ifcxPath("wall-axis", wall.id);
  const bodyPath = ifcxPath("wall-body", wall.id);
  const children: Record<string, string> = { Axis: axisPath, Body: bodyPath };
  for (const opening of openings) {
    children[childName(opening.kind === "window" ? "Window" : "Door", opening.id)] = ifcxPath(
      "opening",
      opening.id,
    );
  }
  return [
    node(
      path,
      {
        ...ifcClass("IfcWall"),
        "domusvox::id": wall.id,
        "bsi::ifc::prop::Width": width,
        "bsi::ifc::prop::Height": height,
        ...(wall.uValue === undefined
          ? {}
          : { "bsi::ifc::prop::ThermalTransmittance": wall.uValue }),
        ...(wall.layers && wall.layers.length > 0 && { "domusvox::layers": wall.layers }),
        ...origin(wall.provenance),
        "domusvox::fingerprint": {
          values: fingerprint([axis.points, width, height]),
          mesh: fingerprint(body),
        },
      },
      children,
    ),
    node(axisPath, { "usd::usdgeom::basiscurves": axis }),
    node(bodyPath, {
      "usd::usdgeom::mesh": body,
      "domusvox::derived": { from: ["Axis", "bsi::ifc::prop::Width", "bsi::ifc::prop::Height"] },
    }),
  ];
}

function openingNode(opening: Opening, z: number): IfcxNode {
  const window = opening.kind === "window";
  const sill = opening.sillHeight ?? (window ? WINDOW_SILL : 0);
  const height = opening.height ?? (window ? WINDOW_HEIGHT : DOOR_HEIGHT);
  const width = mm(Math.hypot(opening.end.x - opening.start.x, opening.end.y - opening.start.y));
  return node(ifcxPath("opening", opening.id), {
    ...ifcClass(window ? "IfcWindow" : "IfcDoor"),
    "domusvox::id": opening.id,
    "bsi::ifc::prop::Width": width,
    "bsi::ifc::prop::Height": height,
    ...origin(opening.provenance),
    "usd::usdgeom::mesh": prism(band(opening.start, opening.end, 0.3), z + sill, z + sill + height),
    "domusvox::derived": { from: ["bsi::ifc::prop::Width", "bsi::ifc::prop::Height"] },
  });
}

/** Furniture footprint corners a, b, …, d: a box placed by a transform of the unit cube. */
function furnitureNode(item: Furniture, z: number): IfcxNode {
  const [a, b, , d] = item.footprint;
  const at = a ?? { x: 0, y: 0 };
  const u = b ?? at;
  const v = d ?? at;
  return node(ifcxPath("furniture", item.id), {
    ...ifcClass("IfcFurniture"),
    "domusvox::id": item.id,
    "bsi::ifc::prop::Name": item.category,
    ...(item.element && {
      "domusvox::package": {
        element: item.element,
        ...(item.variant && { variant: item.variant }),
        ...(item.colours && Object.keys(item.colours).length > 0 && { colours: item.colours }),
        ...(item.parts && Object.keys(item.parts).length > 0 && { parts: item.parts }),
      },
    }),
    "usd::xformop": {
      transform: [
        [u.x - at.x, -(u.y - at.y), 0, 0],
        [v.x - at.x, -(v.y - at.y), 0, 0],
        [0, 0, item.height, 0],
        [at.x, -at.y, z, 1],
      ],
    },
    "usd::usdgeom::mesh": prism(
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: -1 },
        { x: 0, y: -1 },
      ],
      0,
      1,
    ),
  });
}

function deviceNode(device: Device, z: number): IfcxNode {
  return node(ifcxPath("device", device.id), {
    ...ifcClass(DEVICE_CLASS[device.kind]),
    "domusvox::id": device.id,
    "bsi::ifc::prop::Name": localize(device.name, "en"),
    "domusvox::name": typeof device.name === "string" ? { en: device.name } : device.name,
    "domusvox::device": { kind: device.kind },
    ...(device.position && {
      "usd::xformop": {
        transform: [
          [1, 0, 0, 0],
          [0, 1, 0, 0],
          [0, 0, 1, 0],
          [device.position.x, -device.position.y, z, 1],
        ],
      },
    }),
  });
}

/** The IFCX path of the part a memory entry is about. */
function memoryParent(house: House, about: string, building: string): string | undefined {
  if (about === WHOLE_HOUSE) return building;
  const has = (items: readonly { id: string }[] | undefined) =>
    (items ?? []).some((item) => item.id === about);
  if (has(house.apartment.rooms)) return ifcxPath("space", about);
  if (has(house.household.devices)) return ifcxPath("device", about);
  if (has(house.apartment.furniture)) return ifcxPath("furniture", about);
  if (has(house.apartment.walls)) return ifcxPath("wall", about);
  if (has(house.apartment.openings)) return ifcxPath("opening", about);
  if (has(house.building.floors)) return ifcxPath("storey", about);
  if (has(house.electrical?.boards)) return ifcxPath("board", about);
  return undefined;
}

/** The IFCX path of a room, piece of furniture or device. */
function partPath(house: House, id: string): string | undefined {
  if (house.apartment.rooms.some((r) => r.id === id)) return ifcxPath("space", id);
  if (house.apartment.furniture?.some((f) => f.id === id)) return ifcxPath("furniture", id);
  if (house.household.devices.some((d) => d.id === id)) return ifcxPath("device", id);
  return undefined;
}

function electricalNodes(house: House, building: string): IfcxNode[] {
  const e = electricalOf(house);
  const nodes: IfcxNode[] = [];
  const children = new Map<string, Record<string, string>>();
  const addChild = (parent: string, name: string, path: string) =>
    children.set(parent, { ...children.get(parent), [name]: path });
  const feeds = new Map<string, string[]>();
  const addFeed = (from: string | undefined, to: string) => {
    if (!from) return;
    const path = ifcxPath("module", from);
    feeds.set(path, [...(feeds.get(path) ?? []), to]);
  };
  const moduleIds = new Set(e.modules.map((m) => m.id));
  for (const board of e.boards) {
    const path = ifcxPath("board", board.id);
    const room = board.roomId ? partPath(house, board.roomId) : undefined;
    addChild(room ?? building, childName("Board", board.id), path);
    if (board.fedBy && moduleIds.has(board.fedBy)) addFeed(board.fedBy, path);
    nodes.push(
      node(path, {
        ...ifcClass("IfcElectricDistributionBoard"),
        "domusvox::id": board.id,
        "bsi::ifc::prop::Name": localize(board.name, "en"),
        "domusvox::electrical": {
          part: "board",
          predefinedType: "DISTRIBUTIONBOARD",
          value: board,
        },
      }),
    );
  }
  for (const module of e.modules) {
    const path = ifcxPath("module", module.id);
    addChild(ifcxPath("board", module.boardId), childName("Module", module.id), path);
    if (module.fedBy && moduleIds.has(module.fedBy)) addFeed(module.fedBy, path);
    const ifc = MODULE_IFC[module.kind];
    nodes.push(
      node(path, {
        ...ifcClass(ifc.code),
        "domusvox::id": module.id,
        ...(module.name && { "bsi::ifc::prop::Name": localize(module.name, "en") }),
        ...(module.ratedCurrent !== undefined && {
          "bsi::ifc::prop::NominalCurrent": module.ratedCurrent,
        }),
        "domusvox::electrical": {
          part: "module",
          ...(ifc.type && { predefinedType: ifc.type }),
          value: module,
        },
      }),
    );
  }
  for (const circuit of e.circuits) {
    const path = ifcxPath("circuit", circuit.id);
    const protector = e.modules.find((m) => m.id === circuit.protectedBy);
    addChild(
      protector ? ifcxPath("board", protector.boardId) : building,
      childName("Circuit", circuit.id),
      path,
    );
    if (protector) addFeed(protector.id, path);
    const fed = circuit.feeds.flatMap((id) => partPath(house, id) ?? []);
    nodes.push(
      node(path, {
        ...ifcClass("IfcDistributionCircuit"),
        "domusvox::id": circuit.id,
        "bsi::ifc::prop::Name": localize(circuit.name, "en"),
        "domusvox::electrical": { part: "circuit", predefinedType: "ELECTRICAL", value: circuit },
        ...(fed.length > 0 && { "domusvox::feeds": fed }),
      }),
    );
  }
  // The grid connection, solar systems and batteries (#658), fed into the module they join.
  const SOURCE_CLASS = {
    grid: undefined,
    solar: { code: "IfcSolarDevice", type: "SOLARPANEL" },
    battery: { code: "IfcElectricFlowStorageDevice", type: "BATTERY" },
  } as const;
  for (const source of e.sources ?? []) {
    const path = ifcxPath("source", source.id);
    const joins = source.connectedTo && moduleIds.has(source.connectedTo);
    const at = joins ? e.modules.find((m) => m.id === source.connectedTo) : undefined;
    addChild(at ? ifcxPath("board", at.boardId) : building, childName("Source", source.id), path);
    const ifc = SOURCE_CLASS[source.kind];
    nodes.push(
      node(path, {
        ...(ifc && ifcClass(ifc.code)),
        "domusvox::id": source.id,
        ...(source.name && { "bsi::ifc::prop::Name": localize(source.name, "en") }),
        "domusvox::electrical": {
          part: "source",
          ...(ifc && { predefinedType: ifc.type }),
          value: source,
        },
        ...(at && { "domusvox::feeds": [ifcxPath("module", at.id)] }),
      }),
    );
  }
  for (const link of e.controls ?? []) {
    const path = partPath(house, link.switchId);
    if (!path) continue;
    nodes.push(
      node(path, {
        "domusvox::electrical": { part: "controls", value: link },
        "domusvox::controls": link.lights.flatMap((id) => partPath(house, id) ?? []),
      }),
    );
  }
  const own = nodes.map((n) => {
    const to = feeds.get(n.path);
    const c = children.get(n.path);
    children.delete(n.path);
    return node(n.path, to ? { ...n.attributes, "domusvox::feeds": to } : n.attributes, c);
  });
  return [...[...children].map(([parent, c]) => node(parent, undefined, c)), ...own];
}

function networkNodes(house: House, building: string): IfcxNode[] {
  const n = storedNetworkOf(house);
  const children = new Map<string, Record<string, string>>();
  const addChild = (parent: string, name: string, path: string) =>
    children.set(parent, { ...children.get(parent), [name]: path });
  const nodes: IfcxNode[] = [];
  const deviceIds = new Set(n.devices.map((d) => d.id));
  for (const device of n.devices) {
    const path = ifcxPath("network-device", device.id);
    const room = device.roomId ? partPath(house, device.roomId) : undefined;
    addChild(room ?? building, childName("Network", device.id), path);
    const ifc = networkIfc(device);
    nodes.push(
      node(path, {
        ...ifcClass(ifc.code),
        "domusvox::id": device.id,
        "bsi::ifc::prop::Name": localize(device.name, "en"),
        "domusvox::network": { part: "device", predefinedType: ifc.type, value: device },
      }),
    );
  }
  for (const link of n.links) {
    if (!deviceIds.has(link.from.deviceId) || !deviceIds.has(link.to.deviceId)) continue;
    const path = ifcxPath("network-link", link.id);
    addChild(building, childName("Link", link.id), path);
    nodes.push(
      node(path, {
        ...((link.medium === "cable" || link.medium === "phone_line") &&
          ifcClass("IfcCableSegment")),
        "domusvox::id": link.id,
        "domusvox::network": { part: "link", value: link },
        "domusvox::connectsTo": [
          ifcxPath("network-device", link.from.deviceId),
          ifcxPath("network-device", link.to.deviceId),
        ],
      }),
    );
  }
  const own = nodes.map((x) => {
    const c = children.get(x.path);
    children.delete(x.path);
    return node(x.path, x.attributes, c);
  });
  return [...[...children].map(([parent, c]) => node(parent, undefined, c)), ...own];
}

function routeNodes(house: House): IfcxNode[] {
  const floors = new Set(house.building.floors.map((f) => f.id));
  const byStorey = new Map<string, Record<string, string>>();
  const nodes: IfcxNode[] = [];
  for (const route of house.routes ?? []) {
    if (!floors.has(route.floorId)) continue;
    const path = ifcxPath("route", route.id);
    const storey = ifcxPath("storey", route.floorId);
    byStorey.set(storey, { ...byStorey.get(storey), [childName("Route", route.id)]: path });
    const ifc = ROUTE_IFC[route.kind];
    nodes.push(
      node(path, {
        ...ifcClass(ifc.code),
        "domusvox::id": route.id,
        "domusvox::route": { predefinedType: ifc.type, value: route },
        ...(route.connection !== undefined && { "domusvox::carries": route.connection }),
      }),
    );
  }
  return [...[...byStorey].map(([parent, c]) => node(parent, undefined, c)), ...nodes];
}

function heatingNodes(house: House, building: string): IfcxNode[] {
  const h = heatingOf(house);
  const children = new Map<string, Record<string, string>>();
  const addChild = (parent: string, name: string, path: string) =>
    children.set(parent, { ...children.get(parent), [name]: path });
  const nodes: IfcxNode[] = [];
  const own = new Map<string, string>();
  for (const s of h.heatSources) own.set(s.id, ifcxPath("heat-source", s.id));
  for (const c of h.circuits) own.set(c.id, ifcxPath("heating-circuit", c.id));
  for (const m of h.manifolds) own.set(m.id, ifcxPath("manifold", m.id));
  for (const s of h.surfaces) own.set(s.id, ifcxPath("heating-surface", s.id));
  for (const c of h.chimneys ?? []) own.set(c.id, ifcxPath("chimney", c.id));
  // Targets outside the heating (rooms, radiators) by their own paths.
  const target = (id: string) => own.get(id) ?? partPath(house, id);
  const feeds = (ids: readonly string[]) => {
    const paths = ids.map(target).filter((p): p is string => p !== undefined);
    return paths.length > 0 ? { "domusvox::feeds": paths } : {};
  };
  const pathOf = (id: string) => own.get(id) ?? ifcxPath("heating", id);
  const put = (
    path: string,
    parent: string,
    name: string,
    code: string | undefined,
    id: string,
    label: string | undefined,
    heating: { part: string; predefinedType?: string; value: unknown },
    links: readonly string[] = [],
  ) => {
    addChild(parent, name, path);
    nodes.push(
      node(path, {
        ...(code && ifcClass(code)),
        "domusvox::id": id,
        ...(label && { "bsi::ifc::prop::Name": label }),
        "domusvox::heating": heating,
        ...feeds(links),
      }),
    );
  };
  for (const s of h.heatSources) {
    const ifc = HEAT_SOURCE_IFC[s.kind];
    const room = s.roomId ? partPath(house, s.roomId) : undefined;
    put(
      pathOf(s.id),
      room ?? building,
      childName("HeatSource", s.id),
      ifc.code,
      s.id,
      localize(s.name, "en"),
      { part: "heatSource", predefinedType: ifc.type, value: s },
      s.feeds ? [s.feeds] : [],
    );
  }
  for (const c of h.circuits) {
    const links = [
      ...h.manifolds.filter((m) => m.circuitId === c.id).map((m) => m.id),
      ...(c.feeds ?? []),
    ];
    const parent = (c.heatSourceId ? own.get(c.heatSourceId) : undefined) ?? building;
    put(
      pathOf(c.id),
      parent,
      childName("Circuit", c.id),
      "IfcDistributionCircuit",
      c.id,
      localize(c.name, "en"),
      { part: "circuit", predefinedType: "HEATING", value: c },
      links,
    );
  }
  for (const m of h.manifolds) {
    const room = m.roomId ? partPath(house, m.roomId) : undefined;
    const links = m.outlets.flatMap((o) => (o.feeds ? [o.feeds] : []));
    put(
      pathOf(m.id),
      room ?? building,
      childName("Manifold", m.id),
      "IfcPipeFitting",
      m.id,
      localize(m.name, "en"),
      { part: "manifold", predefinedType: "JUNCTION", value: m },
      links,
    );
  }
  for (const s of h.surfaces) {
    const room = partPath(house, s.roomId);
    put(
      pathOf(s.id),
      room ?? building,
      childName("HeatingSurface", s.id),
      "IfcSpaceHeater",
      s.id,
      undefined,
      { part: "surface", predefinedType: "USERDEFINED", value: s },
    );
  }
  for (const c of h.chimneys ?? []) {
    const room = c.roomId ? partPath(house, c.roomId) : undefined;
    put(
      pathOf(c.id),
      room ?? building,
      childName("Chimney", c.id),
      "IfcChimney",
      c.id,
      localize(c.name, "en"),
      { part: "chimney", predefinedType: "NOTDEFINED", value: c },
    );
  }
  if (h.design)
    put(
      ifcxPath("heating-design", "design"),
      building,
      "HeatingDesign",
      undefined,
      "heating-design",
      undefined,
      { part: "design", value: h.design },
    );
  const out = nodes.map((x) => {
    const c = children.get(x.path);
    children.delete(x.path);
    return node(x.path, x.attributes, c);
  });
  return [...[...children].map(([parent, c]) => node(parent, undefined, c)), ...out];
}

function pipeNodes(house: House, trade: PipeTrade, building: string): IfcxNode[] {
  const s = pipesOf(house, trade);
  const children = new Map<string, Record<string, string>>();
  const addChild = (parent: string, name: string, path: string) =>
    children.set(parent, { ...children.get(parent), [name]: path });
  const nodes: IfcxNode[] = [];
  const fittingIds = new Set(s.fittings.map((f) => f.id));
  const endPath = (id: string) =>
    fittingIds.has(id) ? ifcxPath(`${trade}-fitting`, id) : partPath(house, id);
  for (const fitting of s.fittings) {
    const path = ifcxPath(`${trade}-fitting`, fitting.id);
    const room = fitting.roomId ? partPath(house, fitting.roomId) : undefined;
    addChild(room ?? building, childName("Fitting", fitting.id), path);
    const ifc = fittingIfc(fitting.role, trade);
    nodes.push(
      node(path, {
        ...ifcClass(ifc.code),
        "domusvox::id": fitting.id,
        "bsi::ifc::prop::Name": localize(fitting.name, "en"),
        "domusvox::pipes": { part: "fitting", predefinedType: ifc.type, value: fitting },
      }),
    );
  }
  for (const pipe of s.pipes) {
    const path = ifcxPath(`${trade}-pipe`, pipe.id);
    addChild(building, childName("Pipe", pipe.id), path);
    const to = endPath(pipe.to);
    nodes.push(
      node(path, {
        ...ifcClass("IfcPipeSegment"),
        "domusvox::id": pipe.id,
        "domusvox::pipes": { part: "pipe", predefinedType: "RIGIDSEGMENT", value: pipe },
        ...(to && { "domusvox::feeds": [to] }),
      }),
    );
  }
  const own = nodes.map((x) => {
    const c = children.get(x.path);
    children.delete(x.path);
    return node(x.path, x.attributes, c);
  });
  return [...[...children].map(([parent, c]) => node(parent, undefined, c)), ...own];
}

const documentLocation = (target: DocumentTarget) =>
  "url" in target
    ? target.url
    : "photo" in target
      ? `domusvox-photo:${target.photo}`
      : `ablago:${target.ablago.folderId}${target.ablago.documentId ? `/${target.ablago.documentId}` : ""}`;

function memoryNodes(house: House, building: string): IfcxNode[] {
  const nodes: IfcxNode[] = [];
  const byParent = new Map<string, Record<string, string>>();
  for (const entry of memoryOf(house)) {
    const parent = memoryParent(house, entry.about, building);
    if (!parent) continue;
    const path = ifcxPath("memory", entry.id);
    const children = byParent.get(parent) ?? {};
    children[childName("Memory", entry.id)] = path;
    byParent.set(parent, children);
    const standard =
      entry.kind === "maintenance"
        ? {
            ...ifcClass("IfcTask"),
            "bsi::ifc::prop::IsMilestone": false,
          }
        : entry.kind === "document"
          ? {
              ...ifcClass("IfcDocumentReference"),
              "bsi::ifc::prop::Location": documentLocation(entry.target),
            }
          : {};
    nodes.push(
      node(path, {
        ...standard,
        "domusvox::id": entry.id,
        "bsi::ifc::prop::Name": localize(entry.title, "en"),
        "domusvox::memory": entry,
      }),
    );
  }
  return [
    ...[...byParent].map(([parent, children]) => node(parent, undefined, children)),
    ...nodes,
  ];
}

/**
 * Writes a house as its IFCX layers. The storey elevation follows the
 * floor level (level × DEFAULT_STOREY_HEIGHT) until storeys carry their own.
 */
export function houseToIfcx(
  house: House,
  options: { readonly id?: string; readonly timestamp?: string } = {},
): HouseLayers {
  const id = options.id ?? "house";
  const schemas = { ...IFCX_STANDARD_SCHEMAS, ...DOMUSVOX_SCHEMAS };
  const layer = (name: string, data: IfcxNode[]) =>
    ifcxLayer(`${id}/${name}`, data, {
      ...(options.timestamp && { timestamp: options.timestamp }),
      schemas,
    });
  const { floors } = house.building;
  const { rooms, walls = [], openings = [], furniture = [] } = house.apartment;
  const elevation = new Map(floors.map((f) => [f.id, f.level * DEFAULT_STOREY_HEIGHT]));
  const roomFloor = new Map(rooms.map((r) => [r.id, r.floorId]));
  const zOfRoom = (roomId: string) => elevation.get(roomFloor.get(roomId) ?? "") ?? 0;

  const project = ifcxPath("project", id);
  const site = ifcxPath("site", id);
  const outdoor = house.building.site?.outdoor ?? [];
  const outdoorIds = new Set(outdoor.map((area) => area.id));
  const building = ifcxPath("building", id);
  const built: IfcxNode[] = [
    node(
      project,
      { ...ifcClass("IfcProject"), "bsi::ifc::prop::Name": "DomusVox" },
      { Site: site },
    ),
    node(site, ifcClass("IfcSite"), {
      Building: building,
      // Garden, terrace, balcony and parking as external spatial elements of the site,
      // so the devices outside (#614) have a place.
      ...Object.fromEntries(
        outdoor.map((area) => [childName("Outdoor", area.id), ifcxPath("outdoor", area.id)]),
      ),
    }),
    ...outdoor.map((area) =>
      node(ifcxPath("outdoor", area.id), {
        ...ifcClass("IfcExternalSpatialElement"),
        "domusvox::id": area.id,
        "bsi::ifc::prop::Name": area.kind,
        "bsi::ifc::prop::PredefinedType": "EXTERNAL",
      }),
    ),
  ];
  // The roof sits on the top floor that has walls (D57), with its standard type.
  const houseSite = house.building.site;
  const roofShape = roofShapeOf(houseSite?.roof);
  const walled = floors.filter((f) => walls.some((w) => w.floorId === f.id));
  const roofFloor = roofShape
    ? [...(walled.length > 0 ? walled : floors)].sort((a, b) => b.level - a.level)[0]
    : undefined;
  if (houseSite && roofShape && roofFloor) {
    built.push(
      node(ifcxPath("roof", id), {
        ...ifcClass("IfcRoof"),
        "domusvox::id": "roof",
        "bsi::ifc::prop::PredefinedType": IFC_ROOF_TYPES[roofShape],
        "domusvox::roof": {
          shape: roofShape,
          ...(houseSite.roofPitch !== undefined && { pitch: houseSite.roofPitch }),
          ...(houseSite.roofUpperPitch !== undefined && { upperPitch: houseSite.roofUpperPitch }),
          ...(houseSite.roofOverhang !== undefined && { overhang: houseSite.roofOverhang }),
          ...(houseSite.roofColor !== undefined && { color: houseSite.roofColor }),
        },
        ...origin(houseSite.roofProvenance),
      }),
    );
  }
  const storeys: Record<string, string> = {};
  for (const floor of floors) {
    const z = elevation.get(floor.id) ?? 0;
    const storey = ifcxPath("storey", floor.id);
    storeys[childName("Storey", floor.id)] = storey;
    const children: Record<string, string> = {};
    for (const room of rooms.filter((r) => r.floorId === floor.id)) {
      const path = ifcxPath("space", room.id);
      children[childName("Space", room.id)] = path;
      built.push(
        node(path, {
          ...ifcClass("IfcSpace"),
          "domusvox::id": room.id,
          "bsi::ifc::prop::Name": localize(room.name, "en"),
          "domusvox::name": typeof room.name === "string" ? { en: room.name } : room.name,
          "domusvox::room": { use: room.use ?? "other" },
          ...origin(room.provenance),
          "usd::usdgeom::mesh": prism(roomOutline(room), z, z + 0.02),
        }),
      );
    }
    const onFloor = openings.filter((o) => o.floorId === floor.id);
    for (const wall of walls.filter((w) => w.floorId === floor.id)) {
      const hosted = onFloor.filter((o) => o.wallId === wall.id);
      children[childName("Wall", wall.id)] = ifcxPath("wall", wall.id);
      built.push(...wallNodes(wall, z, hosted));
    }
    const wallIds = new Set(walls.map((w) => w.id));
    for (const opening of onFloor) {
      if (!opening.wallId || !wallIds.has(opening.wallId)) {
        children[childName(opening.kind === "window" ? "Window" : "Door", opening.id)] = ifcxPath(
          "opening",
          opening.id,
        );
      }
      built.push(openingNode(opening, z));
    }
    if (floor === roofFloor && houseSite) children.Roof = ifcxPath("roof", id);
    built.push(
      node(
        storey,
        {
          ...ifcClass("IfcBuildingStorey"),
          "domusvox::id": floor.id,
          "bsi::ifc::prop::Name": localize(floor.name, "en"),
          "domusvox::name": typeof floor.name === "string" ? { en: floor.name } : floor.name,
        },
        children,
      ),
    );
  }
  // Flats and other zones (#499) as IfcZone, grouping their spaces.
  for (const zone of house.zones ?? []) {
    const path = ifcxPath("zone", zone.id);
    storeys[childName("Zone", zone.id)] = path;
    built.push(
      node(path, {
        ...ifcClass("IfcZone"),
        "domusvox::id": zone.id,
        "bsi::ifc::prop::Name": localize(zone.name, "en"),
        "domusvox::zone": { kind: zone.kind, value: zone },
        "domusvox::groups": zone.roomIds.map((roomId) => ifcxPath("space", roomId)),
      }),
    );
  }
  built.splice(
    2,
    0,
    node(
      building,
      {
        ...ifcClass("IfcBuilding"),
        "bsi::ifc::prop::Name": localize(house.building.name, "en"),
        ...(house.building.built === undefined
          ? {}
          : // Pset_BuildingCommon.YearOfConstruction is an IfcLabel.
            { "bsi::ifc::prop::YearOfConstruction": String(house.building.built) }),
        ...(house.building.outsideWallLayers && {
          "domusvox::outsideWallLayers": house.building.outsideWallLayers,
        }),
        ...(house.building.stairs && { "domusvox::stairs": house.building.stairs }),
      },
      storeys,
    ),
  );

  const inRooms = (items: { id: string; roomId: string }[], prefix: string, kind: string) => {
    const byRoom = new Map<string, Record<string, string>>();
    for (const item of items) {
      const children = byRoom.get(item.roomId) ?? {};
      children[childName(prefix, item.id)] = ifcxPath(kind, item.id);
      byRoom.set(item.roomId, children);
    }
    return [...byRoom].map(([roomId, children]) =>
      node(ifcxPath(outdoorIds.has(roomId) ? "outdoor" : "space", roomId), undefined, children),
    );
  };
  const furnishing = [
    ...inRooms([...furniture], "Furniture", "furniture"),
    ...furniture.map((item) => furnitureNode(item, zOfRoom(item.roomId))),
  ];
  const devices = house.household.devices;
  const smartHome = [
    ...inRooms([...devices], "Device", "device"),
    ...devices.map((device) => deviceNode(device, zOfRoom(device.roomId))),
  ];
  return {
    built: layer("built", built),
    furnishing: layer("furnishing", furnishing),
    smartHome: layer("smart-home", smartHome),
    memory: layer("memory", memoryNodes(house, building)),
    electrical: layer("electrical", electricalNodes(house, building)),
    network: layer("network", networkNodes(house, building)),
    water: layer("water", pipeNodes(house, "water", building)),
    gas: layer("gas", pipeNodes(house, "gas", building)),
    routes: layer("routes", routeNodes(house)),
    heating: layer("heating", heatingNodes(house, building)),
    domusvox: layer(DOMUSVOX_LAYER, [node(project, { "domusvox::house": house })]),
  };
}
