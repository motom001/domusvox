import { localize, type DeviceStates, type House } from "@domusvox/core";
import { useContext } from "preact/hooks";
import { formatTemperature, type Language, type Translate } from "../i18n/index.ts";
import { LaundryContext, laundryHints, type LaundryHint } from "../laundry.ts";
import { Icon } from "./Icon.tsx";

/** One plain sentence for a drying room (#229). */
export function laundryText(
  hint: LaundryHint,
  house: House,
  language: Language,
  t: Translate,
): string {
  const room = house.apartment.rooms.find((r) => r.id === hint.roomId);
  const name = room ? localize(room.name, language) : hint.roomId;
  switch (hint.kind) {
    case "closeWindow":
      return t("laundry.closeWindow", {
        room: name,
        temperature: formatTemperature(language, hint.celsius),
      });
    case "airNow":
      return t("laundry.airNow", { room: name, humidity: hint.humidity });
    case "drying":
      return t("laundry.drying", {
        room: name,
        time: new Date(hint.until).toLocaleTimeString(language, {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
  }
}

/**
 * Rooms where laundry dries (#229), under the status line: what to do in
 * plain words, or calmly that it dries and until when.
 */
export function LaundryLine({
  house,
  states,
  language,
  t,
}: {
  readonly house: House;
  readonly states: DeviceStates;
  readonly language: Language;
  readonly t: Translate;
}) {
  const laundry = useContext(LaundryContext);
  if (!laundry || laundry.rooms.size === 0) return null;
  const hints = laundryHints(house, states, laundry.rooms);
  if (hints.length === 0) return null;
  return (
    <ul class="air-lines laundry-lines" aria-label={t("laundry.title")}>
      {hints.map((hint) => (
        <li key={hint.roomId} class={`air-line${hint.kind === "drying" ? "" : " air-line--due"}`}>
          <Icon name="humidity" />
          <span>{laundryText(hint, house, language, t)}</span>
        </li>
      ))}
    </ul>
  );
}

/** The switch in a room (#229): one tap, laundry dries here for a day; another tap ends it. */
export function LaundryToggle({ roomId, t }: { roomId: string; t: Translate }) {
  const laundry = useContext(LaundryContext);
  if (!laundry) return null;
  const on = laundry.rooms.has(roomId);
  return (
    <button
      type="button"
      class="laundry-toggle"
      aria-pressed={on}
      onClick={() => {
        laundry.toggle(roomId);
      }}
    >
      {t("laundry.toggle")}
    </button>
  );
}
