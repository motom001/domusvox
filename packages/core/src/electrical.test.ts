import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { schemaProblems } from "./ifcx.ts";
import { houseToIfcx, ifcxPath } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import {
  breakersFor,
  cableText,
  circuitsFeeding,
  circuitsOf,
  electricalOf,
  firstFreeSlot,
  fits,
  lightsOf,
  moduleLabel,
  modulesOn,
  newElectricalId,
  placeOf,
  pruneElectrical,
  putBoard,
  putCircuit,
  parseTerminalRange,
  putModule,
  terminalRangeText,
  removeBoard,
  removeModule,
  setSwitchLights,
  singleLine,
  trippedHints,
  switchLink,
  upstreamOf,
  usualWidth,
  MODULE_IFC,
  type BoardModule,
  type LineNode,
} from "./electrical.ts";
import { orphanedMemory, putMemoryEntry } from "./memory.ts";
import type { House } from "./model.ts";
import { HouseValidationError, parseHouse } from "./validate.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

const board = "hallway-board";
const label = (h: House, id: string) => {
  const m = electricalOf(h).modules.find((x) => x.id === id);
  if (!m) throw new Error(id);
  return moduleLabel(h, m);
};
const withScheme = (h: House, scheme: "continuous" | "row" | "rcd" | "free", prefix?: string) => {
  const b = electricalOf(h).boards[0];
  if (!b) throw new Error("no board");
  return putBoard(h, { ...b, labels: { scheme, ...(prefix && { prefix }) } });
};

