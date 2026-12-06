import {
  devicesInRoom,
  localize,
  type Command,
  type Device,
  type DeviceStates,
  type House,
} from "@domusvox/core";
import { useEffect, useRef } from "preact/hooks";
import { useMaySwitch } from "../access.ts";
import type { Language, Translate } from "../i18n/index.ts";
import { DeviceControl } from "./DeviceControl.tsx";

export interface RoomPanelProps {
  readonly house: House;
  readonly roomId: string;
  readonly states: DeviceStates;
  readonly language: Language;
  readonly t: Translate;
  readonly onCommand: (device: Device, command: Command) => void;
  readonly onClose: () => void;
}

/**
 * Everything in one room (#193): opened by a tap on the room in the floor
 * plan, beside the plan, which stays visible. Large buttons, the room name
 * read first, "all lights off" for the room. Escape or "Close" goes back to
 * the room in the plan.
 */
export function RoomPanel({
  house,
  roomId,
  states,
  language,
  t,
  onCommand,
  onClose,
}: RoomPanelProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  const maySwitch = useMaySwitch();

  useEffect(() => {
    heading.current?.focus();
  }, [roomId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  if (!room) return null;
  const roomName = localize(room.name, language);
  const devices = devicesInRoom(house, room.id);
  const lightsOn = devices.filter((d) => {
    const s = states.get(d.id);
    return d.kind === "light" && s?.kind === "light" && s.on;
  });

  return (
    <section class="room-panel" aria-labelledby="room-panel-title">
      <div class="room-panel__head">
        <h2 id="room-panel-title" tabIndex={-1} ref={heading}>
          {roomName}
        </h2>
        <button type="button" onClick={onClose}>
          {t("roomPanel.close")}
        </button>
      </div>
      {lightsOn.length > 0 && maySwitch && (
        <button
          type="button"
          class="primary room-panel__all"
          onClick={() => {
            for (const light of lightsOn)
              onCommand(light, { deviceId: light.id, action: "turn_off" });
          }}
        >
          {t("roomPanel.allOff")}
        </button>
      )}
      {devices.length > 0 ? (
        <ul class="room-panel__devices">
          {devices.map((device) => (
            <li key={device.id}>
              <DeviceControl
                device={device}
                state={states.get(device.id)}
                roomName={roomName}
                language={language}
                t={t}
                variant="list"
                onCommand={onCommand}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p class="empty">{t("roomPanel.empty")}</p>
      )}
    </section>
  );
}
