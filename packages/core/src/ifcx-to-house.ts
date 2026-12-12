/**
 * Back from IFCX layers to the house model (#344, D57): the way a stored
 * version, or a model another program changed, becomes the house the apps
 * show again.
 *
 * Every part is found by its `domusvox::id`. What IFCX carries wins: names,
 * room use, where measurements come from, wall axis, width and height, the
 * size of doors and windows, furniture and device placement. What it does not
 * carry (a door's swing, the rooms a wall bounds, the site from the address
 * search …) comes from `base`, the house the layers were made from, or else
 * from the house DomusVox kept in its own layer, when it has the same part. A part IFCX no longer has is gone; a new part gets what
 * IFCX tells about it and plain defaults for the rest.
 */
import { DEFAULT_WALL_HEIGHT } from "./glb.ts";
import { compose, type ComposedNode, type IfcxFile } from "./ifcx.ts";
import { DEFAULT_STOREY_HEIGHT, DEFAULT_WALL_WIDTH, ifcxPath } from "./ifcx-house.ts";
import { isMeasureOrigin, type Provenance } from "./measure-origin.ts";
import { roofShapeOf, roofShapeOfIfc } from "./roof.ts";
import type { Site } from "./site.ts";
import type { MemoryEntry } from "./memory.ts";
import type {
  BoardModule,
  Circuit,
  DistributionBoard,
  Electrical,
  PowerSource,
  SwitchLink,
} from "./electrical.ts";
import type { Network, NetworkDevice, NetworkLink } from "./network.ts";
import { ZONE_KINDS, type Zone } from "./zones.ts";
import type { Fitting, Pipe, PipeSystem, PipeTrade } from "./pipes.ts";
import type { Route } from "./routes.ts";
import type {
  Chimney,
  Heating,
  HeatingDesign,
  HeatSource,
  HeatingCircuit,
  HeatingSurface,
  Manifold,
} from "./heating.ts";
import {
  boundingRect,
  HOUSE_SCHEMA,
  localize,
  roomOutline,
  type Device,
  type DeviceKind,
  type Floor,
  type Furniture,
  type House,
  type LocalizedName,
  type Opening,
  type Point,
  type Room,
  type RoomUse,
  type Stair,
  type Wall,
} from "./model.ts";

type Attributes = Readonly<Record<string, unknown>>;
type Rec = Readonly<Record<string, unknown>>;

const isRec = (value: unknown): value is Rec =>
  typeof value === "object" && value !== null && !Array.isArray(value);
/** A year from an IfcLabel such as "1965" (or a plain number). */
const yearOf = (value: unknown): number | undefined => {
  const year = typeof value === "string" ? Number.parseInt(value, 10) : value;
  return Number.isInteger(year) ? (year as number) : undefined;
};

const num = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;
const classOf = (node: ComposedNode): string | undefined => {
  const value = node.attributes["bsi::ifc::class"];
  return isRec(value) && typeof value.code === "string" ? value.code : undefined;
};
const idOf = (node: ComposedNode): string => {
  const id = node.attributes["domusvox::id"];
  return typeof id === "string" ? id : node.path;
};
const kids = (node: ComposedNode, ...classes: string[]) =>
  [...node.children.values()].filter((child) => classes.includes(classOf(child) ?? ""));

/** Close enough to be the same length or point: IFCX may have rounded it. */
const EPSILON = 1e-6;
const near = (a: number, b: number) => Math.abs(a - b) < EPSILON;
const nearPoint = (a: Point, b: Point) => near(a.x, b.x) && near(a.y, b.y);
const samePolygon = (a: readonly Point[], b: readonly Point[]) =>
  a.length === b.length && a.every((p, i) => nearPoint(p, b[i] ?? { x: NaN, y: NaN }));

