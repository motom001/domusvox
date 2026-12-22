import {
  electricalOf,
  localize,
  moduleLabel,
  roomInsideOf,
  trippedHints,
  type Device,
  type DeviceStates,
  type House,
  type StatusSummary,
} from "@domusvox/core";
import { formatList, type Language, type MessageKey, type Translate } from "./i18n/index.ts";
import { roomNames } from "./room-words.ts";

export interface StatusText {
  readonly headline: string;
  readonly lines: readonly string[];
}

/** So many rooms are named; more would make the calm line a list. */
const NAMED_ROOMS = 3;

/** The rooms with a window or outside door nothing reports on, in words (#845). */
function unseenLine(
  summary: StatusSummary,
  house: House,
  t: Translate,
  language: Language,
): string[] {
  const nameOf = roomNames(house, language, t);
  const rooms = [
    ...new Set(summary.unseen.flatMap((o) => nameOf(roomInsideOf(house, o)?.id) || [])),
  ];
  if (rooms.length === 0) return [];
  return [
    rooms.length > NAMED_ROOMS
      ? t("status.unseenMany", { count: rooms.length })
      : t("status.unseen", { places: formatList(language, rooms) }),
  ];
}

/** What the status line and the calm screen look like: green only when something is really known (#845). */
export function statusLook(summary: StatusSummary): "ok" | "attention" | "unknown" {
  return summary.level === "ok" && !summary.watching ? "unknown" : summary.level;
}

/** Turns the status summary into short sentences for the status line. */
export function statusText(
  summary: StatusSummary,
  house: House,
  t: Translate,
  language: Language,
  states?: DeviceStates,
): StatusText {
  // No all-clear for a home nothing reports from, nor for a window nobody watches (#845).
  if (!summary.watching && summary.level === "ok")
    return { headline: t("status.nothingConnected"), lines: [t("status.nothingConnected.hint")] };
  if (summary.level === "ok") {
    const unseen = unseenLine(summary, house, t, language);
    return {
      headline: t(unseen.length === 0 ? "status.allGood" : "status.seenGood"),
      lines: unseen,
    };
  }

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
      | "status.unlocked"
      | "status.lowBattery"
      | "status.heatersOn"
      | "status.unavailable",
    devices: readonly Device[],
    place: (device: Device) => string,
  ) => {
    if (devices.length === 0) return;
    const places = formatList(language, unique(devices.map(place)));
    lines.push(t(key, { count: devices.length, places }));
  };

  // A sounding alarm comes first, with the room in words (#244).
  for (const device of summary.alarms) {
    const state = states?.get(device.id);
    const what = state?.kind === "alarm" ? state.what : undefined;
    lines.push(
      t("status.alarm", {
        alarm: what ? t(`alarm.sounding.${what}`) : t("alarm.sounding.any"),
        room: roomName(device),
      }),
    );
  }
  add("status.doorsOpen", summary.openDoors, deviceName);
  // An unlocked front door matters as much as an open one (#236).
  add("status.unlocked", summary.unlocked, deviceName);
  add("status.gatesOpen", summary.openGates, deviceName);
  // A tilted window says so, because it matters when rain comes (A4).
  const windowPlace = (device: Device) =>
    summary.tilted.includes(device)
      ? t("status.tilted", { place: roomName(device) })
      : roomName(device);
  add("status.windowsOpen", summary.openWindows, windowPlace);
  add("status.lightsOn", summary.lightsOn, roomName);
  // A fan heater left on, worst with the window open in its room (#230).
  add("status.heatersOn", summary.heatersOn, (d) =>
    summary.heatingOutside.includes(d)
      ? t("status.windowOpenToo", { place: roomName(d) })
      : roomName(d),
  );
  add("status.lowBattery", summary.lowBattery, (d) =>
    t("device.inRoom", { device: deviceName(d), room: roomName(d) }),
  );
  // A whole system out of reach is one line, not every device it has (D53).
  const offline = new Map<string, number>();
  const silent: Device[] = [];
  for (const device of summary.unavailable) {
    const state = states?.get(device.id);
    const source = state?.kind === "unavailable" ? state.offline : undefined;
    if (source) offline.set(source, (offline.get(source) ?? 0) + 1);
    else silent.push(device);
  }
  for (const [source, count] of offline) lines.push(t("status.offline", { source, count }));
  // Several devices behind one breaker silent at once: name the breaker (#202).
  const named = new Set<string>();
  for (const hint of trippedHints(house, new Set(silent.map((d) => d.id)))) {
    const board = electricalOf(house).boards.find((b) => b.id === hint.module.boardId);
    const devices = silent.filter((d) => hint.devices.includes(d.id));
    for (const d of devices) named.add(d.id);
    lines.push(
      t("status.tripped", {
        part: [t(`fuse.kind.${hint.module.kind}` as MessageKey), moduleLabel(house, hint.module)]
          .filter(Boolean)
          .join(" "),
        board: board ? localize(board.name, language) : "",
        count: devices.length,
        places:
          devices.length === 1 && devices[0]
            ? t("device.inRoom", { device: deviceName(devices[0]), room: roomName(devices[0]) })
            : formatList(language, unique(devices.map(roomName))),
      }),
    );
  }
  add(
    "status.unavailable",
    silent.filter((d) => !named.has(d.id)),
    (d) => t("device.inRoom", { device: deviceName(d), room: roomName(d) }),
  );
  return { headline: t("status.beforeLeaving"), lines };
}
