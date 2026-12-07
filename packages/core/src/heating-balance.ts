/**
 * Rough hydraulic balancing (#480): how much heat each room needs and how
 * much water each loop and radiator should get, from what DomusVox knows.
 *
 * The method is deliberately simple, like "Verfahren A" of the German VdZ
 * guideline: the heat load of a room is its floor area times a heat load per
 * square metre for the building's age or refurbishment standard, scaled to
 * the room's inside temperature and the place's design outside temperature.
 * A full heat load calculation (DIN EN 12831, "Verfahren B") stays the job of
 * the heating engineer, so every result is a rough estimate, never a
 * certificate.
 *
 * - Heating surfaces in a room take the load first, up to what they can give
 *   (about 100 W/m² for a floor, EN 1264 comfort limit). Radiators share the
 *   rest equally; an infrared panel takes its share but needs no water.
 * - A surface fed by several loops shares its load by loop length, or equally
 *   while a length is missing.
 * - Water flow = heat ÷ (4.19 kJ/(kg·K) × spread), the spread being flow minus
 *   return temperature of the circuit.
 * - A radiator valve gets the kv value it needs at 10 kPa pressure drop; the
 *   presetting is read from the valve maker's table with that value.
 *
 * The per-area values are the usual rules of thumb for German buildings by
 * the thermal insulation ordinance they were built or refurbished to (WSchV
 * 1977/1995, EnEV 2002, EnEV 2016/GEG); published tables differ by some
 * W/m², which is well inside what a rough estimate means.
 */
import {
  type BuildingStandard,
  type HeatingCircuit,
  type SurfaceKind,
  heatOfRoom,
  heatingOf,
} from "./heating.ts";
import type { House, Room, RoomUse } from "./model.ts";
import { polygonArea } from "./site.ts";

/** Heat load per square metre at 20 °C inside and −12 °C outside, by standard. */
export const HEAT_LOAD_PER_AREA: Record<BuildingStandard, number> = {
  before_1977: 120,
  "1977_1994": 90,
  "1995_2001": 65,
  "2002_2015": 50,
  from_2016: 35,
  passive: 15,
};

/** Used while the house says neither its standard nor its year of construction. */
export const DEFAULT_STANDARD: BuildingStandard = "1995_2001";

/**
 * The standard a house was built to by its year of construction, as long as
 * it was not insulated later: the thermal insulation ordinance in force then
 * (WSchV 1977 and 1995, EnEV 2002, EnEV 2016/GEG).
 */
export function standardOfYear(year: number): BuildingStandard {
  if (year < 1977) return "before_1977";
  if (year < 1995) return "1977_1994";
  if (year < 2002) return "1995_2001";
  if (year < 2016) return "2002_2015";
  return "from_2016";
}
/** Used while the house does not say its design outside temperature (most of Germany: −12 to −14 °C). */
export const DEFAULT_OUTSIDE_TEMPERATURE = -12;

/** Inside design temperature by room use, after DIN EN 12831 national annex. */
export function insideTemperature(use: RoomUse | undefined): number {
  switch (use) {
    case "bathroom":
      return 24;
    case "hallway":
    case "storage":
      return 15;
    case "laundry":
      return 18;
    default:
      return 20;
  }
}

/** What a heating surface can give per square metre at most. */
const SURFACE_LIMIT: Record<SurfaceKind, number> = { floor: 100, wall: 120, ceiling: 70 };
/** Spread (flow minus return) when a circuit does not say: surfaces 7 K, radiators 10 K. */
const SPREAD_SURFACE = 7;
const SPREAD_RADIATOR = 10;
/** Pressure drop over a radiator valve the kv value is given for, in kPa. */
export const VALVE_PRESSURE = 10;

export interface BalanceAssumptions {
  readonly standard: BuildingStandard;
  /** True while the standard is not set for this house: from its year of construction, else the default. */
  readonly standardAssumed: boolean;
  /** The year of construction the standard was taken from, while it is not set. */
  readonly standardFromYear?: number;
  readonly outsideTemperature: number;
  readonly outsideAssumed: boolean;
  /** W/m² at 20 °C inside for the standard and outside temperature. */
  readonly heatLoadPerArea: number;
  /** kPa over a radiator valve the kv values are given for. */
  readonly valvePressure: number;
}

