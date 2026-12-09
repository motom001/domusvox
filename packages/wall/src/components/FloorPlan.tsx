import {
  devicePosition,
  devicesInRoom,
  boundingRect,
  furnitureInRoom,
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
import type { LookId } from "../house-3d/looks.ts";
import { coveringOf, furnitureGroup } from "../house-3d/scene.ts";
import { runningParts } from "../running.ts";
import type { Language, Translate } from "../i18n/index.ts";
import { DeviceControl } from "./DeviceControl.tsx";
import { PowerOverlay } from "../power/PowerLayer.tsx";
import type { PowerPoint } from "../power/points.ts";
import type { Route } from "@domusvox/core";
import { Icon } from "./Icon.tsx";
import { planLeaves } from "./leaves.ts";
import { nameSpot, roomClip } from "./room-shape.ts";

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
  /** A tap on a room opens everything in it (#193). */
  onOpenRoom?: (roomId: string) => void;
  /** The room whose panel is open, marked in the plan. */
  openRoomId?: string | undefined;
  /** Rooms with search results (#127): they light up. */
  found?: ReadonlySet<string> | undefined;
  /**
   * The same looks as the 3D view (#192). Only colours: shapes, icons and words
   * stay, and high contrast always wins.
   */
  look?: LookId | undefined;
  /** The room where this tablet hangs (#415), marked "You are here". */
  hereRoomId?: string | undefined;
  /** Rooms that get fresh air through open windows and doors (#484): a calm tint. */
  aired?: ReadonlySet<string> | undefined;
  /** Rooms where a smoke, CO, gas, heat or water alarm sounds now (#244). */
  alarms?: ReadonlySet<string> | undefined;
  /**
   * The electrical layer: sockets, lights, switches and appliances with their
   * breaker, and the switch-off simulation. The device buttons step aside meanwhile.
   */
  power?:
    | {
        readonly points: readonly PowerPoint[];
        readonly lines: readonly Route[];
        readonly simulate: boolean;
        readonly dead: ReadonlySet<string>;
        readonly onTap: (pointId: string) => void;
      }
    | undefined;
}) {
  const { house, floor, states, language, t, onCommand, onOpenRoom, openRoomId, look, found } =
    props;
  const { hereRoomId, aired, alarms, power } = props;
  // Appliances on a smart plug that is on get a warm outline (#226).
  const running = runningParts(house, states);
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
  const isOn = (d: Device) => {
    const s = states.get(d.id);
    return s?.kind === "light" && s.on;
  };
  const isLit = (roomId: string) => devicesInRoom(house, roomId).some(isOn);

  return (
    <section
      class={`plan plan--${look ?? "natural"}${power ? " plan--power" : ""}`}
      aria-label={t("plan.label", { floor: floorName })}
    >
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
                class={`plan__shape plan__shape--${coveringOf(room.use)}${isLit(room.id) ? " plan__shape--lit" : ""}${room.id === openRoomId ? " plan__shape--open" : ""}${found?.has(room.id) ? " plan__shape--found" : ""}${aired?.has(room.id) ? " plan__shape--aired" : ""}${alarms?.has(room.id) ? " plan__shape--alarm" : ""}`}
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
          // The warm glow of a light that is on starts where the light is (#192).
          const lights = devicesInRoom(house, room.id).filter((d) => d.kind === "light");
          const glowAt = lights.find(isOn) ?? lights[0];
          const glow = glowAt ? devicePosition(house, glowAt) : undefined;
          const furniture = furnitureInRoom(house, room.id);
          const { x, y, width, depth } = room.area;
          // A turned or odd-shaped room: glow and tap area stay inside its walls.
          const clip = roomClip(room);
          const spot = nameSpot(room);
          return (
            <div
              key={room.id}
              role="group"
              aria-label={roomName}
              class={`room room--${coveringOf(room.use)}${lit ? " room--lit" : ""}${room.outline ? " room--shaped" : ""}${room.id === openRoomId ? " room--open" : ""}${found?.has(room.id) ? " room--found" : ""}${aired?.has(room.id) ? " room--aired" : ""}${alarms?.has(room.id) ? " room--alarm" : ""}`}
              style={{
                left: percent(x - extent.x, extent.width),
                top: percent(y - extent.y, extent.depth),
                width: percent(width, extent.width),
                height: percent(depth, extent.depth),
                ...(glow && {
                  "--glow-x": percent(glow.x - x, width),
                  "--glow-y": percent(glow.y - y, depth),
                }),
                ...(clip && { "--room-clip": clip }),
              }}
            >
              {/* Furniture as soft shapes, only a picture; names and states are in the list view. */}
              {furniture.length > 0 && (
                <svg
                  class="room__furniture"
                  viewBox={`${x} ${y} ${width} ${depth}`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  {furniture.map((f) => (
                    <polygon
                      key={f.id}
                      points={points(f.footprint)}
                      class={`furniture furniture--${furnitureGroup(f.category)}${running.has(f.id) ? " furniture--running" : ""}`}
                    />
                  ))}
                </svg>
              )}
              {/* The whole room is the button; the devices on it stay their own buttons. */}
              {onOpenRoom && (
                <button
                  type="button"
                  class="room__open"
                  data-room={room.id}
                  aria-label={t("roomPanel.open", { room: roomName })}
                  aria-expanded={room.id === openRoomId}
                  onClick={() => {
                    onOpenRoom(room.id);
                  }}
                />
              )}
              <span
                class={`room__name${spot ? " room__name--inside" : ""}`}
                aria-hidden="true"
                style={spot && { left: spot.x, top: spot.y }}
              >
                {roomName}
              </span>
              {room.id === hereRoomId && <span class="room__here">{t("plan.youAreHere")}</span>}
              {alarms?.has(room.id) && (
                <span class="room__alarm">
                  <Icon name="warning" />
                  {t("plan.alarm")}
                </span>
              )}
              {!power &&
                devicesInRoom(house, room.id).map((device) => {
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
        {/* Windows, doors and gates a sensor reports open swing into the room, tilted ones
            stand off their frame (#211). Over the rooms, under the device labels; only a
            picture, the state is written on the device. */}
        <svg
          class="plan__shapes plan__leaves"
          viewBox={`${extent.x} ${extent.y} ${extent.width} ${extent.depth}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {planLeaves(house, floor.id, states).map((leaf) => (
            <g key={leaf.key} class={`plan__leaf plan__leaf--${leaf.state}`}>
              {leaf.arc && <path d={leaf.arc} class="plan__leaf-arc" />}
              <path d={leaf.leaf} class="plan__leaf-line" />
            </g>
          ))}
        </svg>
        {power && <PowerOverlay {...power} extent={extent} t={t} />}
      </div>
    </section>
  );
}
