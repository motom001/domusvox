/**
 * Roof shapes and floors under the roof (#101): what the setup assistant asks
 * and suggests, and which sides of the house the gables face.
 */

import type { FloorKind, Point } from "./model.ts";
import type { SiteFacade } from "./facade.ts";

/** Roof shapes by their OpenStreetMap names ("roof:shape"). */
export const ROOF_SHAPES = [
  "gabled",
  "hipped",
  "half-hipped",
  "flat",
  "skillion",
  "mansard",
  "pyramidal",
] as const;
export type RoofShape = (typeof ROOF_SHAPES)[number];

export function isRoofShape(value: unknown): value is RoofShape {
  return (ROOF_SHAPES as readonly unknown[]).includes(value);
}

/** IFC's predefined roof types (IfcRoofTypeEnum) for the shapes DomusVox knows (D57). */
export const IFC_ROOF_TYPES: Readonly<Record<RoofShape, string>> = {
  gabled: "GABLE_ROOF",
  hipped: "HIP_ROOF",
  "half-hipped": "HIPPED_GABLE_ROOF",
  flat: "FLAT_ROOF",
  skillion: "SHED_ROOF",
  mansard: "MANSARD_ROOF",
  pyramidal: "PAVILION_ROOF",
};

/** The roof shape of an IFC predefined roof type, e.g. from an architect's file. */
export function roofShapeOfIfc(type: unknown): RoofShape | undefined {
  return ROOF_SHAPES.find((shape) => IFC_ROOF_TYPES[shape] === type);
}

/** Roofs with gable ends, for which the direction of the ridge matters. */
export function hasGables(shape: RoofShape | undefined): boolean {
  return shape === "gabled" || shape === "half-hipped" || shape === "mansard";
}

/**
 * Reads a roof shape as sources name it: OpenStreetMap names, German words of
 * the land register, or its codes (AX_Dachform). Undefined if unknown.
 */
export function roofShapeOf(value: string | undefined): RoofShape | undefined {
  if (value === undefined) return undefined;
  const text = value.trim().toLowerCase();
  if (isRoofShape(text)) return text;
  const named: Record<string, RoofShape> = {
    "1000": "flat",
    flachdach: "flat",
    "2100": "skillion",
    "2200": "skillion",
    pultdach: "skillion",
    "3100": "gabled",
    satteldach: "gabled",
    "3200": "hipped",
    walmdach: "hipped",
    "3300": "half-hipped",
    krüppelwalmdach: "half-hipped",
    "3400": "mansard",
    mansardendach: "mansard",
    mansarddach: "mansard",
    "3500": "pyramidal",
    zeltdach: "pyramidal",
    gambrel: "mansard",
    lean_to: "skillion",
  };
  return named[text];
}

/**
 * A first guess for the floors above ground, from the ground floor up: under
 * any roof but a flat one, the top floor of a house with two or more is
 * usually an attic someone lives in.
 */
export function suggestFloorKinds(levels: number, roof: RoofShape | undefined): FloorKind[] {
  const count = Math.max(1, Math.round(levels));
  const kinds: FloorKind[] = Array.from({ length: count }, () => "full");
  if (count >= 2 && roof !== undefined && roof !== "flat") kinds[count - 1] = "attic";
  return kinds;
}

/** The outward direction of a side, from the walls it spans. */
export function sideNormal(outline: readonly Point[], side: SiteFacade): Point | undefined {
  const n = outline.length;
  let area = 0;
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % n] ?? p;
    area += p.x * q.y - q.x * p.y;
  });
  const turn = area >= 0 ? 1 : -1;
  let x = 0;
  let y = 0;
  for (let i = 0; i < Math.min(side.edges ?? 1, n); i++) {
    const a = outline[(side.index + i) % n];
    const b = outline[(side.index + i + 1) % n];
    if (!a || !b) continue;
    x += turn * (b.y - a.y);
    y += turn * -(b.x - a.x);
  }
  const length = Math.hypot(x, y);
  return length > 0 ? { x: x / length, y: y / length } : undefined;
}

/**
 * The two ways a ridge can run, as the pairs of sides that would be the gable
 * ends; the first pair are the shorter sides (the ridge along the house),
 * which is the usual case.
 */
export function gableChoices(
  outline: readonly Point[],
  sides: readonly SiteFacade[],
): [SiteFacade[], SiteFacade[]] | undefined {
  const normals = sides.map((side) => ({ side, normal: sideNormal(outline, side) }));
  const first = normals.find((s) => s.normal);
  if (!first?.normal) return undefined;
  const axis = first.normal;
  const a: SiteFacade[] = [];
  const b: SiteFacade[] = [];
  for (const { side, normal } of normals) {
    if (!normal) continue;
    (Math.abs(normal.x * axis.x + normal.y * axis.y) >= Math.SQRT1_2 ? a : b).push(side);
  }
  if (a.length === 0 || b.length === 0) return undefined;
  const widest = (list: SiteFacade[]) => Math.max(...list.map((s) => s.length));
  return widest(a) <= widest(b) ? [a, b] : [b, a];
}
