import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// eslint-disable-next-line security/detect-non-literal-fs-filename -- the stylesheet next to this test
const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");

/** The custom properties set inside the first block that starts with the given text. */
function tokens(start: string): string[] {
  const from = css.indexOf(start);
  if (from < 0) throw new Error(`missing ${start}`);
  const body = css.slice(from + start.length, css.indexOf("}", from));
  return body
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("--"));
}

describe("dark colours (#272)", () => {
  it("are the same when following the device and when chosen", () => {
    const device = tokens(":root:not(.theme-light, .high-contrast) {");
    const chosen = tokens(":root.theme-dark {");
    expect(device.length).toBeGreaterThan(20);
    expect(chosen).toEqual(device);
  });
});
