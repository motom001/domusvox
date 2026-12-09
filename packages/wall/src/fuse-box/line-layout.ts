import type { BoardModule, LineNode, LinePlan, PowerSource } from "@domusvox/core";

/**
 * Where the boxes and lines of the single-line diagram go (#658), worked out
 * from the board's plan: the feed and its chain along the top, the busbar
 * under it, and the groups behind it in columns, wrapping onto a further
 * busbar when the space is used up, so nothing scrolls sideways.
 */

export const BOX_W = 176;
export const BOX_H = 48;
/** Space between boxes along the top. */
const GAP = 36;
/** Indent of a part behind another in its column. */
const INDENT = 18;
const COLUMN = BOX_W + INDENT + 22;
const ROW_GAP = 10;
/** From the top row to the busbar, and from the busbar to the groups. */
const DROP = 52;
const BUS_TO_GROUP = 30;

export type BoxPart =
  | { readonly type: "grid"; readonly source?: PowerSource }
  | { readonly type: "fed"; readonly module?: BoardModule }
  | { readonly type: "module"; readonly module: BoardModule; readonly node?: LineNode }
  | { readonly type: "source"; readonly source: PowerSource };

export interface Box {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly part: BoxPart;
}

/** What flows through a line: the feed, a source's own power, or the house's use behind the busbar. */
export type FlowKey = "grid" | "home" | "static" | `source:${string}`;

export interface Wire {
  readonly key: string;
  /** Drawn in the direction power flows when its value is positive. */
  readonly points: readonly (readonly [number, number])[];
  readonly flow: FlowKey;
}

export interface Bus {
  readonly x1: number;
  readonly x2: number;
  readonly y: number;
}

export interface LineLayout {
  readonly boxes: readonly Box[];
  readonly wires: readonly Wire[];
  readonly buses: readonly Bus[];
  readonly width: number;
  readonly height: number;
}

const flatten = (node: LineNode, depth: number, out: { node: LineNode; depth: number }[]) => {
  out.push({ node, depth });
  for (const child of node.children) flatten(child, depth + 1, out);
  return out;
};

/** How many columns of groups fit in a width. */
export function columnsFor(width: number): number {
  return Math.max(1, Math.floor((width + 22) / COLUMN));
}

