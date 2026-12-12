/**
 * The example homes are the acceptance test of DomusVox's checks: a complete,
 * plausible house must pass every one of them without a finding. A new check
 * that finds something here either found a real flaw in an example, which is
 * fixed in the example, or is wrong.
 */
import {
  checkResult,
  drainChecks,
  electricalChecks,
  escapeRoutes,
  heatingBalance,
  heatingHints,
  heatingOf,
  loopPressureLoss,
  networkHints,
  networkOf,
  parseHouse,
  pipesOf,
  planChecks,
  unguardedLegs,
  type House,
} from "@domusvox/core";
import { describe, expect, it } from "vitest";
import { exampleHomes } from "./examples.ts";

/** Every finding of every check, as short lines, so a failure says what was found. */
function findings(house: House): string[] {
  const out: string[] = [];
  // What the example accepts as meant (a light well in front of a basement window) is no finding.
  for (const c of checkResult(house).open) out.push(`plan ${c.level} ${c.code} ${c.ids.join(",")}`);
  for (const f of electricalChecks(house).findings)
    out.push(`electrical ${f.severity} ${f.rule} ${f.circuitId ?? f.moduleId ?? ""}`);
  for (const h of networkHints(house)) out.push(`network ${JSON.stringify(h)}`);
  for (const h of heatingHints(house)) out.push(`heating ${h.kind} ${h.id}`);
  for (const d of drainChecks(house)) out.push(`drain ${d.code} ${d.fixtureId}`);
  for (const r of escapeRoutes(house))
    for (const leg of unguardedLegs(house, r)) out.push(`escape unguarded ${r.id} ${leg.roomId}`);
  const balance = heatingBalance(house);
  for (const r of balance.rooms) if (r.short > 0) out.push(`heating short ${r.roomId}`);
  for (const s of balance.sources) if (s.tooSmall) out.push(`heating too small ${s.id}`);
  for (const m of loopPressureLoss(house, balance)) {
    if (m.tooHigh) out.push(`loop pressure ${m.id}`);
    for (const l of m.loops) if (l.tooLong) out.push(`loop too long ${m.id} ${String(l.outlet)}`);
  }
  return out;
}

describe.each(exampleHomes().map((h) => ({ key: h.key, house: h.house })))(
  "example home $key",
  ({ house }) => {
    it("is a valid house", () => {
      expect(() => parseHouse(JSON.parse(JSON.stringify(house)))).not.toThrow();
    });

    it("passes every check without a finding", () => {
      expect(findings(house)).toEqual([]);
    });

    it("has every trade: power, network, water, waste water and heating", () => {
      expect(house.electrical?.circuits.length).toBeGreaterThan(0);
      expect(networkOf(house).devices.length).toBeGreaterThan(0);
      expect(pipesOf(house, "water").pipes.length).toBeGreaterThan(0);
      expect(heatingOf(house).heatSources.length).toBeGreaterThan(0);
      expect(house.risers?.some((r) => r.medium === "waste")).toBe(true);
    });

    it("leads outside from every floor, and keeps no window below ground without a light well (#788)", () => {
      const codes = planChecks(house).map((c) => c.code);
      expect(codes).not.toContain("floor-no-way-out");
      const below = checkResult(house).open.filter((c) => c.code === "window-below-ground");
      expect(below).toEqual([]);
    });

    it("leads every bedroom out, over stairs where it is upstairs", () => {
      const routes = escapeRoutes(house);
      const sleeping = house.apartment.rooms.filter(
        (r) => r.use === "bedroom" || r.use === "children",
      );
      for (const room of sleeping) expect(routes.some((r) => r.roomId === room.id)).toBe(true);
    });
  },
);

it("the family house has gas to its boiler, the flat district heating", () => {
  const byKey = new Map(exampleHomes().map((h) => [h.key, h.house]));
  const house = byKey.get("family-house");
  const flat = byKey.get("two-room-flat");
  if (!house || !flat) throw new Error("an example is missing");
  expect(pipesOf(house, "gas").pipes.length).toBeGreaterThan(0);
  expect(heatingOf(flat).heatSources[0]?.kind).toBe("district_heating");
});
