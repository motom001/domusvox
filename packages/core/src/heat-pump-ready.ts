/**
 * Ready for a heat pump? (#566): whether the radiators and heating surfaces of
 * each room still give enough heat at a lower flow temperature, which room
 * decides the lowest flow temperature of the whole house, and which radiator
 * is the bottleneck there.
 *
 * Like the hydraulic balancing (#480) this is a rough estimate from what
 * DomusVox knows, never a design:
 *
 * - The heat each room needs is the room heat load of the balancing.
 * - A radiator's rated output at 75/65/20 °C is the maker's value when it is
 *   entered, else estimated from its type (10, 11, 21, 22, 33), length and
 *   height with typical catalogue values per metre at 600 mm height, scaled
 *   by (height / 0.6)^0.8.
 * - Its output at another flow temperature follows the exponent method of
 *   EN 442: rated output × (ΔT / 49.8 K)^1.3, ΔT being the logarithmic mean
 *   temperature difference between water and room.
 * - An underfloor, wall or ceiling heating gives about K × (mean water
 *   temperature − room temperature) per square metre, K falling with the pipe
 *   spacing (about 6 W/(m²·K) at 10 cm, 5 at 20 cm, tiles or screed without
 *   a thick covering), up to the comfort limit of EN 1264 the balancing uses.
 *   A towel radiator counts as type 10 while nothing else is known.
 * - A heat pump runs with a small spread; 5 K between flow and return is
 *   assumed.
 */
import { heatingBalance } from "./heating-balance.ts";
import { type RadiatorType, heatOfRoom, heatingOf } from "./heating.ts";
import type { Furniture, House } from "./model.ts";
import { polygonArea } from "./site.ts";

/** Typical rated output in W per metre of a 600 mm high panel radiator at 75/65/20 °C, by type. */
export const RADIATOR_OUTPUT_PER_METRE: Record<RadiatorType, number> = {
  "10": 650,
  "11": 1040,
  "21": 1350,
  "22": 1680,
  "33": 2400,
};
/** Assumed while a radiator does not say its type: the most common one. */
export const DEFAULT_RADIATOR_TYPE: RadiatorType = "22";
/** Radiator exponent after EN 442 for panel radiators. */
export const RADIATOR_EXPONENT = 1.3;
/** Logarithmic mean temperature difference at 75/65/20 °C. */
const RATED_DIFFERENCE = 10 / Math.log(55 / 45);
/** Flow minus return of a heat pump circuit in K. */
export const HEAT_PUMP_SPREAD = 5;
/** Flow temperatures checked, low to high, in °C. */
export const FLOW_STEPS = [30, 35, 40, 45, 50, 55, 60, 65, 70, 75] as const;
/** Up to this flow temperature a heat pump usually works well. */
export const HEAT_PUMP_GOOD = 45;
/** Up to this flow temperature a heat pump works, but uses noticeably more power. */
export const HEAT_PUMP_POSSIBLE = 55;

const SURFACE_LIMIT = { floor: 100, wall: 120, ceiling: 70 } as const;
const DEFAULT_SPACING = 15;

const round = (value: number, step: number) => Math.round(value / step) * step;

/** Length and height of a radiator in metres from its footprint. */
function radiatorSize(f: Furniture): { length: number; height: number } {
  let length = 0;
  for (let i = 0; i < f.footprint.length; i++) {
    const a = f.footprint[i];
    const b = f.footprint[(i + 1) % f.footprint.length];
    if (a && b) length = Math.max(length, Math.hypot(b.x - a.x, b.y - a.y));
  }
  return { length, height: f.height };
}

/** Estimated rated output in W at 75/65/20 °C of a panel radiator. */
export function radiatorRatedOutput(type: RadiatorType, length: number, height: number): number {
  if (!(length > 0 && height > 0)) return 0;
  return round(RADIATOR_OUTPUT_PER_METRE[type] * length * (height / 0.6) ** 0.8, 10);
}

/** Output in W of a radiator with this rated output at the flow and return temperature. */
export function radiatorOutputAt(rated: number, flow: number, ret: number, inside: number): number {
  if (flow <= inside) return 0;
  const back = Math.min(Math.max(ret, inside + 0.5), flow - 0.1);
  const difference = (flow - back) / Math.log((flow - inside) / (back - inside));
  return rated * (difference / RATED_DIFFERENCE) ** RADIATOR_EXPONENT;
}

/** Heat per square metre of an underfloor, wall or ceiling heating. */
export function surfaceOutputPerArea(
  spacing: number,
  meanWater: number,
  inside: number,
  limit: number,
): number {
  const k = Math.max(3, 7.5 - 0.13 * spacing);
  return Math.min(limit, Math.max(0, k * (meanWater - inside)));
}

