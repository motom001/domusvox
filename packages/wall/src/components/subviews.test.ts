import { createDemoHouse } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import { level3dFromHash } from "./subviews.ts";

const house = createDemoHouse();
const upper = house.building.floors.find((f) => f.level === 1);

describe("level3dFromHash", () => {
  it("opens the view from above on the floor with the front door", () => {
    expect(level3dFromHash("", house, true)).toBe(0);
  });

  it("opens DomusVox's own picture with all floors", () => {
    expect(level3dFromHash("", house, false)).toBeNull();
  });

  it("follows the floor in the address, all floors included", () => {
    expect(level3dFromHash(`#floor=${upper?.id ?? ""}`, house, true)).toBe(1);
    expect(level3dFromHash("#floor=all", house, true)).toBeNull();
  });
});
