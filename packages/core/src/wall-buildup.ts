/**
 * Wall build-up and condensation inside a wall (#570): the layers of a wall
 * from inside to outside, the U-value that follows from them, and whether
 * water vapour would condense inside the wall in winter, and where.
 *
 * Method after Glaser (DIN 4108-3, EN ISO 13788), as a rough estimate, never
 * an expert opinion (D28); a full hygrothermal simulation (WUFI) stays the
 * expert's job:
 *
 * - Steady heat flow: the temperature falls through each layer in proportion
 *   to its thermal resistance d/λ, with the surface resistances Rsi 0.25 and
 *   Rse 0.04 m²K/W for the condensation check and 0.13 / 0.04 for the U-value.
 * - Steady vapour flow: the vapour pressure falls through each layer in
 *   proportion to its equivalent air layer thickness sd = μ·d.
 * - Standard winter climate of DIN 4108-3: inside 20 °C and 50 %, outside
 *   −5 °C and 80 %.
 * - Where the vapour pressure would rise above the saturation pressure at
 *   that place, water condenses. The check runs at every layer boundary and
 *   at ten points inside every layer.
 *
 * Material values are rounded design values from DIN 4108-4 and EN ISO 10456.
 *
 * The layers live on a drawn wall (`wall.layers`) or, for every outside wall
 * that has none, on the building (`building.outsideWallLayers`), so a house
 * without drawn walls can still say how its outside walls are built.
 */
import type { House, Wall } from "./model.ts";

/** Saturation vapour pressure over water in Pa (Magnus formula, as in the mould estimate). */
const saturation = (celsius: number) => 611.2 * Math.exp((17.62 * celsius) / (243.12 + celsius));

/** Wall layer materials with thermal conductivity λ in W/(m·K) and vapour resistance factor μ. */
export const LAYER_MATERIALS = {
  gypsum_plaster: { lambda: 0.51, mu: 10 },
  lime_plaster: { lambda: 1.0, mu: 15 },
  gypsum_board: { lambda: 0.25, mu: 8 },
  solid_brick: { lambda: 0.81, mu: 10 },
  perforated_brick: { lambda: 0.4, mu: 10 },
  sand_lime_brick: { lambda: 0.99, mu: 25 },
  concrete: { lambda: 2.3, mu: 130 },
  aerated_concrete: { lambda: 0.12, mu: 10 },
  timber: { lambda: 0.13, mu: 50 },
  mineral_wool: { lambda: 0.035, mu: 1 },
  wood_fibre: { lambda: 0.045, mu: 5 },
  eps: { lambda: 0.035, mu: 100 },
  calcium_silicate: { lambda: 0.06, mu: 6 },
  // Foils: μ chosen so 0.2 mm give the usual sd value (retarder 2 m, barrier 100 m).
  vapour_retarder: { lambda: 0.2, mu: 10_000 },
  vapour_barrier: { lambda: 0.2, mu: 500_000 },
} as const satisfies Record<string, { readonly lambda: number; readonly mu: number }>;
export type LayerMaterial = keyof typeof LAYER_MATERIALS;
export const LAYER_MATERIAL_KEYS = Object.keys(LAYER_MATERIALS) as LayerMaterial[];

/** One layer of a wall, counted from inside to outside. */
export interface WallLayer {
  readonly material: LayerMaterial;
  /** Thickness in millimetres. */
  readonly thickness: number;
}

/** The standard winter climate of DIN 4108-3 for the condensation check. */
export const GLASER_CLIMATE = {
  inside: { celsius: 20, humidity: 50 },
  outside: { celsius: -5, humidity: 80 },
} as const;
const RSI_CONDENSATION = 0.25;
const RSI = 0.13;
const RSE = 0.04;
const STEPS = 10;

const round = (value: number, step: number) => Number((Math.round(value / step) * step).toFixed(3));

const resistance = (l: WallLayer) => l.thickness / 1000 / LAYER_MATERIALS[l.material].lambda;
const sdOf = (l: WallLayer) => (l.thickness / 1000) * LAYER_MATERIALS[l.material].mu;

/** U-value in W/(m²·K) of a wall with these layers, or undefined without layers. */
export function uValueOfLayers(layers: readonly WallLayer[] | undefined): number | undefined {
  if (!layers || layers.length === 0) return undefined;
  const total = RSI + RSE + layers.reduce((sum, l) => sum + resistance(l), 0);
  return round(1 / total, 0.01);
}

/** One layer boundary: inside surface, between two layers, outside surface. */
export interface GlaserPoint {
  /** 0 is the inside surface, n the outside surface after n layers. */
  readonly at: number;
  readonly celsius: number;
  /** Water vapour pressure in Pa. */
  readonly pressure: number;
  /** Saturation pressure at that temperature in Pa. */
  readonly saturation: number;
}