describe("the fuse box (#440)", () => {
  it("is part of the demo house and passes the checks", () => {
    expect(() => parseHouse(house())).not.toThrow();
    expect(modulesOn(house(), board).map((m) => m.id)).toEqual([
      "main-switch",
      "surge-protection",
      "rcd-1",
      "breaker-kitchen",
      "breaker-cooker",
      "breaker-lights-ground",
      "rcd-2",
      "breaker-bathroom",
      "breaker-lights-upper",
    ]);
  });

  it("counts the labels as the sticker does: across rows, per row, or free", () => {
    const h = house();
    expect(label(h, "main-switch")).toBe("F1");
    expect(label(h, "breaker-kitchen")).toBe("F4");
    expect(label(h, "breaker-lights-upper")).toBe("F9");
    const perRow = withScheme(h, "row");
    expect(label(perRow, "rcd-2")).toBe("3.1");
    expect(label(perRow, "breaker-bathroom")).toBe("3.2");
    expect(label(withScheme(h, "continuous", "Q"), "breaker-cooker")).toBe("Q5");
    expect(label(withScheme(h, "free"), "breaker-cooker")).toBe("");
    const own = putModule(h, {
      ...electricalOf(h).modules.find((m) => m.id === "breaker-cooker")!,
      label: "-F7",
    });
    expect(label(own, "breaker-cooker")).toBe("-F7");
  });

  it("counts per RCD: the RCD F3, the breakers behind it F3.1, F3.2 … from the RCD outwards (#455)", () => {
    const h = withScheme(house(), "rcd");
    expect(label(h, "main-switch")).toBe("F1");
    expect(label(h, "surge-protection")).toBe("F2");
    expect(label(h, "rcd-1")).toBe("F3");
    expect(label(h, "breaker-kitchen")).toBe("F3.1");
    expect(label(h, "breaker-cooker")).toBe("F3.2");
    expect(label(h, "breaker-lights-ground")).toBe("F3.3");
    expect(label(h, "rcd-2")).toBe("F4");
    expect(label(h, "breaker-lights-upper")).toBe("F4.2");
    // An RCD at the right end counts its breakers from the right, and on into the next row.
    const rcd = electricalOf(h).modules.find((m) => m.id === "rcd-2")!;
    let right = putModule(h, { ...rcd, slot: 8 });
    right = putModule(right, {
      id: "breaker-above",
      boardId: board,
      row: 1,
      slot: 11,
      width: 1,
      kind: "mcb",
      fedBy: "rcd-2",
    });
    expect(label(right, "breaker-lights-upper")).toBe("F4.1");
    expect(label(right, "breaker-bathroom")).toBe("F4.2");
    expect(label(right, "breaker-above")).toBe("F4.3");
  });

  it("counts terminal blocks X1, X2 … and gives N/PE terminals no number (#455)", () => {
    let h = putModule(house(), {
      id: "x-a",
      boardId: board,
      row: 0,
      slot: 8,
      width: 4,
      kind: "terminals",
    });
    h = putModule(h, { id: "pe", boardId: board, row: 2, slot: 8, width: 4, kind: "busbar" });
    h = putModule(h, { id: "x-b", boardId: board, row: 2, slot: 6, width: 2, kind: "terminals" });
    expect(label(h, "x-a")).toBe("X1");
    expect(label(h, "x-b")).toBe("X2");
    expect(label(h, "pe")).toBe("");
    expect(label(h, "rcd-2")).toBe("F7");
  });

  it("reads terminal ranges such as 1-3 and drops a landing with its strip", () => {
    expect(parseTerminalRange("1-3")).toEqual({ from: 1, to: 3 });
    expect(parseTerminalRange(" 4 ")).toEqual({ from: 4 });
    expect(parseTerminalRange("2–2")).toEqual({ from: 2 });
    expect(parseTerminalRange("3-1")).toBeUndefined();
    expect(parseTerminalRange("0")).toBeUndefined();
    expect(parseTerminalRange("a")).toBeUndefined();
    expect(terminalRangeText({ from: 1, to: 3 })).toBe("1-3");
    let h = putModule(house(), {
      id: "x5",
      boardId: board,
      row: 0,
      slot: 8,
      width: 3,
      kind: "terminals",
    });
    const e = electricalOf(h);
    h = {
      ...h,
      electrical: {
        ...e,
        circuits: e.circuits.map((c, i) =>
          i === 0 ? { ...c, terminals: { strip: "x5", from: 1, to: 3 } } : c,
        ),
      },
    };
    expect(() => parseHouse(h)).not.toThrow();
    expect(electricalOf(removeModule(h, "x5")).circuits.some((c) => c.terminals)).toBe(false);
  });

  it("gives the distribution block no F number and counts on without it", () => {
    const h = putModule(house(), {
      id: "hlak",
      boardId: board,
      row: 0,
      slot: 8,
      width: 4,
      kind: "distribution_block",
      poles: 3,
      crossSection: 25,
      outlets: 4,
    });
    expect(label(h, "hlak")).toBe("");
    expect(label(h, "rcd-2")).toBe("F7");
    expect(usualWidth("distribution_block")).toBe(3);
    expect(usualWidth("distribution_block", 4)).toBe(4);
  });

  it("reads fields side by side one after the other and keeps modules when rows move (#455)", () => {
    const h = house();
    const b = electricalOf(h).boards[0]!;
    // Two fields: the first two rows on the left, the third row becomes the first on the right.
    const two = putBoard(
      h,
      {
        ...b,
        rows: [
          { modules: 12, field: 0 },
          { modules: 12, field: 0 },
          { modules: 12, field: 1 },
          { modules: 12, field: 1 },
        ],
      },
      [0, 1, 2],
    );
    expect(() => parseHouse(two)).not.toThrow();
    expect(modulesOn(two, board).at(-1)?.id).toBe("breaker-lights-upper");
    expect(label(two, "rcd-2")).toBe("F7");
    // Dropping the middle row takes its modules; the others move up.
    const less = putBoard(h, { ...b, rows: [{ modules: 12 }, { modules: 12 }] }, [0, undefined, 1]);
    expect(modulesOn(less, board).map((m) => m.id)).not.toContain("breaker-kitchen");
    expect(electricalOf(less).modules.find((m) => m.id === "rcd-2")?.row).toBe(1);
    expect(electricalOf(less).modules.find((m) => m.id === "breaker-bathroom")?.fedBy).toBe(
      "rcd-2",
    );
  });

  it("gives blanks no number", () => {
    const h = putModule(house(), {
      id: "blank-1",
      boardId: board,
      row: 1,
      slot: 9,
      width: 1,
      kind: "blank",
    });
    expect(label(h, "blank-1")).toBe("");
    expect(label(h, "rcd-2")).toBe("F7");
  });

  it("places modules only where they fit and finds the first free place", () => {
    const h = house();
    expect(fits(h, board, { row: 1, slot: 8, width: 1 })).toBe(false);
    expect(fits(h, board, { row: 1, slot: 9, width: 3 })).toBe(true);
    expect(fits(h, board, { row: 1, slot: 10, width: 3 })).toBe(false);
    expect(fits(h, board, { row: 3, slot: 0, width: 1 })).toBe(false);
    expect(fits(h, board, { row: 1, slot: 4, width: 1 }, "breaker-kitchen")).toBe(true);
    expect(firstFreeSlot(h, board, 4)).toEqual({ row: 0, slot: 8 });
    expect(firstFreeSlot(h, board, 13)).toBeUndefined();
    const overlap = putModule(h, {
      id: "x",
      boardId: board,
      row: 0,
      slot: 2,
      width: 1,
      kind: "mcb",
    });
    expect(overlap).toBe(h);
  });

  it("knows the usual widths", () => {
    expect(usualWidth("mcb")).toBe(1);
    expect(usualWidth("mcb", 3)).toBe(3);
    expect(usualWidth("rcd")).toBe(4);
    expect(usualWidth("rcd", 2)).toBe(2);
    expect(usualWidth("rcbo", 1)).toBe(2);
  });

  it("forgets a removed module wherever it was named", () => {
    const h = removeModule(house(), "rcd-1");
    const e = electricalOf(h);
    expect(e.modules.find((m) => m.id === "breaker-kitchen")?.fedBy).toBeUndefined();
    const g = removeModule(h, "breaker-kitchen");
    expect(electricalOf(g).circuits.find((c) => c.id === "circuit-kitchen")?.protectedBy).toBe(
      undefined,
    );
    expect(() => parseHouse(g)).not.toThrow();
  });

  it("takes modules off when a row gets shorter, and all of them with the board", () => {
    const h = house();
    const b = electricalOf(h).boards[0];
    if (!b) throw new Error("no board");
    const shorter = putBoard(h, { ...b, rows: [{ modules: 12 }, { modules: 6 }, { modules: 12 }] });
    expect(modulesOn(shorter, board).map((m) => m.id)).not.toContain("breaker-cooker");
    expect(modulesOn(shorter, board).map((m) => m.id)).toContain("breaker-kitchen");
    const gone = removeBoard(h, board);
    expect(electricalOf(gone).modules).toEqual([]);
    expect(electricalOf(gone).circuits).toHaveLength(5);
    expect(electricalOf(gone).circuits.every((c) => c.protectedBy === undefined)).toBe(true);
    expect(() => parseHouse(gone)).not.toThrow();
  });

  it("tells which breaker feeds a light or a room, and what is upstream", () => {
    const h = house();
    expect(circuitsFeeding(h, "kitchen-light").map((c) => c.id)).toEqual(["circuit-lights-ground"]);
    expect(circuitsFeeding(h, "kitchen-window").map((c) => c.id)).toEqual(["circuit-kitchen"]);
    expect(circuitsOf(h, "breaker-bathroom").map((c) => c.id)).toEqual(["circuit-bathroom"]);
    expect(upstreamOf(h, "breaker-kitchen").map((m) => m.id)).toEqual(["rcd-1"]);
  });

  it("links a switch to its lights", () => {
    let h = setSwitchLights(house(), "hallway-light", ["landing-light", "landing-light"]);
    expect(lightsOf(h, "hallway-light")).toEqual(["landing-light"]);
    h = setSwitchLights(h, "hallway-light", []);
    expect(lightsOf(h, "hallway-light")).toEqual([]);
    expect(electricalOf(h).controls).toEqual([]);
  });

  it("keeps the cable from a switch to its lights, and the order of the switches", () => {
    let h = setSwitchLights(house(), "hallway-light", ["landing-light"]);
    h = setSwitchLights(h, "kitchen-light", ["living-room-light"]);
    h = setSwitchLights(h, "hallway-light", ["landing-light"], { cores: 3, crossSection: 1.5 });
    expect(electricalOf(h).controls?.map((c) => c.switchId)).toEqual([
      "hallway-light",
      "kitchen-light",
    ]);
    expect(switchLink(h, "hallway-light")?.cable).toEqual({ cores: 3, crossSection: 1.5 });
    expect(() => parseHouse(h)).not.toThrow();
    const bad = setSwitchLights(h, "kitchen-light", ["living-room-light"], {
      cores: 3,
      crossSection: 0,
    });
    expect(() => parseHouse(bad)).toThrow(/controls\[1\]\.cable\.crossSection/);
  });

  it("writes cables as people do", () => {
    expect(cableText({ cores: 3, crossSection: 1.5, type: "NYM-J" })).toBe("NYM-J 3 × 1.5 mm²");
    expect(cableText({ cores: 5, crossSection: 2.5 }, "de")).toBe("5 × 2,5 mm²");
  });

  it("drops links to parts that are gone, and keeps the rest", () => {
    const h = house();
    const without = {
      ...h,
      household: { devices: h.household.devices.filter((d) => d.id !== "kitchen-light") },
    };
    expect(() => parseHouse(without)).not.toThrow();
    const pruned = pruneElectrical(without);
    expect(
      electricalOf(pruned).circuits.find((c) => c.id === "circuit-lights-ground")?.feeds,
    ).toEqual(["living-room-light", "hallway-light", "guest-wc-light"]);
    expect(pruneElectrical(h)).toBe(h);
  });

  it("refuses overlapping modules, unknown links and bad values", () => {
    const h = house();
    const e = electricalOf(h);
    const bad: House = {
      ...h,
      electrical: {
        ...e,
        modules: [
          ...e.modules,
          { id: "x1", boardId: board, row: 0, slot: 1, width: 1, kind: "mcb" },
          { id: "x2", boardId: "nowhere", row: 0, slot: 0, width: 1, kind: "mcb" },
          {
            id: "x3",
            boardId: board,
            row: 2,
            slot: 11,
            width: 2,
            kind: "fuse",
            characteristic: "Q",
          } as unknown as BoardModule,
          {
            id: "x4",
            boardId: board,
            row: 0,
            slot: 8,
            width: 2,
            kind: "terminals",
            clamps: ["L1", "X"],
          } as unknown as BoardModule,
          {
            id: "x5",
            boardId: board,
            row: 0,
            slot: 10,
            width: 2,
            kind: "distribution_block",
            crossSection: 0,
            outlets: 1.5,
          } as unknown as BoardModule,
        ],
        circuits: [
          ...e.circuits,
          { id: "kitchen", name: "Twice", feeds: [], protectedBy: "nothing" },
          { id: "c2", name: "Thin", feeds: [], cable: { cores: 0, crossSection: -1 } },
        ],
      },
    };
    try {
      parseHouse(bad);
      expect.unreachable();
    } catch (error) {
      const problems = (error as HouseValidationError).problems.join("\n");
      expect(problems).toContain("lies over");
      expect(problems).toContain("boardId is unknown");
      expect(problems).toContain("does not fit in its row");
      expect(problems).toContain('id "kitchen" is used twice');
      expect(problems).toContain("protectedBy is unknown");
      expect(problems).toContain("cable.cores");
      expect(problems).toContain("cable.crossSection");
      expect(problems).toContain(".clamps must be a list of L1, L2, L3, L, N, PE");
      expect(problems).toContain(".crossSection must be a positive number of mm²");
      expect(problems).toContain(".outlets must be a whole number");
    }
  });

  it("makes new ids that are free", () => {
    const h = house();
    let n = 0;
    const id = newElectricalId(h, "module", () => [0, 0.5][n++ % 2] ?? 0);
    expect(id).toMatch(/^module-/);
    expect(electricalOf(h).modules.some((m) => m.id === id)).toBe(false);
  });

  it("lets the house memory hang photos and test reports at the board", () => {
    const h = putMemoryEntry(house(), {
      id: "memory-e-check",
      about: board,
      kind: "document",
      title: "E-Check 2026",
      documentKind: "other",
      target: { url: "https://example.org/e-check.pdf" },
    });
    expect(() => parseHouse(h)).not.toThrow();
    expect(orphanedMemory(h).map((e) => e.id)).not.toContain("memory-e-check");
    const layers = houseToIfcx(h, { id: "demo" });
    const boardNode = layers.memory.data.find((n) => n.path === ifcxPath("board", board));
    expect(boardNode?.children).toEqual({
      Memory_memory_e_check: ifcxPath("memory", "memory-e-check"),
    });
  });
});

