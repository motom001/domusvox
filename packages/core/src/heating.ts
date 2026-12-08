/**
 * Heating (#477, #478): what makes the home warm and how it hangs together.
 *
 * - **Heat sources**: the boiler, heat pump or district heating station, and
 *   heat sources of a single room such as a wood stove. A stove says where its
 *   combustion air comes from (the room or outside, read by the ventilation
 *   topic) and whether it has a water jacket that feeds the heating.
 * - **Circuits**: a heating circuit leaves the heat source, direct or mixed,
 *   with its design flow and return temperature, and feeds radiators directly
 *   or one or more manifolds.
 * - **Manifolds**: the underfloor heating manifold with its numbered outlets,
 *   one loop each, as on the label in its cabinet. An outlet names what it
 *   heats and the valve actuator on it.
 * - **Surfaces**: underfloor, wall and ceiling heating are not objects but
 *   an area of a room, the whole room unless an outline is drawn.
 *
 * - **Chimneys** (#569): a vertical part over several floors with its height,
 *   flue size and the stoves and boilers connected to it. DomusVox does no
 *   chimney calculation (EN 13384); that stays with the chimney sweep. It only
 *   keeps what is connected where and hints calmly when something does not fit.
 *
 * Radiators, towel radiators and infrared panels stay elements placed in the
 * plan; the heating only links to them. This is what the house keeps and
 * versions. Temperatures, valve positions and set points are state from the
 * smart home and are never stored here.
 *
 * Links are the "connection" stage of #464 (Brick "feeds"); pipes drawn in
 * the plan are the "route" stage, service lines of kind `heating`. Words
 * follow IFC 4.3 (IfcBoiler, IfcDistributionCircuit, IfcSpaceHeater …).
 */
import type { House, LocalizedName, Point } from "./model.ts";

/** What a heat source is. */
export const HEAT_SOURCE_KINDS = [
  "gas_boiler",
  "oil_boiler",
  "pellet_boiler",
  "heat_pump_air",
  "heat_pump_ground",
  "district_heating",
  "wood_stove",
  "fireplace",
  "electric",
  "other",
] as const;
export type HeatSourceKind = (typeof HEAT_SOURCE_KINDS)[number];

/** Heat sources that burn in the room and so need combustion air. */
export const BURNS_IN_ROOM: readonly HeatSourceKind[] = [
  "gas_boiler",
  "oil_boiler",
  "pellet_boiler",
  "wood_stove",
  "fireplace",
];

/** Where a burning heat source takes its combustion air from. */
export const COMBUSTION_AIR = ["room", "outside"] as const;
export type CombustionAir = (typeof COMBUSTION_AIR)[number];

/** A circuit straight from the source, or one with its own mixing valve and lower flow temperature. */
export const CIRCUIT_TYPES = ["direct", "mixed"] as const;
export type CircuitType = (typeof CIRCUIT_TYPES)[number];

/** Where a heating surface lies in its room. */
export const SURFACE_KINDS = ["floor", "wall", "ceiling"] as const;
export type SurfaceKind = (typeof SURFACE_KINDS)[number];

/** IFC class and predefined type per heat source kind (IFC 4.3). */
export const HEAT_SOURCE_IFC: Record<
  HeatSourceKind,
  { readonly code: string; readonly type: string }
> = {
  gas_boiler: { code: "IfcBoiler", type: "WATER" },
  oil_boiler: { code: "IfcBoiler", type: "WATER" },
  pellet_boiler: { code: "IfcBoiler", type: "WATER" },
  // IFC has no heat pump class; unitary equipment with a user-defined type, as planners' programs write it.
  heat_pump_air: { code: "IfcUnitaryEquipment", type: "USERDEFINED" },
  heat_pump_ground: { code: "IfcUnitaryEquipment", type: "USERDEFINED" },
  district_heating: { code: "IfcHeatExchanger", type: "PLATE" },
  wood_stove: { code: "IfcSpaceHeater", type: "USERDEFINED" },
  fireplace: { code: "IfcSpaceHeater", type: "USERDEFINED" },
  electric: { code: "IfcSpaceHeater", type: "NOTDEFINED" },
  other: { code: "IfcSpaceHeater", type: "NOTDEFINED" },
};

