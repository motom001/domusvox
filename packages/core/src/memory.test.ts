import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { schemaProblems } from "./ifcx.ts";
import { houseToIfcx, ifcxPath } from "./ifcx-house.ts";
import { ifcxToHouse } from "./ifcx-to-house.ts";
import {
  addMonths,
  daysBetween,
  deadlinesAtParts,
  dueMaintenance,
  isDay,
  isPhotoId,
  lifeStory,
  linkedFolders,
  maintenanceStatus,
  maintenanceSuggestions,
  markMaintenanceDone,
  memoryAbout,
  memoryInRoom,
  newMemoryId,
  nextDue,
  orphanedMemory,
  putMemoryEntry,
  removeMemoryEntry,
  warrantyStatus,
  type Maintenance,
  type MemoryEntry,
  type PartFacts,
} from "./memory.ts";
import type { House } from "./model.ts";
import { HouseValidationError, parseHouse } from "./validate.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

const smoke: Maintenance = {
  id: "smoke",
  about: "hallway",
  kind: "maintenance",
  title: "Check the smoke alarms",
  everyMonths: 12,
  done: [{ date: "2025-11-15" }],
};

describe("house memory dates (#406)", () => {
  it("knows real days only", () => {
    expect(isDay("2026-02-28")).toBe(true);
    expect(isDay("2026-02-29")).toBe(false);
    expect(isDay("2028-02-29")).toBe(true);
    expect(isDay("2026-2-1")).toBe(false);
    expect(isDay(20260201)).toBe(false);
  });

  it("adds months and keeps the end of a month", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2025-11-15", 12)).toBe("2026-11-15");
    expect(addMonths("2026-12-01", 3)).toBe("2027-03-01");
    expect(daysBetween("2026-12-01", "2026-12-31")).toBe(30);
  });
});

describe("maintenance status (#406)", () => {
  it("is due when the date has come, soon within 30 days, else fine", () => {
    expect(nextDue(smoke)).toBe("2026-11-15");
    expect(maintenanceStatus(smoke, "2026-12-06")).toBe("due");
    expect(maintenanceStatus(smoke, "2026-11-15")).toBe("due");
    expect(maintenanceStatus(smoke, "2026-10-20")).toBe("soon");
    expect(maintenanceStatus(smoke, "2026-06-01")).toBe("ok");
  });

  it("counts as due when it was never done", () => {
    const never = { ...smoke, done: [] };
    expect(nextDue(never)).toBeUndefined();
    expect(maintenanceStatus(never, "2026-12-06")).toBe("due");
  });

  it("follows the latest done date, whatever order they were noted in", () => {
    const mixed = { ...smoke, done: [{ date: "2026-11-20" }, { date: "2025-11-15" }] };
    expect(nextDue(mixed)).toBe("2027-11-20");
  });

  it("lists what is due, most urgent first, and soon ones only when asked", () => {
    const h = house();
    const due = dueMaintenance(h.memory ?? [], "2026-12-06");
    expect(due.map((d) => d.entry.id)).toEqual(["memory-smoke-alarms"]);
    const withSoon = dueMaintenance(h.memory ?? [], "2027-01-01", { includeSoon: true });
    expect(withSoon.map((d) => [d.entry.id, d.status])).toEqual([
      ["memory-smoke-alarms", "due"],
      ["memory-heating", "soon"],
    ]);
  });
});

