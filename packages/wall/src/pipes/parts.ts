import { localize, pipesOf, type FittingRole, type House, type PipeTrade } from "@domusvox/core";
import type { Translate } from "../i18n/index.ts";

/** Pieces of the plan that water reaches: sinks, WCs, baths, showers, machines, tanks. */
const WATER =
  /sink|basin|toilet|wc|bidet|urinal|bath|shower|tap|faucet|washer|washing|dishwasher|water|boiler|heater|kitchen_unit|sprinkler|garden_tap/iu;
/** Pieces of the plan that gas reaches: cookers, hobs, boilers, heaters, fireplaces. */
const GAS = /stove|cooker|hob|cooktop|oven|boiler|heater|fireplace|gas|dryer|water_tank/iu;

/** One end a pipe can have: a fitting of the trade, or a piece of the plan. */
export interface PipeEnd {
  readonly id: string;
  readonly label: string;
  /** Fittings first, then pieces of the plan room by room. */
  readonly group: "fitting" | "piece";
}

/** The words for a fitting's role, e.g. "Shut-off valve". */
export const roleText = (role: FittingRole, trade: PipeTrade, t: Translate): string =>
  role === "shutoff" && trade === "gas" ? t("pipes.role.gasCock") : t(`pipes.role.${role}`);

/** Words for the pieces water and gas reach, first match wins. */
const PIECE_WORDS: readonly (readonly [RegExp, PieceWord])[] = [
  [/dishwasher/iu, "dishwasher"],
  [/washer|washing/iu, "washer"],
  [/dryer/iu, "dryer"],
  [/toilet|wc/iu, "toilet"],
  [/bidet|urinal/iu, "toilet"],
  [/bath/iu, "bathtub"],
  [/shower/iu, "shower"],
  [/sink|basin/iu, "sink"],
  [/tap|faucet/iu, "tap"],
  [/boiler|water_?tank|heater/iu, "waterHeater"],
  [/stove|cooker|hob|cooktop/iu, "cooker"],
  [/oven/iu, "oven"],
  [/fireplace/iu, "fireplace"],
];
type PieceWord =
  | "dishwasher"
  | "washer"
  | "dryer"
  | "toilet"
  | "bathtub"
  | "shower"
  | "sink"
  | "tap"
  | "waterHeater"
  | "cooker"
  | "oven"
  | "fireplace";

/** What a piece of furniture is, readable: its own name, else a word for its kind (also for drain findings, #753). */
export function pieceWhat(f: { name?: string; element?: string; category: string }, t: Translate) {
  if (f.name) return f.name;
  const what = `${f.element ?? ""} ${f.category}`;
  const word = PIECE_WORDS.find(([pattern]) => pattern.test(what))?.[1];
  if (word) return t(`pipes.piece.${word}`);
  return (f.element?.split(":").pop() ?? f.category)
    .replace(/_/gu, " ")
    .replace(/([a-z])([A-Z])/gu, "$1 $2")
    .toLowerCase();
}

/**
 * Every end a pipe of this trade can have, with a label in the person's
 * language: the trade's fittings, then the pieces of the plan that water or
 * gas reaches, each with its room. Ends already used stay, whatever they are.
 */
export function pipeEnds(
  house: House,
  trade: PipeTrade,
  language: string,
  t: Translate,
): PipeEnd[] {
  const system = pipesOf(house, trade);
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, localize(r.name, language)]));
  const used = new Set(system.pipes.flatMap((p) => [p.from, p.to]));
  const pattern = trade === "gas" ? GAS : WATER;
  const ends: PipeEnd[] = system.fittings.map((f) => ({
    id: f.id,
    label: localize(f.name, language),
    group: "fitting",
  }));
  for (const f of house.apartment.furniture ?? []) {
    if (!used.has(f.id) && !pattern.test(`${f.element ?? ""} ${f.category}`)) continue;
    const room = rooms.get(f.roomId);
    ends.push({
      id: f.id,
      label: room ? `${pieceWhat(f, t)} · ${room}` : pieceWhat(f, t),
      group: "piece",
    });
  }
  for (const d of house.household.devices) {
    if (!used.has(d.id)) continue;
    const room = rooms.get(d.roomId);
    const name = localize(d.name, language);
    ends.push({ id: d.id, label: room ? `${name} · ${room}` : name, group: "piece" });
  }
  return ends;
}

/** A label for any end, also one that is gone (then its id, plainly). */
export function endLabel(ends: readonly PipeEnd[], id: string, t: Translate): string {
  return ends.find((e) => e.id === id)?.label ?? t("pipes.gone", { id });
}
