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
  // Lighting with a 3D model in openPlan3D
  ceiling_light: "basis:ceiling_lamp",
  recessed_light: "electrical:recessed_spot",
  pendant_light: "electrical:pendant_light",
  chandelier: "electrical:chandelier_5",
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
  office_chair: "furniture_home:office_chair",
  desk: "furniture_home:desk",
};

/** Package elements openPlan3D brings itself, so DomusVox does not offer them there. */
export const ELEMENTS_IN_OPENPLAN3D: ReadonlySet<string> = new Set(
  Object.values(OPENPLAN3D_ELEMENTS),
);

/** The element a piece from openPlan3D stands for, as "package:key", or undefined. */
export const elementForCatalogId = (id: string): string | undefined =>
  Object.hasOwn(OPENPLAN3D_ELEMENTS, id) ? OPENPLAN3D_ELEMENTS[id] : undefined;