describe("changing the house memory (#406)", () => {
  it("marks a maintenance done and the next date follows", () => {
    const h = markMaintenanceDone(house(), "memory-smoke-alarms", {
      date: "2026-12-06",
      note: "All four beep",
    });
    const entry = h.memory?.find((e) => e.id === "memory-smoke-alarms") as Maintenance;
    expect(entry.done).toHaveLength(2);
    expect(nextDue(entry)).toBe("2027-12-06");
  });

  it("adds, replaces and removes entries", () => {
    let h = house();
    const id = newMemoryId(h, () => 0.5);
    h = putMemoryEntry(h, {
      id,
      about: "bathroom-window",
      kind: "note",
      title: "Handle",
      text: "Sticks a little in winter",
      date: "2026-12-06",
    });
    expect(memoryAbout(h, "bathroom-window")).toHaveLength(1);
    h = putMemoryEntry(h, { ...smoke, id, about: "bathroom-window" });
    expect(memoryAbout(h, "bathroom-window")[0]?.kind).toBe("maintenance");
    h = removeMemoryEntry(h, id);
    expect(memoryAbout(h, "bathroom-window")).toHaveLength(0);
  });

  it("finds what belongs to a room and everything in it", () => {
    const h = putMemoryEntry(house(), {
      ...smoke,
      id: "light-note",
      about: "hallway-light",
    });
    expect(
      memoryInRoom(h, "hallway")
        .map((e) => e.id)
        .sort(),
    ).toEqual(["light-note", "memory-fuse-box", "memory-smoke-alarms"]);
  });

  it("counts the fuse box among what is in its room", () => {
    const h = putMemoryEntry(house(), { ...smoke, id: "e-check", about: "hallway-board" });
    expect(memoryInRoom(h, "hallway").map((e) => e.id)).toContain("e-check");
  });

  it("names entries whose part is gone", () => {
    const h = putMemoryEntry(house(), { ...smoke, id: "gone", about: "old-boiler" });
    expect(orphanedMemory(h).map((e) => e.id)).toEqual(["gone"]);
  });

  it("offers maintenance that fits the part, not what is already there", () => {
    const h = house();
    expect(maintenanceSuggestions(h, "bathroom-window").map((s) => s.key)).toEqual([
      "window-fittings",
    ]);
    expect(maintenanceSuggestions(h, "house").map((s) => s.key)).not.toContain("heating-service");
    expect(maintenanceSuggestions(h, "bathroom").map((s) => s.key)).toEqual([]);
    expect(maintenanceSuggestions(h, "bedroom").map((s) => s.key)).toEqual(["smoke-alarms"]);
  });

  it("offers the RCD test for a board with an RCD, never sets it on its own (#463)", () => {
    const h = house();
    expect(maintenanceSuggestions(h, "hallway-board").map((s) => s.key)).toEqual(["rcd-test"]);
    const withoutRcd: House = {
      ...h,
      electrical: {
        ...h.electrical!,
        modules: h.electrical!.modules.filter((m) => m.kind !== "rcd" && m.kind !== "rcbo"),
      },
    };
    expect(maintenanceSuggestions(withoutRcd, "hallway-board")).toEqual([]);
    expect(memoryAbout(h, "hallway-board").some((e) => e.kind === "maintenance")).toBe(false);
  });
});

describe("checking the house memory (#406)", () => {
  it("accepts the demo house with its memory", () => {
    expect(parseHouse(house()).memory).toHaveLength(5);
  });

  it("names every problem of an entry", () => {
    const h = house() as unknown as Record<string, unknown>;
    h.memory = [
      { id: "a", about: "nowhere", kind: "maintenance", title: "X", everyMonths: 0, done: [{}] },
      {
        id: "b",
        about: "house",
        kind: "document",
        title: "Y",
        documentKind: "poster",
        target: { url: "javascript:alert(1)" },
      },
      { id: "c", about: "house", kind: "document", title: "Z", documentKind: "manual", target: {} },
      { id: "d", about: "house", kind: "note", title: "N", text: " ", date: "2026-13-01" },
      { id: "e", about: "house", kind: "wish", title: "W" },
    ];
    let problems: readonly string[] = [];
    try {
      parseHouse(h);
    } catch (error) {
      problems = (error as HouseValidationError).problems;
    }
    expect(problems).toEqual([
      'memory[0].about must name a part of the house or "house"',
      "memory[0].everyMonths must be a whole number from 1 to 120",
      "memory[0].done[0].date must be a day as YYYY-MM-DD",
      "memory[1].documentKind must be one of manual, datasheet, warranty, invoice, contract, photo, other",
      "memory[1].target.url must be an http or https address",
      "memory[2].target needs a url, an ablago folder or a photo",
      "memory[3].text is missing",
      "memory[3].date must be a day as YYYY-MM-DD",
      "memory[4].kind must be one of maintenance, document, note, facts",
    ]);
  });
});

