import type { Me } from "@domusvox/hub";
import { describe, expect, it } from "vitest";
import { setsUpFlat } from "./access.ts";

const tablet = (zones: { zone: string; role: "view" | "switch" | "setup" }[]) =>
  ({
    id: "t1",
    name: "Hallway",
    role: "switch",
    start: {},
    created: "2026-12-01T00:00:00Z",
    scope: { home: "rental", zones },
  }) as const;

describe("a tablet that sets up its own flat (#506)", () => {
  it("is one with a flat it may set up", () => {
    const me: Me = {
      server: true,
      open: false,
      role: "switch",
      tablet: tablet([{ zone: "flat-1", role: "setup" }]),
    };
    expect(setsUpFlat(me)).toBe(true);
  });

  it("is not one that only views or switches, sets up the whole house or is unlocked", () => {
    const base = { server: true, open: false } as const;
    expect(setsUpFlat(undefined)).toBe(false);
    expect(
      setsUpFlat({ ...base, role: "switch", tablet: tablet([{ zone: "flat-1", role: "switch" }]) }),
    ).toBe(false);
    expect(setsUpFlat({ ...base, role: "setup" })).toBe(false);
    expect(
      setsUpFlat({
        ...base,
        role: "switch",
        unlockedUntil: "2026-12-07T22:00:00Z",
        tablet: tablet([{ zone: "flat-1", role: "setup" }]),
      }),
    ).toBe(false);
  });
});
