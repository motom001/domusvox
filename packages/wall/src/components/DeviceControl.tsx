import { localize, openness, type Command, type Device, type DeviceState } from "@domusvox/core";
import type { ComponentChildren } from "preact";
import {
  formatLitres,
  formatPower,
  formatTemperature,
  formatWatts,
  type Language,
  type Translate,
} from "../i18n/index.ts";
import { useContext, useState } from "preact/hooks";
import { useMaySwitch, useMayUnlock } from "../access.ts";
import { CameraView, PictureContext } from "./CameraView.tsx";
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

/** The icon of each kind of device, also for the device lists of the Workbench. */
export const deviceIcons: Record<Device["kind"], IconName> = {
  light: "light",
  window: "window",
  door: "door",
  gate: "gate",
  shutter: "shutter",
  temperature: "temperature",
  camera: "camera",
  doorbell: "bell",
  fan: "fan",
  humidity: "humidity",
  thermostat: "thermostat",
  soil: "soil",
  valve: "valve",
  lock: "lock",
  alarm: "alarm",
  plug: "plug",
  motion: "motion",
  speaker: "speaker",
  power: "energy",
  other: "device",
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
    case "plug":
      if (state.on && state.watts !== undefined)
        return t("device.onWatts", { watts: formatWatts(language, state.watts) });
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
    case "doorbell":
      if (state.talking) return t("device.talking");
      return state.ringing ? t("device.ringing") : t("device.quiet");
    case "fan":
      if (!state.on) return t("device.off");
      return state.percent !== undefined && state.percent < 100
        ? t("device.runningAt", { percent: Math.round(state.percent) })
        : t("device.running");
    case "humidity":
      return t("device.humidity", { percent: Math.round(state.percent) });
    case "thermostat": {
      const target =
        state.target === undefined ? undefined : formatTemperature(language, state.target);
      if (state.celsius === undefined)
        return target ? t("device.setTo", { target }) : t("device.unavailable");
      const now = formatTemperature(language, state.celsius);
      return target ? t("device.thermostat", { now, target }) : now;
    }
    case "soil":
      return t("device.soil", { percent: Math.round(state.percent) });
    case "valve": {
      const word = state.open ? t("device.open") : t("device.closed");
      // A watering controller also says how much water went through (#242).
      return state.litres === undefined
        ? word
        : t("device.valveLitres", { state: word, litres: formatLitres(language, state.litres) });
    }
    case "speaker":
      if (!state.playing) return t("device.paused");
      return state.title ? t("device.playingTitle", { title: state.title }) : t("device.playing");
    case "alarm": {
      if (state.alarm)
        return state.what ? t(`alarm.sounding.${state.what}`) : t("alarm.sounding.any");
      return state.lowBattery ? t("device.batteryLow") : t("device.quiet");
    }
    case "motion":
      return state.detected ? t("device.motion") : t("device.noMotion");
    case "lock":
      if (state.jammed) return t("device.jammed");
      return state.locked ? t("device.locked") : t("device.unlocked");
    case "other":
      // A kind DomusVox does not know yet (#194): on or off if it says, else that it only shows.
      if (state.on === undefined) return t("device.otherKind");
      return state.on ? t("device.on") : t("device.off");
    case "power": {
      const watts = `${state.watts < 0 ? "−" : ""}${formatPower(language, state.watts)}`;
      return state.percent === undefined
        ? watts
        : t("device.powerCharge", { watts, percent: Math.round(state.percent) });
    }
  }
}

