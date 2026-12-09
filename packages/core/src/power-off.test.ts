import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import type { House } from "./model.ts";
import { deadModules, isDead, toggleModule, togglePart } from "./power-off.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

describe("switch-off simulation", () => {
  it("nothing is dead while everything is on", () => {
    expect(deadModules(house(), new Set()).size).toBe(0);
    expect(isDead(house(), "kitchen-light", new Set())).toBe(false);
  });

  it("a breaker takes its own circuit with it, nothing else", () => {
    const h = house();
    const dead = deadModules(h, new Set(["breaker-lights-ground"]));
    expect([...dead]).toEqual(["breaker-lights-ground"]);
    expect(isDead(h, "kitchen-light", dead)).toBe(true);
    expect(isDead(h, "bedroom-light", dead)).toBe(false);
  });

  it("an RCD takes every breaker behind it", () => {
    const h = house();
    const dead = deadModules(h, new Set(["rcd-1"]));
    expect(dead).toEqual(
      new Set(["rcd-1", "breaker-kitchen", "breaker-cooker", "breaker-lights-ground"]),
    );
    expect(isDead(h, "kitchen", dead)).toBe(true);
    expect(isDead(h, "bathroom", dead)).toBe(false);
  });

  it("the main switch feeds every part of its board without another feed", () => {
    const h = house();
    const dead = deadModules(h, new Set(["main-switch"]));
    expect(dead.has("rcd-2")).toBe(true);
    expect(dead.has("breaker-bathroom")).toBe(true);
    expect(isDead(h, "study-light", dead)).toBe(true);
  });

  it("a point without a known breaker is never counted", () => {
    expect(isDead(house(), "living-room-sofa", new Set(["main-switch"]))).toBeUndefined();
  });

  it("a tap on a point switches its breaker off and on again", () => {
    const h = house();
    const off = togglePart(h, "kitchen-light", new Set());
    expect([...off]).toEqual(["breaker-lights-ground"]);
    expect(togglePart(h, "kitchen-light", off).size).toBe(0);
    expect(togglePart(h, "living-room-sofa", off)).toBe(off);
  });

  it("a tap on a module switches it", () => {
    const off = toggleModule(new Set(), "rcd-1");
    expect([...off]).toEqual(["rcd-1"]);
    expect(toggleModule(off, "rcd-1").size).toBe(0);
  });

  it("a loop in the fed-by chain does not hang", () => {
    const h = house();
    const e = h.electrical;
    if (!e) throw new Error("no electrical");
    const modules = e.modules.map((m) =>
      m.id === "rcd-1" ? { ...m, fedBy: "breaker-kitchen" } : m,
    );
    const looped = { ...h, electrical: { ...e, modules } };
    expect(deadModules(looped, new Set(["rcd-1"])).has("breaker-kitchen")).toBe(true);
  });
});
