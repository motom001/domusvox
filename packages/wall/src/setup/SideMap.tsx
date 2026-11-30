import type { Point, SiteFacade } from "@domusvox/core";

/** The walls of the outline that make up one side, as start and end corners. */
export function sideWalls(outline: readonly Point[], side: SiteFacade): [Point, Point][] {
  const n = outline.length;
  const walls: [Point, Point][] = [];
  for (let i = 0; i < Math.min(side.edges ?? 1, n); i++) {
    const a = outline[(side.index + i) % n];
    const b = outline[(side.index + i + 1) % n];
    if (a && b) walls.push([a, b]);
  }
  return walls;
}

/**
 * Where to stand to see a side: in front of its middle, looking at the house.
 * The direction is the length-weighted normal of its walls, pointing away
 * from the house whichever way the outline runs.
 */
export function viewpoint(
  outline: readonly Point[],
  side: SiteFacade,
  distance: number,
): { stand: Point; look: Point; middle: Point } | undefined {
  const walls = sideWalls(outline, side);
  // Twice the signed area; its sign tells which way the outline runs.
  let area = 0;
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length] ?? p;
    area += p.x * q.y - q.x * p.y;
  });
  const turn = area >= 0 ? 1 : -1;
  let nx = 0;
  let ny = 0;
  let mx = 0;
  let my = 0;
  let total = 0;
  for (const [a, b] of walls) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    nx += turn * dy;
    ny += turn * -dx;
    mx += ((a.x + b.x) / 2) * length;
    my += ((a.y + b.y) / 2) * length;
    total += length;
  }
  const size = Math.hypot(nx, ny);
  if (size === 0 || total === 0) return undefined;
  const out = { x: nx / size, y: ny / size };
  const middle = { x: mx / total, y: my / total };
  return {
    middle,
    stand: { x: middle.x + out.x * distance, y: middle.y + out.y * distance },
    look: { x: -out.x, y: -out.y },
  };
}

const points = (outline: readonly Point[]) =>
  outline.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");

/**
 * A small map of the house, north up, that shows which side is meant: the
 * side drawn thick, and where to stand with the view towards it. The text
 * next to it says the same in words.
 */
export function SideMap({
  outline,
  plot = [],
  side,
  label,
  north,
}: {
  outline: readonly Point[];
  /** Further buildings on the plot, to recognise the place. */
  plot?: readonly (readonly Point[])[];
  side: SiteFacade;
  label: string;
  north: string;
}) {
  const all = [...outline, ...plot.flat()];
  if (outline.length < 3) return null;
  const size = Math.max(
    8,
    ...outline.map((p) => Math.abs(p.x)),
    ...outline.map((p) => Math.abs(p.y)),
  );
  const distance = Math.max(4, size * 0.6);
  const view = viewpoint(outline, side, distance);
  if (!view) return null;
  const extent =
    Math.max(
      size,
      Math.abs(view.stand.x),
      Math.abs(view.stand.y),
      ...all.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))),
    ) * 1.15;
  const font = extent / 9;
  // The field of view: a wedge from the person to both ends of the side.
  const walls = sideWalls(outline, side);
  const first = walls[0]?.[0] ?? view.middle;
  const last = walls[walls.length - 1]?.[1] ?? view.middle;
  const eye = font * 0.45;
  const arrow = {
    x: view.stand.x + view.look.x * distance * 0.45,
    y: view.stand.y + view.look.y * distance * 0.45,
  };

  return (
    <svg
      class="setup__sidemap"
      viewBox={`${String(-extent)} ${String(-extent)} ${String(extent * 2)} ${String(extent * 2)}`}
      role="img"
      aria-label={label}
    >
      {plot.map((shape, i) => (
        <polygon key={i} class="setup__sidemap-plot" points={points(shape)} />
      ))}
      <polygon class="setup__sidemap-view" points={points([view.stand, first, last])} />
      <polygon class="setup__sidemap-house" points={points(outline)} />
      {walls.map(([a, b], i) => (
        <line
          key={i}
          class="setup__sidemap-side"
          x1={a.x}
          y1={a.y}
          x2={b.x}
          y2={b.y}
          stroke-width={font * 0.45}
        />
      ))}
      <line
        class="setup__sidemap-arrow"
        x1={view.stand.x}
        y1={view.stand.y}
        x2={arrow.x}
        y2={arrow.y}
        stroke-width={font * 0.2}
      />
      <circle class="setup__sidemap-you" cx={view.stand.x} cy={view.stand.y} r={eye} />
      <g
        class="setup__north"
        transform={`translate(${String(extent - font * 1.2)} ${String(-extent + font * 1.2)})`}
      >
        <path
          d={`M0 ${String(-font * 0.8)} L${String(font * 0.4)} ${String(font * 0.4)} L0 0 L${String(-font * 0.4)} ${String(font * 0.4)} Z`}
        />
        <text y={font * 1.4} font-size={font * 0.8} text-anchor="middle">
          {north}
        </text>
      </g>
    </svg>
  );
}