export interface HeatSource {
  readonly id: string;
  /** E.g. "Gas boiler", "Wood stove living room". */
  readonly name: LocalizedName;
  readonly kind: HeatSourceKind;
  readonly roomId?: string;
  /** The element placed in the plan, e.g. building_services:gas_boiler or furniture_home:wood_stove. */
  readonly attachedTo?: string;
  readonly position?: Point;
  /** Burning heat sources: combustion air from the room (room-air dependent) or from outside (room-sealed). */
  readonly combustionAir?: CombustionAir;
  /** Stoves: a water jacket that gives heat to the heating water. */
  readonly waterJacket?: boolean;
  /** Stoves with a water jacket: the heat source or buffer tank it feeds. */
  readonly feeds?: string;
  /** Nominal heat output in kW. */
  readonly power?: number;
  /** Burning heat sources: the chimney its flue gas goes up (#569). */
  readonly chimneyId?: string;
}

/** A chimney (IfcChimney): one or more flues from the cellar or a floor up over the roof (#569). */
export interface Chimney {
  readonly id: string;
  /** E.g. "Chimney living room". */
  readonly name: LocalizedName;
  /** The room it stands in or starts from. */
  readonly roomId?: string;
  /** Position on the floor plan in metres. */
  readonly position?: Point;
  /** Effective height in metres, from the lowest connection to the top. */
  readonly height?: number;
  /** Inside diameter of the flue in centimetres, e.g. 16 or 18. */
  readonly flueDiameter?: number;
  /** Number of separate flues; one while missing. */
  readonly flues?: number;
}

export interface HeatingCircuit {
  readonly id: string;
  /** E.g. "Underfloor heating ground floor", "Radiators". */
  readonly name: LocalizedName;
  /** The heat source it leaves. */
  readonly heatSourceId?: string;
  readonly type?: CircuitType;
  /** Design flow temperature in °C, e.g. 35 for underfloor heating, 55 for radiators. */
  readonly flowTemperature?: number;
  /** Design return temperature in °C. */
  readonly returnTemperature?: number;
  /** What it feeds without a manifold: radiators placed in the plan, surfaces or rooms. */
  readonly feeds?: readonly string[];
}

/** Usual underfloor heating pipes, outside diameter × wall thickness in millimetres. */
export const LOOP_PIPES = ["14x2", "16x2", "17x2", "20x2"] as const;
export type LoopPipe = (typeof LOOP_PIPES)[number];

/** One outlet of a manifold: one loop, numbered as on its label. */
export interface ManifoldOutlet {
  /** 1, 2, 3 … from the left, as on the label in the cabinet. */
  readonly number: number;
  /** What the loop heats: a surface, a room or a radiator placed in the plan. */
  readonly feeds?: string;
  /** Length of the loop in metres. */
  readonly length?: number;
  /** The valve actuator on this outlet, as a device of the smart home. */
  readonly actuatorId?: string;
  /** Set flow rate in litres per minute (hydraulic balancing, #480). */
  readonly flow?: number;
}

export interface Manifold {
  readonly id: string;
  /** E.g. "Manifold ground floor". */
  readonly name: LocalizedName;
  readonly circuitId?: string;
  readonly roomId?: string;
  /** The manifold placed in the plan, e.g. building_services:underfloor_manifold. */
  readonly attachedTo?: string;
  readonly outlets: readonly ManifoldOutlet[];
  /** Pipe of the loops, outside diameter × wall in mm (#567); 16×2 while missing. */
  readonly pipe?: LoopPipe;
}

/** Underfloor, wall or ceiling heating in a room. */
export interface HeatingSurface {
  readonly id: string;
  readonly roomId: string;
  readonly kind: SurfaceKind;
  /** The heated part of the room in metres on the plan; the whole room when missing. */
  readonly outline?: readonly Point[];
  /** Pipe spacing in centimetres, e.g. 10 or 15. */
  readonly spacing?: number;
}

