import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { connectionById, connectionId, connectionsAt, connectionsOf } from "./connections.ts";
import { putBoard, putModule, setSwitchLights, electricalOf } from "./electrical.ts";
import type { House } from "./model.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

describe("connections (#464)", () => {
  it("reads every target of a circuit as a connection from its breaker, with the circuit's cable", () => {
    const all = connectionsOf(house(), "electrical");
    const lights = all.filter((c) => c.source.id === "circuit-lights-ground");
    expect(lights.map((c) => c.to.id)).toEqual([
      "living-room-light",
      "kitchen-light",
      "hallway-light",
      "guest-wc-light",
    ]);
    for (const c of lights) {
      expect(c.kind).toBe("feeds");
      expect(c.from.id).toBe("breaker-lights-ground");
      expect(c.cable).toEqual({ cores: 3, crossSection: 1.5, type: "NYM-J" });
      expect(c.id).toBe(connectionId("circuit-lights-ground", c.to.id));
    }
  });

  it("gives a circuit without targets no connection", () => {
    expect(connectionsOf(house()).some((c) => c.source.id === "circuit-cooker")).toBe(false);
  });

  it("starts at the circuit itself when no breaker is known", () => {
    const h = house();
    const e = electricalOf(h);
    const circuits = e.circuits.map((c) => {
      if (c.id !== "circuit-kitchen") return c;
      const rest: Record<string, unknown> = { ...c };
      delete rest.protectedBy;
      return rest as unknown as typeof c;
    });
    const open = { ...h, electrical: { ...e, circuits } };
    expect(connectionById(open, "circuit-kitchen>kitchen")?.from.id).toBe("circuit-kitchen");
  });

  it("reads switch → lights as controls with the switch cable", () => {
    const h = setSwitchLights(house(), "hall-switch", ["hallway-light", "hallway-light"], {
      cores: 3,
      crossSection: 1.5,
    });
    const c = connectionsAt(h, "hall-switch");
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({
      id: "hall-switch>hallway-light",
      kind: "controls",
      from: { id: "hall-switch" },
      to: { id: "hallway-light" },
      cable: { cores: 3, crossSection: 1.5 },
    });
  });

  it("reads the chain board → RCD → breaker from fedBy", () => {
    const h0 = house();
    const e = electricalOf(h0);
    const sub = { ...e.boards[0]!, id: "sub-board", fedBy: "main-switch" };
    const breaker = e.modules.find((m) => m.kind === "mcb")!;
    const h = putModule(putBoard(h0, sub), { ...breaker, fedBy: "rcd-1" });
    expect(connectionById(h, "main-switch>sub-board")).toMatchObject({
      kind: "feeds",
      to: { id: "sub-board" },
      source: { id: "sub-board" },
    });
    expect(connectionById(h, `rcd-1>${breaker.id}`)?.from.id).toBe("rcd-1");
  });

  it("finds what ends at a light, from both the breaker and the switch", () => {
    const h = setSwitchLights(house(), "hall-switch", ["hallway-light"]);
    const at = connectionsAt(h, "hallway-light")
      .map((c) => c.kind)
      .sort();
    expect(at).toEqual(["controls", "feeds"]);
    expect(connectionsAt(h, "hallway-light", "water")).toEqual([]);
  });

  it("keeps ids stable and unique", () => {
    const ids = connectionsOf(house()).map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(connectionsOf(house()).map((c) => c.id)).toEqual(ids);
  });
});
