/**
 * Room climate (#483): temperature and humidity are values of the room, not
 * of a topic. Ventilation and heating both read them here.
 *
 * Humidity trends come from a short history kept in memory (the last 24
 * hours, one value a minute); the long history stays with #354. Every hint
 * is calm: it says what is going on and what helps, never an alarm (D28).
 */
import type { DeviceState, DeviceStates } from "./integration.ts";
import type { Device, House } from "./model.ts";

export interface RoomClimate {
  /** Mean of the room's thermometers, if any answers. */
  readonly celsius?: number;
  /** Mean of the room's humidity sensors in percent, if any answers. */
  readonly humidity?: number;
  /** Fans in the room: bathroom fans, decentral fans, ventilation units. */
  readonly fans: readonly Device[];
  /** True if one of them runs now. */
  readonly fanOn: boolean;
}

const mean = (values: readonly number[]) =>
  values.length === 0 ? undefined : values.reduce((a, b) => a + b, 0) / values.length;

/** Temperature, humidity and fans of one room from the devices that answer. */
export function roomClimate(house: House, states: DeviceStates, roomId: string): RoomClimate {
  const devices = house.household.devices.filter((d) => d.roomId === roomId);
  const celsius: number[] = [];
  const humidity: number[] = [];
  const fans: Device[] = [];
  let fanOn = false;
  for (const device of devices) {
    const state: DeviceState | undefined = states.get(device.id);
    if (state?.kind === "temperature") celsius.push(state.celsius);
    if (state?.kind === "humidity") humidity.push(state.percent);
    if (device.kind === "fan") {
      fans.push(device);
      if (state?.kind === "fan" && state.on) fanOn = true;
    }
  }
  const c = mean(celsius);
  const h = mean(humidity);
  return {
    ...(c !== undefined && { celsius: Math.round(c * 10) / 10 }),
    ...(h !== undefined && { humidity: Math.round(h) }),
    fans,
    fanOn,
  };
}

export interface Sample {
  /** Milliseconds since 1970. */
  readonly at: number;
  readonly value: number;
}

const MINUTE = 60_000;
/** How long the history reaches back. */
export const HISTORY_MS = 24 * 60 * MINUTE;

/**
 * The humidity of the last 24 hours, per device, in memory only: one value a
 * minute at most, nothing written anywhere. After a restart it starts empty.
 */
export class ClimateHistory {
  readonly #samples = new Map<string, Sample[]>();

  /** Notes the humidity values of these states at this time. */
  add(states: DeviceStates, now: number): void {
    for (const [id, state] of states) {
      if (state.kind !== "humidity") continue;
      const list = this.#samples.get(id) ?? [];
      const last = list.at(-1);
      if (last && now - last.at < MINUTE) {
        list[list.length - 1] = { at: last.at, value: state.percent };
      } else {
        list.push({ at: now, value: state.percent });
      }
      while ((list[0]?.at ?? now) < now - HISTORY_MS) list.shift();
      this.#samples.set(id, list);
    }
  }

  samples(deviceId: string): readonly Sample[] {
    return this.#samples.get(deviceId) ?? [];
  }
}

export type Trend = "rising" | "falling" | "steady";

export interface HumidityTrend {
  readonly trend: Trend;
  /** The value at the start of the stretch looked at, and now. */
  readonly from: number;
  readonly to: number;
  /** How many minutes the stretch covers. */
  readonly minutes: number;
}

/** A change smaller than this many percentage points counts as steady. */
const STEADY = 3;

/**
 * How humidity moved over the last `windowMs` (default 30 minutes), or
 * undefined if there is not at least five minutes of history.
 */
export function trendOf(
  samples: readonly Sample[],
  now: number,
  windowMs = 30 * MINUTE,
): HumidityTrend | undefined {
  const recent = samples.filter((s) => now - s.at <= windowMs);
  const first = recent[0];
  const last = recent.at(-1);
  if (!first || !last || last.at - first.at < 5 * MINUTE) return undefined;
  const change = last.value - first.value;
  const trend: Trend = change >= STEADY ? "rising" : change <= -STEADY ? "falling" : "steady";
  return {
    trend,
    from: Math.round(first.value),
    to: Math.round(last.value),
    minutes: Math.round((last.at - first.at) / MINUTE),
  };
}

/** The trend of a room: the humidity sensors' samples averaged per minute. */
export function roomTrend(
  house: House,
  history: ClimateHistory,
  roomId: string,
  now: number,
): HumidityTrend | undefined {
  const sensors = house.household.devices.filter(
    (d) => d.roomId === roomId && d.kind === "humidity",
  );
  // One sensor is the usual case; with several the first that has a trend speaks.
  for (const sensor of sensors) {
    const trend = trendOf(history.samples(sensor.id), now);
    if (trend) return trend;
  }
  return undefined;
}

/** From this relative humidity on, a room counts as humid (indoor guidance: 40 to 60 %). */
export const HUMID = 70;

export type AirHintKind =
  /** Humid and no fan runs: air now. */
  | "airNow"
  /** Humid, a fan runs and humidity falls: it helps. */
  | "fanHelping"
  /** Humid, a fan runs but humidity does not fall (yet). */
  | "fanRunning";

export interface AirHint {
  readonly roomId: string;
  readonly kind: AirHintKind;
  readonly humidity: number;
  readonly trend?: HumidityTrend;
}

/**
 * Calm hints about humid rooms for the status area (use case E2: "air the
 * bathroom now for ten minutes"). Rooms without a humidity sensor say nothing.
 */
export function airHints(
  house: House,
  states: DeviceStates,
  history: ClimateHistory,
  now: number,
): AirHint[] {
  const hints: AirHint[] = [];
  for (const room of house.apartment.rooms) {
    const climate = roomClimate(house, states, room.id);
    if (climate.humidity === undefined) continue;
    const trend = roomTrend(house, history, room.id, now);
    const falling = trend?.trend === "falling";
    // A room that dries already says so while the fan runs, even below the mark.
    if (climate.humidity < HUMID && !(climate.fanOn && falling)) continue;
    const kind: AirHintKind = !climate.fanOn ? "airNow" : falling ? "fanHelping" : "fanRunning";
    hints.push({ roomId: room.id, kind, humidity: climate.humidity, ...(trend && { trend }) });
  }
  return hints;
}