/** How well the house keeps its heat, by the time it was built or last refurbished (#480). */
export const BUILDING_STANDARDS = [
  "before_1977",
  "1977_1994",
  "1995_2001",
  "2002_2015",
  "from_2016",
  "passive",
] as const;
export type BuildingStandard = (typeof BUILDING_STANDARDS)[number];

/** Panel radiator types by panels and convector fins, as on the maker's label (EN 442). */
export const RADIATOR_TYPES = ["10", "11", "21", "22", "33"] as const;
export type RadiatorType = (typeof RADIATOR_TYPES)[number];

/** What is known of a radiator placed in the plan, beyond its size (#566). */
export interface RadiatorSpec {
  /** Panel radiator type; type 22 is assumed while it is missing. */
  readonly type?: RadiatorType;
  /** Rated output in W at 75/65/20 °C from the maker's table, if known. */
  readonly power?: number;
}

/** What the rough hydraulic balancing (#480) starts from. */
export interface HeatingDesign {
  /** Building age or refurbishment standard; gives the heat load per square metre. */
  readonly standard?: BuildingStandard;
  /** Design outside temperature in °C for the place, e.g. -12 (Leipzig) or -14 (Dresden). */
  readonly outsideTemperature?: number;
  /** Type and rated output per radiator placed in the plan, by its element id (#566). */
  readonly radiators?: Readonly<Record<string, RadiatorSpec>>;
}

export interface Heating {
  readonly heatSources: readonly HeatSource[];
  readonly circuits: readonly HeatingCircuit[];
  readonly manifolds: readonly Manifold[];
  readonly surfaces: readonly HeatingSurface[];
  /** Assumptions for the rough hydraulic balancing (#480). */
  readonly design?: HeatingDesign;
  /** Chimneys and what is connected to them (#569). */
  readonly chimneys?: readonly Chimney[];
}

type Part = "heatSources" | "circuits" | "manifolds" | "surfaces";
const PARTS: readonly Part[] = ["heatSources", "circuits", "manifolds", "surfaces"];

export function heatingOf(house: House): Heating {
  return house.heating ?? { heatSources: [], circuits: [], manifolds: [], surfaces: [] };
}

const withHeating = (house: House, heating: Heating): House => ({ ...house, heating });

const replace = <T extends { readonly id: string }>(items: readonly T[], item: T): T[] => {
  const at = items.findIndex((i) => i.id === item.id);
  return at < 0 ? [...items, item] : items.map((i, n) => (n === at ? item : i));
};

const dropKey = <T extends object, K extends keyof T>(item: T, key: K): Omit<T, K> =>
  Object.fromEntries(Object.entries(item).filter(([k]) => k !== key)) as Omit<T, K>;

/** A new id with a prefix, unused in the house's heating part. */
export function newHeatingId(
  house: House,
  prefix: "heat" | "hc" | "manifold" | "surface" | "chimney",
  random: () => number = Math.random,
): string {
  const h = heatingOf(house);
  const used = new Set<string>([
    ...PARTS.flatMap((p) => h[p].map((x) => x.id)),
    ...(h.chimneys ?? []).map((x) => x.id),
  ]);
  for (;;) {
    const id = `${prefix}-${Math.floor(random() * 36 ** 6)
      .toString(36)
      .padStart(6, "0")}`;
    if (!used.has(id)) return id;
  }
}

export function putHeatingDesign(house: House, design: HeatingDesign): House {
  return withHeating(house, { ...heatingOf(house), design });
}

export function putHeatSource(house: House, source: HeatSource): House {
  const h = heatingOf(house);
  return withHeating(house, { ...h, heatSources: replace(h.heatSources, source) });
}

export function putHeatingCircuit(house: House, circuit: HeatingCircuit): House {
  const h = heatingOf(house);
  return withHeating(house, { ...h, circuits: replace(h.circuits, circuit) });
}

export function putManifold(house: House, manifold: Manifold): House {
  const h = heatingOf(house);
  const outlets = [...manifold.outlets].sort((a, b) => a.number - b.number);
  return withHeating(house, { ...h, manifolds: replace(h.manifolds, { ...manifold, outlets }) });
}

