/**
 * Water and gas: what is connected to what (#557), the connection stage of
 * #464 for the two piped supplies. Heating keeps its own model (#477).
 *
 * A pipe system has fittings (house entry, meter, shut-off valves, filter,
 * pressure reducer, check valve, water heater, outlets) and pipes from one
 * end to the other. An end may also be a part of the plan or the smart home:
 * the sink, the WC, the washing machine, the boiler. Where a pipe runs is the
 * route stage, a service line of kind water or gas drawn in the plan.
 *
 * Words follow IFC 4.3 (IfcPipeFitting ENTRY, IfcFlowMeter, IfcValve,
 * IfcFilter, IfcTank, IfcPipeSegment); a pipe "feeds" its far end, as in
 * Brick. Work on gas and drinking water is for qualified people only; the
 * views say so.
 */
import type { House, LocalizedName, Point } from "./model.ts";

/** The two piped supplies kept here. */
export const PIPE_TRADES = ["water", "gas"] as const;
export type PipeTrade = (typeof PIPE_TRADES)[number];

/** What a fitting does. */
export const FITTING_ROLES = [
  "entry",
  "meter",
  "shutoff",
  "filter",
  "pressure_reducer",
  "check_valve",
  "water_heater",
  "outlet",
  "other",
] as const;
export type FittingRole = (typeof FITTING_ROLES)[number];

/** What a water pipe carries; gas pipes leave it out. */
export const WATER_MEDIA = ["cold", "hot", "circulation"] as const;
export type WaterMedium = (typeof WATER_MEDIA)[number];

/** IFC 4.3 class and predefined type per role and trade. */
export function fittingIfc(
  role: FittingRole,
  trade: PipeTrade,
): { readonly code: string; readonly type: string } {
  switch (role) {
    case "entry":
      return { code: "IfcPipeFitting", type: "ENTRY" };
    case "meter":
      return { code: "IfcFlowMeter", type: trade === "gas" ? "GASMETER" : "WATERMETER" };
    case "shutoff":
      return { code: "IfcValve", type: trade === "gas" ? "GASCOCK" : "ISOLATING" };
    case "filter":
      return { code: "IfcFilter", type: trade === "gas" ? "NOTDEFINED" : "WATERFILTER" };
    case "pressure_reducer":
      return { code: "IfcValve", type: "PRESSUREREDUCING" };
    case "check_valve":
      return { code: "IfcValve", type: "CHECK" };
    case "water_heater":
      return { code: "IfcTank", type: "STORAGE" };
    case "outlet":
      return { code: "IfcValve", type: trade === "gas" ? "GASTAP" : "FAUCET" };
    case "other":
      return { code: "IfcPipeFitting", type: "NOTDEFINED" };
  }
}

export interface Fitting {
  readonly id: string;
  readonly role: FittingRole;
  /** E.g. "Main stopcock", "Valve kitchen". */
  readonly name: LocalizedName;
  /** The room it is in, if known. */
  readonly roomId?: string;
  /** The piece placed in the plan it is, or sits on. */
  readonly attachedTo?: string;
  /** Position on the floor plan in metres. */
  readonly position?: Point;
  /** Height above the floor in metres. */
  readonly height?: number;
  readonly note?: string;
}

export interface Pipe {
  readonly id: string;
  /** Where it comes from: a fitting, or a part of the house. */
  readonly from: string;
  /** What it feeds: a fitting, or a part of the house (sink, WC, boiler …). */
  readonly to: string;
  /** Water only: cold, hot or circulation. */
  readonly medium?: WaterMedium;
  /** E.g. "copper", "PE-X", "multilayer", "steel". */
  readonly material?: string;
  /** Nominal size DN in mm, e.g. 20. */
  readonly dn?: number;
  readonly note?: string;
}

export interface PipeSystem {
  readonly fittings: readonly Fitting[];
  readonly pipes: readonly Pipe[];
}

const EMPTY: PipeSystem = { fittings: [], pipes: [] };

export function pipesOf(house: House, trade: PipeTrade): PipeSystem {
  return house[trade] ?? EMPTY;
}

const withSystem = (house: House, trade: PipeTrade, system: PipeSystem): House => ({
  ...house,
  [trade]: system,
});

