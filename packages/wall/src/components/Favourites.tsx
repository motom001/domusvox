import { localize, type Command, type Device, type DeviceStates, type House } from "@domusvox/core";
import { useContext } from "preact/hooks";
import { FavouritesContext } from "../favourites.ts";
import type { Language, Translate } from "../i18n/index.ts";
import { roomNames } from "../room-words.ts";
import { DeviceControl } from "./DeviceControl.tsx";

/**
 * A star beside a device (#332): one tap keeps it among the favourites at the
 * top of Home, another tap takes it away. No settings page needed.
 */
export function FavouriteToggle({
  device,
  name,
  t,
}: {
  device: Device;
  name: string;
  t: Translate;
}) {
  const favourites = useContext(FavouritesContext);
  if (!favourites) return null;
  const on = favourites.ids.includes(device.id);
  return (
    <button
      type="button"
      class="favourite-toggle"
      aria-pressed={on}
      // The device's name is right before it in the same row; "Favourite" keeps the
      // device's own button the only one with its name.
      aria-label={t("favourites.toggle")}
      title={`${t("favourites.toggle")}: ${name}`}
      onClick={() => {
        favourites.toggle(device.id);
      }}
    >
      <span aria-hidden="true">{on ? "★" : "☆"}</span>
    </button>
  );
}

/**
 * My favourites (#332, Mara): the few devices used every day as large buttons
 * right under the status line, so the usual things are one tap away, on the
 * plan as in the list. Shown only once something was marked with the star.
 */
export function Favourites({
  house,
  states,
  language,
  t,
  onCommand,
}: {
  readonly house: House;
  readonly states: DeviceStates;
  readonly language: Language;
  readonly t: Translate;
  readonly onCommand: (device: Device, command: Command) => void;
}) {
  const favourites = useContext(FavouritesContext);
  const byId = new Map(house.household.devices.map((d) => [d.id, d]));
  const devices = (favourites?.ids ?? []).flatMap((id) => byId.get(id) ?? []);
  if (devices.length === 0) return null;
  const nameOf = roomNames(house, language, t);
  return (
    <section class="favourites" aria-labelledby="favourites-title">
      <h2 id="favourites-title" class="favourites__title">
        {t("favourites.title")}
      </h2>
      <ul class="favourites__list">
        {devices.map((device) => {
          const room = nameOf(device.roomId);
          return (
            <li key={device.id} class="favourites__item">
              <span class="favourites__room">{room}</span>
              <DeviceControl
                device={device}
                state={states.get(device.id)}
                roomName={room}
                language={language}
                t={t}
                variant="list"
                onCommand={onCommand}
              />
              <FavouriteToggle device={device} name={localize(device.name, language)} t={t} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