export function putHeatingSurface(house: House, surface: HeatingSurface): House {
  const h = heatingOf(house);
  return withHeating(house, { ...h, surfaces: replace(h.surfaces, surface) });
}

/** Removes any heating part by id and every link inside the heating to it. */
export function removeHeatingPart(house: House, id: string): House {
  const h = heatingOf(house);
  const heatSources = h.heatSources
    .filter((s) => s.id !== id)
    .map((s) => (s.feeds === id ? dropKey(s, "feeds") : s));
  const circuits = h.circuits
    .filter((c) => c.id !== id)
    .map((c) => {
      let next: HeatingCircuit = c;
      if (c.heatSourceId === id) next = dropKey(next, "heatSourceId");
      if (c.feeds?.includes(id)) next = { ...next, feeds: c.feeds.filter((f) => f !== id) };
      return next;
    });
  const manifolds = h.manifolds
    .filter((m) => m.id !== id)
    .map((m) => ({
      ...(m.circuitId === id ? dropKey(m, "circuitId") : m),
      outlets: m.outlets.map((o) => (o.feeds === id ? dropKey(o, "feeds") : o)),
    }));
  const surfaces = h.surfaces.filter((s) => s.id !== id);
  const chimneys = h.chimneys?.filter((c) => c.id !== id);
  return withHeating(house, {
    ...h,
    heatSources: heatSources.map((s) => (s.chimneyId === id ? dropKey(s, "chimneyId") : s)),
    circuits,
    manifolds,
    surfaces,
    ...(chimneys && { chimneys }),
  });
}

/** Saves a chimney and connects exactly these heat sources to it (#569). */
export function putChimney(house: House, chimney: Chimney, sourceIds: readonly string[]): House {
  const h = heatingOf(house);
  const connect = new Set(sourceIds);
  return withHeating(house, {
    ...h,
    chimneys: replace(h.chimneys ?? [], chimney),
    heatSources: h.heatSources.map((s) =>
      connect.has(s.id)
        ? { ...s, chimneyId: chimney.id }
        : s.chimneyId === chimney.id
          ? dropKey(s, "chimneyId")
          : s,
    ),
  });
}

/** How one room gets warm: each heating part in it and the way it is fed. */
export interface RoomHeat {
  /** "surface" (underfloor, wall, ceiling), "radiator" (an element in the plan) or "source" (a stove in the room). */
  readonly what: "surface" | "radiator" | "source";
  /** The surface, the placed element or the heat source. */
  readonly id: string;
  readonly surfaceKind?: SurfaceKind;
  readonly sourceKind?: HeatSourceKind;
  readonly circuit?: HeatingCircuit;
  readonly manifold?: Manifold;
  /** Outlet numbers of the manifold that feed it; a large room often has two loops. */
  readonly outlets?: readonly number[];
}

/** What heats a room, for the room panel ("Warmed by underfloor heating, circuit 1, manifold ground floor"). */
export function heatOfRoom(house: House, roomId: string): RoomHeat[] {
  const h = heatingOf(house);
  const inRoom = new Set(
    (house.apartment.furniture ?? []).filter((f) => f.roomId === roomId).map((f) => f.id),
  );
  const surfaces = h.surfaces.filter((s) => s.roomId === roomId);
  const out: RoomHeat[] = [];
  type Via = Pick<RoomHeat, "circuit" | "manifold" | "outlets">;
  const via = (target: string): Via => {
    for (const m of h.manifolds) {
      const outlets = m.outlets.filter((o) => o.feeds === target).map((o) => o.number);
      if (outlets.length > 0) {
        const circuit = h.circuits.find((c) => c.id === m.circuitId);
        return { manifold: m, outlets, ...(circuit && { circuit }) };
      }
    }
    const circuit = h.circuits.find((c) => c.feeds?.includes(target));
    return circuit ? { circuit } : {};
  };
  for (const s of surfaces)
    out.push({ what: "surface", id: s.id, surfaceKind: s.kind, ...via(s.id) });
  // A loop may name the room itself instead of a drawn surface.
  const roomVia = via(roomId);
  if (surfaces.length === 0 && (roomVia.manifold ?? roomVia.circuit))
    out.push({ what: "surface", id: roomId, surfaceKind: "floor", ...roomVia });
  const linked = new Set<string>([
    ...h.circuits.flatMap((c) => c.feeds ?? []),
    ...h.manifolds.flatMap((m) => m.outlets.flatMap((o) => (o.feeds ? [o.feeds] : []))),
  ]);
  for (const id of inRoom) if (linked.has(id)) out.push({ what: "radiator", id, ...via(id) });
  for (const s of h.heatSources) {
    const local = s.kind === "wood_stove" || s.kind === "fireplace" || s.kind === "electric";
    if (local && (s.roomId === roomId || (s.attachedTo && inRoom.has(s.attachedTo))))
      out.push({ what: "source", id: s.id, sourceKind: s.kind });
  }
  return out;
}