/** One emitter's share of a room: a loop of a manifold, a radiator or an electric panel. */
export interface BalanceEmitter {
  /** "manifoldId:n" for a loop, the placed element's id for a radiator or panel. */
  readonly id: string;
  readonly kind: "loop" | "radiator" | "electric";
  readonly roomId: string;
  /** Heat it should give in W. */
  readonly load: number;
  readonly circuitId?: string;
  readonly manifoldId?: string;
  readonly outlet?: number;
  /** Flow minus return temperature in K. */
  readonly spread?: number;
  /** Water flow in litres per minute, as on the flow meter of a manifold. */
  readonly flow?: number;
  /** Water flow in litres per hour, as radiator valve tables give it. */
  readonly flowPerHour?: number;
  /** kv value the radiator valve needs at the valve pressure. */
  readonly kv?: number;
}

export interface BalanceRoom {
  readonly roomId: string;
  /** Floor area in m². */
  readonly area: number;
  readonly insideTemperature: number;
  /** Heat load in W. */
  readonly load: number;
  readonly emitters: readonly BalanceEmitter[];
  /** W the heating surfaces cannot give and no radiator is there to take. */
  readonly short: number;
  /** A stove or fireplace stands in the room; it is not counted. */
  readonly stove: boolean;
}

export interface BalanceTotal {
  readonly id: string;
  /** W. */
  readonly load: number;
  /** l/min. */
  readonly flow: number;
}

export interface BalanceSource {
  readonly id: string;
  readonly load: number;
  /** Nominal output in W, if known. */
  readonly power?: number;
  /** The rooms it feeds need more than it can give. */
  readonly tooSmall: boolean;
}

export interface HeatingBalance {
  readonly assumptions: BalanceAssumptions;
  readonly rooms: readonly BalanceRoom[];
  readonly manifolds: readonly (BalanceTotal & { readonly outlets: readonly BalanceEmitter[] })[];
  readonly circuits: readonly BalanceTotal[];
  readonly sources: readonly BalanceSource[];
  /** Sum of all room loads in W. */
  readonly load: number;
}

const round = (value: number, step: number) => Math.round(value / step) * step;
const flowPerMinute = (watts: number, spread: number) => round(watts / (69.77 * spread), 0.1);
const flowPerHour = (watts: number, spread: number) => round((watts * 0.86) / spread, 1);

/** Floor area of a room in m². */
export function roomArea(room: Room): number {
  return room.outline && room.outline.length >= 3
    ? polygonArea(room.outline)
    : room.area.width * room.area.depth;
}

const spreadOf = (circuit: HeatingCircuit | undefined, fallback: number) =>
  circuit?.flowTemperature !== undefined &&
  circuit.returnTemperature !== undefined &&
  circuit.flowTemperature > circuit.returnTemperature
    ? circuit.flowTemperature - circuit.returnTemperature
    : fallback;

