import {
  connectionsOf,
  PIPE_TRADES,
  pipesOf,
  type LocalizedName,
  electricalOf,
  localize,
  moduleLabel,
  networkOf,
  type Connection,
  type House,
  type Trade,
} from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";
import { partText } from "../fuse-box/CircuitsPanel.tsx";
import { feedParts } from "../fuse-box/parts.ts";

/** What the editor gets: a connection a drawn line can carry (openPlan3D #236). */
export interface EditorConnection {
  readonly id: string;
  readonly label: string;
  /** The service line kind: the same words as the trades. */
  readonly kind: Trade;
}

/**
 * The connections of the house a drawn service line can carry (#464, step 3),
 * with words people know: "F7 Lights ground floor → Light 1 · Hallway",
 * "Switch 1 · Hallway → Light 1 · Hallway". Links inside the fuse box (RCD →
 * breaker) run on the rail, not through the house, so they are left out.
 * Network links (#468) keep their own ids and name the devices.
 */
export function editorConnections(
  house: House,
  language: Language,
  t: Translate,
): EditorConnection[] {
  const e = electricalOf(house);
  const parts = new Map(feedParts(house, language).map((p) => [p.id, partText(p, t)]));
  const modules = new Map(e.modules.map((m) => [m.id, m]));
  const circuits = new Map(e.circuits.map((c) => [c.id, c]));
  const boards = new Map(e.boards.map((b) => [b.id, b]));
  const devices = new Map<string, { readonly name: LocalizedName }>([
    ...networkOf(house).devices.map((d) => [d.id, d] as const),
    // Water and gas fittings (#557): meter, valves, water heater.
    ...PIPE_TRADES.flatMap((trade) =>
      pipesOf(house, trade).fittings.map((f) => [f.id, f] as const),
    ),
  ]);
  const moduleText = (id: string) => {
    const m = modules.get(id);
    if (!m) return undefined;
    const name = m.name ? localize(m.name, language) : "";
    return [moduleLabel(house, m), name].filter(Boolean).join(" ") || undefined;
  };
  const name = (id: string): string => {
    const board = boards.get(id);
    const circuit = circuits.get(id);
    const device = devices.get(id);
    return (
      parts.get(id) ??
      (board && localize(board.name, language)) ??
      moduleText(id) ??
      (circuit && localize(circuit.name, language)) ??
      (device && localize(device.name, language)) ??
      id
    );
  };
  const start = (c: Connection): string => {
    const circuit = circuits.get(c.source.id);
    if (!circuit) return name(c.from.id);
    const breaker = circuit.protectedBy && modules.get(circuit.protectedBy);
    const label = breaker ? moduleLabel(house, breaker) : "";
    return [label, localize(circuit.name, language)].filter(Boolean).join(" ");
  };
  return connectionsOf(house)
    .filter((c) => !(modules.has(c.to.id) && modules.has(c.from.id)))
    .map((c) => ({ id: c.id, label: `${start(c)} → ${name(c.to.id)}`, kind: c.trade }));
}