/** Drops room, plan and device links to parts that are gone, e.g. after a radiator was removed in the plan. */
export function pruneHeating(house: House): House {
  if (!house.heating) return house;
  const rooms = new Set(house.apartment.rooms.map((r) => r.id));
  const furniture = new Set((house.apartment.furniture ?? []).map((f) => f.id));
  const devices = new Set(house.household.devices.map((d) => d.id));
  const h = house.heating;
  const surfaces = h.surfaces.filter((s) => rooms.has(s.roomId));
  const own = new Set<string>([
    ...h.heatSources.map((x) => x.id),
    ...h.circuits.map((x) => x.id),
    ...h.manifolds.map((x) => x.id),
    ...surfaces.map((x) => x.id),
  ]);
  const target = (id: string) => own.has(id) || rooms.has(id) || furniture.has(id);
  let changed = false;
  const mark = <T>(a: T, b: T): T => {
    if (a !== b) changed = true;
    return b;
  };
  const heatSources = h.heatSources.map((s) => {
    let n: HeatSource = s;
    if (s.roomId && !rooms.has(s.roomId)) n = dropKey(n, "roomId");
    if (s.attachedTo && !furniture.has(s.attachedTo)) n = dropKey(n, "attachedTo");
    return mark(s, n);
  });
  const chimneys = h.chimneys?.map((c) =>
    mark(c, c.roomId && !rooms.has(c.roomId) ? dropKey(c, "roomId") : c),
  );
  const circuits = h.circuits.map((c) =>
    mark(c, c.feeds && !c.feeds.every(target) ? { ...c, feeds: c.feeds.filter(target) } : c),
  );
  const manifolds = h.manifolds.map((m) => {
    let n: Manifold = m;
    if (m.roomId && !rooms.has(m.roomId)) n = dropKey(n, "roomId");
    if (m.attachedTo && !furniture.has(m.attachedTo)) n = dropKey(n, "attachedTo");
    const outlets = m.outlets.map((o) => {
      let x: ManifoldOutlet = o;
      if (o.feeds && !target(o.feeds)) x = dropKey(x, "feeds");
      if (o.actuatorId && !devices.has(o.actuatorId)) x = dropKey(x, "actuatorId");
      return x;
    });
    if (outlets.some((o, i) => o !== m.outlets[i])) n = { ...n, outlets };
    return mark(m, n);
  });
  if (surfaces.length !== h.surfaces.length) changed = true;
  let design = h.design;
  if (design?.radiators && Object.keys(design.radiators).some((id) => !furniture.has(id))) {
    changed = true;
    const radiators = Object.fromEntries(
      Object.entries(design.radiators).filter(([id]) => furniture.has(id)),
    );
    design =
      Object.keys(radiators).length > 0 ? { ...design, radiators } : dropKey(design, "radiators");
  }
  return changed
    ? withHeating(house, {
        ...h,
        heatSources,
        circuits,
        manifolds,
        surfaces,
        ...(chimneys && { chimneys }),
        ...(design && { design }),
      })
    : house;
}

/** Calm hints for the heating view: outlets without a room, surfaces without a loop. */
export interface HeatingHint {
  readonly kind:
    | "outlet-without-target"
    | "surface-without-loop"
    | "room-air-stove"
    | "stove-without-chimney"
    | "shared-flue";
  /** The manifold, surface or heat source the hint is about. */
  readonly id: string;
  readonly outlet?: number;
}

