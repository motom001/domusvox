/**
 * What goes dark when a breaker is off: the switch-off simulation on the
 * floor plan (Home, layer Electrical). Only a game in the browser; nothing is
 * switched for real.
 *
 * It follows the "fed by" chain of the fuse box: a part is without power when
 * the module in front of it is off, or anything upstream of that module (its
 * RCD, the board's feed). A main switch also feeds every part of its board
 * that names no other feed, as it does in the box. A point in the plan is
 * without power when every breaker that feeds it is without power; points
 * without a known breaker are never counted.
 */
import { breakersFor, electricalOf, type BoardModule } from "./electrical.ts";
import type { House } from "./model.ts";

/** The module in front of another, by the "fed by" chain or the board's main switch. */
function feedOf(house: House, module: BoardModule): string | undefined {
  if (module.fedBy) return module.fedBy;
  const e = electricalOf(house);
  if (module.kind !== "main_switch") {
    const main = e.modules.find((m) => m.boardId === module.boardId && m.kind === "main_switch");
    if (main) return main.id;
  }
  return e.boards.find((b) => b.id === module.boardId)?.fedBy;
}

/**
 * The modules without power when `off` are switched off: those and every
 * module behind them, in this and in sub-boards.
 */
export function deadModules(house: House, off: ReadonlySet<string>): Set<string> {
  const dead = new Set<string>();
  if (off.size === 0) return dead;
  for (const module of electricalOf(house).modules) {
    const seen = new Set<string>();
    let current: BoardModule | undefined = module;
    while (current && !seen.has(current.id)) {
      if (off.has(current.id)) {
        dead.add(module.id);
        break;
      }
      seen.add(current.id);
      const up = feedOf(house, current);
      current = up === undefined ? undefined : electricalOf(house).modules.find((m) => m.id === up);
    }
  }
  return dead;
}

/** Whether a part (room, socket, light, device) is without power; undefined when no breaker is known. */
export function isDead(
  house: House,
  partId: string,
  dead: ReadonlySet<string>,
): boolean | undefined {
  const breakers = breakersFor(house, partId);
  if (breakers.length === 0) return undefined;
  return breakers.every((b) => dead.has(b.id));
}

/**
 * A tap on a point in the simulation: switches off the breakers that feed it,
 * or, if they are all off already, switches them on again.
 */
export function togglePart(
  house: House,
  partId: string,
  off: ReadonlySet<string>,
): ReadonlySet<string> {
  const ids = breakersFor(house, partId).map((b) => b.id);
  if (ids.length === 0) return off;
  const next = new Set(off);
  if (ids.every((id) => off.has(id))) for (const id of ids) next.delete(id);
  else for (const id of ids) next.add(id);
  return next;
}

/** Switches one module of the box off or on again. */
export function toggleModule(off: ReadonlySet<string>, moduleId: string): ReadonlySet<string> {
  const next = new Set(off);
  if (!next.delete(moduleId)) next.add(moduleId);
  return next;
}