describe("photos kept at home (#410)", () => {
  const PHOTO = `${"a".repeat(64)}.jpg`;
  const withPhoto = (photo: string) =>
    putMemoryEntry(house(), {
      id: "plate",
      about: "house",
      kind: "document",
      title: "Type plate of the boiler",
      documentKind: "photo",
      target: { photo },
    });

  it("takes a photo the server named, and nothing that leaves its folder", () => {
    expect(isPhotoId(PHOTO)).toBe(true);
    expect(parseHouse(withPhoto(PHOTO)).memory?.at(-1)).toMatchObject({ target: { photo: PHOTO } });
    expect(() => parseHouse(withPhoto("../homes/mine.sqlite"))).toThrow(
      /target.photo must be the id of a kept photo/,
    );
  });

  it("keeps the photo through the IFCX layer", () => {
    const layers = houseToIfcx(withPhoto(PHOTO));
    expect(JSON.stringify(layers.memory)).toContain(`domusvox-photo:${PHOTO}`);
    const back = ifcxToHouse([layers.built, layers.furnishing, layers.smartHome, layers.memory]);
    expect(back.memory?.find((e) => e.id === "plate")).toMatchObject({ target: { photo: PHOTO } });
  });
});

describe("the house memory as an IFCX layer (#406)", () => {
  it("hangs maintenance and documents at their part with IFC classes", () => {
    const h = putMemoryEntry(house(), {
      id: "manual",
      about: "bathroom-window",
      kind: "document",
      title: "Window manual",
      documentKind: "manual",
      target: { ablago: { folderId: "42", documentId: "7" } },
    });
    const { memory } = houseToIfcx(h, { id: "demo" });
    const byPath = new Map(memory.data.map((n) => [n.path, n]));
    expect(byPath.get(ifcxPath("space", "hallway"))?.children).toEqual({
      Memory_memory_smoke_alarms: ifcxPath("memory", "memory-smoke-alarms"),
      Memory_memory_fuse_box: ifcxPath("memory", "memory-fuse-box"),
    });
    const task = byPath.get(ifcxPath("memory", "memory-smoke-alarms"))?.attributes;
    expect(task?.["bsi::ifc::class"]).toMatchObject({ code: "IfcTask" });
    const doc = byPath.get(ifcxPath("memory", "manual"))?.attributes;
    expect(doc?.["bsi::ifc::class"]).toMatchObject({ code: "IfcDocumentReference" });
    expect(doc?.["bsi::ifc::prop::Location"]).toBe("ablago:42/7");
    expect(byPath.get(ifcxPath("device", "bathroom-window"))?.children).toEqual({
      Memory_manual: ifcxPath("memory", "manual"),
    });
    expect(schemaProblems([memory])).toEqual([]);
  });

  it("comes back from the layers, also without the house it was made from", () => {
    const h = house();
    const layers = houseToIfcx(h, { id: "demo" });
    const back = ifcxToHouse([layers.built, layers.furnishing, layers.smartHome, layers.memory]);
    const byId = (entries: House["memory"]) =>
      [...(entries ?? [])].sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(back.memory)).toEqual(byId(h.memory));
  });

  it("takes a removed entry away when the memory layer changes", () => {
    const h = house();
    const layers = houseToIfcx(removeMemoryEntry(h, "memory-fuse-box"), { id: "demo" });
    const back = ifcxToHouse([layers.built, layers.memory], h);
    expect(back.memory?.map((e) => e.id)).not.toContain("memory-fuse-box");
  });
});

