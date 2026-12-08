import { describe, expect, it } from "vitest";
import { loadFavourites, toggleFavourite } from "./favourites.ts";

/** A storage in memory, as localStorage on the tablet. */
function memory(initial?: string) {
  const items = new Map<string, string>(initial ? [["domusvox.favourites", initial]] : []);
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
  };
}

describe("favourites of a tablet (#332)", () => {
  it("are kept per home, in the order they were added", () => {
    const storage = memory();
    toggleFavourite("demo", "living-room-light", storage);
    toggleFavourite("demo", "bedroom-thermostat", storage);
    toggleFavourite("home-1", "kitchen-light", storage);
    expect(loadFavourites("demo", storage)).toEqual(["living-room-light", "bedroom-thermostat"]);
    expect(loadFavourites("home-1", storage)).toEqual(["kitchen-light"]);
  });

  it("go away with a second tap", () => {
    const storage = memory();
    toggleFavourite("demo", "living-room-light", storage);
    expect(toggleFavourite("demo", "living-room-light", storage)).toEqual([]);
    expect(loadFavourites("demo", storage)).toEqual([]);
  });

  it("ignore what is broken in the storage", () => {
    expect(loadFavourites("demo", memory("not json"))).toEqual([]);
    expect(loadFavourites("demo", memory('{"demo":[1,"x"]}'))).toEqual(["x"]);
    expect(loadFavourites("demo", memory("[]"))).toEqual([]);
  });
});