/** How far a tap on − or + moves a thermostat (#479). */
export const THERMOSTAT_STEP = 0.5;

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
  const mayUnlock = useMayUnlock();
  const label = pending ? t("device.switching") : stateLabel(state, language, t);
  const active =
    (state?.kind === "light" && state.on) ||
    (state?.kind === "fan" && state.on) ||
    (state?.kind === "plug" && state.on) ||
    (state?.kind === "motion" && state.detected) ||
    (state?.kind === "other" && state.on === true) ||
    (state?.kind === "valve" && state.open) ||
    (state?.kind === "speaker" && state.playing) ||
    (state?.kind === "lock" && !state.locked) ||
    (state?.kind === "alarm" && state.alarm) ||
    (state?.kind === "thermostat" && (state.demand ?? 0) > 0) ||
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
    return <CameraControl {...props} name={name} context={context} />;
  }

  if ((state?.kind === "light" || state?.kind === "fan" || state?.kind === "plug") && maySwitch) {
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
        <Icon name={unavailable ? "warning" : deviceIcons[device.kind]} />
        {context}
        <span class="device__state">{label}</span>
      </button>
    );
  }

  // A speaker plays and pauses with one tap (#240); while it plays, calm rings show it.
  if (state?.kind === "speaker" && maySwitch) {
    return (
      <button
        type="button"
        class={classes}
        aria-pressed={state.playing}
        aria-busy={pending}
        onClick={() => {
          onCommand(device, {
            deviceId: device.id,
            action: state.playing ? "turn_off" : "turn_on",
          });
        }}
      >
        <Icon name={deviceIcons[device.kind]} />
        {context}
        <span class="device__state">{label}</span>
        {state.volume !== undefined && variant === "list" && (
          <span class="device__extra">{t("device.volume", { percent: state.volume })}</span>
        )}
      </button>
    );
  }

  if (state?.kind === "valve" && maySwitch) {
    return (
      <button
        type="button"
        class={classes}
        aria-pressed={state.open}
        aria-busy={pending}
        onClick={() => {
          onCommand(device, { deviceId: device.id, action: state.open ? "turn_off" : "turn_on" });
        }}
      >
        <Icon name={deviceIcons[device.kind]} />
        {context}
        <span class="device__state">{label}</span>
      </button>
    );
  }

  // A locked door on a tablet that may not set up shows its state only (#236).
  if (state?.kind === "lock" && maySwitch && (mayUnlock || !state.locked)) {
    return (
      <LockControl
        device={device}
        state={state}
        name={name}
        classes={classes}
        context={context}
        label={label}
        pending={pending}
        t={t}
        onCommand={onCommand}
      />
    );
  }

  // In the list a thermostat gets − and + beside it; on the plan it only shows (#479).
  if (
    state?.kind === "thermostat" &&
    state.target !== undefined &&
    maySwitch &&
    variant !== "plan"
  ) {
    const target = state.target;
    const set = (celsius: number) => {
      onCommand(device, { deviceId: device.id, action: "set_temperature", celsius });
    };
    return (
      <span class={classes} aria-busy={pending}>
        <Icon name={deviceIcons[device.kind]} />
        {context}
        <span class="device__state">{label}</span>
        <button
          type="button"
          class="device__step"
          disabled={pending || target <= 5}
          onClick={() => {
            set(target - THERMOSTAT_STEP);
          }}
        >
          <span aria-hidden="true">−</span>
          <span class="visually-hidden">{t("device.colder", { name })}</span>
        </button>
        <button
          type="button"
          class="device__step"
          disabled={pending || target >= 30}
          onClick={() => {
            set(target + THERMOSTAT_STEP);
          }}
        >
          <span aria-hidden="true">+</span>
          <span class="visually-hidden">{t("device.warmer", { name })}</span>
        </button>
      </span>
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
        <Icon name={deviceIcons[device.kind]} />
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
      <Icon name={unavailable ? "warning" : deviceIcons[device.kind]} />
      {context}
      <span class="device__state">{label}</span>
    </span>
  );
}

/**
 * A camera (#438). With a picture through the DomusVox server, a tap shows it
 * right here; otherwise an http(s) stream address opens in a new window.
 */
function CameraControl(
  props: DeviceControlProps & { readonly name: string; readonly context: ComponentChildren },
) {
  const { device, language, t, variant, name, context } = props;
  // A tablet that may only view does not see camera pictures (#414); the server checks too.
  const maySwitch = useMaySwitch();
  const pictureOf = useContext(PictureContext);
  const picture = maySwitch ? pictureOf(device.id) : undefined;
  const [open, setOpen] = useState(false);
  const live = liveLink(device);
  const cameraClasses = `device device--${variant} device--camera`;
  const content = (
    <>
      <Icon name="camera" />
      {context}
      <span class="device__state">
        {picture?.live || (!picture && live)
          ? t("device.live")
          : picture
            ? t("device.picture")
            : t("device.camera")}
      </span>
    </>
  );
  if (picture) {
    return (
      <>
        <button
          type="button"
          class={cameraClasses}
          aria-haspopup="dialog"
          onClick={() => {
            setOpen(true);
          }}
        >
          {content}
          <span class="visually-hidden">, {t("device.showPicture")}</span>
        </button>
        {open && (
          <CameraView
            name={name}
            picture={picture}
            language={language}
            t={t}
            onClose={() => {
              setOpen(false);
            }}
          />
        )}
      </>
    );
  }
  return live ? (
    <a class={cameraClasses} href={live} target="_blank" rel="noopener noreferrer">
      {content}
      <span class="visually-hidden">, {t("device.opensNewWindow")}</span>
    </a>
  ) : (
    <span class={cameraClasses}>{content}</span>
  );
}

/**
 * An electric door lock (#236): one tap locks; unlocking asks first, so the
 * front door is never opened by a stray touch on the hallway tablet.
 */
function LockControl({
  device,
  state,
  name,
  classes,
  context,
  label,
  pending,
  t,
  onCommand,
}: {
  readonly device: Device;
  readonly state: Extract<DeviceState, { kind: "lock" }>;
  readonly name: string;
  readonly classes: string;
  readonly context: ComponentChildren;
  readonly label: string;
  readonly pending: boolean;
  readonly t: Translate;
  readonly onCommand: (device: Device, command: Command) => void;
}) {
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <span class={`${classes} device__confirm`} role="group" aria-label={name}>
        <Icon name="lock" />
        <span class="device__state">{t("device.unlockAsk", { device: name })}</span>
        <button
          type="button"
          onClick={() => {
            setAsking(false);
            onCommand(device, { deviceId: device.id, action: "turn_off" });
          }}
        >
          {t("device.unlock")}
        </button>
        <button
          type="button"
          onClick={() => {
            setAsking(false);
          }}
        >
          {t("device.cancel")}
        </button>
      </span>
    );
  }
  return (
    <button
      type="button"
      class={classes}
      aria-pressed={state.locked}
      aria-busy={pending}
      onClick={() => {
        if (state.locked) setAsking(true);
        else onCommand(device, { deviceId: device.id, action: "turn_on" });
      }}
    >
      <Icon name={state.jammed ? "warning" : "lock"} />
      {context}
      <span class="device__state">{label}</span>
    </button>
  );
}
