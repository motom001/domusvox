import { describe, expect, it } from "vitest";
import { HOUSE_SCHEMA, furnitureFacing, type House } from "./model.ts";
import { addOpeningToWall, addRoom } from "./plan-edit.ts";
import {
  applySuggestion,
  describeRoom,
  findRooms,
  houseOverview,
  houseState,
  placeElement,
  removeItem,
  searchElements,
  suggestionChanges,
  type AssistantElement,
} from "./assistant.ts";

const newName = (n: number) => ({ en: `Room ${String(n)}` });
const empty: House = {
  schema: HOUSE_SCHEMA,
  building: { name: "Test", floors: [{ id: "eg", level: 0, name: { en: "Ground floor" } }] },
  apartment: { rooms: [], walls: [], openings: [] },
  household: { devices: [] },
};

const radiator: AssistantElement = {
  packageId: "building_services",
  key: "panel_radiator",
  category: "heating",
  names: { en: "Panel radiator", de: "Flachheizkörper" },
  spoken: {
    en: "Panel radiator under the window, 1 metre wide",
    de: "Flachheizkörper unter dem Fenster, 1 Meter breit",
  },
  size: { width: 1, depth: 0.12, height: 0.6 },
  resize: { width: [0.4, 3], depth: [0.08, 0.2], height: [0.3, 0.9] },
  placement: { rule: "at-wall", gap: 0.04 },
};
const sofa: AssistantElement = {
  packageId: "basis",
  key: "sofa",
  category: "seating",
  names: { en: "Sofa", de: "Sofa" },
  spoken: { en: "Sofa for three", de: "Sofa für drei" },
  size: { width: 2.2, depth: 0.9, height: 0.8 },
  placement: { rule: "free" },
};
const elements = [radiator, sofa];

/** A bathroom 3 × 2.5 with a window in the north wall, and a hallway east of it. */
function house(): { house: House; bath: string; window: string } {
  const a = addRoom(
    empty,
    "eg",
    { x: 0, y: 0, width: 3, depth: 2.5 },
    { name: { en: "Bad", de: "Bad" }, use: "bathroom" },
    newName,
  );
  const b = addRoom(
    a.house,
    "eg",
    { x: 3, y: 0, width: 2, depth: 2.5 },
    { name: { en: "Hall" }, use: "hallway" },
    newName,
  );
  const north = b.house.apartment.walls?.find(
    (w) => w.start.y === 0 && w.end.y === 0 && Math.max(w.start.x, w.end.x) <= 3,
  );
  const withWindow = addOpeningToWall(b.house, north?.id ?? "", "window", { at: 1.5, width: 1 });
  const window = withWindow.house.apartment.openings?.find((o) => o.kind === "window");
  const sill = {
    ...withWindow.house,
    apartment: {
      ...withWindow.house.apartment,
      openings: (withWindow.house.apartment.openings ?? []).map((o) =>
        o.id === window?.id ? { ...o, sillHeight: 0.7 } : o,
      ),
    },
  };
  return { house: sill, bath: a.roomId ?? "", window: window?.id ?? "" };
}