/** IFCX coordinates (y north) to plan coordinates (y south). */
const plan = (p: unknown): Point | undefined => {
  if (!Array.isArray(p)) return undefined;
  const x = num(p[0]);
  const y = num(p[1]);
  return x === undefined || y === undefined ? undefined : { x, y: y === 0 ? 0 : -y };
};
const meshPoints = (attributes: Attributes): unknown[] => {
  const mesh = attributes["usd::usdgeom::mesh"];
  return isRec(mesh) && Array.isArray(mesh.points) ? mesh.points : [];
};
/** The plan polygon under a prism: the first half of its points. */
const footprint = (attributes: Attributes): Point[] => {
  const points = meshPoints(attributes);
  return points
    .slice(0, points.length / 2)
    .map(plan)
    .filter((p): p is Point => p !== undefined);
};
const lowestZ = (attributes: Attributes): number | undefined => {
  const zs = meshPoints(attributes)
    .map((p) => (Array.isArray(p) ? num(p[2]) : undefined))
    .filter((z): z is number => z !== undefined);
  return zs.length > 0 ? Math.min(...zs) : undefined;
};
const transformOf = (attributes: Attributes): number[][] | undefined => {
  const op = attributes["usd::xformop"];
  if (!isRec(op) || !Array.isArray(op.transform)) return undefined;
  const rows = op.transform.map((row) =>
    Array.isArray(row) ? row.map((v) => num(v) ?? 0) : [0, 0, 0, 0],
  );
  return rows.length === 4 ? rows : undefined;
};

const optional = <K extends string, V>(key: K, value: V | undefined) =>
  (value === undefined ? {} : { [key]: value }) as Partial<Record<K, V>>;

/** A piece's chosen colours (slot → key) or parts (node → on): only well-formed entries, none → undefined. */
function choices(value: unknown, type: "string"): Record<string, string> | undefined;
function choices(value: unknown, type: "boolean"): Record<string, boolean> | undefined;
function choices(value: unknown, type: "string" | "boolean") {
  if (!isRec(value)) return undefined;
  const out = Object.fromEntries(
    Object.entries(value).filter(
      ([key, v]) => /^[a-z][a-z0-9_]{0,39}$/.test(key) && typeof v === type,
    ),
  );
  return Object.keys(out).length > 0 ? out : undefined;
}

/** The name IFCX gives, kept as the base wrote it when it says the same. */
function nameOf(attributes: Attributes, base: LocalizedName | undefined): LocalizedName {
  const own = attributes["domusvox::name"];
  const name: LocalizedName | undefined =
    isRec(own) && Object.values(own).every((v) => typeof v === "string")
      ? (own as Readonly<Record<string, string>>)
      : typeof attributes["bsi::ifc::prop::Name"] === "string"
        ? attributes["bsi::ifc::prop::Name"]
        : undefined;
  if (name === undefined) return base ?? "";
  if (base !== undefined && JSON.stringify(normal(base)) === JSON.stringify(normal(name)))
    return base;
  return name;
}
const normal = (name: LocalizedName) => (typeof name === "string" ? { en: name } : name);

/** Where measurements come from; "estimated" is what a part without one says. */
function provenanceOf(attributes: Attributes, base: Provenance | undefined) {
  const value = attributes["domusvox::origin"];
  if (!isRec(value) || !isMeasureOrigin(value.origin)) return base;
  const provenance: Provenance = {
    origin: value.origin,
    ...optional("accuracy", num(value.accuracy)),
    ...(typeof value.at === "string" && { at: value.at }),
  };
  const plain = provenance.origin === "estimated" && Object.keys(provenance).length === 1;
  if (plain) return base;
  return JSON.stringify(provenance) === JSON.stringify(base) ? base : provenance;
}

/** A value IFCX always writes: kept unset when the base left it unset and IFCX has the default. */
const orDefault = (value: number | undefined, base: number | undefined, fallback: number) => {
  if (value === undefined) return base;
  if (base !== undefined && near(base, value)) return base;
  return base === undefined && near(value, fallback) ? undefined : value;
};

const DEVICE_KINDS: readonly DeviceKind[] = [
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
  "other",
];
const DOOR_HEIGHT = 2.0;
const WINDOW_SILL = 0.9;
const WINDOW_HEIGHT = 1.2;