describe("which breaker switches this off (#460)", () => {
  it("names the breakers of a part, of its switch and of a whole room", () => {
    const h = house();
    const ids = (part: string) => breakersFor(h, part).map((m) => m.id);
    expect(ids("bathroom-light")).toEqual(["breaker-lights-upper"]);
    expect(ids("kitchen")).toEqual(["breaker-kitchen", "breaker-lights-ground"]);
    expect(ids("laundry-light")).toEqual([]);

    // A lamp without its own circuit is off when its switch's breaker is off.
    let withSwitch = putCircuit(h, {
      id: "circuit-laundry",
      name: "Laundry",
      protectedBy: "breaker-bathroom",
      feeds: ["laundry-switch"],
    });
    withSwitch = setSwitchLights(withSwitch, "laundry-switch", ["laundry-light"]);
    expect(breakersFor(withSwitch, "laundry-light").map((m) => m.id)).toEqual(["breaker-bathroom"]);
  });

  it("says where a breaker sits, as counted in front of the box", () => {
    const h = house();
    const module = electricalOf(h).modules.find((m) => m.id === "breaker-lights-ground")!;
    expect(placeOf(h, module)).toEqual({ field: 1, fields: 1, row: 2, fromLeft: 4 });
    const two = putBoard(h, {
      ...electricalOf(h).boards[0]!,
      rows: [{ modules: 12 }, { modules: 12, field: 1 }, { modules: 12, field: 1 }],
    });
    const moved = electricalOf(two).modules.find((m) => m.id === "breaker-bathroom")!;
    expect(placeOf(two, moved)).toEqual({ field: 2, fields: 2, row: 2, fromLeft: 2 });
  });
});

