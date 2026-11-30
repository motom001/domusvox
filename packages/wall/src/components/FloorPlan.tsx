import {
  devicePosition,
  devicesInRoom,
  boundingRect,
  localize,
  openingsOnFloor,
  roomsOnFloor,
  wallsOnFloor,
  type Command,
  type Device,
  type DeviceStates,
  type Floor,
  type House,
} from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";
import { DeviceControl } from "./DeviceControl.tsx";

const percent = (value: number, total: number) => `${(value / total) * 100}%`;
const points = (list: readonly { x: number; y: number }[]) =>
  list.map((p) => `${p.x},${p.y}`).join(" ");

/**
 * The 2D floor plan of one floor (feature F17). Rooms are drawn as boxes in
 * true proportions, or in their real shape with walls, doors and windows when
 * the house has them (e.g. from a room scan); devices sit where they are in the house. Every room is a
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
  // The rooms may sit anywhere on the plan (e.g. fitted into the house outline): show their box.
  const rooms = roomsOnFloor(house, floor.id);
  const extent =
    rooms.length > 0
      ? boundingRect(
          rooms.flatMap((r) => [
            { x: r.area.x, y: r.area.y },
            { x: r.area.x + r.area.width, y: r.area.y + r.area.depth },
          ]),
        )
      : { x: 0, y: 0, width: 1, depth: 1 };
  const floorName = localize(floor.name, language);
  const isLit = (roomId: string) =>
    devicesInRoom(house, roomId).some((d) => {
      const s = states.get(d.id);
      return s?.kind === "light" && s.on;
    });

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
        {/* Real room shapes, walls, doors and windows (e.g. from a room scan). Only a
            picture: the rooms below carry names and devices, the list view has it all. */}
        <svg
          class="plan__shapes"
          viewBox={`${extent.x} ${extent.y} ${extent.width} ${extent.depth}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {roomsOnFloor(house, floor.id)
            .filter((room) => room.outline)
            .map((room) => (
              <polygon
                key={room.id}
                points={points(room.outline ?? [])}
                class={`plan__shape${isLit(room.id) ? " plan__shape--lit" : ""}`}
              />
            ))}
          {wallsOnFloor(house, floor.id).map((wall) => (
            <line
              key={wall.id}
              x1={wall.start.x}
              y1={wall.start.y}
              x2={wall.end.x}
              y2={wall.end.y}
              class="plan__wall"
            />
          ))}
          {openingsOnFloor(house, floor.id).map((opening) => (
            <line
              key={opening.id}
              x1={opening.start.x}
              y1={opening.start.y}
              x2={opening.end.x}
              y2={opening.end.y}
              class={`plan__opening plan__opening--${opening.kind}`}
            />
          ))}
        </svg>
        {roomsOnFloor(house, floor.id).map((room) => {
          const roomName = localize(room.name, language);
          const lit = isLit(room.id);
          return (
            <div
              key={room.id}
              role="group"
              aria-label={roomName}
              class={`room${lit ? " room--lit" : ""}${room.outline ? " room--shaped" : ""}`}
              style={{
                left: percent(room.area.x - extent.x, extent.width),
                top: percent(room.area.y - extent.y, extent.depth),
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
