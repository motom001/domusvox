/**
 * Example homes for trying DomusVox with everything in place: the demo house
 * and two homes from openPlan3D's floor plan templates, a family house and a
 * two-room flat. Each comes fully equipped by equipHouse: fuse box with its
 * circuits, home network, drinking water, waste water stacks, heating and in
 * the house gas. They are also the acceptance test of the checks: every check
 * of DomusVox runs on them without a finding (examples.test.ts).
 */
import {
  HOUSE_SCHEMA,
  acceptFinding,
  equipHouse,
  planChecks,
  type House,
  type LocalizedName,
} from "@domusvox/core";
import { createDemoHouse } from "@domusvox/demo-house";
import flat from "../fixtures/template-two-room-balcony.json" with { type: "json" };
import familyHouse from "../fixtures/template-family-house.json" with { type: "json" };
import { applyOpenPlan } from "./convert.ts";
import { stairsFromProject, withStairs } from "./stairs.ts";

export interface ExampleHome {
  readonly key: "demo-house" | "family-house" | "two-room-flat";
  readonly name: LocalizedName;
  readonly house: House;
}

/** A house from an openPlan3D project, as taking over a template makes it, with its stairs. */
function fromTemplate(project: unknown, name: LocalizedName): House {
  const empty: House = {
    schema: HOUSE_SCHEMA,
    building: { name, floors: [] },
    apartment: { rooms: [], walls: [], openings: [] },
    household: { devices: [] },
  };
  const taken = applyOpenPlan(empty, project, {
    newName: (n) => ({ en: `Room ${String(n)}`, de: `Raum ${String(n)}` }),
    language: "de",
  }).house;
  const house = withStairs(taken, stairsFromProject(project, taken, undefined));
  return { ...house, building: { ...house.building, name } };
}

/** The example homes, each a complete house. */
export function exampleHomes(): ExampleHome[] {
  const demo = createDemoHouse();
  const homes: ExampleHome[] = [
    { key: "demo-house", name: demo.building.name, house: demo },
    {
      key: "family-house",
      name: { en: "Example family house", de: "Beispiel Familienhaus" },
      house: fromTemplate(familyHouse, { en: "Example family house", de: "Beispiel Familienhaus" }),
    },
    {
      key: "two-room-flat",
      name: { en: "Example two-room flat", de: "Beispiel 2-Zimmer-Wohnung" },
      house: fromTemplate(flat, { en: "Example two-room flat", de: "Beispiel 2-Zimmer-Wohnung" }),
    },
  ];
  return homes.map((h) => ({ ...h, house: withLightWells(equipHouse(h.house)) }));
}

/**
 * The basement windows of a template lie below the ground (#788): in front of
 * them is a light well, which the plan does not draw, so they are accepted as
 * meant, as a planner would.
 */
function withLightWells(house: House): House {
  return planChecks(house)
    .filter((c) => c.code === "window-below-ground")
    .reduce((next, check) => acceptFinding(next, check, "2026-01-01"), house);
}
