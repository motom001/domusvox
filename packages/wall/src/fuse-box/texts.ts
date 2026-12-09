import {
  CURVE_KINDS,
  RESIDUAL_KINDS,
  localize,
  moduleLabel,
  type BoardModule,
  type House,
  type ModuleKind,
} from "@domusvox/core";
import type { MessageKey, Translate } from "../i18n/index.ts";

/** The modules offered for dragging in, most common first. */
export const PALETTE: readonly ModuleKind[] = [
  "rcd",
  "mcb",
  "rcbo",
  "main_switch",
  "distribution_block",
  "afdd",
  "surge",
  "fuse",
  "impulse_relay",
  "staircase_timer",
  "contactor",
  "transformer",
  "meter",
  "actuator",
  "voltage_monitor",
  "time_switch",
  "dimmer",
  "din_socket",
  "power_supply",
  "transfer_switch",
  "ups",
  "bus_power_supply",
  "bus_gateway",
  "input_module",
  "terminals",
  "busbar",
  "other",
  "blank",
];

export function kindName(kind: ModuleKind, t: Translate): string {
  return t(`fuse.kind.${kind}` as MessageKey);
}

/** "B16", "40 A · 30 mA", "16 A"; empty when nothing is known. */
export function ratingText(module: BoardModule): string {
  const parts: string[] = [];
  if (module.ratedCurrent !== undefined) {
    parts.push(
      CURVE_KINDS.has(module.kind) && module.characteristic
        ? `${module.characteristic}${String(module.ratedCurrent)}`
        : `${String(module.ratedCurrent)} A`,
    );
  } else if (module.characteristic && CURVE_KINDS.has(module.kind)) {
    parts.push(module.characteristic);
  }
  if (RESIDUAL_KINDS.has(module.kind) && module.residualCurrent !== undefined) {
    parts.push(`${String(module.residualCurrent)} mA`);
  }
  if (module.kind === "distribution_block" && module.crossSection !== undefined) {
    parts.push(`${String(module.crossSection)} mm²`);
  }
  return parts.join(" · ");
}

/**
 * A module in words: "F4, circuit breaker B16, Kitchen sockets". With
 * `labelOnly` or `ratingOnly` just that part.
 */
export function moduleText(
  house: House,
  module: BoardModule,
  t: Translate,
  language: string,
  only: { readonly labelOnly?: boolean; readonly ratingOnly?: boolean } = {},
): string {
  const label = moduleLabel(house, module);
  if (only.labelOnly) return label;
  const rating = ratingText(module);
  if (only.ratingOnly) return rating;
  return [
    label,
    [kindName(module.kind, t), rating].filter(Boolean).join(" "),
    module.name ? localize(module.name, language) : "",
  ]
    .filter(Boolean)
    .join(", ");
}
