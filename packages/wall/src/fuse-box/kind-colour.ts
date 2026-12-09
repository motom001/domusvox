import type { ModuleKind } from "@domusvox/core";

/** The family of a part, for its colour in the box and the diagram (--fuse-kind-…). */
export type KindGroup =
  | "main"
  | "rcd"
  | "rcbo"
  | "breaker"
  | "afdd"
  | "surge"
  | "meter"
  | "control"
  | "terminals"
  | "other";

const GROUPS: Readonly<Record<ModuleKind, KindGroup>> = {
  main_switch: "main",
  rcd: "rcd",
  rcbo: "rcbo",
  mcb: "breaker",
  fuse: "breaker",
  afdd: "afdd",
  surge: "surge",
  meter: "meter",
  impulse_relay: "control",
  staircase_timer: "control",
  contactor: "control",
  actuator: "control",
  transformer: "control",
  terminals: "terminals",
  busbar: "terminals",
  other: "other",
  blank: "other",
};

export function kindGroup(kind: ModuleKind): KindGroup {
  return GROUPS[kind];
}
