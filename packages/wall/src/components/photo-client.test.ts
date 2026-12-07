import { describe, expect, it } from "vitest";
import { PHOTO_SIDE, shrunkSize } from "./photo-client.ts";

describe("photos made smaller before they are kept (#410)", () => {
  it("keeps the longer side at most PHOTO_SIDE and the shape", () => {
    expect(shrunkSize(4032, 3024)).toEqual({ width: PHOTO_SIDE, height: 1200 });
    expect(shrunkSize(3024, 4032)).toEqual({ width: 1200, height: PHOTO_SIDE });
  });

  it("never makes a small picture bigger", () => {
    expect(shrunkSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(shrunkSize(0, 0)).toEqual({ width: 1, height: 1 });
  });
});