/**
 * The house in IFCX layers (built, furnishing, smart home, and any later
 * layer on top), merged into the house model. `base` is the house the layers
 * were written from, if there is one.
 */
export function ifcxToHouse(layers: readonly IfcxFile[], given?: House): House {
  const project = compose(layers).find((tree) => classOf(tree) === "IfcProject");
  // Without a house to start from: the one DomusVox kept in its own layer, if it is there.
  const kept = project?.attributes["domusvox::house"];
  const base =
    given ?? (isRec(kept) && isRec(kept.building) ? (kept as unknown as House) : undefined);
  const building = project
    ? kids(project, "IfcSite").flatMap((site) => kids(site, "IfcBuilding"))[0]
    : undefined;
  const byId = <T extends { id: string }>(items: readonly T[] | undefined) =>
    new Map((items ?? []).map((item) => [item.id, item]));
  const baseFloors = byId(base?.building.floors);
  const baseRooms = byId(base?.apartment.rooms);
  const baseWalls = byId(base?.apartment.walls);
  const baseOpenings = byId(base?.apartment.openings);
  const baseFurniture = byId(base?.apartment.furniture);
  const baseDevices = byId(base?.household.devices);

  const floors: Floor[] = [];
  const rooms: Room[] = [];
  const walls: Wall[] = [];
  const openings: Opening[] = [];
  const furniture: Furniture[] = [];
  const devices: Device[] = [];

  const opening = (node: ComposedNode, floorId: string, z: number, wallId?: string) => {
    const id = idOf(node);
    const old = baseOpenings.get(id);
    const window = classOf(node) === "IfcWindow";
    const kind = window ? "window" : old && old.kind !== "window" ? old.kind : "door";
    const corners = footprint(node.attributes);
    const [p0, p1, p2, p3] = corners;
    const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    let start = p0 && p3 ? mid(p0, p3) : (old?.start ?? { x: 0, y: 0 });
    let end = p1 && p2 ? mid(p1, p2) : (old?.end ?? start);
    if (old && nearPoint(old.start, start) && nearPoint(old.end, end)) {
      start = old.start;
      end = old.end;
    }
    const bottom = lowestZ(node.attributes);
    const sill = bottom === undefined ? undefined : Math.round((bottom - z) * 1000) / 1000;
    openings.push({
      ...old,
      id,
      floorId,
      kind,
      ...optional("wallId", wallId ?? old?.wallId),
      roomIds: old?.roomIds ?? [],
      start,
      end,
      ...optional(
        "height",
        orDefault(
          num(node.attributes["bsi::ifc::prop::Height"]),
          old?.height,
          window ? WINDOW_HEIGHT : DOOR_HEIGHT,
        ),
      ),
      ...optional("sillHeight", orDefault(sill, old?.sillHeight, window ? WINDOW_SILL : 0)),
      ...optional("provenance", provenanceOf(node.attributes, old?.provenance)),
    });
  };

  /** The devices below a space or an outdoor area, placed there. */
  const devicesIn = (place: ComposedNode, placeId: string) => {
    for (const device of [...place.children.values()].filter((n) =>
      isRec(n.attributes["domusvox::device"]),
    )) {
      const deviceId = idOf(device);
      const had = baseDevices.get(deviceId);
      const kind = (device.attributes["domusvox::device"] as { kind?: unknown }).kind;
      const t = transformOf(device.attributes);
      const at = t?.[3];
      const found = at ? { x: at[0] ?? 0, y: -(at[1] ?? 0) } : undefined;
      const position =
        found && had?.position && nearPoint(found, had.position) ? had.position : found;
      devices.push({
        ...had,
        id: deviceId,
        roomId: placeId,
        kind: DEVICE_KINDS.includes(kind as DeviceKind)
          ? (kind as DeviceKind)
          : (had?.kind ?? "light"),
        name: nameOf(device.attributes, had?.name),
        ...optional("position", position),
      });
    }
  };

  const storeys = building ? kids(building, "IfcBuildingStorey") : [];
  storeys.forEach((storey, index) => {
    const floorId = idOf(storey);
    const old = baseFloors.get(floorId);
    const level = old?.level ?? index;
    const z = level * DEFAULT_STOREY_HEIGHT;
    floors.push({
      ...old,
      id: floorId,
      name: nameOf(storey.attributes, old?.name),
      level,
    });

    for (const space of kids(storey, "IfcSpace")) {
      const id = idOf(space);
      const was = baseRooms.get(id);
      const polygon = footprint(space.attributes);
      const keep = was && samePolygon(roomOutline(was), polygon);
      const rectangle =
        polygon.length === 4 &&
        samePolygon(roomOutline({ area: boundingRect(polygon) } as Room), polygon);
      const use = (space.attributes["domusvox::room"] as { use?: unknown } | undefined)?.use;
      rooms.push({
        ...was,
        id,
        floorId,
        name: nameOf(space.attributes, was?.name),
        ...optional(
          "use",
          typeof use === "string" && !(use === "other" && was?.use === undefined)
            ? (use as RoomUse)
            : was?.use,
        ),
        area: keep ? was.area : boundingRect(polygon),
        ...optional("outline", keep ? was.outline : rectangle ? undefined : polygon),
        ...optional("provenance", provenanceOf(space.attributes, was?.provenance)),
      });

      for (const item of kids(space, "IfcFurniture")) {
        const itemId = idOf(item);
        const had = baseFurniture.get(itemId);
        const t = transformOf(item.attributes);
        let corners = had?.footprint ?? [];
        let height = had?.height ?? 0;
        if (t) {
          const [u = [], v = [], w = [], at = []] = t;
          const a = { x: at[0] ?? 0, y: -(at[1] ?? 0) };
          const b = { x: a.x + (u[0] ?? 0), y: a.y - (u[1] ?? 0) };
          const d = { x: a.x + (v[0] ?? 0), y: a.y - (v[1] ?? 0) };
          const c = { x: b.x + d.x - a.x, y: b.y + d.y - a.y };
          const found = [a, b, c, d];
          if (!had || !samePolygon(had.footprint, found)) corners = found;
          if (!had || !near(had.height, w[2] ?? 0)) height = w[2] ?? 0;
        }
        const pack = item.attributes["domusvox::package"];
        const name = item.attributes["bsi::ifc::prop::Name"];
        furniture.push({
          ...had,
          id: itemId,
          roomId: id,
          category: typeof name === "string" ? name : (had?.category ?? "object"),
          footprint: corners,
          height,
          ...optional(
            "element",
            isRec(pack) && typeof pack.element === "string" ? pack.element : undefined,
          ),
          ...optional(
            "variant",
            isRec(pack) && typeof pack.variant === "string" ? pack.variant : undefined,
          ),
          ...optional("colours", isRec(pack) ? choices(pack.colours, "string") : undefined),
          ...optional("parts", isRec(pack) ? choices(pack.parts, "boolean") : undefined),
        });
      }

      devicesIn(space, id);
    }

    for (const node of kids(storey, "IfcWall")) {
      const id = idOf(node);
      const was = baseWalls.get(id);
      const curve = node.children.get("Axis")?.attributes["usd::usdgeom::basiscurves"];
      const ends = isRec(curve) && Array.isArray(curve.points) ? curve.points.map(plan) : [];
      const [first, last] = [ends[0], ends[ends.length - 1]];
      const start = first && !(was && nearPoint(was.start, first)) ? first : (was?.start ?? first);
      const end = last && !(was && nearPoint(was.end, last)) ? last : (was?.end ?? last);
      if (!start || !end) continue;
      walls.push({
        ...was,
        id,
        floorId,
        roomIds: was?.roomIds ?? [],
        start,
        end,
        ...optional(
          "thickness",
          orDefault(
            num(node.attributes["bsi::ifc::prop::Width"]),
            was?.thickness,
            DEFAULT_WALL_WIDTH,
          ),
        ),
        ...optional(
          "height",
          orDefault(
            num(node.attributes["bsi::ifc::prop::Height"]),
            was?.height,
            DEFAULT_WALL_HEIGHT,
          ),
        ),
        ...optional(
          "uValue",
          num(node.attributes["bsi::ifc::prop::ThermalTransmittance"]) ?? was?.uValue,
        ),
        ...optional(
          "layers",
          Array.isArray(node.attributes["domusvox::layers"])
            ? (node.attributes["domusvox::layers"] as Wall["layers"])
            : was?.layers,
        ),
        ...optional("provenance", provenanceOf(node.attributes, was?.provenance)),
      });
      for (const hosted of kids(node, "IfcDoor", "IfcWindow")) opening(hosted, floorId, z, id);
    }
    for (const free of kids(storey, "IfcDoor", "IfcWindow")) opening(free, floorId, z);
  });

  // Devices outside (#614): below the outdoor areas of the site.
  const siteNode = project ? kids(project, "IfcSite")[0] : undefined;
  for (const area of siteNode ? kids(siteNode, "IfcExternalSpatialElement") : []) {
    devicesIn(area, idOf(area));
  }

  // Openings in the order the base had them: walls are walked before free openings.
  const order = new Map((base?.apartment.openings ?? []).map((o, i) => [o.id, i]));
  openings.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  const byOrder = <T extends { id: string }>(items: T[], baseItems: readonly T[] | undefined) => {
    const at = new Map((baseItems ?? []).map((item, i) => [item.id, i]));
    return items.sort((a, b) => (at.get(a.id) ?? Infinity) - (at.get(b.id) ?? Infinity));
  };

  const buildingName = building
    ? nameOf(building.attributes, base?.building.name)
    : (base?.building.name ?? "");
  const site = roofOnSite(
    base?.building.site,
    building ? [building, ...storeys].flatMap((node) => kids(node, "IfcRoof"))[0] : undefined,
  );
  const apartment = base?.apartment;
  return {
    schema: HOUSE_SCHEMA,
    building: {
      ...base?.building,
      name:
        base && localize(base.building.name, "en") === localize(buildingName, "en")
          ? base.building.name
          : buildingName,
      floors,
      ...optional(
        "built",
        yearOf(building?.attributes["bsi::ifc::prop::YearOfConstruction"]) ?? base?.building.built,
      ),
      ...optional("site", building ? site : base?.building.site),
      ...optional(
        "outsideWallLayers",
        Array.isArray(building?.attributes["domusvox::outsideWallLayers"])
          ? (building.attributes["domusvox::outsideWallLayers"] as Wall["layers"])
          : base?.building.outsideWallLayers,
      ),
      ...optional(
        "stairs",
        Array.isArray(building?.attributes["domusvox::stairs"])
          ? (building.attributes["domusvox::stairs"] as unknown as readonly Stair[])
          : base?.building.stairs,
      ),
    },
    apartment: {
      ...optional("floorIds", apartment?.floorIds),
      ...optional("extent", apartment?.extent),
      rooms: byOrder(rooms, apartment?.rooms),
      ...(walls.length > 0 || apartment?.walls ? { walls: byOrder(walls, apartment?.walls) } : {}),
      ...(openings.length > 0 || apartment?.openings ? { openings } : {}),
      ...(furniture.length > 0 || apartment?.furniture
        ? { furniture: byOrder(furniture, apartment?.furniture) }
        : {}),
    },
    household: { devices: byOrder(devices, base?.household.devices) },
    ...memoryPart(project, base, byOrder),
    ...electricalPart(project, base, byOrder),
    ...networkPart(project, base, byOrder),
    ...zonesPart(building, base, rooms, byOrder),
    ...pipesPart("water", project, base, byOrder),
    ...pipesPart("gas", project, base, byOrder),
    ...routesPart(project, base, byOrder),
    ...heatingPart(project, base, byOrder),
    ...optional("topics", base?.topics),
    ...optional("acceptedFindings", base?.acceptedFindings),
  };
}

