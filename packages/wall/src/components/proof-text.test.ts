import { maintenanceProof, type House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { createDemoHouse } from "@domusvox/demo-house";
import { createTranslator } from "../i18n/index.ts";
import { proofCsv } from "./proof-text.ts";

const house = createDemoHouse();

describe("maintenance proof as a table (#411)", () => {
  it("has one line per maintenance and leaves out notes", () => {
    const t = createTranslator("en");
    const proof = maintenanceProof(house, "house", "2026-12-07");
    const csv = proofCsv(house, proof, "en", t, undefined);
    const lines = csv.trimEnd().split("\r\n");
    expect(lines).toHaveLength(proof.rows.length + 1);
    expect(lines[0]).toBe("Maintenance;Where;How often;Done on;Proof;Next time");
    expect(csv).toContain(
      'Service the heating;Whole house;every year;"2026-01-20, 2025-01-21";;2027-01-20',
    );
    expect(csv).not.toContain("Burner cleaned");
  });

  it("names an Ablago proof that cannot be opened from here", () => {
    const t = createTranslator("de");
    const h: House = {
      ...house,
      memory: [
        {
          id: "m",
          about: "house",
          kind: "maintenance",
          title: "Schornsteinfeger",
          everyMonths: 12,
          done: [{ date: "2026-02-02", proof: { ablago: { folderId: "abc-123-def" } } }],
        },
      ],
    };
    const proof = maintenanceProof(h, "house", "2026-12-07");
    expect(proofCsv(h, proof, "de", t, undefined)).toContain("in Ablago");
    expect(proofCsv(h, proof, "de", t, "https://ablago.local")).toContain(
      "https://ablago.local/mappen/abc-123-def",
    );
  });
});