export function lineLayout(plan: LinePlan, width: number): LineLayout {
  const boxes: Box[] = [];
  const wires: Wire[] = [];
  const buses: Bus[] = [];
  const cx = (box: Box) => box.x + BOX_W / 2;

  // The top row: feed, chain, the parts beside it, and the sources at the right.
  let x = 0;
  const feed: Box = {
    key: "feed",
    x,
    y: 0,
    part: plan.fedFrom
      ? { type: "fed", module: plan.fedFrom }
      : { type: "grid", ...(plan.grid && { source: plan.grid }) },
  };
  boxes.push(feed);
  let last = feed;
  for (const module of plan.chain) {
    x += BOX_W + GAP;
    const box: Box = { key: module.id, x, y: 0, part: { type: "module", module } };
    boxes.push(box);
    wires.push({
      key: `to-${module.id}`,
      points: [
        [last.x + BOX_W, BOX_H / 2],
        [box.x, BOX_H / 2],
      ],
      flow: "grid",
    });
    last = box;
  }
  // The surge protection hangs off the feed's end, under the top row's line, without flow.
  let sideX = last.x + BOX_W + GAP;
  for (const module of plan.side) {
    const box: Box = { key: module.id, x: sideX, y: 0, part: { type: "module", module } };
    boxes.push(box);
    wires.push({
      key: `side-${module.id}`,
      points: [
        [last.x + BOX_W, BOX_H / 2 + 8],
        [box.x, BOX_H / 2 + 8],
      ],
      flow: "static",
    });
    sideX += BOX_W + GAP;
  }

  const columns = columnsFor(width);
  const groups = plan.groups;
  const groupWidth = Math.min(groups.length, columns) * COLUMN - 22;
  const sourceCount = plan.sources.length;
  const topWidth = sideX - GAP + sourceCount * (BOX_W + GAP);
  const total = Math.max(width, topWidth, groupWidth, BOX_W);
  // Sources at the right end of the top row.
  const sourceBoxes = plan.sources.map((source, i): Box => {
    const box: Box = {
      key: `source-${source.id}`,
      x: total - (sourceCount - i) * (BOX_W + GAP) + GAP,
      y: 0,
      part: { type: "source", source },
    };
    boxes.push(box);
    return box;
  });

  // The busbars: one per row of columns.
  const busY = BOX_H + DROP;
  wires.push({
    key: "feed-bus",
    points: [
      [cx(last), BOX_H],
      [cx(last), busY],
    ],
    flow: "grid",
  });
  for (const box of sourceBoxes) {
    if (box.part.type !== "source") continue;
    wires.push({
      key: `bus-${box.key}`,
      points: [
        [cx(box), BOX_H],
        [cx(box), busY],
      ],
      flow: `source:${box.part.source.id}`,
    });
  }

  let y = busY;
  let bottom = busY;
  const rows = Math.max(1, Math.ceil(groups.length / columns));
  for (let row = 0; row < rows; row++) {
    const inRow = groups.slice(row * columns, (row + 1) * columns);
    const drops = inRow.map((_, i) => i * COLUMN + BOX_W / 2);
    const ends = row === 0 ? [...drops, cx(last), ...sourceBoxes.map(cx)] : drops;
    buses.push({ x1: Math.min(4, ...ends), x2: Math.max(...ends, 4), y });
    if (row > 0) {
      const above = buses[row - 1];
      if (above) {
        wires.push({
          key: `bus-${String(row)}`,
          points: [
            [4, above.y],
            [4, y],
          ],
          flow: "home",
        });
      }
    }
    let rowBottom = y;
    inRow.forEach((group, i) => {
      const x0 = i * COLUMN;
      const top = y + BUS_TO_GROUP;
      const parts = flatten(group, 0, []);
      wires.push({
        key: `drop-${group.module.id}`,
        points: [
          [x0 + BOX_W / 2, y],
          [x0 + BOX_W / 2, top],
        ],
        flow: "home",
      });
      const placed = new Map<string, Box>();
      parts.forEach(({ node, depth }, n) => {
        const box: Box = {
          key: node.module.id,
          x: x0 + depth * INDENT,
          y: top + n * (BOX_H + ROW_GAP),
          part: { type: "module", module: node.module, node },
        };
        boxes.push(box);
        placed.set(node.module.id, box);
        const parent = node.module.fedBy ? placed.get(node.module.fedBy) : undefined;
        if (parent && depth > 0) {
          const tx = parent.x + 8;
          wires.push({
            key: `in-${node.module.id}`,
            points: [
              [tx, parent.y + BOX_H],
              [tx, box.y + BOX_H / 2],
              [box.x, box.y + BOX_H / 2],
            ],
            flow: "home",
          });
        }
        rowBottom = Math.max(rowBottom, box.y + BOX_H);
      });
    });
    bottom = rowBottom;
    y = rowBottom + DROP;
  }

  return { boxes, wires, buses, width: total, height: bottom + 8 };
}

/** The middle of a line's longest stretch and its direction, for an arrow that says which way. */
export function arrowOf(wire: Wire): { x: number; y: number; dx: number; dy: number } | undefined {
  let best: { x: number; y: number; dx: number; dy: number; length: number } | undefined;
  for (let i = 1; i < wire.points.length; i++) {
    const a = wire.points[i - 1];
    const b = wire.points[i];
    if (!a || !b) continue;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length === 0 || (best && best.length >= length)) continue;
    best = {
      x: (a[0] + b[0]) / 2,
      y: (a[1] + b[1]) / 2,
      dx: (b[0] - a[0]) / length,
      dy: (b[1] - a[1]) / length,
      length,
    };
  }
  return best && { x: best.x, y: best.y, dx: best.dx, dy: best.dy };
}