const replace = <T extends { readonly id: string }>(items: readonly T[], item: T): T[] => {
  const at = items.findIndex((i) => i.id === item.id);
  return at < 0 ? [...items, item] : items.map((i, n) => (n === at ? item : i));
};

/** A new id with a prefix, unused anywhere in water and gas. */
export function newPipeId(
  house: House,
  prefix: "water" | "gas" | "pipe",
  random: () => number = Math.random,
): string {
  const used = new Set<string>(
    PIPE_TRADES.flatMap((t) => {
      const s = pipesOf(house, t);
      return [...s.fittings.map((f) => f.id), ...s.pipes.map((p) => p.id)];
    }),
  );
  for (;;) {
    const id = `${prefix}-${Math.floor(random() * 36 ** 6)
      .toString(36)
      .padStart(6, "0")}`;
    if (!used.has(id)) return id;
  }
}

export function putFitting(house: House, trade: PipeTrade, fitting: Fitting): House {
  const s = pipesOf(house, trade);
  return withSystem(house, trade, { ...s, fittings: replace(s.fittings, fitting) });
}

/** Removes a fitting and every pipe at it. */
export function removeFitting(house: House, trade: PipeTrade, fittingId: string): House {
  const s = pipesOf(house, trade);
  return withSystem(house, trade, {
    fittings: s.fittings.filter((f) => f.id !== fittingId),
    pipes: s.pipes.filter((p) => p.from !== fittingId && p.to !== fittingId),
  });
}

export function putPipe(house: House, trade: PipeTrade, pipe: Pipe): House {
  const s = pipesOf(house, trade);
  return withSystem(house, trade, { ...s, pipes: replace(s.pipes, pipe) });
}

export function removePipe(house: House, trade: PipeTrade, pipeId: string): House {
  const s = pipesOf(house, trade);
  return withSystem(house, trade, { ...s, pipes: s.pipes.filter((p) => p.id !== pipeId) });
}

/**
 * The shut-off valves to close so nothing comes out at `partId`, the nearest
 * first: every valve on the way back to the house entry. Several ways in
 * (a loop) give each valve once. Empty when nothing leads there or no valve
 * is known on the way.
 */
export function shutoffsFor(house: House, trade: PipeTrade, partId: string): Fitting[] {
  const s = pipesOf(house, trade);
  const byId = new Map(s.fittings.map((f) => [f.id, f]));
  const found: Fitting[] = [];
  const seen = new Set<string>([partId]);
  let layer = [partId];
  while (layer.length > 0) {
    const next: string[] = [];
    for (const id of layer) {
      for (const pipe of s.pipes) {
        if (pipe.to !== id || seen.has(pipe.from)) continue;
        seen.add(pipe.from);
        next.push(pipe.from);
        const fitting = byId.get(pipe.from);
        if (fitting?.role === "shutoff") found.push(fitting);
      }
    }
    layer = next;
  }
  return found;
}

/**
 * The main shut-off: the valve nearest to the house entry (or meter), that is
 * the one that closes everything. Undefined when none is known.
 */
export function mainShutoff(house: House, trade: PipeTrade): Fitting | undefined {
  const s = pipesOf(house, trade);
  const starts = s.fittings.filter((f) => f.role === "entry" || f.role === "meter");
  const fed = new Set(s.pipes.map((p) => p.to));
  const roots = starts.length > 0 ? starts : s.fittings.filter((f) => !fed.has(f.id));
  const byId = new Map(s.fittings.map((f) => [f.id, f]));
  const seen = new Set(roots.map((f) => f.id));
  let layer = roots.map((f) => f.id);
  const root = roots.find((f) => f.role === "shutoff");
  if (root) return root;
  while (layer.length > 0) {
    const next: string[] = [];
    for (const id of layer) {
      for (const pipe of s.pipes) {
        if (pipe.from !== id || seen.has(pipe.to)) continue;
        seen.add(pipe.to);
        const fitting = byId.get(pipe.to);
        if (fitting?.role === "shutoff") return fitting;
        next.push(pipe.to);
      }
    }
    layer = next;
  }
  return undefined;
}

const dropKey = <T extends object, K extends keyof T>(item: T, key: K): Omit<T, K> =>
  Object.fromEntries(Object.entries(item).filter(([k]) => k !== key)) as Omit<T, K>;