/**
 * Flats and other zones from IfcZone nodes under the building (#499), else
 * the ones the house had. The spaces a zone groups win over the kept copy,
 * so a room another program moved to another zone moves here too.
 */
function zonesPart(
  building: ComposedNode | undefined,
  base: House | undefined,
  rooms: readonly Room[],
  byOrder: <T extends { id: string }>(items: T[], baseItems: readonly T[] | undefined) => T[],
): { zones?: Zone[] } {
  if (!building) return base?.zones ? { zones: [...base.zones] } : {};
  // A space's path is DomusVox's stable path for its id, or the id itself in a foreign file.
  const roomOf = new Map(
    rooms.flatMap((room) => [
      [ifcxPath("space", room.id), room.id],
      [room.id, room.id],
    ]),
  );
  const zones: Zone[] = [];
  for (const node of kids(building, "IfcZone")) {
    const kept = node.attributes["domusvox::zone"];
    const value = isRec(kept) && isRec(kept.value) ? (kept.value as unknown as Zone) : undefined;
    const groups = node.attributes["domusvox::groups"];
    const roomIds = Array.isArray(groups)
      ? groups.flatMap((path) => {
          const id = typeof path === "string" ? roomOf.get(path) : undefined;
          return id ? [id] : [];
        })
      : (value?.roomIds ?? []);
    const id = value?.id ?? idOf(node);
    const name = node.attributes["bsi::ifc::prop::Name"];
    zones.push({
      id,
      name: value?.name ?? (typeof name === "string" ? name : id),
      kind: value && ZONE_KINDS.includes(value.kind) ? value.kind : "flat",
      roomIds,
      ...(value?.outdoorIds && { outdoorIds: value.outdoorIds }),
    });
  }
  if (zones.length === 0) return {};
  return { zones: byOrder(zones, base?.zones) };
}

