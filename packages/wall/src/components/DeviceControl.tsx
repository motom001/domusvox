import { localize, openness, type Command, type Device, type DeviceState } from "@domusvox/core";
import { formatTemperature, type Language, type Translate } from "../i18n/index.ts";
import { useContext } from "preact/hooks";
import { useMaySwitch } from "../access.ts";
import { PendingContext } from "../use-commands.ts";
import { Icon, type IconName } from "./Icon.tsx";

export interface DeviceControlProps {
  readonly device: Device;
  readonly state: DeviceState | undefined;
  readonly roomName: string;
  readonly language: Language;
  readonly t: Translate;
  readonly variant: "plan" | "list";
  readonly onCommand: (device: Device, command: Command) => void;
}

const icons: Record<Device["kind"], IconName> = {
  light: "light",
  window: "window",
  door: "door",
  gate: "gate",
  shutter: "shutter",
  temperature: "temperature",
  camera: "camera",
};

/** A camera's live picture the browser can open itself; rtsp needs a player app. */
export function liveLink(device: Device): string | undefined {
  return device.kind === "camera" && device.stream && /^https?:\/\//i.test(device.stream)
    ? device.stream
    : undefined;
}

export function stateLabel(
  state: DeviceState | undefined,
  language: Language,
  t: Translate,
): string {
  if (state?.kind === "unavailable" && state.offline) {
    return t("device.offline", { source: state.offline });
  }
  if (!state || state.kind === "unavailable") return t("device.unavailable");
  switch (state.kind) {
    case "light":
      return state.on ? t("device.on") : t("device.off");
    case "contact":
      if (openness(state) === "tilted") return t("device.tilted");
      if (state.open && state.position !== undefined && state.position < 100)
        return t("device.openPartly", { percent: Math.round(state.position) });
      return state.open ? t("device.open") : t("device.closed");
    case "cover":
      if (state.moving === "opening") return t("device.shutterOpening");
      if (state.moving === "closing") return t("device.shutterClosing");
      if (state.position <= 0) return t("device.shutterDown");
      if (state.position >= 100) return t("device.shutterUp");
      return t("device.shutterPartly", { percent: state.position });
    case "temperature":
      return formatTemperature(language, state.celsius);
  }
}

/**
 * Where a tap sends a shutter: down if it is up or going up, otherwise up.
 * Tapping a moving shutter turns it around, as with a wall switch.
 */
export function shutterTarget(state: Extract<DeviceState, { kind: "cover" }>): number {
  if (state.moving === "opening") return 0;
  if (state.moving === "closing") return 100;
  return state.position > 0 ? 0 : 100;
}

/** One device with its state. Lights and shutters can be operated; everything else is shown. */
export function DeviceControl(props: DeviceControlProps) {
  const { device, state, roomName, language, t, variant, onCommand } = props;
  const name = localize(device.name, language);
  // A command on its way (D53): "switching" until the state answers.
  const pending = useContext(PendingContext).has(device.id);
  // A tablet that may only view (#414) shows the state, without a switch that does nothing.
  const maySwitch = useMaySwitch();
  const label = pending ? t("device.switching") : stateLabel(state, language, t);
  const active =
    (state?.kind === "light" && state.on) ||
    (state?.kind === "contact" && state.open) ||
    (state?.kind === "cover" && state.moving !== undefined);
  const unavailable = !state || state.kind === "unavailable";
  const classes = [
    "device",
    `device--${variant}`,
    `device--${device.kind}`,
    active ? "is-active" : "",
    unavailable ? "is-unavailable" : "",
    pending ? "is-pending" : "",
  ].join(" ");

  // On the floor plan only the state is visible; the name and room are read
  // by screen readers. In the list the name is visible and the room is the heading.
  const context =
    variant === "plan" ? (
      <span class="visually-hidden">{t("device.inRoom", { device: name, room: roomName })}: </span>
    ) : (
      <span class="device__name">{name}</span>
    );

  if (device.kind === "camera") {
    // A camera has no state to show; tapping it opens its live picture.
    const live = liveLink(device);
    const cameraClasses = `device device--${variant} device--camera`;
    const content = (
      <>
        <Icon name="camera" />
        {context}
        <span class="device__state">{live ? t("device.live") : t("device.camera")}</span>
      </>
    );
    return live ? (
      <a class={cameraClasses} href={live} target="_blank" rel="noopener noreferrer">
        {content}
        <span class="visually-hidden">, {t("device.opensNewWindow")}</span>
      </a>
    ) : (
      <span class={cameraClasses}>{content}</span>
    );
  }

  if (state?.kind === "light" && maySwitch) {
    return (
      <button
        type="button"
        class={classes}
        aria-pressed={state.on}
        aria-busy={pending}
        onClick={() => {
          onCommand(device, { deviceId: device.id, action: state.on ? "turn_off" : "turn_on" });
        }}
      >
        <Icon name={unavailable ? "warning" : icons[device.kind]} />
        {context}
        <span class="device__state">{label}</span>
      </button>
    );
  }

  if (state?.kind === "cover" && maySwitch) {
    const target = shutterTarget(state);
    return (
      <button
        type="button"
        class={`${classes}${state.position <= 0 && !state.moving ? " is-down" : ""}`}
        aria-busy={pending}
        onClick={() => {
          onCommand(device, { deviceId: device.id, action: "set_position", position: target });
        }}
      >
        <Icon name={icons[device.kind]} />
        {context}
        <span class="device__state">{label}</span>
        <span class="visually-hidden">
          . {target === 0 ? t("device.shutterLower") : t("device.shutterRaise")}
        </span>
      </button>
    );
  }

  return (
    <span class={classes}>
      <Icon name={unavailable ? "warning" : icons[device.kind]} />
      {context}
      <span class="device__state">{label}</span>
    </span>
  );
}
