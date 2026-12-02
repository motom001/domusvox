import { describe, expect, it } from "vitest";
import { describeRooms, HOUSE_SCHEMA, type House } from "@domusvox/core";
import { createTranslator } from "./i18n/index.ts";
import { clueWords, roomInWords, roomNames } from "./room-words.ts";

/** Made up: two bedrooms upstairs, one to the street (south), one at the back. */
const house = {
  schema: HOUSE_SCHEMA,
  building: {
    name: "Test",
    floors: [
      { id: "ground", name: { en: "Ground floor", de: "Erdgeschoss" }, level: 0 },
      { id: "upper", name: { en: "Upper floor", de: "Obergeschoss" }, level: 1 },
    ],
    site: { facades: [{ index: 0, facing: "S", length: 12, kind: "street" }] },
  },
  apartment: {
    rooms: [
      {
        id: "hall",
        floorId: "ground",
        name: "Hall",
        use: "hallway",
        area: { x: 0, y: 0, width: 4, depth: 4 },
      },
      {
        id: "landing",
        floorId: "upper",
        name: "Landing",
        use: "hallway",
        area: { x: 8, y: 0, width: 4, depth: 4 },
      },
      {
        id: "front",
        floorId: "upper",
        name: "Bedroom",
        use: "bedroom",
        area: { x: 0, y: 0, width: 4, depth: 4 },
      },
      {
        id: "back",
        floorId: "upper",
        name: "Bedroom",
        use: "bedroom",
        area: { x: 4, y: 0, width: 4, depth: 4 },
      },
    ],
    openings: [
      {
        id: "d1",
        kind: "door",
        floorId: "ground",
        roomIds: ["hall"],
        start: { x: 1, y: 4 },
        end: { x: 2, y: 4 },
      },
      {
        id: "w1",
        kind: "window",
        floorId: "upper",
        roomIds: ["front"],
        start: { x: 0.5, y: 4 },
        end: { x: 1.5, y: 4 },
      },
      {
        id: "w2",
        kind: "window",
        floorId: "upper",
        roomIds: ["front"],
        start: { x: 2.5, y: 4 },
        end: { x: 3.5, y: 4 },
      },
      {
        id: "w3",
        kind: "window",
        floorId: "upper",
        roomIds: ["back"],
        start: { x: 5, y: 0 },
        end: { x: 6, y: 0 },
      },
    ],
  },
  household: { devices: [] },
} as unknown as House;

const words = describeRooms(house);
const of = (id: string) => {
  const room = words.find((w) => w.roomId === id);
  if (!room) throw new Error(id);
  return room;
};

describe("rooms in everyday words (#62)", () => {
  it("says rooms the way people do, in English and German", () => {
    const en = createTranslator("en");
    const de = createTranslator("de");
    expect(roomInWords(house, of("front"), "en", en)).toBe("the bedroom to the street");
    expect(roomInWords(house, of("back"), "de", de)).toBe("das Schlafzimmer nach hinten");
    expect(roomInWords(house, of("landing"), "en", en)).toBe("the hallway upstairs");
    expect(roomInWords(house, of("hall"), "de", de)).toBe("der Flur unten");
  });

  it("lists windows, sides and doors to the outside", () => {
    const all = ["windows", "side", "outsideDoor"] as const;
    expect(clueWords(house, of("front"), all, "en", createTranslator("en"))).toBe(
      "with 2 windows to the street",
    );
    expect(clueWords(house, of("back"), all, "de", createTranslator("de"))).toBe(
      "mit einem Fenster nach hinten",
    );
    expect(clueWords(house, of("hall"), ["outsideDoor"], "en", createTranslator("en"))).toBe(
      "with a door to the outside",
    );
  });

  it("tells rooms with the same name apart in notices, and leaves unique names alone", () => {
    const say = roomNames(house, "de", createTranslator("de"));
    expect(say("front")).toBe("Bedroom (das Schlafzimmer zur Straße)");
    expect(say("back")).toBe("Bedroom (das Schlafzimmer nach hinten)");
    expect(say("hall")).toBe("Hall");
    expect(say(undefined)).toBe("");
  });
});
