import {
  STILL_WATTS,
  measuredPower,
  solarPeak,
  sourcesOf,
  type DeviceStates,
  type House,
  type PowerFlow,
} from "@domusvox/core";
import type { FlowKey } from "./line-layout.ts";

/** Where the power in a line comes from, for its colour (#658). */
export type FlowColour = "grid" | "solar" | "battery" | "idle";

export interface WireFlow {
  /** Watts along the line's direction; negative flows the other way. */
  readonly watts: number;
  readonly colour: FlowColour;
  /** The line moves although no number is known for it (behind the busbar). */
  readonly unmeasured?: boolean;
}

/**
 * Each source's own share: measured where its device answers, else (in the
 * simulation) the kind's total split by size.
 */
export function sourceWatts(
  house: House,
  flow: PowerFlow,
  states: DeviceStates,
  simulated: boolean,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const kind of ["solar", "battery"] as const) {
    const of = sourcesOf(house, kind);
    const size = (s: (typeof of)[number]) =>
      kind === "solar" ? (solarPeak(house, s) ?? 8000) : (s.capacity ?? 10_000);
    const sizes = of.reduce((sum, s) => sum + size(s), 0) || 1;
    for (const s of of) {
      const measured = simulated ? undefined : measuredPower(s, states);
      if (measured !== undefined) out.set(s.id, measured);
      // Unmeasured beside measured ones: no number to show.
      else if (simulated || of.length === 1)
        out.set(s.id, Math.round(((flow[kind] ?? 0) * size(s)) / sizes));
    }
  }
  return out;
}

/** What mostly feeds the house right now: the sun, the battery or the grid. */
export function homeColour(flow: PowerFlow): FlowColour {
  const solar = Math.max(0, flow.solar ?? 0);
  const battery = Math.max(0, flow.battery ?? 0);
  const grid = Math.max(0, flow.grid ?? 0);
  const home = flow.home ?? solar + battery + grid;
  if (home < STILL_WATTS) return "idle";
  const fromSolar = Math.min(solar, home);
  if (fromSolar >= battery && fromSolar >= grid) return "solar";
  return battery >= grid ? "battery" : "grid";
}

export function wireFlow(
  key: FlowKey,
  flow: PowerFlow,
  perSource: ReadonlyMap<string, number>,
  house: House,
): WireFlow {
  if (key === "static") return { watts: 0, colour: "idle" };
  if (key === "grid") {
    const watts = flow.grid ?? 0;
    return { watts, colour: watts < 0 ? "solar" : "grid" };
  }
  if (key === "home") {
    const watts = flow.home ?? 0;
    return { watts, colour: homeColour(flow), unmeasured: true };
  }
  const id = key.slice("source:".length);
  const source = sourcesOf(house).find((s) => s.id === id);
  const watts = perSource.get(id) ?? 0;
  if (source?.kind === "battery") {
    // Charging takes the sun's surplus, or the grid's when there is no sun.
    const charges = (flow.solar ?? 0) > STILL_WATTS ? "solar" : "grid";
    return { watts, colour: watts >= 0 ? "battery" : charges };
  }
  return { watts, colour: "solar" };
}

/** Line width in px: thicker with more power, within reason. */
export function strokeOf(watts: number): number {
  const kw = Math.abs(watts) / 1000;
  return Math.round((2.5 + Math.min(5, kw * 0.9)) * 10) / 10;
}

/** Seconds for one dash to run its length: faster with more power. */
export function durationOf(watts: number): number {
  const kw = Math.abs(watts) / 1000;
  return Math.round(Math.max(0.35, 1.8 - Math.log10(1 + kw) * 1.4) * 100) / 100;
}

export const isStill = (watts: number) => Math.abs(watts) < STILL_WATTS;
