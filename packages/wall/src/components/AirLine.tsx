import {
  airHints,
  ClimateHistory,
  localize,
  type AirHint,
  type DeviceStates,
  type House,
} from "@domusvox/core";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { Icon } from "./Icon.tsx";

/** The humidity of the last 24 hours, kept in this browser's memory only (#483). */
export function useClimateHistory(states: DeviceStates): ClimateHistory {
  const history = useRef(new ClimateHistory());
  const [, setTick] = useState(0);
  useEffect(() => {
    history.current.add(states, Date.now());
    setTick((n) => n + 1);
  }, [states]);
  return history.current;
}

/** One calm sentence per hint, in the person's language. */
export function airText(hint: AirHint, house: House, language: Language, t: Translate): string {
  const room = house.apartment.rooms.find((r) => r.id === hint.roomId);
  const name = room ? localize(room.name, language) : hint.roomId;
  switch (hint.kind) {
    case "airNow":
      return t("air.now", { room: name, humidity: hint.humidity });
    case "fanHelping":
      return hint.trend
        ? t("air.fanHelping", {
            room: name,
            from: hint.trend.from,
            to: hint.trend.to,
            minutes: hint.trend.minutes,
          })
        : t("air.fanRunning", { room: name, humidity: hint.humidity });
    case "fanRunning":
      return t("air.fanRunning", { room: name, humidity: hint.humidity });
  }
}

/**
 * Humid rooms under the status line (use case E2): "Bathroom: humidity 78 %.
 * Air for 10 minutes now". Says nothing while every room is fine, and nothing
 * in homes without humidity sensors.
 */
export function AirLine(props: {
  readonly house: House;
  readonly states: DeviceStates;
  readonly history: ClimateHistory;
  readonly language: Language;
  readonly t: Translate;
}) {
  const { house, states, history, language, t } = props;
  const hints = airHints(house, states, history, Date.now());
  if (hints.length === 0) return null;
  return (
    <ul class="air-lines">
      {hints.map((hint) => (
        <li
          key={hint.roomId}
          class={`memory-line air-line${hint.kind === "airNow" ? " memory-line--due" : ""}`}
        >
          <Icon name="humidity" />
          <span>{airText(hint, house, language, t)}</span>
        </li>
      ))}
    </ul>
  );
}
