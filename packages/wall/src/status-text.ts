import { localize, type Device, type House, type StatusSummary } from "@domusvox/core";
import { formatList, type Language, type Translate } from "./i18n/index.ts";
import { roomNames } from "./room-words.ts";

export interface StatusText {
  readonly headline: string;
  readonly lines: readonly string[];
}

/** Turns the status summary into short sentences for the status line. */
export function statusText(
  summary: StatusSummary,
  house: House,
  t: Translate,
  language: Language,
): StatusText {
  if (summary.level === "ok") return { headline: t("status.allGood"), lines: [] };

  // Rooms with the same name say which one is meant (#62).
  const nameOf = roomNames(house, language, t);
  const roomName = (device: Device) => nameOf(device.roomId);
  const deviceName = (device: Device) => localize(device.name, language);
  const unique = (names: string[]) => [...new Set(names)];

  const lines: string[] = [];
  const add = (
    key:
      | "status.windowsOpen"
      | "status.doorsOpen"
      | "status.gatesOpen"
      | "status.lightsOn"
      | "status.unavailable",
    devices: readonly Device[],
    place: (device: Device) => string,
  ) => {
    if (devices.length === 0) return;
    const places = formatList(language, unique(devices.map(place)));
    lines.push(t(key, { count: devices.length, places }));
  };

  add("status.doorsOpen", summary.openDoors, deviceName);
  add("status.gatesOpen", summary.openGates, deviceName);
  // A tilted window says so, because it matters when rain comes (A4).
  const windowPlace = (device: Device) =>
    summary.tilted.includes(device)
      ? t("status.tilted", { place: roomName(device) })
      : roomName(device);
  add("status.windowsOpen", summary.openWindows, windowPlace);
  add("status.lightsOn", summary.lightsOn, roomName);
  add("status.unavailable", summary.unavailable, (d) =>
    t("device.inRoom", { device: deviceName(d), room: roomName(d) }),
  );
  return { headline: t("status.beforeLeaving"), lines };
}
