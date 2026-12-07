import { localize, type Device, type DeviceStates, type House } from "@domusvox/core";
import { useEffect, useRef, useState } from "preact/hooks";
import { formatList, type Language, type Translate } from "../i18n/index.ts";
import { Icon } from "./Icon.tsx";

export type AlarmCause = "smoke" | "co" | "water";

/** One alarm going off: the device, what it alarms about and since when DomusVox knows. */
export interface SoundingAlarm {
  readonly device: Device;
  readonly cause: AlarmCause;
}

/** The alarms going off now (#244), smoke and carbon monoxide before water. */
export function soundingAlarms(house: House, states: DeviceStates): SoundingAlarm[] {
  const order: Record<AlarmCause, number> = { smoke: 0, co: 1, water: 2 };
  const alarms: SoundingAlarm[] = [];
  for (const device of house.household.devices) {
    const state = states.get(device.id);
    if (state?.kind === "alarm" && state.alarm) alarms.push({ device, cause: state.alarm });
  }
  return alarms.sort((a, b) => order[a.cause] - order[b.cause]);
}

/** A key for one alarm, so that seeing it does not hide a new cause on the same device. */
export const alarmKey = (alarm: SoundingAlarm) => `${alarm.device.id}:${alarm.cause}`;

/** The rooms where an alarm goes off now, for the floor plan to flash (#244). */
export function alarmRooms(house: House, states: DeviceStates): ReadonlySet<string> {
  return new Set(soundingAlarms(house, states).map((a) => a.device.roomId));
}

export interface AlarmAlertProps {
  readonly house: House;
  readonly states: DeviceStates;
  readonly language: Language;
  readonly t: Translate;
  /** Opens the room on the plan. */
  readonly onShowRoom?: ((roomId: string) => void) | undefined;
}

/**
 * A smoke, carbon monoxide or water leak alarm (#244, Selin, who cannot hear
 * it): the whole screen says what and where, in words, with a slow pulse that
 * stays still for people who turn motion off. It stays until someone has seen
 * it; the status line and the plan keep naming the alarm while it goes on.
 */
export function AlarmAlert({ house, states, language, t, onShowRoom }: AlarmAlertProps) {
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const since = useRef(new Map<string, Date>());
  const dialog = useRef<HTMLDialogElement>(null);

  const alarms = soundingAlarms(house, states);
  const keys = alarms.map(alarmKey);
  const now = new Date();
  for (const key of keys) if (!since.current.has(key)) since.current.set(key, now);
  for (const key of [...since.current.keys()]) if (!keys.includes(key)) since.current.delete(key);
  const unseen = alarms.filter((a) => !seen.has(alarmKey(a)));
  const first = unseen[0];
  const signature = keys.join(" ");

  // An alarm that stopped may be seen again when it starts again.
  useEffect(() => {
    setSeen((before) => {
      const still = [...before].filter((key) => signature.split(" ").includes(key));
      return still.length === before.size ? before : new Set(still);
    });
  }, [signature]);

  useEffect(() => {
    const box = dialog.current;
    if (first && box && typeof box.showModal === "function" && !box.open) box.showModal();
    if (!first && box?.open && typeof box.close === "function") box.close();
  }, [first]);

  if (!first) return null;
  const room = house.apartment.rooms.find((r) => r.id === first.device.roomId);
  const roomName = room ? localize(room.name, language) : "";
  const time = (since.current.get(alarmKey(first)) ?? now).toLocaleTimeString(language, {
    hour: "2-digit",
    minute: "2-digit",
  });
  const others = alarms.filter((a) => a !== first);
  const otherPlaces = [
    ...new Set(
      others.map((a) => {
        const r = house.apartment.rooms.find((x) => x.id === a.device.roomId);
        return `${t(`alarm.title.${a.cause}`)} (${r ? localize(r.name, language) : localize(a.device.name, language)})`;
      }),
    ),
  ];
  const markSeen = () => {
    if (typeof dialog.current?.close === "function") dialog.current.close();
    setSeen(new Set(keys));
  };

  return (
    <dialog
      ref={dialog}
      class={`alarm alarm--${first.cause}`}
      role="alertdialog"
      aria-labelledby="alarm-title"
      aria-describedby="alarm-where alarm-advice"
      onCancel={(event) => {
        event.preventDefault();
        markSeen();
      }}
    >
      <div class="alarm__body">
        <span class="alarm__icon">
          <Icon name={first.cause === "water" ? "leak" : "smoke"} />
        </span>
        <h2 id="alarm-title">
          {t(`alarm.title.${first.cause}`)}
          {roomName && `: ${roomName}`}
        </h2>
        <p id="alarm-where" class="alarm__where">
          {t("alarm.where", {
            device: localize(first.device.name, language),
            room: roomName,
            time,
          })}
        </p>
        <p id="alarm-advice" class="alarm__advice">
          {t(`alarm.advice.${first.cause}`)}
        </p>
        {otherPlaces.length > 0 && (
          <p class="alarm__also">
            {t("alarm.also", { places: formatList(language, otherPlaces) })}
          </p>
        )}
        <div class="alarm__actions">
          {onShowRoom && room && (
            <button
              type="button"
              class="primary"
              onClick={() => {
                markSeen();
                onShowRoom(room.id);
              }}
            >
              {t("alarm.showRoom")}
            </button>
          )}
          <button type="button" onClick={markSeen}>
            {t("alarm.seen")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