/** Drops room and plan links to parts that are gone; pipes to gone parts may dangle. */
export function prunePipes(house: House): House {
  const rooms = new Set(house.apartment.rooms.map((r) => r.id));
  const furniture = new Set((house.apartment.furniture ?? []).map((f) => f.id));
  let next = house;
  for (const trade of PIPE_TRADES) {
    const s = house[trade];
    if (!s) continue;
    const fittings = s.fittings.map((f) => {
      let out: Fitting = f;
      if (f.roomId && !rooms.has(f.roomId)) out = dropKey(out, "roomId");
      if (f.attachedTo && !furniture.has(f.attachedTo)) out = dropKey(out, "attachedTo");
      return out;
    });
    if (!fittings.every((f, i) => f === s.fittings[i]))
      next = withSystem(next, trade, { ...s, fittings });
  }
  return next;
}

/**
 * Problems in one pipe system, as short English sentences; empty when it is
 * fine. `parts` are ids used elsewhere in the house, which a fitting or pipe
 * must not reuse; `taken` collects ids across water and gas.
 */
export function pipeProblems(
  trade: PipeTrade,
  input: unknown,
  parts: ReadonlySet<unknown>,
  taken = new Set<unknown>(),
): string[] {
  const problems: string[] = [];
  const problem = (text: string) => problems.push(text);
  const isObj = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const isName = (v: unknown) =>
    (typeof v === "string" && v.trim() !== "") ||
    (isObj(v) &&
      Object.keys(v).length > 0 &&
      Object.values(v).every((x) => typeof x === "string" && x.trim() !== ""));
  const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const isText = (v: unknown) => typeof v === "string" && v !== "";
  if (!isObj(input)) return [`${trade} must be an object`];
  const list = (key: "fittings" | "pipes"): Record<string, unknown>[] => {
    const value = input[key];
    if (!Array.isArray(value)) {
      problem(`${trade}.${key} must be a list`);
      return [];
    }
    return value.map((v, i) => {
      if (!isObj(v)) problem(`${trade}.${key}[${String(i)}] must be an object`);
      return isObj(v) ? v : {};
    });
  };
  const fittings = list("fittings");
  const pipes = list("pipes");
  const checkId = (item: Record<string, unknown>, path: string) => {
    if (typeof item.id !== "string" || item.id === "") problem(`${path}.id is missing`);
    else if (taken.has(item.id) || parts.has(item.id))
      problem(`${path}.id "${item.id}" is used twice`);
    else taken.add(item.id);
  };
  fittings.forEach((f, i) => {
    const path = `${trade}.fittings[${String(i)}]`;
    checkId(f, path);
    if (!isName(f.name)) problem(`${path}.name is missing`);
    if (!(FITTING_ROLES as readonly unknown[]).includes(f.role))
      problem(`${path}.role must be one of ${FITTING_ROLES.join(", ")}`);
    for (const key of ["roomId", "attachedTo", "note"] as const) {
      if (f[key] !== undefined && typeof f[key] !== "string")
        problem(`${path}.${key} must be text`);
    }
    if (f.position !== undefined) {
      const p = f.position;
      if (!isObj(p) || !isNum(p.x) || !isNum(p.y)) problem(`${path}.position needs x and y`);
    }
    if (f.height !== undefined && !isNum(f.height)) problem(`${path}.height must be a number`);
  });
  pipes.forEach((p, i) => {
    const path = `${trade}.pipes[${String(i)}]`;
    checkId(p, path);
    if (!isText(p.from) || !isText(p.to)) problem(`${path} needs from and to`);
    else if (p.from === p.to) problem(`${path} must connect two different ends`);
    if (p.medium !== undefined) {
      if (trade === "gas") problem(`${path}.medium is for water only`);
      else if (!(WATER_MEDIA as readonly unknown[]).includes(p.medium))
        problem(`${path}.medium must be one of ${WATER_MEDIA.join(", ")}`);
    }
    if (p.dn !== undefined && !(isNum(p.dn) && p.dn > 0)) problem(`${path}.dn must be above zero`);
    for (const key of ["material", "note"] as const) {
      if (p[key] !== undefined && typeof p[key] !== "string")
        problem(`${path}.${key} must be text`);
    }
  });
  return problems;
}