describe("the single-line diagram (#568)", () => {
  it("hangs the breakers behind their RCD and the circuits behind their breaker", () => {
    const h = house();
    const tree = singleLine(h, "hallway-board");
    expect(tree.map((n) => n.module.id)).toEqual([
      "main-switch",
      "surge-protection",
      "rcd-1",
      "rcd-2",
    ]);
    const rcd1 = tree[2]!;
    expect(rcd1.children.map((n) => n.module.id)).toEqual([
      "breaker-kitchen",
      "breaker-cooker",
      "breaker-lights-ground",
    ]);
    expect(rcd1.children[0]!.circuits.map((c) => c.id)).toEqual(["circuit-kitchen"]);
  });

  it("still shows parts that feed each other in a loop", () => {
    const h = house();
    const e = electricalOf(h);
    const looped: House = {
      ...h,
      electrical: {
        ...e,
        modules: e.modules.map((m) => (m.id === "rcd-1" ? { ...m, fedBy: "breaker-kitchen" } : m)),
      },
    };
    const all = (nodes: readonly LineNode[]): string[] =>
      nodes.flatMap((n) => [n.module.id, ...all(n.children)]);
    expect(all(singleLine(looped, "hallway-board"))).toContain("rcd-1");
  });
});

describe("a breaker that may have tripped (#202)", () => {
  const ground = ["living-room-light", "kitchen-light", "hallway-light", "guest-wc-light"];

  it("names the breaker when every device behind it is silent", () => {
    const hints = trippedHints(house(), new Set(ground));
    expect(hints.map((h) => [h.module.id, h.devices])).toEqual([["breaker-lights-ground", ground]]);
  });

  it("never blames a breaker for one silent device or for part of them", () => {
    expect(trippedHints(house(), new Set(["kitchen-light"]))).toEqual([]);
    expect(trippedHints(house(), new Set(ground.slice(0, 3)))).toEqual([]);
  });

  it("names the RCD, not each breaker, when everything behind it is silent", () => {
    const h = house();
    const behindRcd = h.household.devices
      .filter((d) => breakersFor(h, d.id).some((b) => b.fedBy === "rcd-1"))
      .map((d) => d.id);
    const hints = trippedHints(h, new Set(behindRcd));
    expect(hints.map((x) => x.module.id)).toEqual(["rcd-1"]);
  });

  it("follows a smart lamp to the fitting it sits in", () => {
    const h = house();
    const fitting = putCircuit(h, {
      id: "circuit-study",
      name: "Study",
      protectedBy: "breaker-bathroom",
      feeds: ["study-desk-lamp"],
    });
    const withLamp: House = {
      ...fitting,
      household: {
        devices: fitting.household.devices.map((d) =>
          d.id === "laundry-light" ? { ...d, attachedTo: "study-desk-lamp" } : d,
        ),
      },
    };
    expect(breakersFor(withLamp, "laundry-light").map((m) => m.id)).toEqual(["breaker-bathroom"]);
  });
});

