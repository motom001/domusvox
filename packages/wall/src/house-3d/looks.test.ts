import { describe, expect, it } from "vitest";
import { LOOKS, isLook, lookOf } from "./looks.ts";

describe("looks for the 3D view (#112)", () => {
  it("offers five looks, each with every colour set", () => {
    expect(LOOKS).toHaveLength(5);
    for (const id of LOOKS) {
      const { palette } = lookOf(id);
      const colours = [...Object.values(palette).filter((c) => typeof c === "string")];
      colours.push(...Object.values(palette.markers));
      for (const colour of colours) expect(colour).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("keeps lights on and open windows apart from their off and closed state", () => {
    for (const id of LOOKS) {
      const { markers, room, roomLit } = lookOf(id).palette;
      expect(markers.on).not.toBe(markers.off);
      expect(markers.open).not.toBe(markers.closed);
      expect(roomLit).not.toBe(room);
    }
  });

  it("follows dark mode only in the natural and the contrast look", () => {
    for (const id of ["natural", "contrast"] as const) {
      expect(lookOf(id, true).palette.background).not.toBe(lookOf(id, false).palette.background);
    }
    expect(lookOf("comic", true)).toEqual(lookOf("comic", false));
    expect(isLook("blueprint")).toBe(true);
    expect(isLook("photo")).toBe(false);
  });

  it("draws high contrast black on white in light mode, like the page (#272)", () => {
    const { palette, outline } = lookOf("contrast", false);
    expect(palette.background).toBe("#ffffff");
    expect(palette.room).toBe("#ffffff");
    expect(outline).toBe("#000000");
    expect(lookOf("contrast", true).palette.background).toBe("#000000");
  });
});
