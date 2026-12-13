/**
 * openPlan3D's own catalogue entries that stand for an element of our
 * packages. A plan coming back from openPlan3D keeps which element a piece
 * is; and when DomusVox offers its package elements inside openPlan3D, it
 * leaves out these, because openPlan3D draws them already (no doubles).
 */
export const OPENPLAN3D_ELEMENTS: Readonly<Record<string, string>> = {
  // Electrical: openPlan3D's plan symbols
  sym_outlet: "electrical:socket",
  sym_switch: "electrical:light_switch",
  sym_ceiling_light: "basis:ceiling_lamp",
  sym_recessed_light: "electrical:recessed_spot",
  sym_pendant: "electrical:pendant_light",
  sym_smoke: "electrical:smoke_alarm",
  sym_ceiling_fan: "electrical:ceiling_fan",
  sym_junction: "electrical:junction_box",
  sym_panel: "building_services:fuse_box",
  // Plumbing: openPlan3D's plan symbols
  sym_water_supply: "building_services:water_valve",
  sym_drain: "building_services:floor_drain",
  sym_water_heater: "building_services:hot_water_tank",
  sym_washer_hookup: "building_services:washer_tap",
  sym_gas_line: "building_services:gas_valve",
  // Heating: openPlan3D's models on the wall (Heating topic: radiators become heat targets)
  radiator: "building_services:panel_radiator",
  towel_radiator: "building_services:towel_radiator",
  infrared_panel: "building_services:infrared_panel",
  underfloor_manifold: "building_services:underfloor_manifold",
  gas_boiler: "building_services:gas_boiler",
  floor_boiler: "building_services:floor_boiler",
  heat_pump_outdoor: "building_services:heat_pump_outdoor",
  // Ventilation: fans and units
  wall_fan: "building_services:wall_fan",
  ventilation_unit: "building_services:ventilation_unit",
  air_valve: "building_services:air_valve",
  outside_air_grille: "building_services:outside_air_grille",
  // Network: sockets and devices (Network topic: they become network devices, #609)
  network_socket: "electrical:network_socket",
  phone_socket: "electrical:phone_socket",
  wifi_access_point: "building_services:wifi_access_point",
  router: "building_services:router",
  network_switch: "building_services:network_switch",
  nas: "building_services:nas",
  // Lighting with a 3D model in openPlan3D
  ceiling_light: "basis:ceiling_lamp",
  recessed_light: "electrical:recessed_spot",
  pendant_light: "electrical:pendant_light",
  chandelier: "electrical:chandelier",
  wall_sconce: "electrical:wall_light",
  // Solar: a module on its stand, which openPlan3D builds for the tilt (#584)
  solar_module: "solar:solar_module",
  // Furniture where openPlan3D's piece is the same thing
  stove: "basis:stove",
  oven: "basis:oven",
  fridge: "basis:refrigerator",
  dishwasher: "basis:dishwasher",
  toilet: "basis:toilet",
  bathtub: "basis:bathtub",
  washer_dryer: "basis:washer_dryer",
  television: "basis:television",
  fireplace: "basis:fireplace",
  // openPlan3D brings these models; our packages have only the general element
  corner_sofa: "basis:sofa",
  bar_stool: "basis:chair",
  office_chair: "basis:chair",
  desk: "basis:table",
};

/** Package elements openPlan3D brings itself, so DomusVox does not offer them there. */
export const ELEMENTS_IN_OPENPLAN3D: ReadonlySet<string> = new Set(
  Object.values(OPENPLAN3D_ELEMENTS),
);

/** The element a piece from openPlan3D stands for, as "package:key", or undefined. */
export const elementForCatalogId = (id: string): string | undefined =>
  Object.hasOwn(OPENPLAN3D_ELEMENTS, id) ? OPENPLAN3D_ELEMENTS[id] : undefined;

/**
 * The catalogue id openPlan3D shows a placed element of our building services and electrics
 * with, so a radiator handed over as a plan comes back as a radiator, not an unknown piece.
 * Its 3D model wins over its 2D symbol; general furniture (basis) keeps its own category, lights aside.
 */
/** Lights of the basis package: a ceiling lamp hangs at the ceiling in openPlan3D, not on the floor (#796). */
const LIT: ReadonlySet<string> = new Set(["basis:ceiling_lamp"]);

const CATALOG_FOR_ELEMENT: ReadonlyMap<string, string> = new Map(
  Object.entries(OPENPLAN3D_ELEMENTS)
    .filter(([, element]) => /^(building_services|electrical):/.test(element) || LIT.has(element))
    .sort(([a], [b]) => Number(!a.startsWith("sym_")) - Number(!b.startsWith("sym_")))
    .map(([id, element]) => [element, id]),
);

/** openPlan3D's catalogue id for one of our elements ("building_services:panel_radiator"), or undefined. */
export const catalogIdForElement = (element: string | undefined): string | undefined =>
  element === undefined ? undefined : CATALOG_FOR_ELEMENT.get(element);

/** A package element as openPlan3D's embedded editor names it (#200): "package:key" or "package:key:variant". */
const HOST_PART = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/**
 * The id DomusVox gives one of its package elements in the objects it offers inside
 * openPlan3D (#200): "package:key", or "package:key:variant" for a version with its own model.
 */
export const hostIdForElement = (element: string, variant?: string): string =>
  variant ? `${element}:${variant}` : element;

/** The element and variant a piece placed from DomusVox's objects in openPlan3D is, or undefined. */
export function elementForHostId(
  id: unknown,
): { readonly element: string; readonly variant?: string } | undefined {
  if (typeof id !== "string" || id.length > 120) return undefined;
  const parts = id.split(":");
  if (parts.length < 2 || parts.length > 3 || !parts.every((p) => HOST_PART.test(p)))
    return undefined;
  const [pkg, key, variant] = parts as [string, string, string | undefined];
  return { element: `${pkg}:${key}`, ...(variant ? { variant } : {}) };
}

/**
 * Package elements that are one of RoomPlan's kinds under another name: a wall-hung toilet is a
 * toilet to water, drain and the checks; its element tells it apart.
 */
const ELEMENT_KINDS: Readonly<Record<string, string>> = {
  "building_services:wall_hung_toilet": "toilet",
};

/** Our furniture category for a package element: its key in lower camel case ("washer_dryer" → "washerDryer"). */
export const categoryForElement = (element: string): string => {
  const kind = ELEMENT_KINDS[element];
  if (kind) return kind;
  const category = (element.split(":")[1] ?? "").replace(/[_-]([a-z0-9])/g, (_, c: string) =>
    c.toUpperCase(),
  );
  return /^[a-z][A-Za-z0-9]*$/.test(category) ? category : "storage";
};