/** The rough hydraulic balancing of the whole house. */
export function heatingBalance(house: House): HeatingBalance {
  const h = heatingOf(house);
  const built = house.building.built;
  const standard =
    h.design?.standard ?? (built === undefined ? DEFAULT_STANDARD : standardOfYear(built));
  const outside = h.design?.outsideTemperature ?? DEFAULT_OUTSIDE_TEMPERATURE;
  const perArea = HEAT_LOAD_PER_AREA[standard];
  const assumptions: BalanceAssumptions = {
    standard,
    standardAssumed: h.design?.standard === undefined,
    ...(h.design?.standard === undefined && built !== undefined && { standardFromYear: built }),
    outsideTemperature: outside,
    outsideAssumed: h.design?.outsideTemperature === undefined,
    heatLoadPerArea: round((perArea * (20 - outside)) / 32, 1),
    valvePressure: VALVE_PRESSURE,
  };
  const furniture = new Map((house.apartment.furniture ?? []).map((f) => [f.id, f]));
  const surfaces = new Map(h.surfaces.map((s) => [s.id, s]));

  const rooms: BalanceRoom[] = [];
  for (const room of house.apartment.rooms) {
    const parts = heatOfRoom(house, room.id);
    if (parts.length === 0) continue;
    const area = round(roomArea(room), 0.1);
    const inside = insideTemperature(room.use);
    const load = round((area * perArea * (inside - outside)) / 32, 10);
    let rest = load;
    const emitters: BalanceEmitter[] = [];

    for (const part of parts.filter((p) => p.what === "surface")) {
      const surface = surfaces.get(part.id);
      const surfaceArea = surface?.outline ? polygonArea(surface.outline) : area;
      const give = Math.min(rest, surfaceArea * SURFACE_LIMIT[part.surfaceKind ?? "floor"]);
      rest -= give;
      const outlets = (part.manifold?.outlets ?? []).filter((o) =>
        part.outlets?.includes(o.number),
      );
      const spread = spreadOf(part.circuit, SPREAD_SURFACE);
      const byLength = outlets.length > 0 && outlets.every((o) => o.length !== undefined);
      const total = byLength ? outlets.reduce((sum, o) => sum + (o.length ?? 0), 0) : 0;
      for (const o of outlets) {
        const share = byLength && total > 0 ? (o.length ?? 0) / total : 1 / outlets.length;
        const w = round(give * share, 10);
        emitters.push({
          id: `${part.manifold?.id ?? ""}:${String(o.number)}`,
          kind: "loop",
          roomId: room.id,
          load: w,
          ...(part.circuit && { circuitId: part.circuit.id }),
          ...(part.manifold && { manifoldId: part.manifold.id }),
          outlet: o.number,
          spread,
          flow: flowPerMinute(w, spread),
        });
      }
    }

    const radiators = parts.filter((p) => p.what === "radiator");
    const each = radiators.length > 0 ? rest / radiators.length : 0;
    for (const part of radiators) {
      const w = round(each, 10);
      const electric = furniture.get(part.id)?.element?.includes("infrared") ?? false;
      if (electric) {
        emitters.push({ id: part.id, kind: "electric", roomId: room.id, load: w });
        continue;
      }
      const spread = spreadOf(part.circuit, SPREAD_RADIATOR);
      const perHour = flowPerHour(w, spread);
      emitters.push({
        id: part.id,
        kind: "radiator",
        roomId: room.id,
        load: w,
        ...(part.circuit && { circuitId: part.circuit.id }),
        ...(part.manifold && { manifoldId: part.manifold.id }),
        ...(part.outlets?.[0] !== undefined && { outlet: part.outlets[0] }),
        spread,
        flow: flowPerMinute(w, spread),
        flowPerHour: perHour,
        kv: round(perHour / 1000 / Math.sqrt(VALVE_PRESSURE / 100), 0.01),
      });
    }
    rooms.push({
      roomId: room.id,
      area,
      insideTemperature: inside,
      load,
      emitters,
      short: radiators.length > 0 ? 0 : round(rest, 10),
      stove: parts.some((p) => p.what === "source"),
    });
  }

  const emitters = rooms.flatMap((r) => r.emitters);
  const sum = (list: readonly BalanceEmitter[]): BalanceTotal & { id: string } => ({
    id: "",
    load: list.reduce((s, e) => s + e.load, 0),
    flow: round(
      list.reduce((s, e) => s + (e.flow ?? 0), 0),
      0.1,
    ),
  });
  const manifolds = h.manifolds.map((m) => {
    const outlets = emitters
      .filter((e) => e.manifoldId === m.id)
      .sort((a, b) => (a.outlet ?? 0) - (b.outlet ?? 0));
    return { ...sum(outlets), id: m.id, outlets };
  });
  const circuits = h.circuits.map((c) => ({
    ...sum(emitters.filter((e) => e.circuitId === c.id)),
    id: c.id,
  }));
  const sources: BalanceSource[] = h.heatSources
    .filter((s) => h.circuits.some((c) => c.heatSourceId === s.id))
    .map((s) => {
      const load = circuits
        .filter((c) => h.circuits.find((x) => x.id === c.id)?.heatSourceId === s.id)
        .reduce((total, c) => total + c.load, 0);
      const power = s.power !== undefined ? s.power * 1000 : undefined;
      return {
        id: s.id,
        load,
        ...(power !== undefined && { power }),
        tooSmall: power !== undefined && load > power,
      };
    });
  return {
    assumptions,
    rooms,
    manifolds,
    circuits,
    sources,
    load: rooms.reduce((s, r) => s + r.load, 0),
  };
}

/** Writes the computed flow of every loop to its manifold outlet, for the flow meters. */
export function applyBalance(house: House, balance: HeatingBalance = heatingBalance(house)): House {
  const h = heatingOf(house);
  if (h.manifolds.length === 0) return house;
  const flows = new Map<string, number>();
  for (const m of balance.manifolds)
    for (const e of m.outlets)
      if (e.flow !== undefined && e.outlet !== undefined)
        flows.set(`${m.id}:${String(e.outlet)}`, Math.min(20, Math.max(0.1, e.flow)));
  return {
    ...house,
    heating: {
      ...h,
      manifolds: h.manifolds.map((m) => ({
        ...m,
        outlets: m.outlets.map((o) => {
          const flow = flows.get(`${m.id}:${String(o.number)}`);
          return flow === undefined ? o : { ...o, flow };
        }),
      })),
    },
  };
}
