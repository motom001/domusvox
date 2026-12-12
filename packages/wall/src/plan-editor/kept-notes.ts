import { reverseTurn, turnPoints, type PlanTurn } from "@domusvox/openplan3d";

/**
 * What a person drew into openPlan3D that the house does not keep: measurements, dimension
 * lines and text notes. When the house changes outside the editor (a check's fix, another
 * device), the editor starts from the plan again; these come along, on the floor of the
 * same level, so they are not lost.
 */
export interface KeptNotes {
  readonly level: number;
  readonly measurements: readonly Record<string, unknown>[];
  readonly annotations: readonly Record<string, unknown>[];
  readonly textAnnotations: readonly Record<string, unknown>[];
}

const LISTS = ["measurements", "annotations", "textAnnotations"] as const;

type Floor = { level?: unknown } & Partial<Record<(typeof LISTS)[number], unknown>>;

const objects = (list: unknown): Record<string, unknown>[] =>
  Array.isArray(list)
    ? list.filter(
        (n): n is Record<string, unknown> =>
          n !== null &&
          typeof n === "object" &&
          typeof (n as { id?: unknown }).id === "string" &&
          // The parcel lines an earlier visit drew are marks now (see withoutOldOutlines).
          !(n as { id: string }).id.startsWith("outline-"),
      )
    : [];

/** The notes of each floor of a kept project, by level; floors without any are left out. */
export function keptNotes(project: unknown): KeptNotes[] {
  const floors = (project as { floors?: unknown } | null)?.floors;
  if (!Array.isArray(floors)) return [];
  return (floors as unknown[]).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const f = item as Floor;
    if (typeof f.level !== "number") return [];
    const notes = {
      level: f.level,
      measurements: objects(f.measurements),
      annotations: objects(f.annotations),
      textAnnotations: objects(f.textAnnotations),
    };
    return LISTS.some((k) => notes[k].length > 0) ? [notes] : [];
  });
}

const same = (a: PlanTurn | undefined, b: PlanTurn | undefined) =>
  (a?.angle ?? 0) === (b?.angle ?? 0) &&
  (a === undefined || b === undefined || (a.pivot.x === b.pivot.x && a.pivot.y === b.pivot.y));

/**
 * The notes moved from the frame the kept project was laid straight in to the new one: the
 * project counts centimetres along the straightened plan, the turn works in metres.
 */
export function movedNotes(
  notes: readonly KeptNotes[],
  from: PlanTurn | undefined,
  to: PlanTurn | undefined,
): KeptNotes[] {
  if (same(from, to)) return [...notes];
  const move = (x: unknown, y: unknown): [number, number] | undefined => {
    if (typeof x !== "number" || typeof y !== "number") return undefined;
    const back = turnPoints([[x / 100, y / 100]], from && reverseTurn(from));
    const [p] = turnPoints(back, to);
    return p ? [Math.round(p[0] * 1000) / 10, Math.round(p[1] * 1000) / 10] : undefined;
  };
  const line = (n: Record<string, unknown>) => {
    const a = move(n.x1, n.y1);
    const b = move(n.x2, n.y2);
    return a && b ? { ...n, x1: a[0], y1: a[1], x2: b[0], y2: b[1] } : n;
  };
  const point = (n: Record<string, unknown>) => {
    const a = move(n.x, n.y);
    return a ? { ...n, x: a[0], y: a[1] } : n;
  };
  return notes.map((f) => ({
    level: f.level,
    measurements: f.measurements.map(line),
    annotations: f.annotations.map(line),
    textAnnotations: f.textAnnotations.map(point),
  }));
}

/** The project with the notes put back on the floors of their level, each once. */
export function withNotes(project: unknown, notes: readonly KeptNotes[]): unknown {
  if (notes.length === 0 || !project || typeof project !== "object") return project;
  const p = project as { floors?: unknown };
  if (!Array.isArray(p.floors)) return project;
  return {
    ...p,
    floors: (p.floors as unknown[]).map((item) => {
      if (!item || typeof item !== "object") return item;
      const f = item as Floor;
      const kept = notes.find((n) => n.level === f.level);
      if (!kept) return f;
      const merged: Record<string, unknown> = { ...f };
      for (const key of LISTS) {
        const now = objects(f[key]);
        const ids = new Set(now.map((n) => n.id));
        merged[key] = [
          ...(Array.isArray(f[key]) ? (f[key] as unknown[]) : []),
          ...kept[key].filter((n) => !ids.has(n.id)),
        ];
      }
      return merged;
    }),
  };
}
