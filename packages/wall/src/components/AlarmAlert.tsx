import { localize, type DeviceStates, type House } from "@domusvox/core";
import { useEffect, useRef, useState } from "preact/hooks";
import { formatList, type Language, type Translate } from "../i18n/index.ts";
import { Icon } from "./Icon.tsx";

/** The alarms sounding now, in the order of the house's devices (#244). */
export function soundingAlarms(house: House, states: DeviceStates): string[] {
  return house.household.devices
    .filter((d) => {
      const s = states.get(d.id);
      return d.kind === "alarm" && s?.kind === "alarm" && s.alarm;
    })
    .map((d) => d.id);
}

/**
 * A smoke, CO, gas, heat or water alarm goes off (#244): the whole screen says
 * so at once, which alarm and in which room, in words and with a frame that
 * flashes (steady with reduced motion), so Selin sees it without hearing
 * the alarm. "Seen" closes it; it comes back only when an alarm goes off again.
 */
export function AlarmAlert({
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
  const sounding = soundingAlarms(house, states);
  // Alarms someone marked as seen; an alarm that went quiet may ask again later.
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const dialog = useRef<HTMLDialogElement>(null);
  const key = sounding.join(",");
  useEffect(() => {
    setSeen((before) => new Set([...before].filter((id) => sounding.includes(id))));
  }, [key]);
  const open = sounding.filter((id) => !seen.has(id));
  const show = open.length > 0;
  useEffect(() => {
    const box = dialog.current;
    if (show && box && typeof box.showModal === "function" && !box.open) box.showModal();
  }, [show]);
  if (!show) return null;

  const device = (id: string) => house.household.devices.find((d) => d.id === id);
  const room = (id: string) => {
    const r = house.apartment.rooms.find((x) => x.id === device(id)?.roomId);
    return r ? localize(r.name, language) : "";
  };
  const what = (id: string) => {
    const s = states.get(id);
    return s?.kind === "alarm" ? s.what : undefined;
  };
  const alarmName = (id: string) => {
    const w = what(id);
    return w ? t(`alarm.sounding.${w}`) : t("alarm.sounding.any");
  };
  const first = open[0] ?? "";
  const others = open.slice(1);
  const name = localize(device(first)?.name ?? "", language);
  const close = () => {
    if (typeof dialog.current?.close === "function") dialog.current.close();
    setSeen(new Set(sounding));
  };

  return (
    <dialog
      ref={dialog}
      class="ring alarm-alert"
      role="alertdialog"
      aria-labelledby="alarm-title"
      aria-describedby="alarm-text"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div class="ring__body">
        <span class="ring__icon">
          <Icon name="alarm" />
        </span>
        <h2 id="alarm-title">{t("alarm.title", { alarm: alarmName(first), room: room(first) })}</h2>
        <p id="alarm-text" class="ring__where">
          {what(first) === "water"
            ? t("alarm.textWater", { device: name })
            : t("alarm.text", { device: name })}
        </p>
        {others.length > 0 && (
          <p class="ring__where">
            {t("alarm.more", {
              count: others.length,
              places: formatList(
                language,
                others.map((id) => `${alarmName(id)}, ${room(id)}`),
              ),
            })}
          </p>
        )}
        <div class="ring__actions">
          <button type="button" class="primary" onClick={close}>
            {t("alarm.close")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
