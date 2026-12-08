import { createDemoHouse } from "@domusvox/demo-house";
import type { Maintenance } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { createTranslator } from "../i18n/index.ts";
import {
  documentHref,
  factsText,
  dueLine,
  formatDay,
  intervalText,
  maintenanceText,
  memoryOrder,
  partName,
} from "./memory-text.ts";

const de = createTranslator("de");
const en = createTranslator("en");
const smoke: Maintenance = {
  id: "s",
  about: "hallway",
  kind: "maintenance",
  title: "Rauchmelder prüfen",
  everyMonths: 12,
  done: [{ date: "2025-11-15" }],
};

describe("house memory in words (#407)", () => {
  it("says when it is due, leading with due or soon", () => {
    expect(maintenanceText(smoke, "2026-12-06", "de", de)).toBe("Fällig seit 15. November 2026");
    expect(maintenanceText(smoke, "2026-11-01", "en", en)).toBe("Soon due: November 15, 2026");
    expect(maintenanceText(smoke, "2026-03-01", "de", de)).toBe("Nächstes Mal: 15. November 2026");
    expect(maintenanceText({ ...smoke, done: [] }, "2026-03-01", "de", de)).toBe(
      "Fällig: noch nie erledigt",
    );
  });

  it("keeps the day in every time zone", () => {
    expect(formatDay("en", "2026-01-01")).toBe("January 1, 2026");
  });

  it("says how often in months or years", () => {
    expect(intervalText(12, de)).toBe("jedes Jahr");
    expect(intervalText(24, de)).toBe("alle 2 Jahre");
    expect(intervalText(6, de)).toBe("alle 6 Monate");
    expect(intervalText(1, en)).toBe("every month");
  });

  it("names the part an entry is about", () => {
    const house = createDemoHouse();
    expect(partName(house, "house", "de", de)).toBe("Ganzes Haus");
    expect(partName(house, "kitchen", "de", de)).toBe("Küche");
    expect(partName(house, "hallway-board", "de", de)).toBe("Verteiler Flur");
  });

  it("opens web addresses and Ablago folders, the latter only with Ablago's address", () => {
    expect(documentHref({ url: "https://example.org/a.pdf" }, undefined)).toBe(
      "https://example.org/a.pdf",
    );
    expect(documentHref({ ablago: { folderId: "42" } }, undefined)).toBeUndefined();
    expect(documentHref({ ablago: { folderId: "42" } }, "http://nas:8080/")).toBe(
      "http://nas:8080/mappen/42",
    );
  });

  it("puts due maintenance first, then soon, fine, documents and notes", () => {
    const house = createDemoHouse();
    const order = memoryOrder(house.memory ?? [], "2027-01-01").map((e) => e.id);
    expect(order).toEqual([
      "memory-smoke-alarms",
      "memory-heating",
      "memory-bathroom-joints",
      "memory-help",
      "memory-fuse-box",
    ]);
  });

  it("sums up what is due in one line, or nothing", () => {
    const house = createDemoHouse();
    expect(dueLine(house, "2026-12-06", "de", de)).toBe("Fällig: Rauchmelder prüfen (Flur)");
    expect(dueLine(house, "2027-02-01", "de", de)).toBe(
      "2 fällig: Rauchmelder prüfen (Flur) und Heizung warten lassen (Ganzes Haus)",
    );
    expect(dueLine(house, "2026-06-01", "de", de)).toBeUndefined();
  });
});

describe("device details in one line", () => {
  const facts = {
    id: "f",
    about: "hallway",
    kind: "facts",
    title: "Washer",
    maker: "Acme",
    model: "W 100",
    installed: "2024-03-03",
    warrantyUntil: "2027-01-02",
  } as const;

  it("names maker, model, the day it was put in and the warranty", () => {
    expect(factsText(facts, "2026-06-01", "en", en)).toBe(
      "Acme W 100 · put in on March 3, 2024 · warranty until January 2, 2027",
    );
  });

  it("leads with the end of the warranty when it is near", () => {
    expect(factsText(facts, "2026-12-20", "de", de)).toBe(
      "Garantie endet am 2. Januar 2027 · Acme W 100 · eingebaut am 3. März 2024",
    );
    expect(factsText(facts, "2027-02-01", "en", en)).toContain("warranty ended on January 2, 2027");
  });
});
