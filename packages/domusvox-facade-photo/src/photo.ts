/**
 * Windows and doors from your own photo of a side of the house (#66). The
 * person taps the four corners of the wall in the photo; the photo is
 * straightened to the length of the side and the floors, and openings are
 * found where columns of the wall differ clearly in brightness from the rest
 * of the wall. Pure functions on pixel data: no AI, no network, and nothing
 * is stored. The result is only a suggestion the person checks and corrects.
 */

import type { FacadeOpening } from "@domusvox/core";

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Pixels as a browser canvas gives them: four bytes (RGBA) per pixel, row by row. */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: ArrayLike<number>;
}

/** One brightness value (0–255) per pixel, row by row. */
export interface GrayImage {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
}

/** The corners of the wall in the photo: top left, top right, bottom right, bottom left, seen from outside. */
export type WallCorners = readonly [Point, Point, Point, Point];

/** Height of one floor in metres, as in the front view of the setup. */
export const FLOOR_HEIGHT = 3;
/** Resolution of the straightened photo. */
export const PIXELS_PER_METRE = 20;

/** Solves a x = b by Gaussian elimination with pivoting; undefined if singular. */
function solve(a: number[][], b: number[]): number[] | undefined {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i] ?? 0]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(m[r]?.[col] ?? 0) > Math.abs(m[pivot]?.[col] ?? 0)) pivot = r;
    }
    const top = m[pivot];
    if (!top || Math.abs(top[col] ?? 0) < 1e-12) return undefined;
    [m[col], m[pivot]] = [top, m[col] ?? top];
    for (let r = 0; r < n; r++) {
      const row = m[r];
      if (r === col || !row) continue;
      const f = (row[col] ?? 0) / (top[col] ?? 1);
      for (let c = col; c <= n; c++) row[c] = (row[c] ?? 0) - f * (top[c] ?? 0);
    }
  }
  return m.map((row, i) => (row[n] ?? 0) / (row[i] ?? 1));
}

/**
 * The perspective transform (3×3, row by row, last entry 1) that maps each
 * point of `from` onto the point of `to` with the same index.
 */
export function homography(from: WallCorners, to: WallCorners): number[] | undefined {
  const a: number[][] = [];
  const b: number[] = [];
  from.forEach((p, i) => {
    const q = to[i] ?? p;
    a.push([p.x, p.y, 1, 0, 0, 0, -p.x * q.x, -p.y * q.x]);
    b.push(q.x);
    a.push([0, 0, 0, p.x, p.y, 1, -p.x * q.y, -p.y * q.y]);
    b.push(q.y);
  });
  const h = solve(a, b);
  return h ? [...h, 1] : undefined;
}

/** Applies a perspective transform to a point. */
export function project(h: readonly number[], p: Point): Point {
  const at = (i: number) => h[i] ?? 0;
  const w = at(6) * p.x + at(7) * p.y + at(8);
  return {
    x: (at(0) * p.x + at(1) * p.y + at(2)) / w,
    y: (at(3) * p.x + at(4) * p.y + at(5)) / w,
  };
}

/**
 * Straightens the wall between the corners into a gray image of the given
 * size (nearest pixel; enough for finding openings).
 */
export function rectify(
  image: RgbaImage,
  corners: WallCorners,
  width: number,
  height: number,
): GrayImage | undefined {
  const w = Math.max(1, Math.round(width));
  const hgt = Math.max(1, Math.round(height));
  const target: WallCorners = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: hgt },
    { x: 0, y: hgt },
  ];
  const h = homography(target, corners);
  if (!h) return undefined;
  const out = new Float32Array(w * hgt);
  for (let y = 0; y < hgt; y++) {
    for (let x = 0; x < w; x++) {
      const p = project(h, { x: x + 0.5, y: y + 0.5 });
      const px = Math.min(image.width - 1, Math.max(0, Math.floor(p.x)));
      const py = Math.min(image.height - 1, Math.max(0, Math.floor(p.y)));
      const i = (py * image.width + px) * 4;
      const r = image.data[i] ?? 0;
      const g = image.data[i + 1] ?? 0;
      const bl = image.data[i + 2] ?? 0;
      out[y * w + x] = 0.299 * r + 0.587 * g + 0.114 * bl;
    }
  }
  return { width: w, height: hgt, data: out };
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/** Mean brightness of each column between two rows. */
function columnMeans(gray: GrayImage, top: number, bottom: number): number[] {
  const y0 = Math.max(0, Math.floor(top));
  const y1 = Math.min(gray.height, Math.ceil(bottom));
  const rows = Math.max(1, y1 - y0);
  return Array.from({ length: gray.width }, (_, x) => {
    let sum = 0;
    for (let y = y0; y < y1; y++) sum += gray.data[y * gray.width + x] ?? 0;
    return sum / rows;
  });
}

