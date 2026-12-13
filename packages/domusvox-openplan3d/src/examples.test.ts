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
  floorElevation,
  heatingBalance,
  heatingHints,
  heatingOf,
  loopPressureLoss,
  networkHints,
  networkOf,
  parseHouse,
  plotChecks,
  routeChecks,
  pipesOf,
  stairLandingProblems,
  withoutPlot,
  planChecks,
  unguardedLegs,
  HOUSE_SCHEMA,
  type Furniture,
  type House,
} from "@domusvox/core";
import { describe, expect, it } from "vitest";
import {
  applyOpenPlan,
  catalogIdFor,
  editorRoof,
  houseToOpenPlan,
  inOpenPlanCatalog,
  kneeWallOf,
  withRoomWalls,
} from "./convert.ts";
import { elementForCatalogId } from "./elements.ts";
import { exampleHomes } from "./examples.ts";

/** What a piece is: its package element, else the one its openPlan3D piece stands for, else its category. */
const kindOf = (f: Furniture) => f.element ?? elementForCatalogId(catalogIdFor(f)) ?? f.category;

/** How often each kind of piece stands in the house. */
function kinds(house: House): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of house.apartment.furniture ?? []) out[kindOf(f)] = (out[kindOf(f)] ?? 0) + 1;
  return out;
}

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
  for (const r of routeChecks(house)) out.push(`line ${r.code} ${r.routeId} ${r.openingId ?? ""}`);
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

    it("leads outside from every floor, with heating where it is needed (#788)", () => {
      const codes = planChecks(house).map((c) => c.code);
      expect(codes).not.toContain("floor-no-way-out");
      expect(codes).not.toContain("window-below-ground");
    });

    it("shows where its cables and pipes run, with what each cable is", () => {
      const routes = house.routes ?? [];
      for (const kind of ["electrical", "water"] as const)
        expect(
          routes.some((r) => r.kind === kind),
          kind,
        ).toBe(true);
      const cables = routes.filter((r) => r.kind === "electrical");
      expect(cables.every((r) => r.content?.includes("mm²") && r.connection)).toBe(true);
    });

    it("knows what every room is for, so every check covers it", () => {
      const missing = house.apartment.rooms.filter((r) => !r.use).map((r) => r.id);
      expect(missing).toEqual([]);
    });

    it("hangs sockets and switches flat on a wall, at most five in a column", () => {
      const flat = new Set(["electrical:socket", "electrical:light_switch"]);
      const wrong: string[] = [];
      for (const f of house.apartment.furniture ?? []) {
        if (!flat.has(f.element ?? "")) continue;
        const [a, b, , d] = f.footprint;
        if (!a || !b || !d) continue;
        if (f.height > 5 * 0.08 + 0.01) wrong.push(`${f.id} ${String(f.height)} m tall`);
        const room = house.apartment.rooms.find((r) => r.id === f.roomId);
        const walls = (house.apartment.walls ?? []).filter((w) => w.floorId === room?.floorId);
        if (walls.length === 0) continue; // a plan without walls: nothing to hang on
        // Its width (a to b) along a wall, its back on that wall's face.
        const onWall = walls.some((w) => {
          const len = Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);
          const u = { x: (w.end.x - w.start.x) / len, y: (w.end.y - w.start.y) / len };
          const cross = Math.abs(
            ((b.x - a.x) * u.y - (b.y - a.y) * u.x) / Math.hypot(b.x - a.x, b.y - a.y),
          );
          const back = (p: { x: number; y: number }) =>
            Math.abs(
              Math.abs((p.x - w.start.x) * -u.y + (p.y - w.start.y) * u.x) -
                (w.thickness ?? 0.15) / 2,
            );
          return cross < 0.02 && back(a) < 0.01 && back(b) < 0.01 && back(d) > 0.005;
        });
        if (!onWall) wrong.push(`${f.id} not flat on a wall`);
      }
      expect(wrong).toEqual([]);
    });

    it("has every window above the ground outside", () => {
      const floors = new Map(house.building.floors.map((f) => [f.id, floorElevation(f)]));
      const under = (house.apartment.openings ?? []).filter(
        (o) => o.kind === "window" && (floors.get(o.floorId) ?? 0) + (o.sillHeight ?? 0.9) < 0,
      );
      expect(under.map((o) => o.id)).toEqual([]);
    });

    it("arrives in openPlan3D without an unrecognised piece (#796)", () => {
      // A piece openPlan3D has no catalogue entry for shows as a grey box; with its name at least.
      const unknown = (houseToOpenPlan(house, { language: "de" }).objects ?? [])
        .filter((o) => !inOpenPlanCatalog(Object.keys(o.category)[0] ?? "") && !o.name)
        .map((o) => Object.keys(o.category)[0]);
      expect(unknown).toEqual([]);
    });

    it("keeps every piece and how each door opens through openPlan3D and back (#796)", () => {
      const empty: House = {
        schema: HOUSE_SCHEMA,
        building: { name: house.building.name, floors: [] },
        apartment: { rooms: [], walls: [], openings: [] },
        household: { devices: [] },
      };
      const back = applyOpenPlan(empty, houseToOpenPlan(house, { language: "de" }), {
        newName: (n) => ({ en: `Room ${String(n)}`, de: `Raum ${String(n)}` }),
        language: "de",
      }).house;
      expect(kinds(back)).toEqual(kinds(withoutPlot(house)));
      const raised = (h: House) =>
        (h.apartment.furniture ?? [])
          .flatMap((f) => (f.elevation ? [`${kindOf(f)} ${String(f.elevation)}`] : []))
          .sort();
      expect(raised(back)).toEqual(raised(withoutPlot(house)));
      const leaves = (h: House) =>
        (h.apartment.openings ?? []).flatMap((o) =>
          o.kind === "door" ? [o.leaf ?? "single"] : [],
        );
      expect(leaves(back).sort()).toEqual(leaves(house).sort());
    });

    it("has no swinging door wider than 1.1 m on one leaf (#796)", () => {
      const wide = (house.apartment.openings ?? []).filter(
        (o) =>
          o.kind === "door" &&
          (o.leaf ?? "single") === "single" &&
          Math.hypot(o.end.x - o.start.x, o.end.y - o.start.y) > 1.1,
      );
      expect(wide.map((o) => o.id)).toEqual([]);
    });

    it("leaves room to step on and off every stair (#796)", () => {
      expect(stairLandingProblems(withRoomWalls(house))).toEqual([]);
    });

    it("has no bed and WC in one room (#796)", () => {
      const mixed = house.apartment.rooms.filter((r) => {
        const here = (house.apartment.furniture ?? []).filter((f) => f.roomId === r.id);
        return here.some((f) => f.category === "bed") && here.some((f) => f.category === "toilet");
      });
      expect(mixed.map((r) => r.id)).toEqual([]);
    });

    it("cooks on a real kitchen: sink, dishwasher and 1.20 m of worktop in one piece (#796)", () => {
      const a = house.apartment;
      const small: string[] = [];
      for (const r of a.rooms) {
        const here = (a.furniture ?? []).filter((f) => f.roomId === r.id);
        if (!here.some((f) => f.category === "stove")) continue;
        const longest = Math.max(
          0,
          ...here
            .filter((f) => f.category === "counter")
            .map((f) => {
              const [p, q] = f.footprint;
              return p && q ? Math.hypot(q.x - p.x, q.y - p.y) : 0;
            }),
        );
        if (!here.some((f) => f.category === "sink")) small.push(`${r.id} has no sink`);
        if (!here.some((f) => f.category === "dishwasher")) small.push(`${r.id} has no dishwasher`);
        if (longest < 1.19) small.push(`${r.id} has only ${longest.toFixed(2)} m of worktop`);
      }
      expect(small).toEqual([]);
    });

    it("puts no television or cupboard in front of a window (#796)", () => {
      const tall = new Set([
        "wardrobe",
        "storage",
        "tvStand",
        "television",
        "bookshelf",
        "refrigerator",
      ]);
      const blocked: string[] = [];
      const a = house.apartment;
      for (const o of (a.openings ?? []).filter((x) => x.kind === "window")) {
        const length = Math.hypot(o.end.x - o.start.x, o.end.y - o.start.y);
        const u = { x: (o.end.x - o.start.x) / length, y: (o.end.y - o.start.y) / length };
        for (const f of a.furniture ?? []) {
          // Hung on the wall (a fuse box, a boiler) or not in a room of the window: not in front of it.
          // A television stand counts with the screen on it, about 0.7 m.
          if (!tall.has(f.category) || (f.elevation ?? 0) > 0.3 || !o.roomIds.includes(f.roomId))
            continue;
          // Below the sill, such as a shelf under a cellar window, it leaves the window free.
          const top = f.height + (f.category === "tvStand" ? 0.7 : 0);
          if (top <= (o.sillHeight ?? 0.9) + 0.05) continue;
          const before = f.footprint.some((p) => {
            const along = (p.x - o.start.x) * u.x + (p.y - o.start.y) * u.y;
            const off = Math.abs((p.x - o.start.x) * u.y - (p.y - o.start.y) * u.x);
            return along > 0.05 && along < length - 0.05 && off < 0.5;
          });
          if (before) blocked.push(`${f.id} before ${o.id}`);
        }
      }
      expect(blocked).toEqual([]);
    });

    it("keeps the frame of a wall-hung toilet below the window over it (#796)", () => {
      const a = house.apartment;
      const clash: string[] = [];
      for (const f of (a.furniture ?? []).filter(
        (x) => x.element === "building_services:wall_hung_toilet",
      )) {
        const [p, q] = f.footprint;
        if (!p || !q) continue;
        for (const o of (a.openings ?? []).filter(
          (x) => x.kind === "window" && x.roomIds.includes(f.roomId),
        )) {
          // The window in the wall behind the toilet: its back edge lies on the window's line.
          const length = Math.hypot(o.end.x - o.start.x, o.end.y - o.start.y);
          const u = { x: (o.end.x - o.start.x) / length, y: (o.end.y - o.start.y) / length };
          const off = (v: { x: number; y: number }) =>
            Math.abs((v.x - o.start.x) * u.y - (v.y - o.start.y) * u.x);
          const along = (v: { x: number; y: number }) =>
            (v.x - o.start.x) * u.x + (v.y - o.start.y) * u.y;
          const overlaps =
            Math.max(along(p), along(q)) > 0 && Math.min(along(p), along(q)) < length;
          if (off(p) < 0.4 && off(q) < 0.4 && overlaps && f.height > (o.sillHeight ?? 0.9) - 0.05)
            clash.push(`${f.id} under ${o.id}`);
        }
      }
      expect(clash).toEqual([]);
    });

    it("rests its roof on the knee walls of its attic (#796)", () => {
      const knee = kneeWallOf(house);
      expect(editorRoof(house)?.eaveHeight).toBe(knee);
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

it("the houses have a roof; the flat, in a block of flats, has none of its own", () => {
  const byKey = new Map(exampleHomes().map((h) => [h.key, h.house]));
  for (const key of ["demo-house", "family-house"] as const) {
    const site = byKey.get(key)?.building.site;
    expect(site?.roof, key).toBe("gabled");
    expect(site?.outline.length, key).toBeGreaterThanOrEqual(3);
  }
  expect(byKey.get("two-room-flat")?.building.site?.roof).toBeUndefined();
});

it("the family house has a raised ground floor and cellar windows in the strip above the ground", () => {
  const house = exampleHomes().find((h) => h.key === "family-house")?.house;
  const cellar = house?.building.floors.find((f) => f.level === -1);
  expect(cellar?.elevation).toBe(-2);
  expect(house?.building.floors.find((f) => f.level === 0)?.elevation).toBe(0.7);
  const windows = (house?.apartment.openings ?? []).filter(
    (o) => o.kind === "window" && o.floorId === cellar?.id,
  );
  expect(windows.length).toBeGreaterThan(0);
  for (const w of windows) expect((w.sillHeight ?? 0) + (w.height ?? 0)).toBeLessThanOrEqual(2.4);
});

it("the family house has its plot: carport, wallboxes, pool, garden water and paths everywhere", () => {
  const house = exampleHomes().find((h) => h.key === "family-house")?.house;
  if (!house) throw new Error("the family house is missing");
  const plot = house.building.floors.find((f) => f.kind === "plot");
  expect(plot?.id).toBe("plot");
  expect(plotChecks(house, "plot")).toEqual([]);
  const e = house.electrical;
  if (!e) throw new Error("no fuse box");
  const rcdOf = (circuitId: string) => {
    const breaker = e.modules.find(
      (m) => m.id === e.circuits.find((c) => c.id === circuitId)?.protectedBy,
    );
    return breaker?.fedBy;
  };
  // The garden behind an RCD of its own, nothing of the house behind it.
  const outside = e.circuits.filter((c) => c.outdoor);
  expect(outside.length).toBe(5);
  for (const c of outside) expect(c.cable?.type).toBe("NYY-J");
  const garden = outside.filter((c) => c.use !== "wallbox").map((c) => rcdOf(c.id));
  expect(new Set(garden).size).toBe(1);
  const inside = e.circuits.filter((c) => !c.outdoor).map((c) => rcdOf(c.id));
  expect(inside).not.toContain(garden[0]);
  // Two wallboxes, each on 5 × 6 mm² behind a residual current device of its own.
  const boxes = e.circuits.filter((c) => c.use === "wallbox");
  expect(
    boxes.map((c) => c.cable && `${String(c.cable.cores)}x${String(c.cable.crossSection)}`),
  ).toEqual(["5x6", "5x6"]);
  for (const c of boxes) {
    const rcd = rcdOf(c.id);
    expect(e.circuits.filter((x) => rcdOf(x.id) === rcd)).toHaveLength(1);
  }
  // Every cable to the garden lies in the ground, and says what it is.
  const ground = (house.routes ?? []).filter(
    (r) => r.floorId === "plot" && r.kind === "electrical",
  );
  expect(ground.length).toBe(5);
  for (const r of ground) {
    expect(r.run).toBe("ground");
    expect(r.height).toBeLessThanOrEqual(-0.6);
    expect(r.content).toMatch(/NYY-J/);
  }
  // Garden water through its own meter, to the tap at the carport and the fountain.
  const water = pipesOf(house, "water");
  const meter = water.fittings.find((f) => f.id === "water-meter-garden");
  expect(meter?.attachedTo).toBe("garden-water-meter");
  expect(
    water.pipes
      .filter((p) => p.from === meter?.id)
      .map((p) => p.to)
      .sort(),
  ).toEqual(["garden-tap-carport", "stone-fountain"]);
  // Up to the raised front door (0.7 m) over steps of at most 19 cm (DIN 18065).
  const steps = house.apartment.furniture?.find((f) => f.id === "entrance-steps");
  expect(steps?.variant).toBe("steps_4");
  expect((steps?.height ?? 0) / 4).toBeLessThanOrEqual(0.19);
});
