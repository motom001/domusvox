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
  // Lighting with a 3D model in openPlan3D
  ceiling_light: "basis:ceiling_lamp",
  recessed_light: "electrical:recessed_spot",
  pendant_light: "electrical:pendant_light",
  chandelier: "electrical:chandelier",
  wall_sconce: "electrical:wall_light",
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
