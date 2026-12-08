import {
  type ClimateHistory,
  devicesInRoom,
  localize,
  memoryInRoom,
  partsInRoom,
  type Command,
  type Device,
  type DeviceStates,
  type House,
} from "@domusvox/core";
import { useEffect, useRef } from "preact/hooks";
import { useMaySwitch } from "../access.ts";
import type { Language, Translate } from "../i18n/index.ts";
import { AirSection, type AirTrial } from "./AirSection.tsx";
import { DeviceControl } from "./DeviceControl.tsx";
import { FavouriteToggle } from "./Favourites.tsx";
import { LaundryToggle } from "./LaundryLine.tsx";
import { HouseMemory } from "./HouseMemory.tsx";
import { LandlordShare } from "./LandlordShare.tsx";
import { MouldSection } from "./MouldSection.tsx";
import { SwitchOffHere } from "../fuse-box/SwitchOffHere.tsx";
import type { AblagoInfo } from "./ablago-client.ts";

export interface RoomPanelProps {
  readonly house: House;
  readonly roomId: string;
  readonly states: DeviceStates;
  readonly language: Language;
  readonly t: Translate;
  readonly onCommand: (device: Device, command: Command) => void;
  readonly onClose: () => void;
  /** Today as YYYY-MM-DD, for what is due in the house memory. */
  readonly today: string;
  /** Saves a change in the house memory (#407); without it the memory is only shown. */
  readonly onHouseChange?: ((house: House) => void) | undefined;
  /** Ablago through the DomusVox server (#409). */
  readonly ablago?: AblagoInfo | undefined;
  readonly onAblago?: ((info: AblagoInfo) => void) | undefined;
  /** The humidity of the last hours, for the mould estimate (#485). */
  readonly climateHistory?: ClimateHistory | undefined;
  /** Trying out doors and windows for the air paths (#484). */
  readonly airTrial?: AirTrial | undefined;
  /** Where the weekly mould summary for the landlord is kept (#486); without it, none is offered. */
  readonly shareHome?: string | undefined;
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
  today,
  onHouseChange,
  ablago,
  onAblago,
  climateHistory,
  airTrial,
  shareHome,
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
  // Left out of "about" in the form: walls (people think of the room) and the
  // doors and windows a sensor already stands for, so "Window" is there once.
  const hidden = new Set([
    ...(house.apartment.walls ?? []).map((w) => w.id),
    ...house.household.devices.flatMap((d) => (d.attachedTo ? [d.attachedTo] : [])),
  ]);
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
      <LaundryToggle roomId={room.id} t={t} />
      {devices.length > 0 ? (
        <ul class="room-panel__devices">
          {devices.map((device) => (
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
              <FavouriteToggle device={device} name={localize(device.name, language)} t={t} />
            </li>
          ))}
        </ul>
      ) : (
        <p class="empty">{t("roomPanel.empty")}</p>
      )}
      {airTrial && (
        <AirSection house={house} roomId={room.id} states={states} t={t} trial={airTrial} />
      )}
      <MouldSection
        house={house}
        states={states}
        history={climateHistory}
        roomId={room.id}
        language={language}
        t={t}
      />
      {shareHome !== undefined && (
        <LandlordShare
          house={house}
          homeId={shareHome}
          roomId={room.id}
          today={today}
          language={language}
          t={t}
        />
      )}
      <SwitchOffHere house={house} roomId={room.id} language={language} t={t} />
      <HouseMemory
        house={house}
        entries={memoryInRoom(house, room.id)}
        parts={[...partsInRoom(house, room.id)].filter((id) => !hidden.has(id))}
        today={today}
        language={language}
        t={t}
        onChange={onHouseChange}
        ablago={ablago}
        onAblago={onAblago}
        idPrefix={`room-${room.id}`}
      />
    </section>
  );
}
