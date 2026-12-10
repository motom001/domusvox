/**
 * What openPlan3D's embed mode, version 1, asks of a host (laanlabs/openPlan3D docs/embedding-v1.md,
 * motom001/openPlan3D#311): the pictures inside a plan travel inside it. A tracing image
 * (`floors[].backgroundImage.dataUrl`) and a custom symbol (`customEntourage[].dataUrl`) must be
 * `data:image/…` addresses; anything else, such as the aerial photo's web address, makes the editor
 * refuse the whole plan.
 */
const embedded = (value: unknown): boolean =>
  typeof value === "string" && /^data:image\//i.test(value);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The project with every picture that is not inside it left out: a floor keeps its
 * other fields and loses only its background picture, a symbol given by address is dropped.
 * The same object when nothing had to go.
 */
export function onlyEmbeddedPictures(project: unknown): unknown {
  if (!isRecord(project)) return project;
  const outside = (floor: unknown): floor is Record<string, unknown> =>
    isRecord(floor) && isRecord(floor.backgroundImage) && !embedded(floor.backgroundImage.dataUrl);
  const dropped = (symbol: unknown) => isRecord(symbol) && !embedded(symbol.dataUrl);
  const floors = Array.isArray(project.floors) ? (project.floors as unknown[]) : [];
  const symbols = Array.isArray(project.customEntourage)
    ? (project.customEntourage as unknown[])
    : [];
  if (!floors.some(outside) && !symbols.some(dropped)) return project;
  return {
    ...project,
    ...(Array.isArray(project.floors)
      ? {
          floors: floors.map((floor) =>
            outside(floor)
              ? Object.fromEntries(
                  Object.entries(floor).filter(([key]) => key !== "backgroundImage"),
                )
              : floor,
          ),
        }
      : {}),
    ...(Array.isArray(project.customEntourage)
      ? { customEntourage: symbols.filter((symbol) => !dropped(symbol)) }
      : {}),
  };
}

/**
 * A message as plain JSON data: embed v1 refuses a `load` in which one object is used twice
 * (the house shares, say, one measurement confidence between walls), as JSON cannot carry that.
 * Sending a copy through JSON gives each place its own object; nothing else changes.
 */
export function asJson<T>(message: T): T {
  return JSON.parse(JSON.stringify(message)) as T;
}