describe("the fuse box as an IFCX layer (#440)", () => {
  const layers = houseToIfcx(
    putCircuit(setSwitchLights(house(), "hallway-light", ["landing-light"]), {
      id: "circuit-garden",
      name: "Garden",
      feeds: [],
      cable: { cores: 3, crossSection: 2.5, type: "NYY-J", length: 25 },
    }),
    { id: "demo" },
  );
  const data = layers.electrical.data;
  const at = (kind: string, id: string) => data.find((n) => n.path === ifcxPath(kind, id));

  it("uses the IFC classes and keeps to the schemas", () => {
    expect(schemaProblems([layers.electrical])).toEqual([]);
    expect(at("board", board)?.attributes?.["bsi::ifc::class"]).toMatchObject({
      code: "IfcElectricDistributionBoard",
    });
    expect(at("module", "rcd-1")?.attributes?.["bsi::ifc::class"]).toMatchObject({
      code: "IfcProtectiveDevice",
    });
    expect(at("module", "rcd-1")?.attributes?.["domusvox::electrical"]).toMatchObject({
      predefinedType: "RESIDUALCURRENTSWITCH",
    });
    expect(at("module", "main-switch")?.attributes?.["bsi::ifc::class"]).toMatchObject({
      code: "IfcSwitchingDevice",
    });
    expect(at("module", "breaker-kitchen")?.attributes?.["bsi::ifc::prop::NominalCurrent"]).toBe(
      16,
    );
    expect(at("circuit", "circuit-kitchen")?.attributes?.["bsi::ifc::class"]).toMatchObject({
      code: "IfcDistributionCircuit",
    });
  });

  it("hangs the board in its room, modules and circuits in the board", () => {
    const hallway = data.find((n) => n.path === ifcxPath("space", "hallway"));
    expect(hallway?.children).toEqual({ Board_hallway_board: ifcxPath("board", board) });
    const boardChildren = data.find((n) => n.path === ifcxPath("board", board) && n.children);
    expect(Object.keys(boardChildren?.children ?? {})).toContain("Module_rcd_1");
    expect(Object.keys(boardChildren?.children ?? {})).toContain("Circuit_circuit_kitchen");
  });

  it("names the links after Brick: feeds and controls", () => {
    expect(at("module", "rcd-1")?.attributes?.["domusvox::feeds"]).toEqual([
      ifcxPath("module", "breaker-kitchen"),
      ifcxPath("module", "breaker-cooker"),
      ifcxPath("module", "breaker-lights-ground"),
    ]);
    expect(at("module", "breaker-kitchen")?.attributes?.["domusvox::feeds"]).toEqual([
      ifcxPath("circuit", "circuit-kitchen"),
    ]);
    expect(at("circuit", "circuit-kitchen")?.attributes?.["domusvox::feeds"]).toEqual([
      ifcxPath("space", "kitchen"),
    ]);
    expect(at("device", "hallway-light")?.attributes?.["domusvox::controls"]).toEqual([
      ifcxPath("device", "landing-light"),
    ]);
  });

  it("comes back the same from the layers", () => {
    const h = setSwitchLights(house(), "hallway-light", ["landing-light"]);
    const l = houseToIfcx(h, { id: "demo" });
    const back = ifcxToHouse([l.built, l.furnishing, l.smartHome, l.memory, l.electrical]);
    expect(back.electrical?.boards).toEqual(electricalOf(h).boards);
    expect(back.electrical?.circuits).toEqual(electricalOf(h).circuits);
    expect(back.electrical?.controls).toEqual(electricalOf(h).controls);
    expect([...(back.electrical?.modules ?? [])].sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      [...electricalOf(h).modules].sort((a, b) => a.id.localeCompare(b.id)),
    );
    const kept = ifcxToHouse([l.built], h);
    expect(kept.electrical).toEqual(h.electrical);
  });
});

