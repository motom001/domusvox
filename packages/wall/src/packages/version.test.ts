import { describe, expect, it } from "vitest";
import { BUILD, builtAt, shortCommit } from "./version.ts";

describe("which DomusVox runs here", () => {
  it("knows its version even in a build of one's own", () => {
    expect(BUILD.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(BUILD.channel).toBe("");
  });

  it("says when it was built, in the reader's language", () => {
    expect(builtAt({ built: "2026-12-09T02:04:00Z" }, "de")).toContain("2026");
    expect(builtAt({ built: "" }, "de")).toBe("");
    expect(builtAt({ built: "yesterday" }, "en")).toBe("");
  });

  it("shortens a commit as GitHub does", () => {
    expect(shortCommit("fc6fee8754ca3f07e730ccc67dbc85a79ac6443d")).toBe("fc6fee8");
  });
});
