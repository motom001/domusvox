import { describe, expect, it, vi } from "vitest";
import { obey } from "./care.ts";

describe("commands from the Workbench (#416)", () => {
  it("reloads, goes to the start, or wakes the calm screen", () => {
    const location = { reload: vi.fn(), assign: vi.fn() };
    obey("reload", location);
    expect(location.reload).toHaveBeenCalledOnce();
    obey("start", location);
    expect(location.assign).toHaveBeenCalledWith("./");
    const woken = vi.fn();
    obey("wake", location, woken);
    expect(woken).toHaveBeenCalledOnce();
  });
});
