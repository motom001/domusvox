import {
  lastRound,
  localize,
  type Command,
  type Device,
  type DeviceStates,
  type House,
  type StatusSummary,
} from "@domusvox/core";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { formatList, type Language, type Translate } from "../i18n/index.ts";
import { roomNames } from "../room-words.ts";
import { DeviceControl } from "./DeviceControl.tsx";

/**
 * What to look at before leaving, in the order people walk out (#403): doors
 * and the gate first, then windows, then lights, then what cannot be told.
 * Cameras never appear; they have nothing to report.
 */
export function leavingDevices(summary: StatusSummary): Device[] {
  const seen = new Set<string>();
  const list: Device[] = [];
  for (const group of [
    summary.openDoors,
    summary.unlocked,
    summary.openGates,
    summary.openWindows,
    summary.lightsOn,
    summary.heatersOn,
    summary.unavailable,
  ]) {
    for (const device of group) {
      if (seen.has(device.id)) continue;
      seen.add(device.id);
      list.push(device);
    }
  }
  return list;
}

/** The lights among these devices that are still on. */
export function lightsStillOn(devices: readonly Device[], states: DeviceStates): Device[] {
  return devices.filter((d) => {
    const state = states.get(d.id);
    return state?.kind === "light" && state.on;
  });
}

/**
 * "I'm leaving" (#403): one tap, one calm list of what is still open or on,
 * each with its room. Lights can be switched off from here, one by one or
 * all at once; windows and doors are only shown, DomusVox cannot close them.
 * What the list showed when it opened stays in it, with its new state, so
 * nothing jumps away under the finger. Below it the last round (#845) leads
 * past the windows and outside doors DomusVox cannot see, to be ticked in
 * passing; the ticks are kept nowhere and go when the list closes.
 */
export function LeavingCheck({
  house,
  summary,
  states,
  language,
  t,
  onCommand,
}: {
  readonly house: House;
  readonly summary: StatusSummary;
  readonly states: DeviceStates;
  readonly language: Language;
  readonly t: Translate;
  readonly onCommand: (device: Device, command: Command) => void;
}) {
  const [open, setOpen] = useState(false);
  const [shownIds, setShownIds] = useState<readonly string[]>([]);
  const [looked, setLooked] = useState<ReadonlySet<string>>(new Set());
  const title = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const now = leavingDevices(summary);

  // Something that opens or turns on while the list is open joins it.
  const nowIds = now.map((d) => d.id).join(" ");
  useEffect(() => {
    if (!open) return;
    setShownIds((ids) => {
      const more = now.map((d) => d.id).filter((id) => !ids.includes(id));
      return more.length > 0 ? [...ids, ...more] : ids;
    });
    // nowIds stands for `now`: the effect runs when the list of devices changes.
  }, [open, nowIds]);

  useEffect(() => {
    if (open) title.current?.focus();
  }, [open]);

  const byId = new Map(house.household.devices.map((d) => [d.id, d]));
  const shown = shownIds.flatMap((id) => byId.get(id) ?? []);
  const lightsOn = lightsStillOn(shown, states);
  const nameOf = roomNames(house, language, t);
  const left = now.length;
  // The way depends on the house only; it is worked out while the list is open.
  const round = useMemo(() => (open ? lastRound(house) : { stops: [] }), [open, house]);
  const toLook = round.stops.filter((s) => !looked.has(s.room.id)).length;
  const floors = house.building.floors;
  const summaryText =
    left > 0
      ? t("leaving.left", { count: left })
      : toLook > 0
        ? t("leaving.seenDone", { count: toLook })
        : summary.watching || round.stops.length > 0
          ? t("leaving.allDone")
          : t("status.nothingConnected.hint");

  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => opener.current?.focus());
  };

  return (
    <div class="leaving">
      <button
        ref={opener}
        type="button"
        class="secondary leaving__open"
        aria-expanded={open}
        aria-controls="leaving-check"
        onClick={() => {
          if (open) {
            close();
            return;
          }
          setShownIds(now.map((d) => d.id));
          setLooked(new Set());
          setOpen(true);
        }}
      >
        {t("leaving.button")}
      </button>
      {open && (
        <section id="leaving-check" class="leaving__panel" aria-labelledby="leaving-title">
          <h2 id="leaving-title" tabIndex={-1} ref={title}>
            {t("leaving.title")}
          </h2>
          <p role="status" class="leaving__summary">
            {summaryText}
          </p>
          {shown.length > 0 && (
            <ul class="leaving__list">
              {shown.map((device) => {
                const room = nameOf(device.roomId);
                return (
                  <li key={device.id} class="leaving__item">
                    <span class="leaving__room">{room}</span>
                    <DeviceControl
                      device={device}
                      state={states.get(device.id)}
                      roomName={room}
                      language={language}
                      t={t}
                      variant="list"
                      onCommand={onCommand}
                    />
                  </li>
                );
              })}
            </ul>
          )}
          {shown.some((d) => d.kind !== "light" && states.get(d.id)?.kind === "contact") && (
            <p class="note">{t("leaving.closeByHand")}</p>
          )}
          {round.stops.length > 0 && (
            <fieldset class="leaving__round">
              <legend>{t("leaving.round.title")}</legend>
              <p class="leaving__round-intro">
                {t("leaving.round.intro")}
                {round.seconds !== undefined &&
                  ` ${t("leaving.round.time", { count: Math.max(1, Math.round(round.seconds / 60)) })}`}
              </p>
              <ol class="leaving__stops">
                {round.stops.map(({ room, openings }) => {
                  const floor = floors.find((f) => f.id === room.floorId);
                  const windows = openings.filter((o) => o.kind === "window").length;
                  const doors = openings.length - windows;
                  const what = formatList(language, [
                    ...(windows > 0 ? [t("leaving.round.windows", { count: windows })] : []),
                    ...(doors > 0 ? [t("leaving.round.doors", { count: doors })] : []),
                  ]);
                  return (
                    <li key={room.id}>
                      <label class="form-choice leaving__stop" htmlFor={`look-${room.id}`}>
                        <input
                          id={`look-${room.id}`}
                          type="checkbox"
                          checked={looked.has(room.id)}
                          onChange={(e) => {
                            const next = new Set(looked);
                            if (e.currentTarget.checked) next.add(room.id);
                            else next.delete(room.id);
                            setLooked(next);
                          }}
                        />
                        <span>{nameOf(room.id)}</span>
                        <span class="leaving__room">
                          {floor && floors.length > 1
                            ? `${localize(floor.name, language)} · ${what}`
                            : what}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ol>
            </fieldset>
          )}
          <div class="leaving__actions">
            {lightsOn.length > 1 && (
              <button
                type="button"
                class="primary"
                onClick={() => {
                  for (const light of lightsOn)
                    onCommand(light, { deviceId: light.id, action: "turn_off" });
                }}
              >
                {t("leaving.allLightsOff", { count: lightsOn.length })}
              </button>
            )}
            <button type="button" class="secondary" onClick={close}>
              {t("leaving.done")}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
