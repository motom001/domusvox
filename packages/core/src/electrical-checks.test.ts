import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import {
  cableCapacity,
  electricalChecks,
  findingsOf,
  maxLength,
  supplyPower,
  type CheckRule,
} from "./electrical-checks.ts";
import { electricalOf, type BoardModule, type Circuit } from "./electrical.ts";
import type { House } from "./model.ts";
import { parseHouse } from "./validate.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

/** The demo house with its fuse box changed. */
function withBox(
  change: (e: { modules: BoardModule[]; circuits: Circuit[] }) => void,
  supply?: { mainFuse: number; phases: 1 | 3 },
): House {
  const h = house();
  const e = electricalOf(h);
  const modules = e.modules.map((m) => ({ ...m }));
  const circuits = e.circuits.map((c) => ({ ...c }));
  change({ modules, circuits });
  const boards = e.boards.map((b, i) => (i === 0 && supply ? { ...b, supply } : b));
  return { ...h, electrical: { ...e, boards, modules, circuits } };
}

const rules = (h: House, id?: string): CheckRule[] => {
  const checks = electricalChecks(h);
  return (id ? findingsOf(checks, id) : checks.findings).map((f) => f.rule);
};

const edit = <T extends { id: string }>(
  list: T[],
  id: string,
  patch: { [K in keyof T]?: T[K] | undefined },
) => {
  const at = list.findIndex((x) => x.id === id);
  const next = Object.fromEntries(
    Object.entries({ ...list[at], ...patch } as Record<string, unknown>).filter(
      ([, v]) => v !== undefined,
    ),
  );
  list[at] = next as unknown as T;
};