/** The fuse box from the "electrical" layer, else the one the house had (#440). */
function electricalPart(
  project: ComposedNode | undefined,
  base: House | undefined,
  byOrder: <T extends { id: string }>(items: T[], baseItems: readonly T[] | undefined) => T[],
): { electrical?: Electrical } {
  const boards: DistributionBoard[] = [];
  const modules: BoardModule[] = [];
  const circuits: Circuit[] = [];
  const controls: SwitchLink[] = [];
  const sources: PowerSource[] = [];
  const seen = new Set<string>();
  const walk = (node: ComposedNode) => {
    const part = node.attributes["domusvox::electrical"];
    if (isRec(part) && isRec(part.value) && !seen.has(node.path)) {
      seen.add(node.path);
      const value = part.value;
      if (part.part === "board") boards.push(value as unknown as DistributionBoard);
      else if (part.part === "module") modules.push(value as unknown as BoardModule);
      else if (part.part === "circuit") circuits.push(value as unknown as Circuit);
      else if (part.part === "controls") controls.push(value as unknown as SwitchLink);
      else if (part.part === "source") sources.push(value as unknown as PowerSource);
    }
    for (const child of node.children.values()) walk(child);
  };
  if (project) walk(project);
  if (boards.length + modules.length + circuits.length + controls.length + sources.length === 0) {
    return base?.electrical ? { electrical: base.electrical } : {};
  }
  const b = base?.electrical;
  const at = new Map((b?.controls ?? []).map((c, i) => [c.switchId, i]));
  controls.sort((x, y) => (at.get(x.switchId) ?? Infinity) - (at.get(y.switchId) ?? Infinity));
  return {
    electrical: {
      boards: byOrder(boards, b?.boards),
      modules: byOrder(modules, b?.modules),
      circuits: byOrder(circuits, b?.circuits),
      ...(controls.length > 0 && { controls }),
      ...(sources.length > 0 && { sources: byOrder(sources, b?.sources) }),
    },
  };
}

