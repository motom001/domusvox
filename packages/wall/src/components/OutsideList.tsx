import { localize, type Command, type Device, type DeviceStates, type House } from "@domusvox/core";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import { DeviceControl } from "./DeviceControl.tsx";
import { FavouriteToggle } from "./Favourites.tsx";

/**
 * The devices outside (#614): garden, terrace, balcony and parking, each with
 * its devices, after the floors. Nothing is shown while no device is outside.
 */
export function OutsideList(props: {
  house: House;
  states: DeviceStates;
  language: Language;
  t: Translate;
  onCommand: (device: Device, command: Command) => void;
  /** Below the floor plan: in a list of its own. */
  standalone?: boolean;
}) {
  const { house, states, language, t, onCommand } = props;
  const areas = (house.building.site?.outdoor ?? [])
    .map((area) => ({
      area,
      devices: house.household.devices.filter((d) => d.roomId === area.id),
    }))
    .filter((a) => a.devices.length > 0);
  if (areas.length === 0) return null;
  const section = (
    <section aria-labelledby="floor-outside" class="list__floor list__floor--outside">
      <h2 id="floor-outside">{t("outside.title")}</h2>
      {areas.map(({ area, devices }) => {
        const areaName = t(`outside.kind.${area.kind}` as MessageKey);
        return (
          <section key={area.id} aria-labelledby={`room-${area.id}`} class="list__room">
            <h3 id={`room-${area.id}`}>{areaName}</h3>
            <ul>
              {devices.map((device) => (
                <li key={device.id} class="with-favourite">
                  <DeviceControl
                    device={device}
                    state={states.get(device.id)}
                    roomName={areaName}
                    language={language}
                    t={t}
                    variant="list"
                    onCommand={onCommand}
                  />
                  <FavouriteToggle device={device} name={localize(device.name, language)} t={t} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </section>
  );
  return props.standalone ? <div class="list list--outside">{section}</div> : section;
}
