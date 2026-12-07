/**
 * The tenant's side of the weekly mould summary for the landlord (#486).
 *
 * Off by default. While it is off nothing is noted. Switched on for a flat,
 * this device notes on which days mould was likely at which outside wall
 * (room, compass side, day) and forgets every day older than a week. The
 * tenant sends the summary herself: DomusVox never sends it on its own and
 * keeps no address of the landlord. Switching off deletes what was noted.
 */
import {
  flatOfRoom,
  noteDay,
  roomMould,
  type ClimateHistory,
  type DeviceStates,
  type House,
  type MouldDay,
  type SummaryLine,
} from "@domusvox/core";
import { useEffect } from "preact/hooks";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";

/** What this device keeps for one home: the flats switched on and their days of risk. */
export interface ShareState {
  readonly flats: readonly string[];
  readonly days: readonly MouldDay[];
}

const EMPTY: ShareState = { flats: [], days: [] };
const keyOf = (homeId: string) => `domusvox.mould-share.${homeId}`;

export function loadShare(homeId: string): ShareState {
  try {
    const raw = localStorage.getItem(keyOf(homeId));
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<ShareState>;
    return {
      flats: Array.isArray(parsed.flats) ? parsed.flats.filter((f) => typeof f === "string") : [],
      days: Array.isArray(parsed.days) ? parsed.days : [],
    };
  } catch {
    return EMPTY;
  }
}

function saveShare(homeId: string, state: ShareState): void {
  try {
    if (state.flats.length === 0) localStorage.removeItem(keyOf(homeId));
    else localStorage.setItem(keyOf(homeId), JSON.stringify(state));
  } catch {
    // Storage blocked: nothing is kept, so nothing can be shared.
  }
}

/** Switches the summary on or off for a flat; off deletes the flat's noted days. */
export function switchShare(
  homeId: string,
  flat: { readonly id: string; readonly roomIds: readonly string[] },
  on: boolean,
): ShareState {
  const before = loadShare(homeId);
  const rooms = new Set(flat.roomIds);
  const next: ShareState = on
    ? { flats: [...new Set([...before.flats, flat.id])], days: before.days }
    : {
        flats: before.flats.filter((f) => f !== flat.id),
        days: before.days.filter((d) => !rooms.has(d.roomId)),
      };
  saveShare(homeId, next);
  return next;
}

/**
 * Notes today's days of risk for the flats switched on, and nothing for any
 * other room. Runs on the tablet, where the climate history is.
 */
export function useMouldDays(
  homeId: string,
  house: House,
  states: DeviceStates,
  history: ClimateHistory,
  today: string,
): void {
  useEffect(() => {
    const state = loadShare(homeId);
    if (state.flats.length === 0) return;
    const on = new Set(state.flats);
    const results = house.apartment.rooms
      .filter((room) => {
        const flat = flatOfRoom(house, room.id);
        return flat !== undefined && on.has(flat.id);
      })
      .map((room) => roomMould(house, states, room.id, { history }))
      .filter((r) => r !== undefined);
    const days = noteDay(house, state.days, results, today);
    if (JSON.stringify(days) !== JSON.stringify(state.days)) {
      saveShare(homeId, { ...state, days });
    }
  }, [homeId, house, states, history, today]);
}

/**
 * How a room is called in the summary: by its use ("Bedroom"), numbered when
 * two share a use, else "Room 3". Never the name the household typed, which
 * may hold a person's name.
 */
export function roomLabels(
  house: House,
  roomIds: readonly string[],
  t: Translate,
): Map<string, string> {
  const rooms = roomIds
    .map((id) => house.apartment.rooms.find((r) => r.id === id))
    .filter((r) => r !== undefined);
  const uses = new Map<string, number>();
  for (const room of rooms) {
    if (room.use && room.use !== "other") uses.set(room.use, (uses.get(room.use) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  const labels = new Map<string, string>();
  rooms.forEach((room, i) => {
    if (!room.use || room.use === "other") {
      labels.set(room.id, t("landlord.text.room", { n: i + 1 }));
      return;
    }
    const word = t(`edit.use.${room.use}` as MessageKey);
    const n = (seen.get(room.use) ?? 0) + 1;
    seen.set(room.use, n);
    labels.set(room.id, (uses.get(room.use) ?? 0) > 1 ? `${word} ${String(n)}` : word);
  });
  return labels;
}

/** The exact words the tenant sends, built from the checked lines only. */
export function summaryText(
  house: House,
  lines: readonly SummaryLine[],
  roomIds: readonly string[],
  lastDay: string,
  language: Language,
  t: Translate,
): string {
  const labels = roomLabels(house, roomIds, t);
  const date = new Date(`${lastDay}T12:00:00`).toLocaleDateString(language, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return [
    t("landlord.text.heading", { date }),
    "",
    ...lines.map((line) =>
      t("landlord.text.line", {
        room: labels.get(line.room) ?? t("landlord.text.room", { n: 0 }),
        wall: t(`compass.${line.wall}` as MessageKey),
        days: line.riskDays,
      }),
    ),
    "",
    t("landlord.text.footer"),
  ].join("\n");
}