export interface ReadyRadiator {
  /** The radiator placed in the plan. */
  readonly id: string;
  readonly type: RadiatorType;
  /** True while the type is the default, not set for this radiator. */
  readonly typeAssumed: boolean;
  /** Rated output in W at 75/65/20 °C. */
  readonly rated: number;
  /** True when the rated output is the maker's value, not estimated from size. */
  readonly ratedKnown: boolean;
  readonly length: number;
  readonly height: number;
}

export interface ReadyRoom {
  readonly roomId: string;
  readonly insideTemperature: number;
  /** Heat the room needs on the coldest day in W. */
  readonly load: number;
  /** Output of all water-fed emitters in W, at each flow temperature of FLOW_STEPS. */
  readonly output: readonly number[];
  /** Lowest flow temperature that is enough, or undefined when even 75 °C is not. */
  readonly lowestFlow?: number;
  readonly radiators: readonly ReadyRadiator[];
  /** The radiator to swap first: the one with the smallest output. */
  readonly bottleneck?: string;
}

export interface HeatPumpReadiness {
  readonly rooms: readonly ReadyRoom[];
  /** Lowest flow temperature for the whole house, or undefined when a room needs more than 75 °C. */
  readonly lowestFlow?: number;
  /** The rooms that decide the lowest flow temperature. */
  readonly deciding: readonly string[];
  /** True when any radiator's type or output was assumed. */
  readonly assumed: boolean;
}

/** Whether the heating surfaces and radiators of the house fit a heat pump. */
export function heatPumpReadiness(house: House): HeatPumpReadiness {
  const balance = heatingBalance(house);
  const h = heatingOf(house);
  const specs = h.design?.radiators ?? {};
  const furniture = new Map((house.apartment.furniture ?? []).map((f) => [f.id, f]));
  const surfaces = new Map(h.surfaces.map((s) => [s.id, s]));
  const rooms: ReadyRoom[] = [];

  for (const r of balance.rooms) {
    const room = house.apartment.rooms.find((x) => x.id === r.roomId);
    if (!room) continue;
    const parts = heatOfRoom(house, r.roomId);
    const radiators: ReadyRadiator[] = [];
    for (const part of parts) {
      if (part.what !== "radiator") continue;
      const f = furniture.get(part.id);
      if (!f || f.element?.includes("infrared")) continue;
      const spec = specs[part.id] ?? {};
      // A towel radiator gives about as much as a single panel without fins.
      const towel = f.element?.includes("towel") ?? false;
      const type = spec.type ?? (towel ? "10" : DEFAULT_RADIATOR_TYPE);
      const { length, height } = radiatorSize(f);
      radiators.push({
        id: part.id,
        type,
        typeAssumed: spec.type === undefined && spec.power === undefined,
        rated: spec.power ?? radiatorRatedOutput(type, length, height),
        ratedKnown: spec.power !== undefined,
        length: round(length, 0.01),
        height: round(height, 0.01),
      });
    }
    const heated = parts.filter((p) => p.what === "surface");
    if (radiators.length === 0 && heated.length === 0) continue;

    const inside = r.insideTemperature;
    const output = FLOW_STEPS.map((flow) => {
      const ret = flow - HEAT_PUMP_SPREAD;
      let watts = radiators.reduce(
        (sum, x) => sum + radiatorOutputAt(x.rated, flow, ret, inside),
        0,
      );
      for (const part of heated) {
        const surface = surfaces.get(part.id);
        const area = surface?.outline ? polygonArea(surface.outline) : r.area;
        const kind = part.surfaceKind ?? "floor";
        watts +=
          area *
          surfaceOutputPerArea(
            surface?.spacing ?? DEFAULT_SPACING,
            flow - HEAT_PUMP_SPREAD / 2,
            inside,
            SURFACE_LIMIT[kind],
          );
      }
      return round(watts, 10);
    });
    const at = output.findIndex((w) => w >= r.load);
    const bottleneck = [...radiators].sort((a, b) => a.rated - b.rated)[0]?.id;
    rooms.push({
      roomId: r.roomId,
      insideTemperature: inside,
      load: r.load,
      output,
      ...(at >= 0 && { lowestFlow: FLOW_STEPS[at] }),
      radiators,
      ...(bottleneck !== undefined && { bottleneck }),
    });
  }

  const tooCold = rooms.some((r) => r.lowestFlow === undefined);
  const highest = Math.max(...rooms.map((r) => r.lowestFlow ?? Infinity));
  const lowestFlow = !tooCold && rooms.length > 0 ? highest : undefined;
  const deciding = rooms
    .filter((r) => (tooCold ? r.lowestFlow === undefined : r.lowestFlow === highest))
    .map((r) => r.roomId);
  return {
    rooms,
    ...(lowestFlow !== undefined && { lowestFlow }),
    deciding,
    assumed: rooms.some((r) => r.radiators.some((x) => x.typeAssumed)),
  };
}