describe("electrical checks", () => {
  it("keeps the demo house free of errors", () => {
    const checks = electricalChecks(house());
    expect(checks.findings.filter((f) => f.severity === "error")).toEqual([]);
  });

  it("names the checks that passed", () => {
    const checks = electricalChecks(house());
    const passed = checks.passed.map((p) => p.rule);
    expect(passed).toEqual(expect.arrayContaining(["rcdRequired", "rcdBathroom", "surge"]));
    expect(passed).not.toContain("circuitLoad");
    expect(checks.passed.find((p) => p.rule === "noProtection")?.count).toBe(5);
  });

  it("knows the capacity of a cable by how it is laid", () => {
    expect(cableCapacity(1.5, 1)).toBe(19.5);
    expect(cableCapacity(1.5, 1, "A1")).toBe(15.5);
    expect(cableCapacity(2.5, 3, "C")).toBe(24);
    expect(cableCapacity(0.75, 1)).toBeUndefined();
  });

  it("flags 16 A on 1.5 mm² in an insulated wall, not in a normal one", () => {
    const thin = (installation?: "A1" | "C") =>
      withBox(({ circuits, modules }) => {
        edit(modules, "breaker-lights-ground", { ratedCurrent: 16 });
        edit(circuits, "circuit-lights-ground", {
          cable: { cores: 3, crossSection: 1.5, ...(installation && { installation }) },
        });
      });
    expect(rules(thin("A1"), "circuit-lights-ground")).toContain("cableCapacity");
    expect(rules(thin("C"), "circuit-lights-ground")).not.toContain("cableCapacity");
    expect(rules(thin(), "circuit-lights-ground")).not.toContain("cableCapacity");
  });

  it("asks for selectivity when a breaker is as large as the one in front", () => {
    const h = withBox(({ modules }) => {
      modules.push({
        id: "pre-fuse",
        boardId: "hallway-board",
        row: 0,
        slot: 9,
        width: 1,
        kind: "mcb",
        ratedCurrent: 16,
        characteristic: "B",
      });
      edit(modules, "rcd-1", { fedBy: "pre-fuse" });
    });
    const sel = electricalChecks(h).findings.filter((f) => f.rule === "selectivity");
    expect(sel.find((f) => f.moduleId === "breaker-kitchen")?.severity).toBe("warning");
    expect(sel.find((f) => f.moduleId === "breaker-lights-ground")).toBeUndefined();
  });

  it("weighs a breaker against the main fuse of the house", () => {
    const h = withBox(() => undefined, { mainFuse: 35, phases: 3 });
    expect(rules(h, "main-switch")).toEqual([]);
    const big = withBox(
      ({ modules }) => {
        modules.push({
          id: "wallbox-breaker",
          boardId: "hallway-board",
          row: 0,
          slot: 9,
          width: 3,
          kind: "mcb",
          ratedCurrent: 40,
          poles: 3,
        });
      },
      { mainFuse: 35, phases: 3 },
    );
    const f = electricalChecks(big).findings.find(
      (x) => x.rule === "selectivity" && x.moduleId === "wallbox-breaker",
    );
    expect(f?.severity).toBe("error");
  });

  it("asks for an RCD of 30 mA on sockets, outside and in the bathroom", () => {
    const h = withBox(({ modules }) => {
      edit(modules, "breaker-kitchen", { fedBy: undefined });
      edit(modules, "breaker-bathroom", { fedBy: undefined });
    });
    expect(rules(h, "circuit-kitchen")).toContain("rcdRequired");
    expect(rules(h, "circuit-bathroom")).toContain("rcdBathroom");
    // A fixed cooker needs none for laypeople.
    const cooker = withBox(({ modules, circuits }) => {
      edit(modules, "breaker-cooker", { fedBy: undefined });
      edit(circuits, "circuit-cooker", { use: "cooker" });
    });
    expect(rules(cooker, "circuit-cooker")).not.toContain("rcdRequired");
  });

  it("warns about type AC and a type B behind a type A", () => {
    const h = withBox(({ modules }) => {
      edit(modules, "rcd-2", { rcdType: "AC" });
    });
    expect(rules(h, "rcd-2")).toContain("rcdTypeAC");
    const b = withBox(({ modules }) => {
      edit(modules, "rcd-2", { rcdType: "B", fedBy: "rcd-1" });
    });
    expect(rules(b, "rcd-2")).toEqual(expect.arrayContaining(["rcdTypeBBehindA", "rcdCascade"]));
    const selective = withBox(({ modules }) => {
      edit(modules, "rcd-1", { selective: true });
      edit(modules, "rcd-2", { fedBy: "rcd-1" });
    });
    expect(rules(selective, "rcd-2")).not.toContain("rcdCascade");
  });

  it("wants type B or DC detection and an RCD of its own for a wallbox", () => {
    const wallbox = (dc: boolean) =>
      withBox(({ circuits }) => {
        edit(circuits, "circuit-cooker", { use: "wallbox", load: 11000, dcDetection6mA: dc });
      });
    expect(rules(wallbox(false), "circuit-cooker")).toEqual(
      expect.arrayContaining(["wallboxRcd", "wallboxOwnRcd", "wallboxRegister"]),
    );
    expect(rules(wallbox(true), "circuit-cooker")).not.toContain("wallboxRcd");
  });

  it("measures the load of a circuit and of the house", () => {
    const h = withBox(
      ({ circuits }) => {
        edit(circuits, "circuit-kitchen", { load: 4000, use: "sockets" });
        edit(circuits, "circuit-cooker", { load: 11000, use: "cooker" });
      },
      { mainFuse: 35, phases: 3 },
    );
    const checks = electricalChecks(h);
    const kitchen = checks.findings.find((f) => f.circuitId === "circuit-kitchen");
    expect(kitchen).toMatchObject({ rule: "circuitLoad", severity: "error" });
    expect(checks.loads[0]?.circuit.id).toBe("circuit-kitchen");
    expect(checks.totalLoad).toBe(4000 + 11000 + 300 + 2000 + 250);
    expect(checks.estimatedLoad).toBeCloseTo(
      4000 * 0.3 + 11000 * 0.5 + 300 * 0.7 + 2000 * 0.3 + 250 * 0.7,
    );
    expect(checks.supplyPower).toBeCloseTo(supplyPower({ mainFuse: 35, phases: 3 }));
    expect(Math.round(checks.supplyPower ?? 0)).toBe(24249);
  });

  it("finds a cable too long to trip in time", () => {
    // B16 on 1.5 mm²: about 76 m.
    expect(Math.floor(maxLength(1.5, 16, "B"))).toBe(76);
    const h = withBox(({ circuits, modules }) => {
      edit(modules, "breaker-kitchen", { ratedCurrent: 16, characteristic: "C" });
      edit(circuits, "circuit-kitchen", { cable: { cores: 3, crossSection: 2.5, length: 70 } });
    });
    const f = electricalChecks(h).findings.find((x) => x.rule === "disconnection");
    expect(f).toMatchObject({ severity: "hint", values: { max: 63 } });
  });

  it("suggests arc fault detection for bedrooms and surge protection", () => {
    const h = withBox(({ circuits, modules }) => {
      edit(circuits, "circuit-kitchen", { feeds: ["bedroom"] });
      const at = modules.findIndex((m) => m.kind === "surge");
      modules.splice(at, 1);
    });
    const all = rules(h);
    expect(all).toContain("surge");
    expect(rules(h, "circuit-kitchen")).toContain("afdd");
  });

  it("reads the new fields back", () => {
    const h = withBox(
      ({ circuits, modules }) => {
        edit(modules, "rcd-1", { selective: true });
        edit(circuits, "circuit-kitchen", {
          use: "sockets",
          outdoor: true,
          cable: { cores: 3, crossSection: 2.5, installation: "A1" },
        });
      },
      { mainFuse: 63, phases: 3 },
    );
    expect(() => parseHouse(JSON.parse(JSON.stringify(h)))).not.toThrow();
  });
});
