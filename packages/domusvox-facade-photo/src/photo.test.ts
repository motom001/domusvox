import { describe, expect, it } from "vitest";
import {
  detectOpenings,
  homography,
  project,
  rectify,
  suggestOpenings,
  type RgbaImage,
  type WallCorners,
} from "./photo.ts";

// A synthetic photo: a 10 x 6 m wall (two floors) seen at an angle, light
// plaster with dark windows and a door. No real photo is used.
const LENGTH = 10;
const HEIGHT = 6;
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
// In metres from the top left of the wall, y down (upper floor 0–3 m).
const OPENINGS: Box[] = [
  { x: 1.4, y: 0.9, w: 1.2, h: 1.3 }, // upper floor, middle 2.0
  { x: 4.4, y: 0.9, w: 1.2, h: 1.3 }, // 5.0
  { x: 7.4, y: 0.9, w: 1.2, h: 1.3 }, // 8.0
  { x: 1.9, y: 3.9, w: 1.2, h: 1.3 }, // ground floor window, 2.5
  { x: 6.45, y: 3.9, w: 1.1, h: 2.1 }, // ground floor door, 7.0
];
const CORNERS: WallCorners = [
  { x: 60, y: 40 },
  { x: 330, y: 70 },
  { x: 320, y: 260 },
  { x: 50, y: 280 },
];

function photo(): RgbaImage {
  const width = 400;
  const height = 320;
  const data = new Uint8ClampedArray(width * height * 4);
  const metres: WallCorners = [
    { x: 0, y: 0 },
    { x: LENGTH, y: 0 },
    { x: LENGTH, y: HEIGHT },
    { x: 0, y: HEIGHT },
  ];
  const toWall = homography(CORNERS, metres);
  if (!toWall) throw new Error("no transform");
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = project(toWall, { x: x + 0.5, y: y + 0.5 });
      const onWall = p.x >= 0 && p.x <= LENGTH && p.y >= 0 && p.y <= HEIGHT;
      const inOpening = OPENINGS.some(
        (o) => p.x >= o.x && p.x <= o.x + o.w && p.y >= o.y && p.y <= o.y + o.h,
      );
      // A little texture so the wall is not perfectly flat.
      const value = !onWall ? 120 : inOpening ? 55 : 185 + ((x * 7 + y * 3) % 11) - 5;
      data.set([value, value, value, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

describe("facade photo", () => {
  it("maps the corners onto each other", () => {
    const square: WallCorners = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
    const h = homography(square, CORNERS);
    expect(h).toBeDefined();
    square.forEach((p, i) => {
      const q = project(h ?? [], p);
      expect(q.x).toBeCloseTo(CORNERS[i]?.x ?? 0, 6);
      expect(q.y).toBeCloseTo(CORNERS[i]?.y ?? 0, 6);
    });
  });

  it("straightens the wall to the requested size", () => {
    const gray = rectify(photo(), CORNERS, 200, 120);
    expect(gray?.width).toBe(200);
    expect(gray?.data).toHaveLength(200 * 120);
  });

  it("finds the windows and the door where they are", () => {
    const found = suggestOpenings(photo(), CORNERS, { length: LENGTH, levels: 2 });
    const upper = found.filter((o) => o.level === 1);
    const ground = found.filter((o) => o.level === 0);
    expect(upper.map((o) => o.kind)).toEqual(["window", "window", "window"]);
    upper.forEach((o, i) => {
      expect(Math.abs(o.position - [2, 5, 8][i]!)).toBeLessThan(0.3);
      expect(Math.abs(o.width - 1.2)).toBeLessThan(0.3);
    });
    expect(ground.map((o) => o.kind)).toEqual(["window", "door"]);
    expect(Math.abs((ground[0]?.position ?? 0) - 2.5)).toBeLessThan(0.3);
    expect(Math.abs((ground[1]?.position ?? 0) - 7)).toBeLessThan(0.3);
  });

  it("finds nothing on a plain wall", () => {
    const gray = { width: 100, height: 60, data: new Float32Array(6000).fill(180) };
    expect(detectOpenings(gray, { length: 5, levels: 1 })).toEqual([]);
  });

  it("gives up on corners that do not span a wall", () => {
    const p = { x: 10, y: 10 };
    expect(suggestOpenings(photo(), [p, p, p, p], { length: LENGTH, levels: 2 })).toEqual([]);
  });
});