/** Water or gas from its layer, else what the house had (#557). Paths tell the two apart. */
function pipesPart(
  trade: PipeTrade,
  project: ComposedNode | undefined,
  base: House | undefined,
  byOrder: <T extends { id: string }>(items: T[], baseItems: readonly T[] | undefined) => T[],
): Partial<Record<PipeTrade, PipeSystem>> {
  const fittings: Fitting[] = [];
  const pipes: Pipe[] = [];
  const seen = new Set<string>();
  const walk = (node: ComposedNode) => {
    const part = node.attributes["domusvox::pipes"];
    if (isRec(part) && isRec(part.value) && !seen.has(node.path)) {
      seen.add(node.path);
      const id = String(part.value.id);
      if (part.part === "fitting" && node.path === ifcxPath(`${trade}-fitting`, id))
        fittings.push(part.value as unknown as Fitting);
      else if (part.part === "pipe" && node.path === ifcxPath(`${trade}-pipe`, id))
        pipes.push(part.value as unknown as Pipe);
    }
    for (const child of node.children.values()) walk(child);
  };
  if (project) walk(project);
  const had = base?.[trade];
  if (fittings.length + pipes.length === 0) return had ? { [trade]: had } : {};
  return {
    [trade]: { fittings: byOrder(fittings, had?.fittings), pipes: byOrder(pipes, had?.pipes) },
  };
}

