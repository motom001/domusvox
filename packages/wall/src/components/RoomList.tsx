import {
  devicesInRoom,
  localize,
  roomsOnFloor,
  type Command,
  type Device,
  type DeviceStates,
  type Floor,
  type House,
} from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";
import { DeviceControl } from "./DeviceControl.tsx";
import { FavouriteToggle } from "./Favourites.tsx";
import { OutsideList } from "./OutsideList.tsx";

/**
 * The house as a list: floor, room, devices (use case Z1). Equivalent to the
 * floor plan and the best view for screen readers and small screens.
 * Devices outside (#614) follow the floors under "Outside".
 */
export function RoomList(props: {
  house: House;
  floors: readonly Floor[];
  states: DeviceStates;
  language: Language;
  t: Translate;
  onCommand: (device: Device, command: Command) => void;
}) {
  const { house, floors, states, language, t, onCommand } = props;
  return (
    <div class="list">
      {floors.map((floor) => (
        <section key={floor.id} aria-labelledby={`floor-${floor.id}`} class="list__floor">
          <h2 id={`floor-${floor.id}`}>{localize(floor.name, language)}</h2>
          {roomsOnFloor(house, floor.id).map((room) => {
            const roomName = localize(room.name, language);
            return (
              <section key={room.id} aria-labelledby={`room-${room.id}`} class="list__room">
                <h3 id={`room-${room.id}`}>{roomName}</h3>
                <ul>
                  {devicesInRoom(house, room.id).map((device) => (
                    <li key={device.id} class="with-favourite">
                      <DeviceControl
                        device={device}
                        state={states.get(device.id)}
                        roomName={roomName}
                        language={language}
                        t={t}
                        variant="list"
                        onCommand={onCommand}
                      />
                      <FavouriteToggle
                        device={device}
                        name={localize(device.name, language)}
                        t={t}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </section>
      ))}
      <OutsideList house={house} states={states} language={language} t={t} onCommand={onCommand} />
    </div>
  );
}
