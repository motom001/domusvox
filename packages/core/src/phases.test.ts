import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { electricalOf, putBoard, putModule, type BoardModule } from "./electrical.ts";
import type { House } from "./model.ts";
import { busbarPhases, linePhasesOf, phaseCount, phaseValue } from "./phases.ts";
import { deadModules, isDead, phaseOff } from "./power-off.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

/** The demo house with a busbar from L1 along the second row (RCD, then breakers). */
function withBusbar(): House {
  const h = house();
  const board = electricalOf(h).boards[0];
  if (!board) throw new Error("no board");
  return putBoard(h, {
    ...board,
    rows: board.rows.map((r, i) => (i === 1 ? { ...r, phaseBusbar: "L1" as const } : r)),
  });
}

const mod = (h: House, id: string): BoardModule => {
  const m = electricalOf(h).modules.find((x) => x.id === id);
  if (!m) throw new Error(id);
  return m;
};

describe("phases of the parts in the box", () => {
  it("reads the phase count from the poles", () => {
    expect(phaseCount({ kind: "rcd" } as BoardModule)).toBe(3);
    expect(phaseCount({ kind: "rcd", poles: 2 } as BoardModule)).toBe(1);
    expect(phaseCount({ kind: "mcb", poles: 2 } as BoardModule)).toBe(2);
    expect(phaseCount({ kind: "mcb", poles: 3 } as BoardModule)).toBe(3);
    expect(phaseCount({ kind: "mcb" } as BoardModule)).toBeUndefined();
    expect(phaseValue(["L3", "L1"])).toBe("L1L3");
  });

  it("gives the breakers on a busbar L1, L2, L3 in turn, each using its poles", () => {
    let h = withBusbar();
    // In the demo row: breaker-kitchen (1 pole), breaker-cooker, breaker-lights-ground.
    h = putModule(h, { ...mod(h, "breaker-kitchen"), poles: 1 });
    h = putModule(h, { ...mod(h, "breaker-cooker"), poles: 1 });
    h = putModule(h, { ...mod(h, "breaker-lights-ground"), poles: 1 });
    expect(busbarPhases(h, mod(h, "breaker-kitchen"))).toEqual(["L1"]);
    expect(busbarPhases(h, mod(h, "breaker-cooker"))).toEqual(["L2"]);
    expect(busbarPhases(h, mod(h, "breaker-lights-ground"))).toEqual(["L3"]);
    // A three-pole cooker breaker takes all three pins; the next starts at L1 again.
    h = putModule(h, { ...mod(h, "breaker-cooker"), poles: 3 });
    expect(linePhasesOf(h, mod(h, "breaker-cooker"))?.phases).toEqual(["L1", "L2", "L3"]);
    expect(busbarPhases(h, mod(h, "breaker-lights-ground"))).toEqual(["L2"]);
    // What is entered wins over the busbar.
    h = putModule(h, { ...mod(h, "breaker-lights-ground"), phase: "L3" });
    expect(linePhasesOf(h, mod(h, "breaker-lights-ground"))).toEqual({
      phases: ["L3"],
      from: "entered",
    });
    expect(linePhasesOf(h, mod(h, "rcd-1"))?.from).toBe("poles");
    expect(busbarPhases(house(), mod(house(), "breaker-kitchen"))).toBeUndefined();
  });

  it("takes out the parts on a failed phase, not the RCD in front of them", () => {
    let h = withBusbar();
    h = putModule(h, { ...mod(h, "breaker-kitchen"), poles: 1 });
    h = putModule(h, { ...mod(h, "breaker-cooker"), poles: 1 });
    h = putModule(h, { ...mod(h, "breaker-lights-ground"), poles: 1 });
    const dead = deadModules(h, new Set([phaseOff("L3")]));
    expect(dead.has("breaker-lights-ground")).toBe(true);
    expect(dead.has("breaker-kitchen")).toBe(false);
    expect(dead.has("rcd-1")).toBe(false);
    expect(isDead(h, "kitchen-light", dead)).toBe(true);
  });
});