/** The drawn service lines from the "routes" layer, else the ones the house had (#555). */
function routesPart(
  project: ComposedNode | undefined,
  base: House | undefined,
  byOrder: <T extends { id: string }>(items: T[], baseItems: readonly T[] | undefined) => T[],
): { routes?: readonly Route[] } {
  const routes: Route[] = [];
  const seen = new Set<string>();
  const walk = (node: ComposedNode) => {
    const part = node.attributes["domusvox::route"];
    if (isRec(part) && isRec(part.value) && !seen.has(node.path)) {
      seen.add(node.path);
      routes.push(part.value as unknown as Route);
    }
    for (const child of node.children.values()) walk(child);
  };
  if (project) walk(project);
  if (routes.length === 0) return base?.routes ? { routes: base.routes } : {};
  return { routes: byOrder(routes, base?.routes) };
}

/** The home network from the "network" layer, else the one the house had (#468). */
function networkPart(
  project: ComposedNode | undefined,
  base: House | undefined,
  byOrder: <T extends { id: string }>(items: T[], baseItems: readonly T[] | undefined) => T[],
): { network?: Network } {
  const devices: NetworkDevice[] = [];
  const links: NetworkLink[] = [];
  const seen = new Set<string>();
  const walk = (node: ComposedNode) => {
    const part = node.attributes["domusvox::network"];
    if (isRec(part) && isRec(part.value) && !seen.has(node.path)) {
      seen.add(node.path);
      if (part.part === "device") devices.push(part.value as unknown as NetworkDevice);
      else if (part.part === "link") links.push(part.value as unknown as NetworkLink);
    }
    for (const child of node.children.values()) walk(child);
  };
  if (project) walk(project);
  if (devices.length + links.length === 0) return base?.network ? { network: base.network } : {};
  return {
    network: {
      devices: byOrder(devices, base?.network?.devices),
      links: byOrder(links, base?.network?.links),
    },
  };
}

