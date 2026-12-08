import { describe, expect, it } from "vitest";
import { compareValues, matchesFilter } from "./SortableTable.tsx";

describe("sortable tables (07-guidelines, Tables)", () => {
  it("sorts labels as people read them: F2 before F10", () => {
    expect(["F10", "F2", "F1"].sort(compareValues)).toEqual(["F1", "F2", "F10"]);
  });

  it("sorts numbers by size and puts empty cells last", () => {
    const sorted = ["", 16, 10].sort(compareValues);
    expect(sorted).toEqual([10, 16, ""]);
    expect(compareValues(undefined, 3)).toBeGreaterThan(0);
  });

  it("filters by every word typed, in any order and case", () => {
    expect(matchesFilter("F4 LS-Schalter Küche Steckdosen", "küche f4")).toBe(true);
    expect(matchesFilter("F4 LS-Schalter Küche Steckdosen", "bad")).toBe(false);
    expect(matchesFilter("anything", "  ")).toBe(true);
  });
});
