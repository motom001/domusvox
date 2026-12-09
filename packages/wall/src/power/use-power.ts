import { deadModules, togglePart, toggleModule, type House } from "@domusvox/core";
import { useMemo, useState } from "preact/hooks";
import { deadPoints, powerLines, powerPoints, type PowerPoint } from "./points.ts";

const LAYER_KEY = "domusvox.plan.electrical";

/** Whether the electrical layer is on, on this device. */
export function loadPowerShown(storage: Pick<Storage, "getItem">): boolean {
  try {
    return storage.getItem(LAYER_KEY) === "on";
  } catch {
    return false;
  }
}

export function savePowerShown(storage: Pick<Storage, "setItem">, on: boolean): void {
  try {
    storage.setItem(LAYER_KEY, on ? "on" : "off");
  } catch {
    // Storage blocked: the choice lasts for this visit only.
  }
}

/** Whether a house has anything for the electrical layer: a fuse box with parts. */
export function hasPower(house: House): boolean {
  return (house.electrical?.modules.length ?? 0) > 0;
}

/**
 * The state of the electrical layer on the floor plan: shown or not, the
 * simulation and what is switched off in it. The simulation lives in this
 * browser only and never switches anything for real.
 */
export function usePower(house: House, floorId: string | undefined, language: string) {
  const offered = hasPower(house);
  const [shown, setShown] = useState(() => loadPowerShown(localStorage));
  const [simulate, setSimulate] = useState(false);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const allPoints = useMemo(
    () => house.building.floors.flatMap((f) => powerPoints(house, f.id, language)),
    [house, language],
  );
  const points: PowerPoint[] = useMemo(
    () => (floorId ? allPoints.filter((p) => floorOf(house, p.roomId) === floorId) : []),
    [allPoints, floorId, house],
  );
  const lines = useMemo(() => (floorId ? powerLines(house, floorId) : []), [house, floorId]);
  const dead = useMemo(
    () => (simulate ? deadPoints(house, allPoints, deadModules(house, off)) : new Set<string>()),
    [house, allPoints, off, simulate],
  );
  return {
    offered,
    shown: offered && shown,
    toggleShown: () => {
      setShown(!shown);
      savePowerShown(localStorage, !shown);
      if (shown) setSimulate(false);
    },
    simulate,
    setSimulate: (on: boolean) => {
      setSimulate(on);
      if (!on) setOff(new Set());
    },
    off,
    dead,
    allPoints,
    points,
    lines,
    tapPoint: (id: string) => {
      setOff((before) => togglePart(house, id, before));
    },
    tapModule: (id: string) => {
      setOff((before) => toggleModule(before, id));
    },
    allOn: () => {
      setOff(new Set());
    },
  };
}

const floorOf = (house: House, roomId: string) =>
  house.apartment.rooms.find((r) => r.id === roomId)?.floorId;
