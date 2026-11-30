import {
  devicePosition,
  devicesInRoom,
  floorExtent,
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

const percent = (value: number, total: number) => `${(value / total) * 100}%`;

/**
 * The 2D floor plan of one floor (feature F17). Rooms are drawn as boxes in
 * true proportions; devices sit where they are in the house. Every room is a
 * labelled group, so the plan also works with a screen reader, and the list
 * view offers the same content in reading order (feature F18).
 */
export function FloorPlan(props: {
  house: House;
  floor: Floor;
  states: DeviceStates;
  language: Language;
  t: Translate;
  onCommand: (device: Device, command: Command) => void;
}) {
  const { house, floor, states, language, t, onCommand } = props;
  const extent = floorExtent(house, floor.id);
  const floorName = localize(floor.name, language);

  return (
    <section class="plan" aria-label={t("plan.label", { floor: floorName })}>
      <p class="visually-hidden">{t("plan.hint")}</p>
      <div
        class="plan__canvas"
        style={{
          aspectRatio: `${extent.width} / ${extent.depth}`,
          "--aspect": extent.width / extent.depth,
        }}
      >
        {roomsOnFloor(house, floor.id).map((room) => {
          const roomName = localize(room.name, language);
          const lit = devicesInRoom(house, room.id).some((d) => {
            const s = states.get(d.id);
            return s?.kind === "light" && s.on;
          });
          return (
            <div
              key={room.id}
              role="group"
              aria-label={roomName}
              class={`room${lit ? " room--lit" : ""}`}
              style={{
                left: percent(room.area.x, extent.width),
                top: percent(room.area.y, extent.depth),
                width: percent(room.area.width, extent.width),
                height: percent(room.area.depth, extent.depth),
              }}
            >
              <span class="room__name" aria-hidden="true">
                {roomName}
              </span>
              {devicesInRoom(house, room.id).map((device) => {
                const p = devicePosition(house, device);
                return (
                  <div
                    key={device.id}
                    class="plan__device"
                    style={{
                      left: percent(p.x - room.area.x, room.area.width),
                      top: percent(p.y - room.area.y, room.area.depth),
                    }}
                  >
                    <DeviceControl
                      device={device}
                      state={states.get(device.id)}
                      roomName={roomName}
                      language={language}
                      t={t}
                      variant="plan"
                      onCommand={onCommand}
                    />
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
}
