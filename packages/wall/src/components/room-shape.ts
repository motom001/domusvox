import { pointInPolygon, type Point, type Room } from "@domusvox/core";

/**
 * How a room with a real shape (e.g. turned against the plan, from openPlan3D)
 * sits in its box on the floor plan. The box is the rectangle around the
 * shape; the glow of a light, the tap area and the name must stay inside the
 * walls, not fill the whole box.
 */

const share = (value: number, total: number) =>
  total > 0 ? Math.round((value / total) * 10000) / 100 : 0;

/** CSS clip-path that cuts the room's box down to its shape; undefined for plain boxes. */
export function roomClip(room: Room): string | undefined {
  const outline = room.outline;
  if (!outline || outline.length < 3) return undefined;
  const { x, y, width, depth } = room.area;
  const corners = outline.map((p) => `${share(p.x - x, width)}% ${share(p.y - y, depth)}%`);
  return `polygon(${corners.join(", ")})`;
}

/**
 * Where the room's name goes, in percent of its box, when the usual top-left
 * corner of the box lies outside the room. The name then sits a little inside
 * the highest corner of the shape, centred there.
 */
export function nameSpot(room: Room): { x: string; y: string } | undefined {
  const outline = room.outline;
  if (!outline || outline.length < 3) return undefined;
  const { x, y, width, depth } = room.area;
  const usual: Point = { x: x + width * 0.1, y: y + depth * 0.06 };
  if (pointInPolygon(usual, outline)) return undefined;
  const middle = {
    x: outline.reduce((sum, p) => sum + p.x, 0) / outline.length,
    y: outline.reduce((sum, p) => sum + p.y, 0) / outline.length,
  };
  const top = outline.reduce((best, p) => (p.y < best.y ? p : best));
  const spot = { x: top.x + (middle.x - top.x) * 0.3, y: top.y + (middle.y - top.y) * 0.3 };
  return { x: `${share(spot.x - x, width)}%`, y: `${share(spot.y - y, depth)}%` };
}