export function heatingHints(house: House): HeatingHint[] {
  const h = heatingOf(house);
  const hints: HeatingHint[] = [];
  for (const m of h.manifolds)
    for (const o of m.outlets)
      if (!o.feeds) hints.push({ kind: "outlet-without-target", id: m.id, outlet: o.number });
  const fed = new Set<string>([
    ...h.circuits.flatMap((c) => c.feeds ?? []),
    ...h.manifolds.flatMap((m) => m.outlets.flatMap((o) => (o.feeds ? [o.feeds] : []))),
  ]);
  for (const s of h.surfaces)
    if (!fed.has(s.id) && !fed.has(s.roomId))
      hints.push({ kind: "surface-without-loop", id: s.id });
  for (const s of h.heatSources)
    if ((s.kind === "wood_stove" || s.kind === "fireplace") && s.combustionAir === "room")
      hints.push({ kind: "room-air-stove", id: s.id });
  // Chimneys (#569): only where the house knows chimneys at all, so a house without them stays quiet.
  const chimneys = h.chimneys ?? [];
  if (chimneys.length > 0) {
    for (const s of h.heatSources)
      if ((s.kind === "wood_stove" || s.kind === "fireplace") && !s.chimneyId)
        hints.push({ kind: "stove-without-chimney", id: s.id });
    for (const c of chimneys) {
      const on = h.heatSources.filter((s) => s.chimneyId === c.id);
      if (on.length > (c.flues ?? 1)) hints.push({ kind: "shared-flue", id: c.id });
    }
  }
  return hints;
}

/**
 * Problems in the heating part, as short English sentences; empty when it is
 * fine. Links inside the heating must hold; room, plan and device links may
 * point to parts that are gone for now and are dropped by pruneHeating.
 * `parts` are ids used elsewhere in the house, which a heating part must not reuse.
 */