describe("Ablago deadlines at the device (#412)", () => {
  const link = (id: string, about: string, folderId: string): MemoryEntry => ({
    id,
    about,
    kind: "document",
    documentKind: "warranty",
    title: id,
    target: { ablago: { folderId } },
  });

  it("shows each deadline ahead once, at the part that links the folder", () => {
    const entries = [
      link("a", "dishwasher", "f1"),
      link("b", "kitchen", "f1"),
      link("c", "x", "f2"),
    ];
    expect(linkedFolders(entries)).toEqual(["f1", "f2"]);
    const byFolder = new Map([
      [
        "f1",
        [
          { kind: "reminder" as const, date: "2027-03-12", text: "Warranty ends" },
          { kind: "task" as const, date: "2026-01-01", text: "Past" },
        ],
      ],
    ]);
    expect(deadlinesAtParts(entries, byFolder, "2026-12-07")).toEqual([
      {
        kind: "reminder",
        date: "2027-03-12",
        text: "Warranty ends",
        about: "dishwasher",
        folderId: "f1",
      },
    ]);
  });

  it("never reminds twice: a maintenance due that day on the part wins", () => {
    const entries: MemoryEntry[] = [link("a", "hallway", "f1"), { ...smoke, about: "hallway" }];
    const byFolder = new Map([
      ["f1", [{ kind: "reminder" as const, date: "2026-11-15", text: "Smoke alarms" }]],
    ]);
    expect(deadlinesAtParts(entries, byFolder, "2026-11-01")).toEqual([]);
  });
});

describe("device life story", () => {
  const facts: PartFacts = {
    id: "washer-facts",
    about: "hallway",
    kind: "facts",
    title: "Washing machine",
    maker: "Acme",
    model: "W 100",
    installed: "2024-03-03",
    warrantyUntil: "2027-01-02",
  };

  it("knows whether the warranty still runs, calmly", () => {
    const f = facts;
    expect(warrantyStatus(f, "2026-06-01")).toBe("ok");
    expect(warrantyStatus(f, "2026-12-07")).toBe("ends");
    expect(warrantyStatus(f, "2027-01-02")).toBe("ends");
    expect(warrantyStatus(f, "2027-01-03")).toBe("ended");
    expect(warrantyStatus({ ...f, warrantyUntil: "" }, "2026-01-01")).toBeUndefined();
  });

  it("tells the life of a part, newest first", () => {
    let h = putMemoryEntry(house(), facts);
    h = putMemoryEntry(h, { ...smoke, id: "lint", done: [{ date: "2025-05-05", note: "Clean" }] });
    h = putMemoryEntry(h, {
      id: "n",
      about: "hallway",
      kind: "note",
      title: "Hose",
      text: "New hose",
      date: "2025-09-09",
    });
    const story = lifeStory(h, "hallway").map((e) => [e.date, e.kind]);
    expect(story).toEqual([
      ["2027-01-02", "warrantyEnds"],
      ["2026-02-08", "note"],
      ["2025-11-15", "done"],
      ["2025-09-09", "note"],
      ["2025-05-05", "done"],
      ["2024-03-03", "installed"],
    ]);
  });

  it("checks the facts and keeps them through the IFCX layer", () => {
    expect(() =>
      parseHouse(putMemoryEntry(house(), { ...facts, installed: "2024-13-01" })),
    ).toThrow(/installed must be a day/);
    const layers = houseToIfcx(putMemoryEntry(house(), facts));
    const back = ifcxToHouse([layers.built, layers.furnishing, layers.smartHome, layers.memory]);
    expect(back.memory?.find((e) => e.id === "washer-facts")).toEqual(facts);
  });

  it("does not show an Ablago deadline on the last day of the warranty again", () => {
    const entries: MemoryEntry[] = [
      facts,
      {
        id: "w",
        about: "hallway",
        kind: "document",
        documentKind: "warranty",
        title: "Warranty",
        target: { ablago: { folderId: "f1" } },
      },
    ];
    const byFolder = new Map([
      ["f1", [{ kind: "reminder" as const, date: "2027-01-02", text: "Warranty ends" }]],
    ]);
    expect(deadlinesAtParts(entries, byFolder, "2026-12-07")).toEqual([]);
  });
});
