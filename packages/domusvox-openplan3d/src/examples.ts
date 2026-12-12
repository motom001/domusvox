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
  localize,
  planChecks,
  floorElevation,
  roomOutline,
  type FloorKind,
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

/**
 * A house standing on its own gets its outline and a gabled roof, as a house
 * taken from the map would; the outline runs round the outer face of the walls
 * of the floors above ground. A floor named in `kinds` gets that kind, such as
 * the attic under the roof.
 */
function withRoof(house: House, kinds: Readonly<Record<string, FloorKind>> = {}): House {
  const above = new Set(house.building.floors.filter((f) => f.level >= 0).map((f) => f.id));
  const points = house.apartment.rooms
    .filter((r) => above.has(r.floorId))
    .flatMap((r) => roomOutline(r));
  for (const w of house.apartment.walls ?? []) {
    if (!above.has(w.floorId)) continue;
    const half = (w.thickness ?? 0) / 2;
    for (const p of [w.start, w.end])
      points.push({ x: p.x - half, y: p.y - half }, { x: p.x + half, y: p.y + half });
  }
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const r = (n: number) => Math.round(n * 100) / 100;
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map(
    r,
  );
  return {
    ...house,
    building: {
      ...house.building,
      floors: house.building.floors.map((f) => {
        const kind = kinds[f.id];
        return kind ? { ...f, kind } : f;
      }),
      site: {
        outline: [
          { x: x0 ?? 0, y: y0 ?? 0 },
          { x: x1 ?? 0, y: y0 ?? 0 },
          { x: x1 ?? 0, y: y1 ?? 0 },
          { x: x0 ?? 0, y: y1 ?? 0 },
        ],
        levels: above.size,
        roof: "gabled",
        roofPitch: 40,
        roofOverhang: 0.4,
        roofColor: "#8a4b3c",
        roofProvenance: { origin: "estimated" },
        sources: [],
      },
    },
  };
}

/**
 * A raised ground floor ("Hochparterre"): the house stands `by` metres higher
 * out of the ground, so the basement reaches out of it by a strip and its
 * windows sit in that strip, just under its ceiling, above the ground.
 */
function raised(house: House, by: number): House {
  const r = (n: number) => Math.round(n * 1000) / 1000;
  const floors = house.building.floors.map((f) => ({ ...f, elevation: r(floorElevation(f) + by) }));
  const elevation = new Map(floors.map((f) => [f.id, f.elevation]));
  const openings = (house.apartment.openings ?? []).map((o) => {
    const floor = elevation.get(o.floorId) ?? 0;
    if (o.kind !== "window" || floor >= 0) return o;
    // From just above the ground up to just under the ceiling.
    const sill = r(CELLAR_WINDOW_CLEARANCE - floor);
    return { ...o, sillHeight: sill, height: r(CELLAR_CEILING - CELLAR_WINDOW_LINTEL - sill) };
  });
  return {
    ...house,
    building: { ...house.building, floors },
    apartment: { ...house.apartment, openings },
  };
}

/** How far a cellar window's bottom stays above the ground, in metres. */
const CELLAR_WINDOW_CLEARANCE = 0.05;
/** Clear height of the basement, and the lintel left over a cellar window, in metres. */
const CELLAR_CEILING = 2.4;
const CELLAR_WINDOW_LINTEL = 0.05;

/** The example homes, each a complete house. */
export function exampleHomes(): ExampleHome[] {
  const demo = createDemoHouse();
  const homes: ExampleHome[] = [
    { key: "demo-house", name: demo.building.name, house: withRoof(demo) },
    {
      key: "family-house",
      name: { en: "Example family house", de: "Beispiel Familienhaus" },
      house: withRoof(
        raised(
          fromTemplate(familyHouse, { en: "Example family house", de: "Beispiel Familienhaus" }),
          0.7,
        ),
        { "level-1": "attic" },
      ),
    },
    {
      key: "two-room-flat",
      name: { en: "Example two-room flat", de: "Beispiel 2-Zimmer-Wohnung" },
      house: fromTemplate(flat, { en: "Example two-room flat", de: "Beispiel 2-Zimmer-Wohnung" }),
    },
  ];
  return homes.map((h) => ({ ...h, house: unheatedAsMeant(equipHouse(h.house)) }));
}

/** Rooms that need no heating: outside (a balcony), or kept cool (#788). */
const COOL = /balkon|balcony|terrass|loggia|veranda|carport|garage/i;
/** The demo house leaves its laundry and the upper landing unheated, as many houses of its age do. */
const UNHEATED_IN_DEMO: ReadonlySet<string> = new Set(["laundry", "landing"]);

/**
 * Rooms without heating where none is needed, accepted as meant (#788), as a
 * planner would: store rooms, the outside rooms, and the demo house's laundry
 * and landing. Every other room has heating, which the plan check sees to.
 */
function unheatedAsMeant(house: House): House {
  const meant = new Set(
    house.apartment.rooms
      .filter(
        (r) =>
          r.use === "storage" ||
          UNHEATED_IN_DEMO.has(r.id) ||
          COOL.test(`${localize(r.name, "de")} ${localize(r.name, "en")}`),
      )
      .map((r) => r.id),
  );
  return planChecks(house)
    .filter((c) => c.code === "room-unheated" && meant.has(c.ids[0] ?? ""))
    .reduce((next, check) => acceptFinding(next, check, "2026-01-01"), house);
}