export interface GlaserResult {
  readonly uValue: number;
  readonly points: readonly GlaserPoint[];
  /** sd value of the whole wall in metres. */
  readonly sd: number;
  /** Indexes of the layers where water would condense; empty when it stays dry. */
  readonly wetLayers: readonly number[];
  readonly condensation: boolean;
}

/** The Glaser check of a wall with these layers in the standard winter climate. */
export function glaser(layers: readonly WallLayer[]): GlaserResult | undefined {
  const usable = layers.filter((l) => l.thickness > 0);
  if (usable.length === 0) return undefined;
  const { inside, outside } = GLASER_CLIMATE;
  const rTotal = RSI_CONDENSATION + RSE + usable.reduce((s, l) => s + resistance(l), 0);
  const sdTotal = usable.reduce((s, l) => s + sdOf(l), 0);
  const pIn = (saturation(inside.celsius) * inside.humidity) / 100;
  const pOut = (saturation(outside.celsius) * outside.humidity) / 100;
  const temperatureAt = (r: number) =>
    inside.celsius - ((inside.celsius - outside.celsius) * r) / rTotal;
  const pressureAt = (sd: number) => (sdTotal > 0 ? pIn - ((pIn - pOut) * sd) / sdTotal : pIn);

  const points: GlaserPoint[] = [];
  const wetLayers: number[] = [];
  let r = RSI_CONDENSATION;
  let sd = 0;
  const point = (at: number): GlaserPoint => {
    const celsius = temperatureAt(r);
    return {
      at,
      celsius: round(celsius, 0.1),
      pressure: Math.round(pressureAt(sd)),
      saturation: Math.round(saturation(celsius)),
    };
  };
  points.push(point(0));
  usable.forEach((layer, i) => {
    let wet = false;
    for (let step = 1; step <= STEPS; step++) {
      const rHere = r + (resistance(layer) * step) / STEPS;
      const sdHere = sd + (sdOf(layer) * step) / STEPS;
      if (pressureAt(sdHere) > saturation(temperatureAt(rHere)) + 1) wet = true;
    }
    if (wet) wetLayers.push(i);
    r += resistance(layer);
    sd += sdOf(layer);
    points.push(point(i + 1));
  });
  return {
    uValue: uValueOfLayers(usable) ?? 0,
    points,
    sd: round(sdTotal, 0.01),
    wetLayers,
    condensation: wetLayers.length > 0,
  };
}

/** Problems in the layers of a wall, as short English sentences. */
export function wallLayerProblems(input: unknown, path: string): string[] {
  if (!Array.isArray(input)) return [`${path} must be a list`];
  const problems: string[] = [];
  input.forEach((layer: unknown, i) => {
    const at = `${path}[${String(i)}]`;
    if (typeof layer !== "object" || layer === null) {
      problems.push(`${at} must be an object`);
      return;
    }
    const l = layer as Record<string, unknown>;
    if (!(LAYER_MATERIAL_KEYS as readonly unknown[]).includes(l.material))
      problems.push(`${at}.material must be one of ${LAYER_MATERIAL_KEYS.join(", ")}`);
    if (!(
      typeof l.thickness === "number" &&
      Number.isFinite(l.thickness) &&
      l.thickness > 0 &&
      l.thickness <= 2000
    ))
      problems.push(`${at}.thickness must be millimetres between 0 and 2000`);
  });
  return problems;
}

/** The layers of an outside wall: its own, else the building's for all outside walls. */
export function layersOf(house: House, wall: Wall | undefined): readonly WallLayer[] | undefined {
  return wall?.layers ?? house.building.outsideWallLayers;
}

/** Sets the build-up of all outside walls without their own, or removes it when empty. */
export function putOutsideWallLayers(house: House, layers: readonly WallLayer[]): House {
  const building =
    layers.length > 0
      ? { ...house.building, outsideWallLayers: layers }
      : (Object.fromEntries(
          Object.entries(house.building).filter(([k]) => k !== "outsideWallLayers"),
        ) as House["building"]);
  return { ...house, building };
}

/** Sets the layers of these walls, or removes them when the list is empty. */
export function putWallLayers(
  house: House,
  wallIds: readonly string[],
  layers: readonly WallLayer[],
): House {
  const ids = new Set(wallIds);
  const walls = house.apartment.walls?.map((w): Wall => {
    if (!ids.has(w.id)) return w;
    if (layers.length > 0) return { ...w, layers };
    return Object.fromEntries(Object.entries(w).filter(([k]) => k !== "layers")) as Wall;
  });
  return walls ? { ...house, apartment: { ...house.apartment, walls } } : house;
}