describe("the house in everyday words for an AI (#497)", () => {
  it("finds a room by its name, its use or its id", () => {
    const { house: h, bath } = house();
    expect(findRooms(h, "bad").map((r) => r.id)).toEqual([bath]);
    expect(findRooms(h, "Badezimmer").map((r) => r.id)).toEqual([bath]);
    expect(findRooms(h, bath).map((r) => r.id)).toEqual([bath]);
    expect(findRooms(h, "Garage")).toEqual([]);
  });

  it("gives an overview without the address", () => {
    const { house: h } = house();
    const overview = houseOverview(h, "de");
    expect(overview.floors[0]?.rooms).toHaveLength(2);
    expect(overview.floors[0]?.rooms[0]).toMatchObject({ name: "Bad", windows: 1 });
    expect(JSON.stringify(overview)).not.toContain("site");
  });

  it("describes a room's walls from inside, with the window", () => {
    const { house: h, bath, window } = house();
    const room = findRooms(h, bath)[0];
    if (!room) throw new Error("no room");
    const described = describeRoom(h, room, elements, "de");
    const north = described.walls.find((w) => w.facing === "N");
    expect(north?.openings[0]).toMatchObject({ id: window, kind: "window", widthMetres: 1 });
    expect(described.areaSquareMetres).toBeCloseTo(7.5, 1);
  });

  it("finds elements by everyday words in German and English", () => {
    expect(searchElements(elements, "Heizkörper", "de")[0]?.element).toBe(
      "building_services:panel_radiator",
    );
    expect(searchElements(elements, "radiator", "en")[0]?.name).toBe("Panel radiator");
  });

  it("places a radiator centred under the window, against the wall, facing into the room", () => {
    const { house: h, bath, window } = house();
    const result = placeElement(
      h,
      {
        element: "building_services:panel_radiator",
        room: "Bad",
        underWindow: window,
        width: 0.6,
        height: 0.5,
      },
      elements,
      "de",
    );
    if (!result.ok) throw new Error(result.problem);
    expect(result.item.roomId).toBe(bath);
    const xs = result.item.footprint.map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(1.2, 3);
    expect(Math.max(...xs)).toBeCloseTo(1.8, 3);
    // Wall centre at y 0, half a 0.12 wall and a 0.04 gap: the back at 0.1.
    expect(Math.min(...result.item.footprint.map((p) => p.y))).toBeCloseTo(0.1, 3);
    expect(furnitureFacing(result.item)).toBe(180);
    expect(result.placed).toMatchObject({ facing: "N", widthMetres: 0.6, heightMetres: 0.5 });
    expect(result.notes).toEqual([]);
    // The house given is not changed.
    expect(h.apartment.furniture ?? []).toHaveLength(0);
  });

  it("keeps sizes in the element's range and says so", () => {
    const { house: h, window } = house();
    const result = placeElement(
      h,
      { element: "building_services:panel_radiator", room: "Bad", underWindow: window, width: 0.2 },
      elements,
      "en",
    );
    if (!result.ok) throw new Error(result.problem);
    expect(result.placed.widthMetres).toBe(0.4);
    expect(result.notes.join()).toContain("width");
  });

  it("warns when it is higher than the window sill", () => {
    const { house: h, window } = house();
    const result = placeElement(
      h,
      {
        element: "building_services:panel_radiator",
        room: "Bad",
        underWindow: window,
        height: 0.9,
      },
      elements,
      "en",
    );
    expect(result.ok && result.notes.join()).toContain("sill");
  });

  it("asks back instead of guessing: which wall, which room", () => {
    const { house: h } = house();
    const noWall = placeElement(
      h,
      { element: "building_services:panel_radiator", room: "Bad" },
      elements,
      "en",
    );
    expect(noWall.ok).toBe(false);
    expect(!noWall.ok && noWall.choices?.length).toBe(4);
    const noRoom = placeElement(h, { element: "basis:sofa", room: "Garage" }, elements, "en");
    expect(!noRoom.ok && noRoom.problem).toContain("No room");
    const unknown = placeElement(h, { element: "basis:piano", room: "Bad" }, elements, "en");
    expect(!unknown.ok && unknown.problem).toContain("search the catalogue");
  });

  it("places at the left or right end of a wall, seen from inside", () => {
    const { house: h } = house();
    const left = placeElement(
      h,
      { element: "building_services:panel_radiator", room: "Bad", wall: "S", along: "left" },
      elements,
      "en",
    );
    if (!left.ok) throw new Error(left.problem);
    // Facing the south wall from inside, left is east.
    expect(Math.max(...left.item.footprint.map((p) => p.x))).toBeCloseTo(3 - 0.06 - 0.05, 3);
    expect(left.placed.fromLeftMetres).toBeCloseTo(0.05, 3);
  });

  it("turns a suggestion into changes and brings them into a house that moved on", () => {
    const { house: h, window } = house();
    const placed = placeElement(
      h,
      { element: "building_services:panel_radiator", room: "Bad", underWindow: window },
      elements,
      "en",
    );
    if (!placed.ok) throw new Error(placed.problem);
    const changes = suggestionChanges(h, placed.house);
    expect(changes.added.map((f) => f.id)).toEqual([placed.item.id]);
    // Meanwhile someone put a sofa in the hall.
    const sofaPlaced = placeElement(h, { element: "basis:sofa", room: "Hall" }, elements, "en");
    if (!sofaPlaced.ok) throw new Error(sofaPlaced.problem);
    const merged = applySuggestion(sofaPlaced.house, changes);
    expect(merged.apartment.furniture?.map((f) => f.element).sort()).toEqual([
      "basis:sofa",
      "building_services:panel_radiator",
    ]);
    const without = removeItem(merged, placed.item.id);
    expect(suggestionChanges(merged, without ?? merged).removed).toEqual([placed.item.id]);
  });

  it("says in short what is open and on", () => {
    const { house: h, bath } = house();
    const withDevices: House = {
      ...h,
      household: {
        devices: [
          { id: "w1", roomId: bath, kind: "window", name: "Badfenster" },
          { id: "l1", roomId: bath, kind: "light", name: "Licht Bad" },
          { id: "t1", roomId: bath, kind: "temperature", name: "Temperatur" },
        ],
      },
    };
    const state = houseState(
      withDevices,
      new Map([
        ["w1", { kind: "contact", open: true, tilted: true }],
        ["l1", { kind: "light", on: false }],
        ["t1", { kind: "temperature", celsius: 21.36 }],
      ]),
      "de",
    );
    expect(state.allClosedAndOff).toBe(false);
    expect(state.tiltedWindows).toEqual([{ name: "Badfenster", room: "Bad" }]);
    expect(state.temperatures).toEqual([{ room: "Bad", celsius: 21.4 }]);
  });
});