/** Columns that differ clearly from the usual brightness of the wall. */
function differing(means: readonly number[], minContrast: number): boolean[] {
  const base = median(means);
  const spread = median(means.map((m) => Math.abs(m - base)));
  const threshold = Math.max(minContrast, spread * 4);
  return means.map((m) => Math.abs(m - base) > threshold);
}

/** Runs of true values as [start, end) pairs, bridging gaps up to `gap` long. */
function runs(flags: readonly boolean[], gap: number): [number, number][] {
  const found: [number, number][] = [];
  flags.forEach((on, i) => {
    if (!on) return;
    const last = found.at(-1);
    if (last && i - last[1] <= gap) last[1] = i + 1;
    else found.push([i, i + 1]);
  });
  return found;
}

export interface DetectOptions {
  /** Length of the side in metres (the width of the straightened photo). */
  readonly length: number;
  /** Number of floors shown between the corners. */
  readonly levels: number;
  /** Smallest brightness difference that counts (0–255). Default 25. */
  readonly minContrast?: number;
}

/**
 * Finds windows (and on the ground floor doors) in a straightened photo of a
 * side, floor by floor. Windows are looked for between 0.8 and 2.1 m above
 * each floor; an opening on the ground floor that also differs near the floor
 * is taken for a door.
 */
export function detectOpenings(gray: GrayImage, options: DetectOptions): FacadeOpening[] {
  const { length, levels } = options;
  if (length <= 0 || levels < 1 || gray.width < 2) return [];
  const minContrast = options.minContrast ?? 25;
  const perMetreX = gray.width / length;
  const perMetreY = gray.height / (levels * FLOOR_HEIGHT);
  const found: FacadeOpening[] = [];

  for (let level = 0; level < levels; level++) {
    const floorTop = (levels - 1 - level) * FLOOR_HEIGHT;
    const band = (fromFloor: number, toFloor: number) =>
      columnMeans(
        gray,
        (floorTop + FLOOR_HEIGHT - toFloor) * perMetreY,
        (floorTop + FLOOR_HEIGHT - fromFloor) * perMetreY,
      );
    const windowZone = differing(band(0.8, 2.1), minContrast);
    const low = level === 0 ? differing(band(0.1, 0.7), minContrast) : undefined;

    for (const [start, end] of runs(windowZone, Math.round(0.2 * perMetreX))) {
      const width = (end - start) / perMetreX;
      if (width < 0.4 || width > 4) continue;
      const lowShare = low ? low.slice(start, end).filter(Boolean).length / (end - start) : 0;
      found.push({
        kind: lowShare > 0.6 ? "door" : "window",
        level,
        position: Math.round(((start + end) / 2 / perMetreX) * 100) / 100,
        width: Math.round(width * 100) / 100,
      });
    }
  }
  return found;
}

/** Straightens a photo by the tapped corners and suggests the openings of that side. */
export function suggestOpenings(
  image: RgbaImage,
  corners: WallCorners,
  options: DetectOptions,
): FacadeOpening[] {
  const gray = rectify(
    image,
    corners,
    options.length * PIXELS_PER_METRE,
    options.levels * FLOOR_HEIGHT * PIXELS_PER_METRE,
  );
  return gray ? detectOpenings(gray, options) : [];
}
