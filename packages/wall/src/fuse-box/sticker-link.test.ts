import { describe, expect, it } from "vitest";
import { isOwnComputer, stickerLink } from "./sticker-link.ts";

describe("the sticker for the box door (#462)", () => {
  it("opens the box at Home on this DomusVox, with nothing else in the address", () => {
    const page = new URL("http://domusvox.local:8080/fuse-box.html?drawn#x");
    expect(stickerLink("hallway board", page)).toBe(
      "http://domusvox.local:8080/fuse-box.html?home&board=hallway%20board",
    );
  });

  it("knows when a phone could not reach the address", () => {
    expect(isOwnComputer(new URL("http://localhost:5173/"))).toBe(true);
    expect(isOwnComputer(new URL("http://127.0.0.1/"))).toBe(true);
    expect(isOwnComputer(new URL("http://[::1]:8080/"))).toBe(true);
    expect(isOwnComputer(new URL("http://domusvox.local/"))).toBe(false);
  });
});
