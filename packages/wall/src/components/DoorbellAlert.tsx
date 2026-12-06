import {
  localize,
  type CameraPicture,
  type Device,
  type DeviceStates,
  type House,
} from "@domusvox/core";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { CameraView } from "./CameraView.tsx";
import { Icon } from "./Icon.tsx";

/** How long the ring stays on the screen unless someone closes it. */
export const RING_SHOWN_MS = 60_000;

/** The camera whose picture shows who rang, with its picture. */
export interface RingCamera {
  readonly id: string;
  readonly name: string;
  readonly picture: CameraPicture;
}

/**
 * Which camera shows who is at a doorbell (#264): the doorbell's own picture
 * (a video doorbell), the camera its system names, a camera on the same door
 * or bell push, or else the only camera in the same room.
 */
export function doorbellCamera(
  house: House,
  doorbell: Device,
  language: Language,
  pictureOf: (deviceId: string) => CameraPicture | undefined,
  systemCamera?: string,
): RingCamera | undefined {
  const own = pictureOf(doorbell.id);
  if (own) return { id: doorbell.id, name: localize(doorbell.name, language), picture: own };
  const cameras = house.household.devices.filter((d) => d.kind === "camera" && pictureOf(d.id));
  const inRoom = cameras.filter((c) => c.roomId === doorbell.roomId);
  const camera =
    cameras.find((c) => c.id === systemCamera) ??
    (doorbell.attachedTo ? cameras.find((c) => c.attachedTo === doorbell.attachedTo) : undefined) ??
    (inRoom.length === 1 ? inRoom[0] : undefined);
  const picture = camera && pictureOf(camera.id);
  return camera && picture
    ? { id: camera.id, name: localize(camera.name, language), picture }
    : undefined;
}

/** The doorbells that started ringing since the states before (a new ring counts too). */
export function newRings(before: DeviceStates | undefined, now: DeviceStates): string[] {
  const rang: string[] = [];
  for (const [id, state] of now) {
    if (state.kind !== "doorbell" || !state.ringing) continue;
    const was = before?.get(id);
    const ringingBefore = was?.kind === "doorbell" && was.ringing;
    const sameRing = ringingBefore && was.since === state.since;
    if (!sameRing) rang.push(id);
  }
  return rang;
}

export interface DoorbellAlertProps {
  readonly house: House;
  readonly states: DeviceStates;
  readonly language: Language;
  readonly t: Translate;
  readonly pictureOf: (deviceId: string) => CameraPicture | undefined;
  readonly cameraOf?: ((deviceId: string) => string | undefined) | undefined;
}

/**
 * Someone rang (#264, #239): the whole screen says so for a minute, in words,
 * naming the door, never by sound alone. One tap shows who is there, if a
 * camera looks at that door.
 */
export function DoorbellAlert({
  house,
  states,
  language,
  t,
  pictureOf,
  cameraOf,
}: DoorbellAlertProps) {
  const before = useRef<DeviceStates | undefined>(undefined);
  const [ring, setRing] = useState<{ readonly id: string; readonly at: Date } | undefined>();
  const [watching, setWatching] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const rang = newRings(before.current, states).filter((id) =>
      house.household.devices.some((d) => d.id === id && d.kind === "doorbell"),
    );
    before.current = states;
    const first = rang[0];
    if (first) {
      setRing({ id: first, at: new Date() });
      setWatching(false);
    }
  }, [states, house]);

  // The ring goes away by itself after a minute, unless someone is watching the camera.
  useEffect(() => {
    if (!ring || watching) return undefined;
    const timer = setTimeout(() => {
      setRing(undefined);
    }, RING_SHOWN_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [ring, watching]);

  useEffect(() => {
    const box = dialog.current;
    if (ring && !watching && box && typeof box.showModal === "function" && !box.open) {
      box.showModal();
    }
  }, [ring, watching]);

  const doorbell = ring && house.household.devices.find((d) => d.id === ring.id);
  if (!ring || !doorbell) return null;
  const camera = doorbellCamera(house, doorbell, language, pictureOf, cameraOf?.(doorbell.id));
  const name = localize(doorbell.name, language);
  const room = house.apartment.rooms.find((r) => r.id === doorbell.roomId);
  const time = ring.at.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" });
  const close = () => {
    if (typeof dialog.current?.close === "function") dialog.current.close();
    setRing(undefined);
    setWatching(false);
  };

  if (watching && camera) {
    return (
      <CameraView
        name={camera.name}
        picture={camera.picture}
        language={language}
        t={t}
        onClose={close}
      />
    );
  }

  return (
    <dialog
      ref={dialog}
      class="ring"
      role="alertdialog"
      aria-labelledby="ring-title"
      aria-describedby="ring-where"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div class="ring__body">
        <span class="ring__icon">
          <Icon name="bell" />
        </span>
        <h2 id="ring-title">{t("ring.title", { doorbell: name })}</h2>
        <p id="ring-where" class="ring__where">
          {room
            ? t("ring.whereRoom", { room: localize(room.name, language), time })
            : t("ring.when", { time })}
        </p>
        <div class="ring__actions">
          {camera && (
            <button
              type="button"
              class="primary"
              onClick={() => {
                if (typeof dialog.current?.close === "function") dialog.current.close();
                setWatching(true);
              }}
            >
              {t("ring.whoIsThere")}
            </button>
          )}
          <button type="button" onClick={close}>
            {t("ring.close")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
