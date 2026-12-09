import { createDemoHouse } from "@domusvox/demo-house";
import { describe, expect, it } from "vitest";
import { editorFurnitureIds, houseToOpenPlan, uuidFor } from "./index.ts";

describe("editorFurnitureIds", () => {
  const house = createDemoHouse();
  const first = house.apartment.furniture?.[0];

  it("names each piece as a fresh handover does", () => {
    expect(first).toBeDefined();
    const plan = houseToOpenPlan(house, { language: "en" });
    const handed = new Set((plan.objects ?? []).map((o) => o.identifier));
    const ids = editorFurnitureIds(house);
    expect(ids.get(first!.id)).toBe(uuidFor(`object:${first!.id}`));
    expect(handed.has(ids.get(first!.id)!)).toBe(true);
  });

  it("reads the ids from openPlan3D's project, also of pieces drawn there", () => {
    const drawn = { ...first!, id: "op-furn-7" };
    const withDrawn = {
      ...house,
      apartment: { ...house.apartment, furniture: [...(house.apartment.furniture ?? []), drawn] },
    };
    const project = {
      floors: [
        { furniture: [{ id: uuidFor(`object:${first!.id}`) }, { id: "Furn_7" }, { id: 3 }] },
      ],
    };
    const ids = editorFurnitureIds(withDrawn, project);
    expect(ids.get(first!.id)).toBe(uuidFor(`object:${first!.id}`));
    expect(ids.get("op-furn-7")).toBe("Furn_7");
  });
});
