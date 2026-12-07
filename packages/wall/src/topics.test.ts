import { describe, expect, it } from "vitest";
import type { PackageRecord } from "./packages/archive.ts";
import { knownTopics, setPackageTopics } from "./topics.ts";

const garden = {
  id: "garden",
  name: { en: "Garden", de: "Garten" },
  about: { en: "Plants, beds, watering, rain", de: "Pflanzen, Beete, Bewässerung, Regen" },
  trades: ["water"],
  lineKinds: ["water"],
  catalogCategories: ["landscaping"],
  views: [],
  barControls: [],
  package: "garden",
} as const;

describe("topics from installed packages (#494)", () => {
  it("lists a package's topic after the built-in ones and forgets it once removed", () => {
    setPackageTopics([{ manifest: { topics: [garden] } } as unknown as PackageRecord]);
    expect(knownTopics().at(-1)).toEqual(garden);
    setPackageTopics([]);
    expect(knownTopics().some((t) => t.id === "garden")).toBe(false);
  });
});
