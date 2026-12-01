import type { Device, House } from "@domusvox/core";

/** A window, door or piece of furniture in a room that a sensor or camera can sit on. */
export interface Part {
  readonly id: string;
  readonly kind: "window" | "door" | "furniture";
  /** Counts windows and doors per room from 1, for "Window 2". */
  readonly number: number;
  /** For furniture: what it is (RoomPlan category or package element). */
  readonly what?: string;
}

/** The parts in a room a device of this kind can sit on, in a stable order. */
export function partsInRoom(house: House, roomId: string, kind: Device["kind"]): Part[] {
  const parts: Part[] = [];
  const counts = { window: 0, door: 0 };
  for (const opening of house.apartment.openings ?? []) {
    if (!opening.roomIds.includes(roomId)) continue;
    const k = opening.kind === "window" ? "window" : "door";
    counts[k] += 1;
    parts.push({ id: opening.id, kind: k, number: counts[k] });
  }
  if (kind === "gate" || kind === "camera") {
    let n = 0;
    for (const furniture of house.apartment.furniture ?? []) {
      if (furniture.roomId !== roomId) continue;
      n += 1;
      parts.push({
        id: furniture.id,
        kind: "furniture",
        number: n,
        what: furniture.element?.split(":").pop() ?? furniture.category,
      });
    }
  }
  // Windows first for window sensors, doors first for door sensors.
  const first = kind === "window" ? "window" : "door";
  return parts.sort((a, b) => Number(b.kind === first) - Number(a.kind === first));
}
