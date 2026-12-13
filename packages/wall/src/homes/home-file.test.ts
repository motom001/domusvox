import { localize } from "@domusvox/core";
import { createDemoHouse } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import { homeFileName, homeFileText, readHomeFile } from "./home-file.ts";

describe("one home as a file (#806)", () => {
  const house = createDemoHouse();

  it("brings the whole house back with its name", () => {
    const back = readHomeFile(homeFileText("Mein Haus", house), "de");
    expect(back.name).toBe("Mein Haus");
    expect(back.house).toEqual(house);
  });

  it("reads the plan editor's DomusVox file, named after the house", () => {
    const back = readHomeFile(JSON.stringify(house), "de");
    expect(back.house).toEqual(house);
    expect(back.name).toBe(localize(house.building.name, "de"));
  });

  it("refuses what is no house", () => {
    expect(() => readHomeFile('{"format":"domusvox-home","house":{}}', "de")).toThrow();
    expect(() => readHomeFile("not json", "de")).toThrow();
  });

  it("names the file after the home in safe letters", () => {
    expect(homeFileName("Beispiel Familienhaus")).toBe("beispiel-familienhaus.domusvox.json");
    expect(homeFileName("Straße & Höfe")).toBe("strasse-hofe.domusvox.json");
    expect(homeFileName("!!!")).toBe("zuhause.domusvox.json");
  });
});