/** The heating from the "heating" layer, else the one the house had (#478). */
function heatingPart(
  project: ComposedNode | undefined,
  base: House | undefined,
  byOrder: <T extends { id: string }>(items: T[], baseItems: readonly T[] | undefined) => T[],
): { heating?: Heating } {
  const heatSources: HeatSource[] = [];
  const circuits: HeatingCircuit[] = [];
  const manifolds: Manifold[] = [];
  const surfaces: HeatingSurface[] = [];
  const chimneys: Chimney[] = [];
  let design: HeatingDesign | undefined;
  const seen = new Set<string>();
  const walk = (node: ComposedNode) => {
    const part = node.attributes["domusvox::heating"];
    if (isRec(part) && isRec(part.value) && !seen.has(node.path)) {
      seen.add(node.path);
      const value = part.value as unknown;
      if (part.part === "heatSource") heatSources.push(value as HeatSource);
      else if (part.part === "circuit") circuits.push(value as HeatingCircuit);
      else if (part.part === "manifold") manifolds.push(value as Manifold);
      else if (part.part === "surface") surfaces.push(value as HeatingSurface);
      else if (part.part === "design") design = value as HeatingDesign;
      else if (part.part === "chimney") chimneys.push(value as Chimney);
    }
    for (const child of node.children.values()) walk(child);
  };
  if (project) walk(project);
  if (
    heatSources.length + circuits.length + manifolds.length + surfaces.length + chimneys.length ===
      0 &&
    !design
  )
    return base?.heating ? { heating: base.heating } : {};
  return {
    heating: {
      heatSources: byOrder(heatSources, base?.heating?.heatSources),
      circuits: byOrder(circuits, base?.heating?.circuits),
      manifolds: byOrder(manifolds, base?.heating?.manifolds),
      surfaces: byOrder(surfaces, base?.heating?.surfaces),
      ...(design && { design }),
      ...(chimneys.length > 0 && { chimneys: byOrder(chimneys, base?.heating?.chimneys) }),
    },
  };
}

/**
 * The roof back onto the site (D57): DomusVox's own values where they are,
 * else the shape from IFC's predefined type, as an architect's file has it.
 * No IfcRoof any more: the roof is gone from the site too.
 */
function roofOnSite(site: Site | undefined, roof: ComposedNode | undefined): Site | undefined {
  if (!site) return undefined;
  // A shape DomusVox does not know is not written as IfcRoof: it stays as it was.
  if (!roof && roofShapeOf(site.roof) === undefined) return site;
  const roofKeys = new Set(["roof", "roofPitch", "roofUpperPitch", "roofOverhang", "roofColor"]);
  const rest = Object.fromEntries(
    Object.entries(site).filter(([key]) => !roofKeys.has(key) && key !== "roofProvenance"),
  ) as unknown as Site;
  if (!roof) return rest;
  const own = isRec(roof.attributes["domusvox::roof"]) ? roof.attributes["domusvox::roof"] : {};
  const read =
    typeof own.shape === "string"
      ? own.shape
      : (roofShapeOfIfc(roof.attributes["bsi::ifc::prop::PredefinedType"]) ?? site.roof);
  // The same shape as the site names it ("Satteldach", "gabled"): kept in its words.
  const shape =
    read !== undefined && roofShapeOf(site.roof) === roofShapeOf(read) ? site.roof : read;
  return {
    ...rest,
    ...optional("roof", shape),
    ...optional("roofPitch", num(own.pitch)),
    ...optional("roofUpperPitch", num(own.upperPitch)),
    ...optional("roofOverhang", num(own.overhang)),
    ...optional("roofColor", typeof own.color === "string" ? own.color : undefined),
    ...optional("roofProvenance", provenanceOf(roof.attributes, site.roofProvenance)),
  };
}

/** The house memory from the "memory" layer, else the one the house had (#406). */
function memoryPart(
  project: ComposedNode | undefined,
  base: House | undefined,
  byOrder: (items: MemoryEntry[], baseItems: readonly MemoryEntry[] | undefined) => MemoryEntry[],
) {
  const found: MemoryEntry[] = [];
  const seen = new Set<string>();
  const walk = (node: ComposedNode) => {
    const entry = node.attributes["domusvox::memory"];
    if (isRec(entry) && typeof entry.id === "string" && !seen.has(entry.id)) {
      seen.add(entry.id);
      found.push(entry as unknown as MemoryEntry);
    }
    for (const child of node.children.values()) walk(child);
  };
  if (project) walk(project);
  const memory = found.length > 0 ? byOrder(found, base?.memory) : base?.memory;
  return memory && memory.length > 0 ? { memory } : {};
}
