import { describe, expect, it } from "vitest";
import demo from "../../domusvox-demo-house/src/demo-house.json" with { type: "json" };
import { csvCell, maintenanceProof, proofFlats } from "./maintenance-proof.ts";
import type { MemoryEntry } from "./memory.ts";
import type { House } from "./model.ts";

const house = (): House =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(Object.entries(demo).filter(([key]) => key !== "$comment"))),
  ) as House;

const TODAY = "2026-12-07";

describe("maintenance proof of a flat (#411)", () => {
  it("lists every maintenance of a house without flats, without notes", () => {
    const h = house();
    expect(proofFlats(h)).toEqual([{ id: "house" }]);
    const proof = maintenanceProof(h, "house", TODAY);
    const maintenance = (h.memory ?? []).filter((e) => e.kind === "maintenance");
    expect(proof.rows).toHaveLength(maintenance.length);
    const heating = proof.rows.find((r) => r.id === "memory-heating");
    expect(heating?.scope).toBe("house");
    // Newest first, and the note "Burner cleaned" stays out.
    expect(heating?.done).toEqual([{ date: "2026-01-20" }, { date: "2025-01-21" }]);
    expect(JSON.stringify(proof)).not.toContain("Burner cleaned");
    expect(heating?.next).toBe("2027-01-20");
  });

  it("keeps the proof of a done maintenance", () => {
    const h = house();
    const entry: MemoryEntry = {
      id: "m-proof",
      about: "house",
      kind: "maintenance",
      title: "Chimney sweep",
      everyMonths: 12,
      done: [{ date: "2026-03-01", note: "private", proof: { url: "https://example.org/a.pdf" } }],
    };
    const proof = maintenanceProof({ ...h, memory: [entry] }, "house", TODAY);
    expect(proof.rows[0]?.done).toEqual([
      { date: "2026-03-01", proof: { url: "https://example.org/a.pdf" } },
    ]);
  });

  it("takes the flat's own, the shared parts and the whole house, never another flat", () => {
    const h = house();
    const rooms = h.apartment.rooms.map((r) => r.id);
    const [a = "", b = "", c = ""] = rooms;
    const m = (id: string, about: string): MemoryEntry => ({
      id,
      about,
      kind: "maintenance",
      title: id,
      everyMonths: 12,
      done: [],
    });
    const withFlats: House = {
      ...h,
      zones: [
        { id: "flat-1", name: "Flat 1", kind: "flat", roomIds: [a] },
        { id: "flat-2", name: "Flat 2", kind: "flat", roomIds: [b] },
        { id: "shared-1", name: "Stairwell", kind: "shared", roomIds: [c] },
      ],
      memory: [
        m("own", a),
        m("other", b),
        m("stairs", c),
        m("whole", "house"),
        { id: "n", about: a, kind: "note", title: "Key", text: "under the mat", date: TODAY },
      ],
    };
    expect(proofFlats(withFlats).map((f) => f.id)).toEqual(["flat-1", "flat-2"]);
    const proof = maintenanceProof(withFlats, "flat-1", TODAY);
    expect(proof.flatName).toBe("Flat 1");
    expect(proof.rows.map((r) => [r.id, r.scope])).toEqual([
      ["own", "flat"],
      ["stairs", "shared"],
      ["whole", "house"],
    ]);
    expect(proof.rows[0]?.status).toBe("due");
    expect(maintenanceProof(withFlats, "nope", TODAY).rows).toEqual([]);
  });

  it("writes CSV cells a spreadsheet does not run", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("a;b")).toBe('"a;b"');
  });
});
