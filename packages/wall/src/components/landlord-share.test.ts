import { HOUSE_SCHEMA, type House } from "@domusvox/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "../i18n/index.ts";
import { loadShare, roomLabels, summaryText, switchShare } from "./landlord-share.ts";

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => {
      items.clear();
    },
    getItem: (key) => items.get(key) ?? null,
    key: (i) => [...items.keys()][i] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

const room = (id: string, name: string, use?: "bedroom" | "children") => ({
  id,
  floorId: "g",
  name,
  ...(use ? { use } : {}),
  area: { x: 0, y: 0, width: 3, depth: 3 },
});

const house: House = {
  schema: HOUSE_SCHEMA,
  building: { name: "Test", floors: [{ id: "g", name: "G", level: 0 }] },
  apartment: {
    rooms: [
      room("a", "Lena's room", "children"),
      room("b", "Sleeping", "bedroom"),
      room("c", "Guests", "bedroom"),
      room("d", "Max's den"),
    ],
  },
  household: { devices: [] },
};

describe("the weekly mould summary on the tablet (#486)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("never uses the names the household typed", () => {
    const t = createTranslator("en");
    const labels = roomLabels(house, ["a", "b", "c", "d"], t);
    expect([...labels.values()]).toEqual(["Children's room", "Bedroom 1", "Bedroom 2", "Room 4"]);
    const text = summaryText(
      house,
      [{ room: "a", wall: "N", riskDays: 3, days: 7 }],
      ["a", "b", "c", "d"],
      "2026-12-07",
      "en",
      t,
    );
    expect(text).toContain("outside wall facing north: mould likely on 3 of 7 days.");
    expect(text).not.toMatch(/Lena|Max|Sleeping|Guests/);
  });

  it("is off by default, and switching off deletes the noted days", () => {
    expect(loadShare("home")).toEqual({ flats: [], days: [] });
    switchShare("home", { id: "flat", roomIds: ["a"] }, true);
    localStorage.setItem(
      "domusvox.mould-share.home",
      JSON.stringify({ flats: ["flat"], days: [{ day: "2026-12-07", roomId: "a", wall: "N" }] }),
    );
    switchShare("home", { id: "flat", roomIds: ["a"] }, false);
    expect(localStorage.getItem("domusvox.mould-share.home")).toBeNull();
  });
});
