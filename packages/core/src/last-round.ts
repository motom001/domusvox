/**
 * The last round before leaving (#845): a short way past the windows and
 * outside doors no device reports on, so a person looks where DomusVox cannot.
 *
 * It starts and ends at the front door, where people stand when they tap
 * "I'm leaving", and visits each room once in the order that takes the least
 * walking (walking.ts).
 */
import type { House, Opening, Room } from "./model.ts";
import { leadsOutside, roomInsideOf, unseenOpenings } from "./status.ts";
import { walkingTime, type Place } from "./walking.ts";

/** Seconds to look at the windows of one room and go on. */
const LOOK_SECONDS = 5;
/** Counted for a way that is not on the plan (no door or no stairs drawn): last, but never left out. */
const NO_WAY_SECONDS = 600;

/** A room to look into, and what to look at there. */
export interface RoundStop {
  readonly room: Room;
  readonly openings: readonly Opening[];
}

export interface LastRound {
  readonly stops: readonly RoundStop[];
  /** Roughly how long the round takes; missing when the plan does not show the whole way. */
  readonly seconds?: number;
}

const middle = (o: Opening): Place => ({
  floorId: o.floorId,
  point: { x: (o.start.x + o.end.x) / 2, y: (o.start.y + o.end.y) / 2 },
});

/** The door people leave by: the outside door of a hallway, else the first outside door. */
export function frontDoorOf(house: House): Opening | undefined {
  const outside = (house.apartment.openings ?? []).filter(
    (o) => o.kind === "door" && leadsOutside(house, o) && roomInsideOf(house, o),
  );
  return (
    outside.find((o) => o.roomIds.length === 1 && roomInsideOf(house, o)?.use === "hallway") ??
    outside.find((o) => roomInsideOf(house, o)?.use === "hallway") ??
    outside[0]
  );
}

export function lastRound(house: House): LastRound {
  const front = frontDoorOf(house);
  const byRoom = new Map<string, { room: Room; openings: Opening[] }>();
  for (const opening of unseenOpenings(house)) {
    // The person closes the front door behind them; no need to go and look at it.
    if (opening.id === front?.id) continue;
    const room = roomInsideOf(house, opening);
    if (!room) continue;
    const stop = byRoom.get(room.id) ?? { room, openings: [] };
    stop.openings.push(opening);
    byRoom.set(room.id, stop);
  }
  const stops = [...byRoom.values()];
  if (stops.length === 0) return { stops };

  // Places: the front door first (when there is one), then one per stop.
  const places = [
    ...(front ? [middle(front)] : []),
    ...stops.flatMap((s) => (s.openings[0] ? [middle(s.openings[0])] : [])),
  ];
  const first = front ? 1 : 0;
  const times = places.map((from, i) =>
    places.map((to, j) => (i === j ? 0 : walkingTime(house, from, to))),
  );
  const between = (a: number, b: number) => times[a]?.[b] ?? NO_WAY_SECONDS;

  const order = shortestRound(places.length, between);
  const legs = order.map((at, i) => times[at]?.[order[(i + 1) % order.length] ?? 0]);
  const walked = legs.reduce<number | undefined>(
    (sum, leg) => (sum === undefined || leg === undefined ? undefined : sum + leg),
    0,
  );
  const sorted = order.flatMap((i) => stops[i - first] ?? []);
  return {
    stops: sorted,
    ...(front && walked !== undefined ? { seconds: walked + LOOK_SECONDS * stops.length } : {}),
  };
}

/** A round from place 0 through all others and back: nearest next, then every detour straightened. */
function shortestRound(count: number, between: (a: number, b: number) => number): number[] {
  const order = [0];
  const left = new Set(Array.from({ length: count - 1 }, (_, i) => i + 1));
  while (left.size > 0) {
    const at = order[order.length - 1] ?? 0;
    const next = [...left].reduce((a, b) => (between(at, b) < between(at, a) ? b : a));
    order.push(next);
    left.delete(next);
  }
  const length = (o: readonly number[]) =>
    o.reduce((sum, at, i) => sum + between(at, o[(i + 1) % o.length] ?? 0), 0);
  let best = order;
  for (let better = true; better;) {
    better = false;
    for (let i = 1; i < count - 1; i++) {
      for (let j = i + 1; j < count; j++) {
        const turned = [
          ...best.slice(0, i),
          ...best.slice(i, j + 1).reverse(),
          ...best.slice(j + 1),
        ];
        if (length(turned) < length(best) - 1e-6) {
          best = turned;
          better = true;
        }
      }
    }
  }
  return best;
}