describe("more kinds and fields of a part (#671)", () => {
  const withPart = (extra: Record<string, unknown>): unknown => {
    const h = house();
    const e = electricalOf(h);
    const first = e.modules[0];
    if (!first) throw new Error("no module");
    return { ...h, electrical: { ...e, modules: [{ ...first, ...extra }, ...e.modules.slice(1)] } };
  };

  it("keeps phase, maker, place, tags, notes, meter number and bus", () => {
    const extra = {
      phase: "L2",
      manufacturer: "Example",
      model: "X-16",
      location: "Meter cabinet in the cellar",
      tags: ["outside"],
      notes: [{ date: "2026-03-01", text: "Tripped twice in the storm" }],
      serial: "1EXA0000000000",
      bus: {
        system: "knx",
        address: "1.1.12",
        channels: [{ function: "switch", name: "A", groupAddress: "1/2/3", feeds: [] }],
      },
    };
    const parsed = parseHouse(withPart(extra));
    expect(electricalOf(parsed).modules[0]).toMatchObject(extra);
  });

  it("says what is wrong", () => {
    expect(() => parseHouse(withPart({ phase: "L4" }))).toThrow(/phase/);
    expect(() => parseHouse(withPart({ notes: [{ date: "soon", text: "x" }] }))).toThrow(/notes/);
    expect(() => parseHouse(withPart({ bus: { system: "can" } }))).toThrow(/bus.system/);
    expect(() =>
      parseHouse(withPart({ bus: { system: "knx", channels: [{ function: "fly" }] } })),
    ).toThrow(/function/);
  });

  it("gives the new kinds a usual width and an IFC class", () => {
    expect(usualWidth("din_socket")).toBe(3);
    expect(usualWidth("ups")).toBe(4);
    expect(usualWidth("voltage_monitor", 3)).toBe(4);
    expect(MODULE_IFC.ups).toEqual({ code: "IfcElectricFlowStorageDevice", type: "UPS" });
  });
});
