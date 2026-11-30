import { localize, type Device, type DeviceState } from "@domusvox/core";
import { formatTemperature, type Language, type Translate } from "../i18n/index.ts";
import { Icon, type IconName } from "./Icon.tsx";

export interface DeviceControlProps {
  readonly device: Device;
  readonly state: DeviceState | undefined;
  readonly roomName: string;
  readonly language: Language;
  readonly t: Translate;
  readonly variant: "plan" | "list";
  readonly onSwitch: (device: Device, on: boolean) => void;
}

const icons: Record<Device["kind"], IconName> = {
  light: "light",
  window: "window",
  door: "door",
  temperature: "temperature",
};

function stateLabel(state: DeviceState | undefined, language: Language, t: Translate): string {
  if (!state || state.kind === "unavailable") return t("device.unavailable");
  switch (state.kind) {
    case "light":
      return state.on ? t("device.on") : t("device.off");
    case "contact":
      return state.open ? t("device.open") : t("device.closed");
    case "temperature":
      return formatTemperature(language, state.celsius);
  }
}

/** One device with its state. Lights can be switched; everything else is shown. */
export function DeviceControl(props: DeviceControlProps) {
  const { device, state, roomName, language, t, variant, onSwitch } = props;
  const name = localize(device.name, language);
  const label = stateLabel(state, language, t);
  const active = (state?.kind === "light" && state.on) || (state?.kind === "contact" && state.open);
  const unavailable = !state || state.kind === "unavailable";
  const classes = [
    "device",
    `device--${variant}`,
    `device--${device.kind}`,
    active ? "is-active" : "",
    unavailable ? "is-unavailable" : "",
  ].join(" ");

  // On the floor plan only the state is visible; the name and room are read
  // by screen readers. In the list the name is visible and the room is the heading.
  const context =
    variant === "plan" ? (
      <span class="visually-hidden">{t("device.inRoom", { device: name, room: roomName })}: </span>
    ) : (
      <span class="device__name">{name}</span>
    );

  if (state?.kind === "light") {
    return (
      <button
        type="button"
        class={classes}
        aria-pressed={state.on}
        onClick={() => {
          onSwitch(device, !state.on);
        }}
      >
        <Icon name={unavailable ? "warning" : icons[device.kind]} />
        {context}
        <span class="device__state">{label}</span>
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