export function heatingProblems(input: unknown, parts: ReadonlySet<unknown>): string[] {
  const problems: string[] = [];
  const problem = (text: string) => problems.push(text);
  const isObj = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const isName = (v: unknown) =>
    (typeof v === "string" && v.trim() !== "") ||
    (isObj(v) &&
      Object.keys(v).length > 0 &&
      Object.values(v).every((x) => typeof x === "string" && x.trim() !== ""));
  const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const isText = (v: unknown) => typeof v === "string" && v !== "";
  const isPoint = (p: unknown) => isObj(p) && isNum(p.x) && isNum(p.y);
  const optionalText = (item: Record<string, unknown>, key: string, path: string) => {
    if (item[key] !== undefined && !isText(item[key])) problem(`${path}.${key} must be text`);
  };
  if (!isObj(input)) return ["heating must be an object"];
  const list = (key: Part): Record<string, unknown>[] => {
    const value = input[key];
    if (!Array.isArray(value)) {
      problem(`heating.${key} must be a list`);
      return [];
    }
    return value.map((v, i) => {
      if (!isObj(v)) problem(`heating.${key}[${String(i)}] must be an object`);
      return isObj(v) ? v : {};
    });
  };
  const lists = Object.fromEntries(PARTS.map((p) => [p, list(p)])) as Record<
    Part,
    Record<string, unknown>[]
  >;
  const ids = new Set<unknown>();
  for (const p of PARTS)
    lists[p].forEach((item, i) => {
      const path = `heating.${p}[${String(i)}]`;
      if (!isText(item.id)) problem(`${path}.id is missing`);
      else if (ids.has(item.id) || parts.has(item.id))
        problem(`${path}.id "${String(item.id)}" is used twice`);
      else ids.add(item.id);
    });
  const chimneyIds = new Set<unknown>();
  if (input.chimneys !== undefined) {
    if (!Array.isArray(input.chimneys)) problem("heating.chimneys must be a list");
    else
      input.chimneys.forEach((c: unknown, i) => {
        const path = `heating.chimneys[${String(i)}]`;
        if (!isObj(c)) {
          problem(`${path} must be an object`);
          return;
        }
        if (!isText(c.id)) problem(`${path}.id is missing`);
        else if (ids.has(c.id) || parts.has(c.id) || chimneyIds.has(c.id))
          problem(`${path}.id "${String(c.id)}" is used twice`);
        else chimneyIds.add(c.id);
        if (!isName(c.name)) problem(`${path}.name is missing`);
        optionalText(c, "roomId", path);
        if (c.position !== undefined && !isPoint(c.position))
          problem(`${path}.position needs x and y`);
        if (c.height !== undefined && !(isNum(c.height) && c.height > 0 && c.height <= 100))
          problem(`${path}.height must be metres between 0 and 100`);
        if (
          c.flueDiameter !== undefined &&
          !(isNum(c.flueDiameter) && c.flueDiameter >= 5 && c.flueDiameter <= 100)
        )
          problem(`${path}.flueDiameter must be centimetres between 5 and 100`);
        if (
          c.flues !== undefined &&
          !(Number.isInteger(c.flues) && (c.flues as number) >= 1 && (c.flues as number) <= 12)
        )
          problem(`${path}.flues must be 1 to 12`);
      });
  }
  const sourceIds = new Set(lists.heatSources.map((s) => s.id));
  const circuitIds = new Set(lists.circuits.map((c) => c.id));

  lists.heatSources.forEach((s, i) => {
    const path = `heating.heatSources[${String(i)}]`;
    if (!isName(s.name)) problem(`${path}.name is missing`);
    if (!(HEAT_SOURCE_KINDS as readonly unknown[]).includes(s.kind))
      problem(`${path}.kind must be one of ${HEAT_SOURCE_KINDS.join(", ")}`);
    optionalText(s, "roomId", path);
    optionalText(s, "attachedTo", path);
    if (s.position !== undefined && !isPoint(s.position)) problem(`${path}.position needs x and y`);
    if (s.combustionAir !== undefined) {
      if (!(COMBUSTION_AIR as readonly unknown[]).includes(s.combustionAir))
        problem(`${path}.combustionAir must be room or outside`);
      else if (!(BURNS_IN_ROOM as readonly unknown[]).includes(s.kind))
        problem(`${path}.combustionAir is only for heat sources that burn`);
    }
    if (s.waterJacket !== undefined && typeof s.waterJacket !== "boolean")
      problem(`${path}.waterJacket must be true or false`);
    if (s.feeds !== undefined) {
      if (!sourceIds.has(s.feeds) || s.feeds === s.id)
        problem(`${path}.feeds must be another heat source`);
      if (s.waterJacket !== true) problem(`${path}.feeds needs a water jacket`);
    }
    if (s.power !== undefined && !(isNum(s.power) && s.power > 0 && s.power <= 1000))
      problem(`${path}.power must be kW between 0 and 1000`);
    if (s.chimneyId !== undefined) {
      if (!chimneyIds.has(s.chimneyId)) problem(`${path}.chimneyId is unknown`);
      else if (!(BURNS_IN_ROOM as readonly unknown[]).includes(s.kind))
        problem(`${path}.chimneyId is only for heat sources that burn`);
    }
  });

  const temperature = (v: unknown) => isNum(v) && v >= 15 && v <= 95;
  lists.circuits.forEach((c, i) => {
    const path = `heating.circuits[${String(i)}]`;
    if (!isName(c.name)) problem(`${path}.name is missing`);
    if (c.heatSourceId !== undefined && !sourceIds.has(c.heatSourceId))
      problem(`${path}.heatSourceId is unknown`);
    if (c.type !== undefined && !(CIRCUIT_TYPES as readonly unknown[]).includes(c.type))
      problem(`${path}.type must be direct or mixed`);
    for (const key of ["flowTemperature", "returnTemperature"])
      if (c[key] !== undefined && !temperature(c[key]))
        problem(`${path}.${key} must be °C between 15 and 95`);
    if (
      temperature(c.flowTemperature) &&
      temperature(c.returnTemperature) &&
      (c.returnTemperature as number) >= (c.flowTemperature as number)
    )
      problem(`${path}.returnTemperature must be below flowTemperature`);
    if (c.feeds !== undefined && !(Array.isArray(c.feeds) && c.feeds.every(isText)))
      problem(`${path}.feeds must be a list of ids`);
  });

  lists.manifolds.forEach((m, i) => {
    const path = `heating.manifolds[${String(i)}]`;
    if (!isName(m.name)) problem(`${path}.name is missing`);
    if (m.circuitId !== undefined && !circuitIds.has(m.circuitId))
      problem(`${path}.circuitId is unknown`);
    optionalText(m, "roomId", path);
    optionalText(m, "attachedTo", path);
    if (m.pipe !== undefined && !(LOOP_PIPES as readonly unknown[]).includes(m.pipe))
      problem(`${path}.pipe must be one of ${LOOP_PIPES.join(", ")}`);
    if (!Array.isArray(m.outlets)) {
      problem(`${path}.outlets must be a list`);
      return;
    }
    const numbers = new Set<unknown>();
    m.outlets.forEach((o: unknown, j) => {
      const at = `${path}.outlets[${String(j)}]`;
      if (!isObj(o)) {
        problem(`${at} must be an object`);
        return;
      }
      if (!(Number.isInteger(o.number) && (o.number as number) >= 1 && (o.number as number) <= 32))
        problem(`${at}.number must be 1 to 32`);
      else if (numbers.has(o.number)) problem(`${at}.number ${String(o.number)} is used twice`);
      numbers.add(o.number);
      optionalText(o, "feeds", at);
      optionalText(o, "actuatorId", at);
      if (o.length !== undefined && !(isNum(o.length) && o.length > 0 && o.length <= 300))
        problem(`${at}.length must be metres between 0 and 300`);
      if (o.flow !== undefined && !(isNum(o.flow) && o.flow > 0 && o.flow <= 20))
        problem(`${at}.flow must be litres per minute between 0 and 20`);
    });
  });

  lists.surfaces.forEach((s, i) => {
    const path = `heating.surfaces[${String(i)}]`;
    if (!isText(s.roomId)) problem(`${path}.roomId is missing`);
    if (!(SURFACE_KINDS as readonly unknown[]).includes(s.kind))
      problem(`${path}.kind must be floor, wall or ceiling`);
    if (
      s.outline !== undefined &&
      !(Array.isArray(s.outline) && s.outline.length >= 3 && s.outline.every(isPoint))
    )
      problem(`${path}.outline needs at least three points`);
    if (s.spacing !== undefined && !(isNum(s.spacing) && s.spacing >= 5 && s.spacing <= 40))
      problem(`${path}.spacing must be centimetres between 5 and 40`);
  });

  const design = input.design;
  if (design !== undefined) {
    if (!isObj(design)) problem("heating.design must be an object");
    else {
      if (
        design.standard !== undefined &&
        !(BUILDING_STANDARDS as readonly unknown[]).includes(design.standard)
      )
        problem(`heating.design.standard must be one of ${BUILDING_STANDARDS.join(", ")}`);
      if (
        design.outsideTemperature !== undefined &&
        !(
          isNum(design.outsideTemperature) &&
          design.outsideTemperature >= -30 &&
          design.outsideTemperature <= 10
        )
      )
        problem("heating.design.outsideTemperature must be °C between -30 and 10");
      if (design.radiators !== undefined) {
        if (!isObj(design.radiators)) problem("heating.design.radiators must be an object");
        else
          for (const [id, spec] of Object.entries(design.radiators)) {
            const at = `heating.design.radiators.${id}`;
            if (!isObj(spec)) {
              problem(`${at} must be an object`);
              continue;
            }
            if (
              spec.type !== undefined &&
              !(RADIATOR_TYPES as readonly unknown[]).includes(spec.type)
            )
              problem(`${at}.type must be one of ${RADIATOR_TYPES.join(", ")}`);
            if (
              spec.power !== undefined &&
              !(isNum(spec.power) && spec.power > 0 && spec.power <= 20000)
            )
              problem(`${at}.power must be W between 0 and 20000`);
          }
      }
    }
  }
  return problems;
}
